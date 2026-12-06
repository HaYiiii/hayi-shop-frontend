import { createFileRoute } from "@tanstack/react-router";
import { OrderOnBehalf } from "../../../../../features/order/components/order-on-behalf";

/** Placing an Order on a Customer's behalf (D3i screen 32). */
export const Route = createFileRoute("/_app/branches/$branchId/orders/new")({
  component: NewOrderRoute,
});

function NewOrderRoute() {
  const { branchId } = Route.useParams();
  return <OrderOnBehalf key={branchId} branchId={branchId} />;
}
