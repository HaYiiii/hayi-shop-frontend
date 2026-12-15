import { createFileRoute } from "@tanstack/react-router";
import { PaymentDetail } from "../../../../../features/payment/components/payment-detail";

/** One Payment of the Branch for Staff (D3j screen 34). */
export const Route = createFileRoute("/_app/branches/$branchId/payments/$paymentId")({
  component: PaymentDetailRoute,
});

function PaymentDetailRoute() {
  const { branchId, paymentId } = Route.useParams();
  return <PaymentDetail key={`${branchId}/${paymentId}`} branchId={branchId} paymentId={paymentId} />;
}
