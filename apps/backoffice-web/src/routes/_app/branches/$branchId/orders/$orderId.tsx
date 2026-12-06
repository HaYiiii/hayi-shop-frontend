import { createFileRoute } from "@tanstack/react-router";
import { OrderDetail } from "../../../../../features/order/components/order-detail";

/** One Order of the Branch (D3i screen 30). */
export const Route = createFileRoute("/_app/branches/$branchId/orders/$orderId")({
  component: OrderDetailRoute,
});

function OrderDetailRoute() {
  const { branchId, orderId } = Route.useParams();
  return <OrderDetail key={`${branchId}/${orderId}`} branchId={branchId} orderId={orderId} />;
}
