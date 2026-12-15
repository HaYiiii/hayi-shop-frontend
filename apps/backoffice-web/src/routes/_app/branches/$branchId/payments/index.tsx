import { createFileRoute } from "@tanstack/react-router";
import type { ReviewFilters } from "../../../../../features/payment/api/payment-review";
import { PaymentQueue } from "../../../../../features/payment/components/payment-queue";
import { isReviewLabel } from "../../../../../features/payment/payment-review";

/** The Payment Review queue (D3j screen 33): the label filter and page live in the URL; defaults are left out. */
export const Route = createFileRoute("/_app/branches/$branchId/payments/")({
  // Every key is set, `undefined` when invalid: the router merges the raw search under this, so a key left out
  // would keep its unchecked value (`?label=toString`).
  validateSearch: (search: Record<string, unknown>): ReviewFilters => {
    const page = Number(search.page);
    return {
      label: isReviewLabel(search.label) ? search.label : undefined,
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: PaymentsRoute,
});

function PaymentsRoute() {
  const { branchId } = Route.useParams();
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PaymentQueue
      key={branchId}
      branchId={branchId}
      filters={filters}
      onFiltersChange={(next) =>
        void navigate({
          search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ReviewFilters,
          replace: true,
        })
      }
    />
  );
}
