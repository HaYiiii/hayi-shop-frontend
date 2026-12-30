import { branchDaysFromToday, branchInstant, formatBranchDayMonth, formatBranchTime, todayInBranch } from "@hayi/domain-utils";
import type { BranchListingRow } from "./api/listings";
import type { OptionGroup } from "./api/option-groups";
import type { SoldOutAction, SoldOutActionInput, SoldOutActionResult, SoldOutTarget } from "./api/sold-out";
import { causeText } from "./sold-out";

export interface ProductMatch {
  productId: string;
  name: string;
  hint: string;
  variants: { variantId: string; name: string }[];
}

const offSale: Partial<Record<string, string>> = { SOLD_OUT: "đang hết", PAUSED: "tạm ngưng", NOT_AVAILABLE: "không bán ở chi nhánh" };

/** Products the sheet can mark: only those listed at the Branch (API 08 §3, else `SOLD_OUT_TARGET_INVALID`). */
export function productMatches(rows: BranchListingRow[]): ProductMatch[] {
  return rows.flatMap(({ productId, name, listing }) => {
    if (!listing) return [];
    const state = offSale[listing.availabilityState];
    return [
      {
        productId,
        name,
        hint: [`${listing.variants.length} size`, ...(state ? [state] : [])].join(" · "),
        variants: listing.variants.map((v) => ({ variantId: v.variantId, name: v.name })),
      },
    ];
  });
}

export interface OptionMatch {
  optionItemId: string;
  name: string;
  hint: string;
}

/** Lower case without Vietnamese accents: "Thạch" matches "thach". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

const MAX_OPTIONS = 5;

/** Active option items of active groups whose name contains `q` (the library is not paged, so matched here). */
export function optionMatches(groups: OptionGroup[], q: string): OptionMatch[] {
  const needle = fold(q.trim());
  if (!needle) return [];
  return groups
    .filter((g) => g.status === "ACTIVE")
    .flatMap((g) =>
      g.items
        .filter((i) => i.status === "ACTIVE" && fold(i.name).includes(needle))
        .map((i) => ({ optionItemId: i.optionItemId, name: i.name, hint: `nhóm ${g.name}` })),
    )
    .slice(0, MAX_OPTIONS);
}

/** What an action is applied to: the API target and how the UI names it. */
export interface ActionTarget {
  target: SoldOutTarget;
  /** "Matcha latte đá · Size L": in notices. */
  name: string;
  /** "size L": on the submit button, next to the Product it belongs to. */
  short: string;
}

/** The three kinds the mark sheet offers (D3l screen 45). */
export type MarkKind = Extract<SoldOutAction, "SOLD_OUT_NOW" | "SOLD_OUT_UNTIL" | "PAUSE">;

export interface MarkForm {
  kind: MarkKind;
  /** `yyyy-MM-dd` in the Branch, from `dayChoices`. */
  day: string;
  /** `HH:mm` in the Branch. */
  time: string;
  reason: string;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/**
 * Today and tomorrow in the Branch (a longer stop is "đến khi mở lại"), plus `selected` when it is another day: a
 * row's current reopen time, or +2 giờ past midnight tomorrow. Without it the select would show a day it does not hold.
 */
export function dayChoices(now: Date, selected?: string): { value: string; label: string }[] {
  const today = todayInBranch(now);
  const tomorrow = nextDay(today);
  const days = [
    { value: today, label: `Hôm nay ${dayMonth(today)}` },
    { value: tomorrow, label: `Mai ${dayMonth(tomorrow)}` },
  ];
  if (!selected || days.some((d) => d.value === selected)) return days;
  return [...days, { value: selected, label: dayMonth(selected) }].sort((a, b) => a.value.localeCompare(b.value));
}

/** The Branch day and time of an instant, to fill the form. */
export function untilFormValues(instant: string): { day: string; time: string } {
  return { day: todayInBranch(new Date(instant)), time: formatBranchTime(instant) };
}

const reasonOf = (reason: string) => {
  const trimmed = reason.trim();
  return trimmed ? { reason: trimmed } : {};
};

/** `POST …/sold-out/actions` body for the mark sheet (API 08 §3): `until` only with `SOLD_OUT_UNTIL`. */
export function markInput({ target }: ActionTarget, form: MarkForm): SoldOutActionInput {
  return {
    action: form.kind,
    target,
    ...reasonOf(form.reason),
    ...(form.kind === "SOLD_OUT_UNTIL" && { until: branchInstant(form.day, form.time) }),
  };
}

/** `EXTEND` keeps the current reason when none is typed (API 08 §3). */
export function extendInput({ target }: ActionTarget, until: string, reason: string): SoldOutActionInput {
  return { action: "EXTEND", target, until, ...reasonOf(reason) };
}

/** The server answers `422 SOLD_OUT_UNTIL_IN_PAST` with the same rule; checked here first to say it at the field. */
export function untilProblem(until: string, now: Date): string | null {
  return Date.parse(until) > now.getTime() ? null : untilPastText(now);
}

export function untilPastText(now: Date): string {
  return `Giờ mở lại phải sau bây giờ (${formatBranchTime(now.toISOString())}). Chọn giờ muộn hơn.`;
}

/**
 * The message under the reopen time: none until the user tries to save, then a missing or past time; the server's
 * `SOLD_OUT_UNTIL_IN_PAST` (the clock moved on) says the same.
 */
export function untilFieldError(until: string | null, { tried, code, now }: { tried: boolean; code: string | undefined; now: Date }): string | null {
  if (code === "SOLD_OUT_UNTIL_IN_PAST") return untilPastText(now);
  if (!tried) return null;
  return until ? untilProblem(until, now) : "Chọn giờ mở lại.";
}

/** Quick picks of the extend dialog (D3l screen 46), counted from the current reopen time. */
export function extendChoices(currentUntil: string, now: Date): { label: string; until: string }[] {
  const base = Math.max(Date.parse(currentUntil), now.getTime());
  return [
    { label: "+1 giờ", until: new Date(base + HOUR_MS).toISOString() },
    { label: "+2 giờ", until: new Date(base + 2 * HOUR_MS).toISOString() },
    { label: "Đến 7:00 mai", until: branchInstant(nextDay(todayInBranch(now)), "07:00") },
  ];
}

const verbs: Record<SoldOutAction, string> = {
  SOLD_OUT_NOW: "Báo hết",
  SOLD_OUT_UNTIL: "Báo hết",
  PAUSE: "Tạm ngưng",
  EXTEND: "Gia hạn",
  REOPEN_NOW: "Mở bán",
};

export function submitLabel({ short }: ActionTarget, action: SoldOutAction): string {
  return `${verbs[action]} ${short}`;
}

/** "17:00 hôm nay", "07:00 ngày mai", "18/12 07:00". */
export function untilText(instant: string, now: Date): string {
  const days = branchDaysFromToday(instant, now);
  const time = formatBranchTime(instant);
  if (days === 0) return `${time} hôm nay`;
  if (days === 1) return `${time} ngày mai`;
  return `${formatBranchDayMonth(instant)} ${time}`;
}

const done: Record<SoldOutAction, string> = {
  SOLD_OUT_NOW: "Đã báo hết",
  SOLD_OUT_UNTIL: "Đã báo hết",
  PAUSE: "Đã tạm ngưng",
  EXTEND: "Đã gia hạn",
  REOPEN_NOW: "Đã mở bán lại",
};

const because: Record<SoldOutTarget["type"], string> = { PRODUCT: "món này", VARIANT: "size này", OPTION_ITEM: "tuỳ chọn này" };

export interface ResultNotice {
  title: string;
  /** "2 món không bán được nữa vì tuỳ chọn này:", or `null` when no other Product changed. */
  intro: string | null;
  affected: string[];
}

/** The success notice (D3l screen 46): the new state and the Products made unsellable through it (AH3). */
export function resultNotice(action: SoldOutAction, { target, name }: ActionTarget, result: SoldOutActionResult, now: Date): ResultNotice {
  const until = result.soldOutUntil && (action === "SOLD_OUT_UNTIL" || action === "EXTEND") ? ` đến ${untilText(result.soldOutUntil, now)}` : "";
  // Off sale at the Branch, the new state waits in `heldState` (Decision AD5).
  const held = result.heldState ? " Món đang không bán ở chi nhánh nên khách chưa thấy thay đổi." : "";
  const affected = result.affectedProducts.map((p) => `${p.name}: ${causeText(p.cause).toLowerCase()}`);
  return {
    title: `${done[action]} ${name}${until}.${held}`,
    intro: affected.length > 0 ? `${affected.length} món không bán được nữa vì ${because[target.type]}:` : null,
    affected,
  };
}

const errors: Record<string, string> = {
  CONCURRENT_MODIFICATION: "Mục này vừa được người khác đổi. Đã tải lại trạng thái mới, bạn xem rồi thử lại.",
  BRANCH_INVALID_TRANSITION: "Chi nhánh đang đóng nên chưa đổi được hết hàng.",
  SOLD_OUT_TARGET_INVALID: "Mục này không còn bán ở chi nhánh (đã gỡ bán hoặc lưu trữ). Đã tải lại danh sách.",
  PERMISSION_DENIED: "Bạn không có quyền đổi hết hàng ở chi nhánh này.",
  BRANCH_SCOPE_DENIED: "Bạn không có quyền đổi hết hàng ở chi nhánh này.",
};

/** By Problem Details `code` (D3l screen 46); `SOLD_OUT_UNTIL_IN_PAST` is shown at the time field instead. */
export function actionErrorText(code: string | undefined): string {
  return (code && errors[code]) ?? "Chưa lưu được. Kiểm tra mạng rồi thử lại.";
}

/** Codes after which the workspace is reloaded: the row shown is no longer true. */
export function reloadsAfter(code: string | undefined): boolean {
  return code === "CONCURRENT_MODIFICATION" || code === "SOLD_OUT_TARGET_INVALID";
}
