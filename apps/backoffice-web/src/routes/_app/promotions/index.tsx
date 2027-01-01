import { createFileRoute } from "@tanstack/react-router";
import { PromotionList } from "../../../features/promotion/components/promotion-list";
import type { PromotionFilters } from "../../../features/promotion/api/promotions";
import { activationTypes, statuses } from "../../../features/promotion/promotion";
import { PermissionGuard } from "../../../lib/permission-guard";

/** Khuyến mãi (D3o screen 60): shop-wide, so the URL carries no scope Branch; `branchId` is a filter. */
export const Route = createFileRoute("/_app/promotions/")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): PromotionFilters => {
    const page = Number(search.page);
    const activeAt = typeof search.activeAt === "string" && !Number.isNaN(Date.parse(search.activeAt)) ? search.activeAt : undefined;
    return {
      status: statuses.find((s) => s === search.status),
      activationType: activationTypes.find((a) => a === search.activationType),
      branchId: typeof search.branchId === "string" && search.branchId ? search.branchId : undefined,
      activeAt,
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: PromotionsScreen,
});

function PromotionsScreen() {
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGuard permission="PROMOTION_VIEW">
      <PromotionList
        filters={filters}
        onFiltersChange={(next) =>
          void navigate({
            search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as PromotionFilters,
            replace: true,
          })
        }
      />
    </PermissionGuard>
  );
}
