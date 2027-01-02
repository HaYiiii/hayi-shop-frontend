import { createFileRoute } from "@tanstack/react-router";
import { PromotionUsages } from "../../../../features/promotion/components/promotion-usages";
import { PermissionGuard } from "../../../../lib/permission-guard";

/** Lượt dùng (D3o screen 64): the page lives in the URL (0-based, left out for the first). */
export const Route = createFileRoute("/_app/promotions/$promotionId/usages")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): { page?: number } => {
    const page = Number(search.page);
    return { page: Number.isInteger(page) && page > 0 && page <= 10000 ? page : undefined };
  },
  component: UsagesScreen,
});

function UsagesScreen() {
  const { promotionId } = Route.useParams();
  const { page } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGuard permission="PROMOTION_VIEW">
      <PromotionUsages
        key={promotionId}
        promotionId={promotionId}
        page={page ?? 0}
        onPage={(next) => void navigate({ search: next > 0 ? { page: next } : {}, replace: true })}
      />
    </PermissionGuard>
  );
}
