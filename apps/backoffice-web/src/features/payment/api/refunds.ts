import type { BackofficeComponents } from "@hayi/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { errorCode, unwrap, useApi } from "../../../lib/api";
import { orderKeys } from "../../order/api/orders";
import { reviewKeys } from "./payment-review";

type Schemas = BackofficeComponents["schemas"];
export type RefundRequestBody = Schemas["RequestRefundRequest"];
export type AdjustRefundBody = Schemas["AdjustRefundRequest"];
export type RejectRefundBody = Schemas["RejectRefundRequest"];
export type CompleteRefundBody = Schemas["CompleteRefundRequest"];
export type FailRefundBody = Schemas["FailRefundRequest"];

/** Every command on one refund (API 05 §3.4): the approval ones (`REFUND_APPROVE` + step-up), then BK7 processing. */
export type RefundDecision =
  | { kind: "approve"; refundId: string }
  | { kind: "adjust"; refundId: string; body: AdjustRefundBody }
  | { kind: "reject"; refundId: string; body: RejectRefundBody }
  | { kind: "start"; refundId: string }
  | { kind: "complete"; refundId: string; body: CompleteRefundBody }
  | { kind: "fail"; refundId: string; body: FailRefundBody };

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

/**
 * After these the refund on screen is stale (someone else handled it, the limit moved, or the Payment changed since
 * it was shown): load the Payment again.
 */
const decisionReloadCodes = new Set([
  "REFUND_INVALID_TRANSITION",
  "REFUND_NOT_FOUND",
  "REFUND_AMOUNT_EXCEEDS_REFUNDABLE",
  "VERSION_CONFLICT",
  "CONCURRENT_MODIFICATION",
]);

/** A command with the Payment `version` the user saw, sent as `If-Match` (BE #205, API README §8). */
export type RefundCommand = RefundDecision & { version: number };

function sendDecision(api: ReturnType<typeof useApi>, branchId: string, paymentId: string, { version, ...decision }: RefundCommand, key: string) {
  const params = { path: { branchId, paymentId, refundId: decision.refundId }, header: { "Idempotency-Key": key, "If-Match": `"v${version}"` } };
  switch (decision.kind) {
    case "approve":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/approve", { params }));
    case "adjust":
      return unwrap(api.PATCH("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}", { params, body: decision.body }));
    case "reject":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/reject", { params, body: decision.body }));
    case "start":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/start-processing", { params }));
    case "complete":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/complete", { params, body: decision.body }));
    case "fail":
      return unwrap(api.POST("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/fail", { params, body: decision.body }));
  }
}

/**
 * Every command on one refund (API 05 §3.4): approve / adjust / reject a `REQUESTED` one (`REFUND_APPROVE` + step-up;
 * the API client opens the step-up dialog on `403 STEP_UP_REQUIRED` and replays the call, API 01 §7), then start /
 * complete / fail its processing (`REFUND_PROCESS`, BK7; `complete` requires the key). Each sends `If-Match` with
 * the Payment version on screen, so a Payment changed meanwhile answers `412 VERSION_CONFLICT` and nothing happens
 * (BE #205). Keys work as in `useRequestRefund`; the version is part of the request, so a retry after a reload gets a
 * new key.
 */
export function useRefundDecision(branchId: string, paymentId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const keyFor = (decision: RefundCommand) => {
    const id = JSON.stringify(decision);
    let key = keys.current.get(id);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(id, key);
    }
    return key;
  };
  return useMutation({
    mutationFn: (decision: RefundCommand) => sendDecision(api, branchId, paymentId, decision, keyFor(decision)),
    onSuccess: ({ payment }, decision) => {
      keys.current.delete(JSON.stringify(decision));
      queryClient.setQueryData(reviewKeys.payment(branchId, paymentId), payment);
      void queryClient.invalidateQueries({ queryKey: [...reviewKeys.all(branchId), "queue"] });
    },
    onError: (error) => {
      if (!decisionReloadCodes.has(errorCode(error) ?? "")) return;
      void queryClient.invalidateQueries({ queryKey: reviewKeys.payment(branchId, paymentId) });
    },
  });
}
