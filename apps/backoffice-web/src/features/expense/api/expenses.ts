import type { BackofficeComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";
import type { ExpenseFilters } from "../expense";

type Schemas = BackofficeComponents["schemas"];

export type Expense = Schemas["Expense"];
export type ExpenseCreateRequest = Schemas["ExpenseCreateRequest"];
export type ExpensePatch = Schemas["ExpensePatch"];
export type ExpenseSummaryData = Schemas["ExpenseSummary"];
export type ExpenseCategory = Schemas["ExpenseCategory"];
export type ExpenseStatus = Schemas["ExpenseStatus"];

export const PAGE_SIZE = 20;

export const expenseKeys = {
  all: ["expenses"] as const,
  list: (filters: ExpenseFilters) => [...expenseKeys.all, "list", filters] as const,
  detail: (expenseId: string) => [...expenseKeys.all, "detail", expenseId] as const,
  summary: (month: string, branchId: string | undefined) => [...expenseKeys.all, "summary", month, branchId ?? null] as const,
};

/** One page of expenses, newest `paidOn` first (API 18 §1). */
export function expensesQuery(api: BackofficeClient, filters: ExpenseFilters) {
  const { page = 0, ...rest } = filters;
  return queryOptions({
    queryKey: expenseKeys.list(filters),
    queryFn: () => unwrap(api.GET("/expenses", { params: { query: { ...rest, page, size: PAGE_SIZE } } })),
  });
}

export function createExpense(api: BackofficeClient, body: ExpenseCreateRequest, idempotencyKey: string) {
  return unwrap(api.POST("/expenses", { params: { header: { "Idempotency-Key": idempotencyKey } }, body }));
}

/** A signed link valid 5 minutes; asked again for a new file or after it may have expired. */
export function expenseReceiptQuery(api: BackofficeClient, expenseId: string, receiptObjectId: string | null) {
  return queryOptions({
    queryKey: [...expenseKeys.all, "receipt", expenseId, receiptObjectId],
    queryFn: () => unwrap(api.GET("/expenses/{expenseId}/receipt", { params: { path: { expenseId } } })),
    staleTime: 4 * 60_000,
    // The link lives 5 minutes (API 18 §1): an open page gets the next one before it dies.
    refetchInterval: 4 * 60_000,
    gcTime: 4 * 60_000,
    retry: false,
  });
}

export function expenseQuery(api: BackofficeClient, expenseId: string) {
  return queryOptions({
    queryKey: expenseKeys.detail(expenseId),
    queryFn: () => unwrap(api.GET("/expenses/{expenseId}", { params: { path: { expenseId } } })),
  });
}

/** `If-Match: "v{version}"` of the entry the user is looking at (API README §8). */
const versionOf = (expense: Expense) => ({ path: { expenseId: expense.expenseId }, header: { "If-Match": `"v${expense.version}"` } });

export function updateExpense(api: BackofficeClient, expense: Expense, body: ExpensePatch) {
  return unwrap(
    api.PATCH("/expenses/{expenseId}", {
      params: versionOf(expense),
      body,
      headers: { "Content-Type": "application/merge-patch+json" },
    }),
  );
}

export function voidExpense(api: BackofficeClient, expense: Expense, reason: string) {
  return unwrap(api.POST("/expenses/{expenseId}/void", { params: versionOf(expense), body: { reason } }));
}

/** Income, expense and what is left for one month (API 18 §2). */
export function expenseSummaryQuery(api: BackofficeClient, month: string, branchId: string | undefined) {
  return queryOptions({
    queryKey: expenseKeys.summary(month, branchId),
    queryFn: () => unwrap(api.GET("/expenses/summary", { params: { query: { month, ...(branchId ? { branchId } : {}) } } })),
  });
}
