import { createFileRoute, Link } from "@tanstack/react-router";
import { ExpenseList } from "../../features/expense/components/expense-list";
import { type ExpenseFilters, categories, statuses } from "../../features/expense/expense";
import { useWorkspace } from "../../lib/workspace";

const isoDate = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

/** Sổ chi (D3n): shop-wide, so the URL carries no scope Branch; `branchId` is a filter. */
export const Route = createFileRoute("/_app/expenses")({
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
  const { me } = useWorkspace();
  // Only store-wide permissions count, whatever scope is chosen (Decision BP2).
  if (!me.storePermissions.includes("EXPENSE_VIEW")) {
    return (
      <div role="status" className="grid min-h-[480px] flex-1 place-content-center gap-2 rounded-lg border border-dashed border-line-strong bg-paper p-6 text-center">
        <h1 className="font-display text-heading-md">Bạn không có quyền xem Sổ chi</h1>
        <p className="text-body text-ink-muted">Chỉ Owner hoặc Admin cấp toàn quán xem được.</p>
        <Link to="/" className="justify-self-center text-body font-medium text-matcha-700 underline">
          Về trang chính
        </Link>
      </div>
    );
  }
  return (
    <ExpenseList
      filters={filters}
      onFiltersChange={(next) =>
        void navigate({
          search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ExpenseFilters,
          replace: true,
        })
      }
    />
  );
}
