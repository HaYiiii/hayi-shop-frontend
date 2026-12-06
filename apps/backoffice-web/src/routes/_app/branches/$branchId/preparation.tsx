import { createFileRoute } from "@tanstack/react-router";
import { BaristaScreen } from "../../../../features/order/components/barista-screen";

/** Barista screen (D3b screen 10, API 04 §3.4). */
export const Route = createFileRoute("/_app/branches/$branchId/preparation")({ component: PreparationRoute });

function PreparationRoute() {
  const { branchId } = Route.useParams();
  return <BaristaScreen key={branchId} branchId={branchId} />;
}
