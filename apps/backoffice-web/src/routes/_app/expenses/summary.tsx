import { createFileRoute } from "@tanstack/react-router";
import { ExpenseGuard } from "../../../features/expense/components/expense-guard";
import { ExpenseSummary, type SummaryFilters } from "../../../features/expense/components/expense-summary";

export const Route = createFileRoute("/_app/expenses/summary")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): SummaryFilters => ({
    month: typeof search.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : undefined,
    branchId: typeof search.branchId === "string" && search.branchId ? search.branchId : undefined,
  }),
  component: SummaryScreen,
});

function SummaryScreen() {
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ExpenseGuard>
      <ExpenseSummary
        filters={filters}
        onFiltersChange={(next) =>
          void navigate({
            search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as SummaryFilters,
            replace: true,
          })
        }
      />
    </ExpenseGuard>
  );
}
