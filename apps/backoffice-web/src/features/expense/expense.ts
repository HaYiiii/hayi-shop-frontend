import { ApiError } from "@hayi/api-client";
import { todayInBranch } from "@hayi/domain-utils";
import { errorCode } from "../../lib/api";
import { formText } from "../../lib/form";
import type { ExpenseCategory, ExpenseCreateRequest, ExpenseStatus } from "./api/expenses";

/** The fixed list, in the order of Expense §16B.3 (Decision BO3). */
export const categoryLabel: Record<ExpenseCategory, string> = {
  INGREDIENT: "Nguyên liệu",
  SUPPLIES: "Vật dụng",
  EQUIPMENT: "Thiết bị",
  SERVICE: "Dịch vụ",
  LABOR: "Nhân công",
  OTHER: "Khác",
};
export const categories = Object.keys(categoryLabel) as ExpenseCategory[];

export const statusLabel: Record<ExpenseStatus, string> = { ACTIVE: "Đang tính", VOIDED: "Đã huỷ" };
export const statuses = Object.keys(statusLabel) as ExpenseStatus[];

/** What the list shows, as it lives in the URL; `page` is 0-based like the API and left out for the first page. */
export interface ExpenseFilters {
  from?: string | undefined;
  to?: string | undefined;
  category?: ExpenseCategory | undefined;
  branchId?: string | undefined;
  status?: ExpenseStatus | undefined;
  page?: number | undefined;
}

export type ExpenseField = "paidOn" | "amount" | "category" | "branchId" | "vendorName" | "note" | "receipt";
export type ExpenseErrors = Partial<Record<ExpenseField, string>>;

const FUTURE_DATE = "Ngày chi không được ở tương lai.";
const BAD_AMOUNT = "Nhập số tiền nguyên lớn hơn 0.";

/** Whole VND as people type it: plain digits, or grouped in thousands by dots or spaces. */
function parseAmount(text: string): number | null {
  const typed = text.trim();
  // Anything else ("1.5", "450.00") is refused: dropping its separators would record another amount.
  if (!/^(\d+|\d{1,3}([.\s]\d{3})+)$/.test(typed)) return null;
  const amount = Number(typed.replace(/[.\s]/g, ""));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/** The create body from the form, or what to fix first. The server checks everything again. */
export function readExpense(form: HTMLFormElement): { body: ExpenseCreateRequest } | { errors: ExpenseErrors } {
  const paidOn = formText(form, "paidOn");
  const amount = parseAmount(formText(form, "amount"));
  const category = categories.find((c) => c === formText(form, "category"));
  const errors: ExpenseErrors = {};
  // `yyyy-MM-dd` compares as text; "today" is the shop's day (Decision BP1).
  if (!paidOn) errors.paidOn = "Chọn ngày chi.";
  else if (paidOn > todayInBranch()) errors.paidOn = FUTURE_DATE;
  if (amount === null) errors.amount = BAD_AMOUNT;
  if (!category) errors.category = "Chọn một loại chi.";
  if (errors.paidOn || amount === null || !category) return { errors };
  return {
    body: {
      paidOn,
      category,
      amount,
      branchId: formText(form, "branchId") || null,
      vendorName: formText(form, "vendorName").trim() || null,
      note: formText(form, "note").trim() || null,
    },
  };
}

/** Problem codes of `POST /expenses` shown on a field (API 18 §1, §3). */
export function serverErrors(error: unknown): ExpenseErrors {
  if (errorCode(error) === "EXPENSE_AMOUNT_INVALID") return { amount: BAD_AMOUNT };
  if (errorCode(error) === "BRANCH_NOT_FOUND") return { branchId: "Chi nhánh này không còn. Chọn lại." };
  if (errorCode(error) === "EXPENSE_RECEIPT_NOT_FOUND") return { receipt: "Ảnh hoá đơn không còn dùng được. Gỡ rồi chọn lại." };
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_FAILED") return {};
  const errors: ExpenseErrors = {};
  for (const e of error.problem.errors ?? []) {
    if (e.field === "paidOn") errors.paidOn = e.code === "MUST_NOT_BE_FUTURE" ? FUTURE_DATE : "Ngày chi chưa hợp lệ.";
    else if (e.field === "amount") errors.amount = BAD_AMOUNT;
    else if (e.field === "vendorName") errors.vendorName = "Tối đa 160 ký tự.";
    else if (e.field === "note") errors.note = "Tối đa 500 ký tự.";
  }
  return errors;
}
