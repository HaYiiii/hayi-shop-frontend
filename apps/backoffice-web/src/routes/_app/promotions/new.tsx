import { createFileRoute } from "@tanstack/react-router";
import { PromotionEditor } from "../../../features/promotion/components/promotion-editor";
import { PermissionGuard } from "../../../lib/permission-guard";

export const Route = createFileRoute("/_app/promotions/new")({
  component: () => (
    <PermissionGuard permission="PROMOTION_MANAGE">
      <PromotionEditor />
    </PermissionGuard>
  ),
});
