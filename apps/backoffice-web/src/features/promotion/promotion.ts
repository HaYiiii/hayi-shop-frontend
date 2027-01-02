import { ApiError } from "@hayi/api-client";
import { branchInstant, formatBranchDate, formatBranchDayMonth, formatBranchTime, formatVnd, todayInBranch } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import { errorCode } from "../../lib/api";
import type {
  Promotion,
  PromotionActivationType,
  PromotionCreateRequest,
  PromotionPatch,
  PromotionStackingGroup,
  PromotionStatus,
} from "./api/promotions";
import { type PromotionTarget, readTargets, scopeText, scopeTypeOf, shownTargets } from "./scope";

export const statusLabel: Record<PromotionStatus, string> = {
  DRAFT: "Nháp",
  SCHEDULED: "Đã lên lịch",
  ACTIVE: "Đang chạy",
  PAUSED: "Tạm dừng",
  EXPIRED: "Hết hạn",
  ARCHIVED: "Lưu trữ",
};
export const statuses = Object.keys(statusLabel) as PromotionStatus[];

export const statusTone: Record<PromotionStatus, StatusBadgeTone> = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  ACTIVE: "success",
  PAUSED: "warning",
  EXPIRED: "neutral",
  ARCHIVED: "neutral",
};

export const activationLabel: Record<PromotionActivationType, string> = { AUTOMATIC: "Tự động", COUPON: "Mã coupon" };
export const activationTypes = Object.keys(activationLabel) as PromotionActivationType[];

/** The groups S11 runs (Promotion §10); delivery and loyalty groups come with S19 and S16. */
export const groupLabel: Partial<Record<PromotionStackingGroup, string>> = {
  ORDER_DISCOUNT: "Giảm cả đơn",
  PRODUCT_DISCOUNT: "Giảm theo món",
};
export const groups = Object.keys(groupLabel) as PromotionStackingGroup[];

/** Only these are edited (API 11 §1); `ACTIVE` has to be paused first. */
export const canEdit = (p: Promotion) => p.status === "DRAFT" || p.status === "SCHEDULED" || p.status === "PAUSED";

/** The shop's clock (Canonical §1.4): the window is entered and shown in shop time. */
export function toLocalInput(instant: string | null): string {
  if (!instant) return "";
  return `${todayInBranch(new Date(instant))}T${formatBranchTime(instant)}`;
}

/** The instant typed in a `datetime-local` field; `null` when blank, `undefined` when not a full date and time. */
function fromLocalInput(text: string): string | null | undefined {
  if (!text) return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(text);
  return match ? branchInstant(match[1]!, match[2]!) : undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the editor (D3o screen 61)

export type PromotionField =
  | "name"
  | "code"
  | "description"
  | "value"
  | "maxDiscountAmount"
  | "startsAt"
  | "endsAt"
  | "weekdays"
  | "timeEnd"
  | "minEligibleSubtotal"
  | "branchIds"
  | "total"
  | "perCustomer"
  | "daily"
  | "compatibleGroups"
  | "targets";
export type PromotionErrors = Partial<Record<PromotionField, string>>;

/** In the order of the form, for putting the keyboard on the first one to fix. */
export const fieldOrder: PromotionField[] = [
  "name",
  "code",
  "description",
  "value",
  "maxDiscountAmount",
  "targets",
  "startsAt",
  "endsAt",
  "weekdays",
  "timeEnd",
  "minEligibleSubtotal",
  "branchIds",
  "total",
  "perCustomer",
  "daily",
  "compatibleGroups",
];

/** Highest amount the engine takes for a discount, a cap or a minimum (backoffice-v1 `createPromotion`). */
const MAX_VND = 1_000_000_000;

const messages = {
  codeTaken: "Mã này đã dùng cho khuyến mãi khác.",
  percent: "Mức giảm từ 0,01% đến 100%.",
  fixed: "Nhập số tiền nguyên từ 1 ₫ đến 1.000.000.000 ₫.",
  amount: "Nhập số tiền nguyên từ 1 ₫ đến 1.000.000.000 ₫, hoặc để trống.",
  limit: "Nhập số nguyên từ 1 trở lên, hoặc để trống.",
  endAfterStart: "Kết thúc phải sau lúc bắt đầu.",
  ended: "Ngày kết thúc đã qua. Chọn một lúc trong tương lai.",
  windowEnd: "Giờ kết thúc phải sau giờ bắt đầu.",
  groups: "Chọn ít nhất một nhóm cộng dồn được.",
  duplicate: "Một món hoặc danh mục được chọn hai lần. Bỏ bớt một dòng.",
};

/** "30.000", "30000", "30 000" → 30000; blank → `null`; anything else → `"invalid"`. */
function parseWhole(text: string): number | null | "invalid" {
  const typed = text.trim().replace(/\s*₫$/, "");
  if (!typed) return null;
  if (!/^(\d+|\d{1,3}([.\s]\d{3})+)$/.test(typed)) return "invalid";
  const n = Number(typed.replace(/[.\s]/g, ""));
  return Number.isSafeInteger(n) ? n : "invalid";
}

/** "10", "12,5", "12.5" (percent) → basis points; `null` when it is not 0,01–100 with at most two decimals. */
export function parsePercent(text: string): number | null {
  const typed = text.trim().replace(/\s*%$/, "").replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(typed)) return null;
  const bp = Math.round(Number(typed) * 100);
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

const formatPercent = (bp: number) => `${(bp / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;

/** The value field as the editor shows it: percent for `PERCENTAGE`, grouped VND otherwise. */
export function valueInput(p: Pick<Promotion, "benefit">): string {
  return p.benefit.type === "PERCENTAGE"
    ? (p.benefit.value / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })
    : p.benefit.value.toLocaleString("vi-VN");
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};
const all = (data: FormData, name: string) => data.getAll(name).filter((v): v is string => typeof v === "string");

/**
 * The create body from the editor, with what to fix. The body is a best effort even with errors, so the summary
 * beside the form can follow what is typed; it is sent only when `errors` is empty. The server checks it all again.
 */
export function readPromotion(form: HTMLFormElement): { body: PromotionCreateRequest; errors: PromotionErrors } {
  const data = new FormData(form);
  const errors: PromotionErrors = {};

  const name = text(data, "name").trim();
  const code = text(data, "code").trim();
  if (!name) errors.name = "Nhập tên khuyến mãi.";
  if (!code) errors.code = "Nhập mã nội bộ, ví dụ FIRST10.";

  const benefitType = text(data, "benefitType") === "FIXED_AMOUNT" ? "FIXED_AMOUNT" : "PERCENTAGE";
  let value = 0;
  if (benefitType === "PERCENTAGE") {
    const bp = parsePercent(text(data, "value"));
    if (bp === null) errors.value = messages.percent;
    else value = bp;
  } else {
    const amount = parseWhole(text(data, "value"));
    if (typeof amount !== "number" || amount < 1 || amount > MAX_VND) errors.value = messages.fixed;
    else value = amount;
  }
  const amountOrNull = (field: "maxDiscountAmount" | "minEligibleSubtotal") => {
    const amount = parseWhole(text(data, field));
    // A minimum of 0 is taken (no minimum); a cap has to be at least 1 ₫.
    const least = field === "minEligibleSubtotal" ? 0 : 1;
    if (amount === "invalid" || (amount !== null && (amount < least || amount > MAX_VND))) {
      errors[field] = messages.amount;
      return null;
    }
    return amount;
  };
  const scopeType = scopeTypeOf(text(data, "scopeType"));
  const targets = shownTargets(scopeType, readTargets(all(data, "target")));
  if (scopeType !== "ORDER" && targets.length === 0)
    errors.targets = `Chọn ít nhất một ${scopeType === "CATEGORY" ? "danh mục" : "món"} được giảm, hoặc một món / danh mục trừ ra.`;

  // A cap means something for a percentage, and for a fixed amount taken off each unit (Promotion §10.4, BU3).
  const capped = benefitType === "PERCENTAGE" || scopeType !== "ORDER";
  const maxDiscountAmount = capped ? amountOrNull("maxDiscountAmount") : null;

  const startsAt = fromLocalInput(text(data, "startsAt"));
  const endsAt = fromLocalInput(text(data, "endsAt"));
  if (startsAt === undefined) errors.startsAt = "Chọn ngày và giờ bắt đầu.";
  if (endsAt === undefined) errors.endsAt = "Chọn ngày và giờ kết thúc.";
  else if (endsAt && startsAt && endsAt <= startsAt) errors.endsAt = messages.endAfterStart;

  const picked = all(data, "weekday").map(Number);
  if (picked.length === 0) errors.weekdays = "Chọn ít nhất một ngày.";
  // Every day ticked is no restriction: the API's empty list (API 11 §2).
  const weekdays = picked.length === 7 ? [] : picked;

  const timeStart = text(data, "timeStart");
  const timeEnd = text(data, "timeEnd");
  if ((timeStart && !timeEnd) || (!timeStart && timeEnd)) errors.timeEnd = "Nhập cả giờ bắt đầu và giờ kết thúc, hoặc để trống cả hai.";
  else if (timeStart && timeEnd <= timeStart) errors.timeEnd = messages.windowEnd;
  const timeWindows = timeStart && timeEnd ? [{ start: timeStart, end: timeEnd }] : [];

  const minEligibleSubtotal = amountOrNull("minEligibleSubtotal");

  const branchIds = text(data, "branchMode") === "SELECTED" ? all(data, "branchId") : [];
  if (text(data, "branchMode") === "SELECTED" && branchIds.length === 0) errors.branchIds = "Chọn ít nhất một chi nhánh.";

  const limit = (field: "total" | "perCustomer" | "daily") => {
    const n = parseWhole(text(data, field));
    if (n === "invalid" || (n !== null && (n < 1 || n > 2_147_483_647))) {
      errors[field] = messages.limit;
      return null;
    }
    return n;
  };

  const mode = text(data, "stackingMode");
  const stackingMode = mode === "STACKABLE" || mode === "STACKABLE_WITH_SELECTED_GROUPS" ? mode : "EXCLUSIVE";
  const group = groups.find((g) => g === text(data, "stackingGroup")) ?? "ORDER_DISCOUNT";
  const compatibleGroups =
    stackingMode === "STACKABLE_WITH_SELECTED_GROUPS" ? groups.filter((g) => all(data, "compatibleGroup").includes(g)) : [];
  if (stackingMode === "STACKABLE_WITH_SELECTED_GROUPS" && compatibleGroups.length === 0) errors.compatibleGroups = messages.groups;

  const body: PromotionCreateRequest = {
    code,
    name,
    description: text(data, "description").trim() || null,
    activationType: text(data, "activationType") === "COUPON" ? "COUPON" : "AUTOMATIC",
    priority: 0,
    startsAt: startsAt ?? null,
    endsAt: endsAt ?? null,
    benefit: { type: benefitType, value, maxDiscountAmount },
    scope: { type: scopeType, targets },
    stacking: { mode: stackingMode, group, compatibleGroups },
    eligibility: {
      branchIds,
      weekdays,
      timeWindows,
      minEligibleSubtotal,
      firstOrderOnly: data.get("firstOrderOnly") === "on",
    },
    limits: { total: limit("total"), perCustomer: limit("perCustomer"), daily: limit("daily"), perBranch: null },
    cancellationUsagePolicy: text(data, "cancellationUsagePolicy") === "KEEP_USAGE" ? "KEEP_USAGE" : "RESTORE_USAGE",
    riskPolicy: "NONE",
  };
  return { body, errors };
}

/**
 * The patch for an edit. Once used, only the name, the description and a later end may change (API 11 §1): the
 * locked fields are disabled in the form, so they are not read at all.
 */
export function patchOf(
  promotion: Promotion,
  form: HTMLFormElement,
): { body: PromotionPatch; errors: PromotionErrors } {
  const read = readPromotion(form);
  if (!promotion.usage.lockedByUsage) {
    // The editor does not show the priority: an edit keeps the stored one.
    const { priority: _priority, ...body } = read.body;
    return { body, errors: read.errors };
  }
  const errors: PromotionErrors = {};
  if (read.errors.name) errors.name = read.errors.name;
  if (read.errors.endsAt && read.errors.endsAt !== messages.endAfterStart) errors.endsAt = read.errors.endsAt;
  const endsAt = read.body.endsAt ?? null;
  const time = (instant: string | null) => (instant ? Date.parse(instant) : null);
  const stored = time(promotion.endsAt);
  const typed = time(endsAt);
  if (stored !== null && typed !== null && typed < stored) errors.endsAt = "Chỉ kéo dài được ngày kết thúc.";
  if (stored !== null && typed === null) errors.endsAt = "Chọn ngày kết thúc, muộn hơn ngày hiện tại.";
  // With no end stored, none can be set once used (BE `requireFreeAfterUse`); the field is disabled too.
  if (stored === null && typed !== null) errors.endsAt = "Khuyến mãi đã có lượt dùng nên không đặt thêm ngày kết thúc được.";
  const body: PromotionPatch = { name: read.body.name, description: read.body.description ?? null };
  if (typed !== stored) body.endsAt = endsAt;
  return { body, errors };
}

/** Problem codes of create and edit shown on a field (API 11 §2, §3); an empty result means "show it above". */
export function serverErrors(error: unknown): PromotionErrors {
  const code = errorCode(error);
  if (code === "PROMOTION_CODE_TAKEN") return { code: messages.codeTaken };
  if (code === "BRANCH_NOT_FOUND") return { branchIds: "Một chi nhánh đã chọn không còn. Chọn lại." };
  if (!(error instanceof ApiError) || (code !== "PROMOTION_INVALID_CONFIG" && code !== "VALIDATION_FAILED")) return {};
  const errors: PromotionErrors = {};
  for (const e of error.problem.errors ?? []) {
    const field = fieldOf(e.field);
    if (field && !errors[field]) errors[field] = messageOf(field, e.code);
  }
  return errors;
}

function fieldOf(path: string | undefined): PromotionField | null {
  switch (path) {
    case "name":
    case "code":
    case "description":
    case "startsAt":
    case "endsAt":
      return path;
    case "benefit.value":
      return "value";
    case "benefit.maxDiscountAmount":
      return "maxDiscountAmount";
    case "eligibility.minEligibleSubtotal":
      return "minEligibleSubtotal";
    case "eligibility.branchIds":
      return "branchIds";
    case "limits.total":
      return "total";
    case "limits.perCustomer":
      return "perCustomer";
    case "limits.daily":
      return "daily";
    case "stacking.compatibleGroups":
      return "compatibleGroups";
  }
  if (path?.startsWith("scope.targets")) return "targets";
  if (path?.startsWith("eligibility.weekdays")) return "weekdays";
  if (path?.startsWith("eligibility.timeWindows")) return "timeEnd";
  return null;
}

function messageOf(field: PromotionField, code: string | undefined): string {
  if (field === "endsAt") return code === "ALREADY_ENDED" ? messages.ended : messages.endAfterStart;
  if (field === "value") return "Mức giảm chưa hợp lệ: từ 0,01% đến 100%, hoặc từ 1 ₫ đến 1.000.000.000 ₫.";
  if (field === "maxDiscountAmount" || field === "minEligibleSubtotal") return messages.amount;
  if (field === "total" || field === "perCustomer" || field === "daily") return messages.limit;
  if (field === "timeEnd") return messages.windowEnd;
  if (field === "compatibleGroups") return messages.groups;
  if (field === "targets")
    return code === "DUPLICATE" ? messages.duplicate : "Chọn ít nhất một món hoặc danh mục. Chỉ chọn được món và danh mục.";
  if (field === "weekdays") return "Chọn ngày trong tuần từ T2 đến CN.";
  if (field === "name") return "Tên tối đa 160 ký tự.";
  if (field === "code") return "Mã tối đa 64 ký tự.";
  if (field === "description") return "Mô tả tối đa 1000 ký tự.";
  return "Chưa hợp lệ.";
}

// ---------------------------------------------------------------------------------------------------------------
// Describing a Promotion (list, detail, and the summary beside the editor)

type Rules = Pick<
  PromotionCreateRequest,
  "activationType" | "startsAt" | "endsAt" | "benefit" | "stacking" | "cancellationUsagePolicy"
> & {
  eligibility?: PromotionCreateRequest["eligibility"];
  limits?: PromotionCreateRequest["limits"];
  scope?: PromotionCreateRequest["scope"];
};

export function benefitText(rules: Pick<Rules, "benefit" | "scope">): string {
  const { type, value, maxDiscountAmount } = rules.benefit;
  const cap = maxDiscountAmount ? `, tối đa ${formatVnd(maxDiscountAmount)}` : "";
  if (type === "PERCENTAGE") return `${value >= 1 ? formatPercent(value) : "—"}${cap}`;
  // Off each unit of a targeted product, never more than its price (Decision BU3).
  const perUnit = scopeTypeOf(rules.scope?.type) !== "ORDER" ? " mỗi phần" : "";
  return value >= 1 ? `${formatVnd(value)}${perUnit}${cap}` : "—";
}

const dayName = (d: number) => (d === 7 ? "CN" : `T${d + 1}`);

/** [1,2,3,4,5] → "T2–T6"; [] → "mọi ngày". */
export function weekdaysText(weekdays: readonly number[] | undefined): string {
  const days = [...new Set(weekdays ?? [])].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (days.length === 0 || days.length === 7) return "mọi ngày";
  const runs: number[][] = [];
  for (const d of days) {
    const last = runs.at(-1);
    if (last && d === last.at(-1)! + 1) last.push(d);
    else runs.push([d]);
  }
  return runs.map((r) => (r.length >= 3 ? `${dayName(r[0]!)}–${dayName(r.at(-1)!)}` : r.map(dayName).join(", "))).join(", ");
}

const at = (instant: string) => `${formatBranchDate(instant)} ${formatBranchTime(instant)}`;

/** Short window for the list (D3o screen 60): "15/12 – 31/01", "Chưa đặt" when neither end is set. */
export function periodText(rules: Pick<Rules, "startsAt" | "endsAt">): string {
  const { startsAt, endsAt } = rules;
  if (!startsAt && !endsAt) return "Chưa đặt";
  if (!endsAt) return `Từ ${formatBranchDayMonth(startsAt!)}`;
  if (!startsAt) return `Đến ${formatBranchDayMonth(endsAt)}`;
  return `${formatBranchDayMonth(startsAt)} – ${formatBranchDayMonth(endsAt)}`;
}

export function usedText(p: Pick<Promotion, "usage" | "limits">): string {
  const used = p.usage.usedCount.toLocaleString("vi-VN");
  return p.limits.total ? `${used} / ${p.limits.total.toLocaleString("vi-VN")}` : used;
}

export interface RuleLine {
  term: string;
  text: string;
}

/**
 * The rules in words (D3o screens 61 and 62). `branchName` names a Branch of `eligibility.branchIds`,
 * `targetName` a Product or Category of `scope.targets`.
 */
export function describeRules(
  rules: Rules,
  branchName: (branchId: string) => string,
  targetName: (target: PromotionTarget) => string = () => "—",
): RuleLine[] {
  const e = rules.eligibility;
  const l = rules.limits;

  const time = [
    rules.startsAt || rules.endsAt
      ? `${rules.startsAt ? at(rules.startsAt) : "Từ lúc lên lịch"} – ${rules.endsAt ? at(rules.endsAt) : "không hạn kết thúc"}`
      : "Từ lúc lên lịch, không hạn kết thúc",
    weekdaysText(e?.weekdays),
    ...(e?.timeWindows ?? []).map((w) => `${w.start}–${w.end}`),
  ].join(" · ");

  const branches = e?.branchIds?.length ? e.branchIds.map(branchName).join(", ") : "mọi chi nhánh";
  const conditions = [
    e?.firstOrderOnly ? "Đơn đầu tiên của khách" : null,
    e?.minEligibleSubtotal ? `từ ${formatVnd(e.minEligibleSubtotal)}` : null,
    branches,
  ].filter(Boolean);

  const limits = [
    l?.total ? `Tối đa ${l.total.toLocaleString("vi-VN")} lượt` : null,
    l?.perCustomer ? `${l.perCustomer.toLocaleString("vi-VN")} lượt mỗi khách` : null,
    l?.daily ? `${l.daily.toLocaleString("vi-VN")} lượt mỗi ngày` : null,
  ].filter(Boolean);

  const s = rules.stacking;
  const stacking =
    s.mode === "EXCLUSIVE"
      ? "Không cộng dồn"
      : s.mode === "STACKABLE"
        ? "Cộng dồn với mọi khuyến mãi"
        : `Chỉ với nhóm ${(s.compatibleGroups ?? []).map((g) => groupLabel[g] ?? g).join(", ") || "—"}`;

  return [
    { term: "Cách áp", text: rules.activationType === "COUPON" ? "Khi khách nhập mã coupon" : "Tự động, mọi giỏ đủ điều kiện" },
    { term: "Ưu đãi", text: `Giảm ${benefitText(rules)}` },
    { term: "Áp cho", text: scopeText(rules.scope ?? { type: "ORDER", targets: [] }, targetName) },
    // Every time rule goes by when the order is placed, not the pickup slot (Decision BU1).
    { term: "Thời gian đặt đơn", text: time },
    { term: "Điều kiện", text: conditions.join(", ").replace(/^./, (c) => c.toUpperCase()) },
    { term: "Giới hạn", text: limits.length ? limits.join(" · ") : "Không giới hạn lượt" },
    { term: "Cộng dồn", text: stacking },
    { term: "Khi huỷ đơn", text: rules.cancellationUsagePolicy === "KEEP_USAGE" ? "Giữ lượt đã dùng" : "Trả lại lượt" },
  ];
}
