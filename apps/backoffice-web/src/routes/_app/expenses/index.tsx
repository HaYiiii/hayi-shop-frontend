import { createFileRoute } from "@tanstack/react-router";
import { ExpenseGuard } from "../../../features/expense/components/expense-guard";
import { ExpenseList } from "../../../features/expense/components/expense-list";
import { type ExpenseFilters, categories, statuses } from "../../../features/expense/expense";

const isoDate = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

/** Sổ chi (D3n): shop-wide, so the URL carries no scope Branch; `branchId` is a filter. */
export const Route = createFileRoute("/_app/expenses/")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): ExpenseFilters => {
    const page = Number(search.page);
    return {
      from: isoDate(search.from),
      to: isoDate(search.to),
      category: categories.find((c) => c === search.category),
      branchId: typeof search.branchId === "string" && search.branchId ? search.branchId : undefined,
      status: statuses.find((s) => s === search.status),
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: ExpensesScreen,
});

function ExpensesScreen() {
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ExpenseGuard>
      <ExpenseList
        filters={filters}
        onFiltersChange={(next) =>
          void navigate({
            search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ExpenseFilters,
            replace: true,
          })
        }
      />
    </ExpenseGuard>
  );
}
