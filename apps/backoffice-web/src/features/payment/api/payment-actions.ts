import type { BackofficeComponents } from "@hayi/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type BackofficeClient, errorCode, unwrap, useApi } from "../../../lib/api";
import { orderKeys } from "../../order/api/orders";
import { reloadCodes } from "../payment-actions";
import { type BranchPayment, reviewKeys } from "./payment-review";

type Schemas = BackofficeComponents["schemas"];
export type VerifyBody = Schemas["VerifyTransactionRequest"];
export type CollectBody = Schemas["CollectPaymentRequest"];
export type HoldBody = Schemas["PlacePaymentHoldRequest"];
export type PaymentHold = Schemas["BranchPaymentHold"];

/** One Staff action on a Payment (API 05 §3.2–§3.3). */
export type PaymentAction =
  | { kind: "verify"; transactionId: string; body: VerifyBody }
  | { kind: "reject"; transactionId: string; reason: string }
  | { kind: "collect"; body: CollectBody }
  | { kind: "hold"; body: HoldBody }
  | { kind: "release"; holdId: string };

export interface PaymentActionResult {
  payment: BranchPayment;
  /** Only verify / reject / collect say it (Decision C: they never confirm the Order themselves). */
  orderEligibleForConfirmation?: boolean;
}

/** Sends one action with its own `Idempotency-Key` (required for verify and collect, Decision BI). */
export function runPaymentAction(
  api: BackofficeClient,
  branchId: string,
  paymentId: string,
  action: PaymentAction,
  idempotencyKey: string,
): Promise<PaymentActionResult> {
  const header = { "Idempotency-Key": idempotencyKey };
  switch (action.kind) {
    case "verify":
      return unwrap(
        api.POST("/branches/{branchId}/payments/{paymentId}/transactions/{transactionId}/verify", {
          params: { path: { branchId, paymentId, transactionId: action.transactionId }, header },
          body: action.body,
        }),
      );
    case "reject":
      return unwrap(
        api.POST("/branches/{branchId}/payments/{paymentId}/transactions/{transactionId}/reject", {
          params: { path: { branchId, paymentId, transactionId: action.transactionId }, header },
          body: { reason: action.reason },
        }),
      );
    case "collect":
      return unwrap(
        api.POST("/branches/{branchId}/payments/{paymentId}/collect", { params: { path: { branchId, paymentId }, header }, body: action.body }),
      );
    case "hold":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/holds", { params: { path: { branchId, paymentId } }, body: action.body }));
    case "release":
      return unwrap(
        api.POST("/branches/{branchId}/payments/{paymentId}/holds/{holdId}/release", {
          params: { path: { branchId, paymentId, holdId: action.holdId } },
        }),
      );
  }
}

/**
 * Actions on one Payment, a new key per attempt. The answer replaces the cached Payment; the queue and the Order
 * data reload (the Board's prepayment changes). A stale Payment (409, a hold gone) is loaded again.
 */
export function usePaymentAction(branchId: string, paymentId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reloadAround = () => {
    void queryClient.invalidateQueries({ queryKey: [...reviewKeys.all(branchId), "queue"] });
    void queryClient.invalidateQueries({ queryKey: orderKeys.all(branchId) });
  };
  return useMutation({
    mutationFn: (action: PaymentAction) => runPaymentAction(api, branchId, paymentId, action, crypto.randomUUID()),
    onSuccess: ({ payment }) => {
      queryClient.setQueryData(reviewKeys.payment(branchId, paymentId), payment);
      reloadAround();
    },
    onError: (error) => {
      if (!reloadCodes.has(errorCode(error) ?? "")) return;
      void queryClient.invalidateQueries({ queryKey: reviewKeys.payment(branchId, paymentId) });
      reloadAround();
    },
  });
}
