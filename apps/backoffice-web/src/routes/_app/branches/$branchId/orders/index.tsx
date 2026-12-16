import { createFileRoute } from "@tanstack/react-router";
import type { BoardFilters } from "../../../../../features/order/api/orders";
import { OrderBoard } from "../../../../../features/order/components/order-board";
import { statusOrder } from "../../../../../features/order/order-board";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The Order Board (D3i screens 8–9): view, status, day, search and page live in the URL; defaults are left out. */
export const Route = createFileRoute("/_app/branches/$branchId/orders/")({
  // Every key is set, `undefined` when invalid: the router merges the raw search under this, so a key left out
  // would keep its unchecked value (`?status=toString`).
  validateSearch: (search: Record<string, unknown>): BoardFilters => {
    const page = Number(search.page);
    return {
      view: search.view === "STATUS" ? "STATUS" : undefined,
      status: statusOrder.find((s) => s === search.status),
      date: typeof search.date === "string" && ISO_DATE.test(search.date) ? search.date : undefined,
      slot: typeof search.slot === "string" && SLOT.test(search.slot) ? search.slot : undefined,
      pay: search.pay === "UNPAID" || search.pay === "PARTIALLY_PAID" || search.pay === "PAID" ? search.pay : undefined,
      q: typeof search.q === "string" && search.q.trim() ? search.q.trim().slice(0, 32) : undefined,
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: OrdersRoute,
});

function OrdersRoute() {
  const { branchId } = Route.useParams();
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <OrderBoard
      key={branchId}
      branchId={branchId}
      filters={filters}
      onFiltersChange={(next) =>
        void navigate({
          search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as BoardFilters,
          replace: true,
        })
      }
    />
  );
}
