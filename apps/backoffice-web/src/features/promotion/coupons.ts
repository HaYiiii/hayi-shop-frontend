import { ApiError } from "@hayi/api-client";
import type { StatusBadgeTone } from "@hayi/ui";
import { errorCode } from "../../lib/api";
import type { CouponCodeCreateRequest, CouponCodeStatus } from "./api/promotions";

type Generate = NonNullable<CouponCodeCreateRequest["generate"]>;

export const couponStatusLabel: Record<CouponCodeStatus, string> = {
  ACTIVE: "Dùng được",
  DISABLED: "Đã tắt",
  EXHAUSTED: "Hết lượt",
};

export const couponStatusTone: Record<CouponCodeStatus, StatusBadgeTone> = {
  ACTIVE: "success",
  DISABLED: "neutral",
  EXHAUSTED: "warning",
};

export const couponStatuses: CouponCodeStatus[] = ["ACTIVE", "DISABLED", "EXHAUSTED"];

/** The pattern and batch size of `CouponCodeCreateRequest.codes` (backoffice-v1). */
const CODE = /^[A-Za-z0-9_-]{3,64}$/;
const MAX_CODES = 500;

/** Typed codes, one per line, in upper case as the server stores them; `error` when they cannot be sent. */
export function readCodes(text: string): { codes: string[]; error?: string } {
  const codes = text
    .split(/\r?\n/)
    .map((line) => line.trim().toUpperCase())
    .filter(Boolean);
  if (codes.length === 0) return { codes, error: "Nhập ít nhất một mã." };
  if (codes.length > MAX_CODES) return { codes, error: `Mỗi lần thêm tối đa ${MAX_CODES} mã (đang có ${codes.length}).` };
  const bad = codes.filter((c) => !CODE.test(c));
  if (bad.length > 0) {
    return {
      codes,
      error: `Mã ${bad.join(", ")} không hợp lệ: 3–64 ký tự, chỉ chữ không dấu, số, gạch ngang hoặc gạch dưới.`,
    };
  }
  const twice = codes.find((c, i) => codes.indexOf(c) !== i);
  if (twice) return { codes, error: `Mã ${twice} nhập hai lần. Bỏ bớt một dòng.` };
  return { codes };
}

/** The sent codes a `409 COUPON_CODE_TAKEN` names through `errors[] { field: "codes[i]" }`. */
export function takenCodes(error: unknown, sent: string[]): string[] {
  if (!(error instanceof ApiError) || errorCode(error) !== "COUPON_CODE_TAKEN") return [];
  return (error.problem.errors ?? []).flatMap((e) => {
    const index = /^codes\[(\d+)\]$/.exec(e.field ?? "")?.[1];
    const code = index === undefined ? undefined : sent[Number(index)];
    return code ? [code] : [];
  });
}

export type GenerateField = "count" | "prefix" | "length";

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/** The generate form, checked against `CouponCodeGenerate` (count 1–5000, prefix 0–16 letters or digits, length 6–16). */
export function readGenerate(form: Record<GenerateField, string>): {
  body: Generate;
  errors: Partial<Record<GenerateField, string>>;
} {
  const count = whole(form.count);
  const length = whole(form.length);
  const prefix = form.prefix.trim().toUpperCase();
  const errors: Partial<Record<GenerateField, string>> = {};
  if (!(count >= 1 && count <= 5000)) errors.count = "Nhập số từ 1 đến 5.000.";
  if (!/^[A-Z0-9]{0,16}$/.test(prefix)) errors.prefix = "Tối đa 16 ký tự, chỉ chữ không dấu và số.";
  if (!(length >= 6 && length <= 16)) errors.length = "Nhập số từ 6 đến 16.";
  return { body: { count, prefix, length }, errors };
}

/** What a generated code looks like; the characters come from the server's alphabet (no 0 O 1 I L). */
export function exampleCode(prefix: string, length: number): string {
  return prefix.toUpperCase() + "7K2M9QXAB3HNPRTW".slice(0, Math.max(0, Math.min(16, length)));
}
