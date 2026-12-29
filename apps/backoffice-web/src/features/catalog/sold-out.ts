import { branchDaysFromToday, formatBranchDayMonth, formatBranchTime } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import type { SoldOutAffectedProduct, SoldOutProduct, SoldOutTargetType, SoldOutWorkspace } from "./api/sold-out";

/** What every level has in common (API 08 §3, BE #216). */
type SoldOutState = Pick<SoldOutProduct, "state" | "soldOutUntil" | "reason" | "stockShortage" | "changedAt" | "changedBy">;

/** One row of the workspace: a Product, a size or an option item off sale at the Branch (Decision F). */
export interface SoldOutRow extends SoldOutState {
  key: string;
  level: SoldOutTargetType;
  name: string;
  detail: string;
}

export const levels: { value: SoldOutTargetType; label: string }[] = [
  { value: "PRODUCT", label: "Món" },
  { value: "VARIANT", label: "Size" },
  { value: "OPTION_ITEM", label: "Tuỳ chọn" },
];

export function levelLabel(level: SoldOutTargetType): string {
  return levels.find((l) => l.value === level)?.label ?? level;
}

export function isSoldOutLevel(value: unknown): value is SoldOutTargetType {
  return levels.some((l) => l.value === value);
}

const withReason = (parts: string[], reason: string | null) => [...parts, ...(reason ? [`Lý do: ${reason}`] : [])].join(" · ");

/** The three lists as one, newest change first (D3l screen 44); never changed by a person last, by name. */
export function soldOutRows(workspace: SoldOutWorkspace): SoldOutRow[] {
  const state = ({ state, soldOutUntil, reason, stockShortage, changedAt, changedBy }: SoldOutState): SoldOutState => ({
    state,
    soldOutUntil,
    reason,
    stockShortage,
    changedAt,
    changedBy,
  });
  const rows: SoldOutRow[] = [
    ...workspace.optionItems.map((o) => ({
      ...state(o),
      key: `OPTION_ITEM:${o.optionItemId}`,
      level: "OPTION_ITEM" as const,
      name: o.name,
      detail: withReason([`Nhóm ${o.optionGroupName}`, `${o.affectedProductCount} món dùng tuỳ chọn này`], o.reason),
    })),
    ...workspace.variants.map((v) => ({
      ...state(v),
      key: `VARIANT:${v.variantId}`,
      level: "VARIANT" as const,
      name: `${v.productName} · Size ${v.variantName}`,
      detail: withReason([], v.reason),
    })),
    ...workspace.products.map((p) => ({
      ...state(p),
      key: `PRODUCT:${p.productId}`,
      level: "PRODUCT" as const,
      name: p.name,
      detail: withReason([], p.reason),
    })),
  ];
  return rows.sort((a, b) => {
    if (a.changedAt !== b.changedAt) {
      if (!a.changedAt) return 1;
      if (!b.changedAt) return -1;
      return Date.parse(b.changedAt) - Date.parse(a.changedAt);
    }
    return a.name.localeCompare(b.name, "vi");
  });
}

export function levelCounts(rows: SoldOutRow[]): Record<"all" | SoldOutTargetType, number> {
  const count = (level: SoldOutTargetType) => rows.filter((r) => r.level === level).length;
  return { all: rows.length, PRODUCT: count("PRODUCT"), VARIANT: count("VARIANT"), OPTION_ITEM: count("OPTION_ITEM") };
}

/** "17:00" today, else "09:00 16/12". */
function timeOn(instant: string, now: Date): string {
  const time = formatBranchTime(instant);
  return branchDaysFromToday(instant, now) === 0 ? time : `${time} ${formatBranchDayMonth(instant)}`;
}

export function stateBadge(row: Pick<SoldOutState, "state" | "soldOutUntil">, now: Date): { label: string; tone: StatusBadgeTone } {
  if (row.state === "PAUSED") return { label: "Tạm ngưng", tone: "warning" };
  if (row.soldOutUntil) return { label: `Hết đến ${timeOn(row.soldOutUntil, now)}`, tone: "danger" };
  return { label: "Hết hàng", tone: "danger" };
}

/** When the reopen job puts it back on sale (BE #217); `null` = only by hand. */
export function reopenText(row: Pick<SoldOutState, "soldOutUntil">, now: Date): string | null {
  if (!row.soldOutUntil) return null;
  const days = branchDaysFromToday(row.soldOutUntil, now);
  const time = formatBranchTime(row.soldOutUntil);
  if (days === 0) return `tự mở ${time} hôm nay`;
  if (days === 1) return `tự mở ${time} ngày mai`;
  return `tự mở ${time} ${formatBranchDayMonth(row.soldOutUntil)}`;
}

/** "Barista Lan · 14:02", "Nguyễn Hà · hôm qua 20:10"; the name is left out when the profile has none. */
export function changedText(row: Pick<SoldOutState, "changedAt" | "changedBy">, now: Date): string | null {
  if (!row.changedAt) return null;
  const days = branchDaysFromToday(row.changedAt, now);
  const time = formatBranchTime(row.changedAt);
  const when = days === 0 ? time : days === -1 ? `hôm qua ${time}` : `${formatBranchDayMonth(row.changedAt)} ${time}`;
  return row.changedBy ? `${row.changedBy} · ${when}` : when;
}

const causes: Record<SoldOutAffectedProduct["cause"], string> = {
  REQUIRED_OPTION_GROUP_UNSATISFIABLE: "Một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được",
  ALL_VARIANTS_UNAVAILABLE: "Mọi size đều hết hoặc tạm ngưng",
};

export function causeText(cause: SoldOutAffectedProduct["cause"]): string {
  return causes[cause];
}

const NAMED = 3;

/**
 * The live line (D3l screens 44, 47). After a reload, rows that left the list were put back on sale; otherwise the
 * newest change made today. `soldout.changed` carries no actor, so the name comes from the reloaded row.
 */
export function liveNotice(previous: SoldOutRow[] | undefined, rows: SoldOutRow[], now: Date): string | null {
  if (previous) {
    const left = previous.filter((p) => !rows.some((r) => r.key === p.key)).map((p) => p.name);
    if (left.length > 0) {
      const names = left.length > NAMED ? `${left.slice(0, NAMED).join(", ")} và ${left.length - NAMED} mục khác` : left.join(", ");
      return `${formatBranchTime(now.toISOString())} ${names} đã mở bán lại`;
    }
  }
  const newest = rows.find((r) => r.changedAt);
  if (!newest?.changedAt || branchDaysFromToday(newest.changedAt, now) !== 0) return null;
  const verb = newest.state === "PAUSED" ? "tạm ngưng" : "báo hết";
  return `${formatBranchTime(newest.changedAt)} ${newest.changedBy ?? "Nhân viên"} vừa ${verb} ${newest.name}`;
}
