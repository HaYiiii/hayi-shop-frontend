import type { BackofficeComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";
import type { ExpenseFilters } from "../expense";

type Schemas = BackofficeComponents["schemas"];

export type Expense = Schemas["Expense"];
export type ExpenseCreateRequest = Schemas["ExpenseCreateRequest"];
export type ExpenseCategory = Schemas["ExpenseCategory"];
export type ExpenseStatus = Schemas["ExpenseStatus"];

export const PAGE_SIZE = 20;

export const expenseKeys = {
  all: ["expenses"] as const,
  list: (filters: ExpenseFilters) => [...expenseKeys.all, "list", filters] as const,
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
