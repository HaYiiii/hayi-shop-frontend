import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";
import type { PaymentMethod, PaymentMethodConfigInput } from "../payment-config-form";

export const paymentKeys = {
  all: ["payment"] as const,
  configs: (branchId: string) => [...paymentKeys.all, "configs", branchId] as const,
};

/** Both methods, saved or still the default with `version: 0` (API 05 §3.5). */
export function paymentConfigsQuery(api: BackofficeClient, branchId: string) {
  return queryOptions({
    queryKey: paymentKeys.configs(branchId),
    queryFn: async () => {
      const list = await unwrap(api.GET("/branches/{branchId}/payment-method-configs", { params: { path: { branchId } } }));
      return list.items;
    },
  });
}

/** Replaces one method's config; `If-Match` required, `"v0"` creates it. Step-up is asked by the client (action S). */
export function replacePaymentConfig(api: BackofficeClient, branchId: string, method: PaymentMethod, version: number, body: PaymentMethodConfigInput) {
  return unwrap(
    api.PUT("/branches/{branchId}/payment-method-configs/{method}", {
      params: { path: { branchId, method }, header: { "If-Match": `"v${version}"` } },
      body,
    }),
  );
}
