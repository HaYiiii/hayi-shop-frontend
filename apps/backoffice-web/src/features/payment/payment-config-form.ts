import type { BackofficeComponents } from "@hayi/api-client";

type Schemas = BackofficeComponents["schemas"];
export type PaymentMethodConfig = Schemas["PaymentMethodConfig"];
export type PaymentMethodConfigInput = Schemas["PaymentMethodConfigInput"];
export type PaymentMethod = PaymentMethodConfig["method"];
export type PrepaymentRequirement = Schemas["PrepaymentRequirement"];
export type DepositType = Schemas["PaymentDeposit"]["type"];

/** Basis points in 100% (API 05 §3.5: `PERCENTAGE` is 1–10000). */
const FULL_BASIS_POINTS = 10_000;

/**
 * Banks a QR receiver can be at, by VietQR short code (API 05 §3.5 example: `VCB`). A fixed list in the FE
 * (user decision 2026-12-14); a saved code outside it is still shown, so it is never lost on save.
 */
export const banks: readonly { code: string; name: string }[] = [
  { code: "VCB", name: "Vietcombank" },
  { code: "BIDV", name: "BIDV" },
  { code: "ICB", name: "VietinBank" },
  { code: "TCB", name: "Techcombank" },
  { code: "MB", name: "MB Bank" },
  { code: "ACB", name: "ACB" },
  { code: "VPB", name: "VPBank" },
  { code: "TPB", name: "TPBank" },
  { code: "STB", name: "Sacombank" },
  { code: "VIB", name: "VIB" },
];

/** The QR transfer card as typed: numbers stay text until saved. */
export interface QrDraft {
  isEnabled: boolean;
  prepaymentRequirement: PrepaymentRequirement;
  depositType: DepositType;
  /** `PERCENTAGE`: percent with a decimal comma ("12,5"); `FIXED`: VND ("20.000"). */
  depositValue: string;
  dueMinutes: string;
  transactionTtlMinutes: string;
  reviewGraceMinutes: string;
  bankCode: string;
  accountNo: string;
  accountName: string;
}

export type QrField = Exclude<keyof QrDraft, "isEnabled" | "depositType">;
export type QrErrors = Partial<Record<QrField, string>>;

export const MINUTE_FIELDS = ["dueMinutes", "transactionTtlMinutes", "reviewGraceMinutes"] as const;

/** 5000 → "50", 1 → "0,01", 1250 → "12,5". */
export function percentOf(basisPoints: number): string {
  return (basisPoints / 100).toString().replace(".", ",");
}

/** "50" → 5000, "0,01" → 1; more than 2 decimals or not a number → `null`. */
export function basisPointsOf(percent: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(percent.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

/** "20.000" / "20 000" / "20000" → 20000; anything else → `null`. */
export function vndOf(text: string): number | null {
  const digits = text.trim().replace(/[.\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

function text(value: number | null): string {
  return value === null ? "" : String(value);
}

export function qrDraftOf(config: PaymentMethodConfig): QrDraft {
  const deposit = config.deposit;
  return {
    isEnabled: config.isEnabled,
    prepaymentRequirement: config.prepaymentRequirement,
    depositType: deposit?.type ?? "PERCENTAGE",
    depositValue: deposit ? (deposit.type === "PERCENTAGE" ? percentOf(deposit.value) : String(deposit.value)) : "",
    dueMinutes: text(config.dueMinutes),
    transactionTtlMinutes: text(config.transactionTtlMinutes),
    reviewGraceMinutes: text(config.reviewGraceMinutes),
    bankCode: config.qrReceiver?.bankCode ?? "",
    accountNo: config.qrReceiver?.accountNo ?? "",
    accountName: config.qrReceiver?.accountName ?? "",
  };
}

const messages = {
  percent: "Nhập từ 0,01 đến 100%.",
  vnd: "Nhập số tiền từ 1 ₫ trở lên.",
  minutes: "Nhập số phút từ 1 trở lên.",
  receiver: "Bật chuyển khoản QR cần tài khoản nhận tiền.",
  bankCode: "Chọn ngân hàng nhận tiền.",
  accountNo: "Nhập số tài khoản.",
  accountName: "Nhập tên chủ tài khoản.",
  prepaymentRequirement: "Chọn lại yêu cầu trả trước.",
} as const;

/**
 * The PUT body of `MANUAL_QR_TRANSFER`, or what to fix first. Mirrors the server's rules (Payment §9.5–9.8) so the
 * usual mistakes show without a round trip; the server still decides (422 `PAYMENT_CONFIG_INVALID`).
 */
export function qrRequest(draft: QrDraft): { body: PaymentMethodConfigInput; errors?: never } | { errors: QrErrors; body?: never } {
  const errors: QrErrors = {};
  const partial = draft.prepaymentRequirement === "PARTIAL_PREPAYMENT_REQUIRED";

  let deposit: PaymentMethodConfigInput["deposit"] = null;
  if (partial) {
    const value = draft.depositType === "PERCENTAGE" ? basisPointsOf(draft.depositValue) : vndOf(draft.depositValue);
    const max = draft.depositType === "PERCENTAGE" ? FULL_BASIS_POINTS : Number.MAX_SAFE_INTEGER;
    if (value === null || value < 1 || value > max) errors.depositValue = draft.depositType === "PERCENTAGE" ? messages.percent : messages.vnd;
    else deposit = { type: draft.depositType, value };
  }

  const minutes: Partial<Record<(typeof MINUTE_FIELDS)[number], number | null>> = {};
  for (const field of MINUTE_FIELDS) {
    const value = draft[field].trim();
    if (value === "") {
      // Only an offered QR needs the deadlines.
      if (draft.isEnabled) errors[field] = messages.minutes;
      minutes[field] = null;
    } else if (!/^\d+$/.test(value) || Number(value) < 1) {
      errors[field] = messages.minutes;
    } else {
      minutes[field] = Number(value);
    }
  }

  const receiver = { bankCode: draft.bankCode.trim(), accountNo: draft.accountNo.trim(), accountName: draft.accountName.trim().toUpperCase() };
  const anyReceiver = receiver.bankCode !== "" || receiver.accountNo !== "" || receiver.accountName !== "";
  if (anyReceiver || draft.isEnabled) {
    if (receiver.bankCode === "") errors.bankCode = messages.bankCode;
    if (receiver.accountNo === "") errors.accountNo = anyReceiver ? messages.accountNo : messages.receiver;
    if (receiver.accountName === "") errors.accountName = messages.accountName;
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    body: {
      orderType: null,
      isEnabled: draft.isEnabled,
      prepaymentRequirement: draft.prepaymentRequirement,
      deposit,
      dueMinutes: minutes.dueMinutes ?? null,
      transactionTtlMinutes: minutes.transactionTtlMinutes ?? null,
      reviewGraceMinutes: minutes.reviewGraceMinutes ?? null,
      qrReceiver: anyReceiver ? receiver : null,
    },
  };
}

/** `PAY_AT_STORE` takes nothing but the switch (Payment §9.5: never a prepayment, deposit or receiver). */
export function payAtStoreRequest(isEnabled: boolean): PaymentMethodConfigInput {
  return { orderType: null, isEnabled, prepaymentRequirement: "NOT_REQUIRED" };
}

/**
 * 422 `PAYMENT_CONFIG_INVALID` `errors[]` of the QR card by field; `rest` counts what has no field on screen.
 */
export function qrServerErrors(problemErrors: readonly { field: string; code: string }[], depositType: DepositType): { fields: QrErrors; rest: number } {
  const fields: QrErrors = {};
  let rest = 0;
  for (const { field, code } of problemErrors) {
    switch (field) {
      case "deposit":
      case "deposit.value":
        fields.depositValue ??= depositType === "PERCENTAGE" ? messages.percent : messages.vnd;
        break;
      case "dueMinutes":
      case "transactionTtlMinutes":
      case "reviewGraceMinutes":
        fields[field] ??= messages.minutes;
        break;
      case "qrReceiver":
        fields.accountNo ??= code === "REQUIRED" ? messages.receiver : messages.accountNo;
        break;
      case "qrReceiver.bankCode":
        fields.bankCode ??= messages.bankCode;
        break;
      case "qrReceiver.accountNo":
        fields.accountNo ??= messages.accountNo;
        break;
      case "qrReceiver.accountName":
        fields.accountName ??= messages.accountName;
        break;
      case "prepaymentRequirement":
        fields.prepaymentRequirement ??= messages.prepaymentRequirement;
        break;
      default:
        rest += 1;
    }
  }
  return { fields, rest };
}
