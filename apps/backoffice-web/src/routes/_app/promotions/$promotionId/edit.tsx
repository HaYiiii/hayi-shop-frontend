import { createFileRoute } from "@tanstack/react-router";
import { PromotionEdit } from "../../../../features/promotion/components/promotion-edit";
import { PermissionGuard } from "../../../../lib/permission-guard";

export const Route = createFileRoute("/_app/promotions/$promotionId/edit")({
  component: PromotionEditScreen,
});

function PromotionEditScreen() {
  const { promotionId } = Route.useParams();
  return (
    <PermissionGuard permission="PROMOTION_MANAGE">
      <PromotionEdit key={promotionId} promotionId={promotionId} />
    </PermissionGuard>
  );
}
