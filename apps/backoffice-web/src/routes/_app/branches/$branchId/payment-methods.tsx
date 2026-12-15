import { createFileRoute } from "@tanstack/react-router";
import { PaymentConfigScreen } from "../../../../features/payment/components/payment-config";

/** D3j screen 36 (Payment §9.5–9.8, API 05 §3.5). */
export const Route = createFileRoute("/_app/branches/$branchId/payment-methods")({ component: PaymentMethodsRoute });

function PaymentMethodsRoute() {
  const { branchId } = Route.useParams();
  return <PaymentConfigScreen branchId={branchId} />;
}
