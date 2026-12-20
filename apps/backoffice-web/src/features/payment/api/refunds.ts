import type { BackofficeComponents } from "@hayi/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { errorCode, unwrap, useApi } from "../../../lib/api";
import { orderKeys } from "../../order/api/orders";
import { reviewKeys } from "./payment-review";

type Schemas = BackofficeComponents["schemas"];
export type RefundRequestBody = Schemas["RequestRefundRequest"];

/** After these the Payment on screen is stale (the refundable amount moved): load it again. */
const reloadCodes = new Set(["REFUND_AMOUNT_EXCEEDS_REFUNDABLE"]);

/**
 * `POST /payments/{paymentId}/refunds` (API 05 §3.4). One `Idempotency-Key` per body: a retry after a lost answer
 * reuses it, so the server replays instead of opening a second refund; a changed body gets a new key, a success
 * drops it. The answer's Payment replaces the cached one; the queue and the Orders reload.
 */
export function useRequestRefund(branchId: string, paymentId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const keyFor = (body: RefundRequestBody) => {
    const id = JSON.stringify(body);
    let key = keys.current.get(id);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(id, key);
    }
    return key;
  };
  const reloadAround = () => {
    void queryClient.invalidateQueries({ queryKey: [...reviewKeys.all(branchId), "queue"] });
    void queryClient.invalidateQueries({ queryKey: orderKeys.all(branchId) });
  };
  return useMutation({
    mutationFn: (body: RefundRequestBody) =>
      unwrap(
        api.POST("/branches/{branchId}/payments/{paymentId}/refunds", {
          params: { path: { branchId, paymentId }, header: { "Idempotency-Key": keyFor(body) } },
          body,
        }),
      ),
    onSuccess: ({ payment }, body) => {
      keys.current.delete(JSON.stringify(body));
      queryClient.setQueryData(reviewKeys.payment(branchId, paymentId), payment);
      reloadAround();
    },
    onError: (error) => {
      if (!reloadCodes.has(errorCode(error) ?? "")) return;
      void queryClient.invalidateQueries({ queryKey: reviewKeys.payment(branchId, paymentId) });
    },
  });
}
