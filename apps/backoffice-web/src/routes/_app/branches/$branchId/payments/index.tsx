import { createFileRoute } from "@tanstack/react-router";
import type { ReviewFilters } from "../../../../../features/payment/api/payment-review";
import { PaymentQueue } from "../../../../../features/payment/components/payment-queue";
import { isReviewLabel } from "../../../../../features/payment/payment-review";

/** The Payment Review queue (D3j screen 33): the label filter and page live in the URL; defaults are left out. */
export const Route = createFileRoute("/_app/branches/$branchId/payments/")({
  validateSearch: (search: Record<string, unknown>): ReviewFilters => {
    const page = Number(search.page);
    return {
      ...(isReviewLabel(search.label) && { label: search.label }),
      ...(Number.isInteger(page) && page > 0 && { page }),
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
