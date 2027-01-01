import { createFileRoute } from "@tanstack/react-router";
import { PromotionDetail } from "../../../../features/promotion/components/promotion-detail";
import { PermissionGuard } from "../../../../lib/permission-guard";

export const Route = createFileRoute("/_app/promotions/$promotionId/")({
  component: PromotionScreen,
});

function PromotionScreen() {
  const { promotionId } = Route.useParams();
  return (
    <PermissionGuard permission="PROMOTION_VIEW">
      <PromotionDetail key={promotionId} promotionId={promotionId} />
    </PermissionGuard>
  );
}
