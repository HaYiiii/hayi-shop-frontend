import { createFileRoute } from "@tanstack/react-router";
import { PromotionSimulate } from "../../../features/promotion/components/promotion-simulate";
import { PermissionGuard } from "../../../lib/permission-guard";

/** Thử áp giỏ hàng (D3o screen 65). */
export const Route = createFileRoute("/_app/promotions/simulate")({
  component: SimulateScreen,
});

function SimulateScreen() {
  return (
    <PermissionGuard permission="PROMOTION_VIEW">
      <PromotionSimulate />
    </PermissionGuard>
  );
}
