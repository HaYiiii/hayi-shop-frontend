import { createFileRoute } from "@tanstack/react-router";
import type { CouponCodeFilters } from "../../../../features/promotion/api/promotions";
import { PromotionCoupons } from "../../../../features/promotion/components/promotion-coupons";
import { couponStatuses } from "../../../../features/promotion/coupons";
import { PermissionGuard } from "../../../../lib/permission-guard";

/** Mã coupon (D3o screen 63): the search, the status filter and the page live in the URL. */
export const Route = createFileRoute("/_app/promotions/$promotionId/coupons")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): CouponCodeFilters => {
    const page = Number(search.page);
    const q = typeof search.q === "string" ? search.q.trim().slice(0, 64) : "";
    return {
      status: couponStatuses.find((s) => s === search.status),
      q: q || undefined,
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: CouponsScreen,
});

function CouponsScreen() {
  const { promotionId } = Route.useParams();
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGuard permission="PROMOTION_VIEW">
      <PromotionCoupons
        key={promotionId}
        promotionId={promotionId}
        filters={filters}
        onFiltersChange={(next) =>
          void navigate({
            search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as CouponCodeFilters,
            replace: true,
          })
        }
      />
    </PermissionGuard>
  );
}
