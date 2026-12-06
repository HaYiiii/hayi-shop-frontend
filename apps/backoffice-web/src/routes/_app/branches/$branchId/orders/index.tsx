import { createFileRoute } from "@tanstack/react-router";
import type { BoardFilters } from "../../../../../features/order/api/orders";
import { OrderBoard } from "../../../../../features/order/components/order-board";
import { statusOrder } from "../../../../../features/order/order-board";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The Order Board (D3i screens 8–9): view, status, day, search and page live in the URL; defaults are left out. */
export const Route = createFileRoute("/_app/branches/$branchId/orders/")({
  validateSearch: (search: Record<string, unknown>): BoardFilters => {
    const status = statusOrder.find((s) => s === search.status);
    const date = typeof search.date === "string" && ISO_DATE.test(search.date) ? search.date : undefined;
    const q = typeof search.q === "string" && search.q.trim() ? search.q.trim().slice(0, 32) : undefined;
    const page = Number(search.page);
    return {
      ...(search.view === "STATUS" && { view: "STATUS" as const }),
      ...(status && { status }),
      ...(date && { date }),
      ...(typeof search.slot === "string" && SLOT.test(search.slot) && { slot: search.slot }),
      ...((search.pay === "UNPAID" || search.pay === "PAID") && { pay: search.pay }),
      ...(q && { q }),
      ...(Number.isInteger(page) && page > 0 && { page }),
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
