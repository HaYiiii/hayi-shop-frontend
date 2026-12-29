import type { BackofficeComponents } from "@hayi/api-client";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];
export type PaymentReviewLabel = Schemas["PaymentReviewLabel"];
export type PaymentReviewItem = Schemas["PaymentReviewItem"];
export type PaymentReviewOpenRefund = Schemas["PaymentReviewOpenRefund"];
export type PaymentReviewPage = Schemas["PaymentReviewPage"];
export type BranchPayment = Schemas["BranchPayment"];
export type BranchPaymentTransaction = Schemas["BranchPaymentTransaction"];
export type BranchRefund = Schemas["BranchRefund"];
export type DownloadLink = Schemas["DownloadLink"];

export const REVIEW_PAGE_SIZE = 50;

/** The queue's state, kept in the URL; defaults left out. */
export interface ReviewFilters {
  label?: PaymentReviewLabel;
  page?: number;
}

/** Under the Branch, so the Branch stream reloads them with its Orders (`useBranchEvents`). */
export const reviewKeys = {
  all: (branchId: string) => ["branches", branchId, "payments"] as const,
  queue: (branchId: string, filters: ReviewFilters) => [...reviewKeys.all(branchId), "queue", filters] as const,
  payment: (branchId: string, paymentId: string) => [...reviewKeys.all(branchId), "detail", paymentId] as const,
  evidence: (branchId: string, paymentId: string, transactionId: string) =>
    [...reviewKeys.all(branchId), "evidence", paymentId, transactionId] as const,
  refundEvidence: (branchId: string, paymentId: string, refundId: string) =>
    [...reviewKeys.all(branchId), "refund-evidence", paymentId, refundId] as const,
};

/** `GET /payment-review-queue` (API 05 §3.1): by `paymentDueAt`, the server's order. */
export function reviewQueueQuery(api: BackofficeClient, branchId: string, filters: ReviewFilters, refetchInterval: number) {
  return queryOptions({
    queryKey: reviewKeys.queue(branchId, filters),
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/payment-review-queue", {
          params: {
            path: { branchId },
            query: { size: REVIEW_PAGE_SIZE, ...(filters.label && { label: filters.label }), ...(filters.page && { page: filters.page }) },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    refetchInterval,
  });
}

/** `GET /payments/{paymentId}` (API 05 §3.2, Decision BH7). */
export function branchPaymentQuery(api: BackofficeClient, branchId: string, paymentId: string, refetchInterval: number | false) {
  return queryOptions({
    queryKey: reviewKeys.payment(branchId, paymentId),
    queryFn: () => unwrap(api.GET("/branches/{branchId}/payments/{paymentId}", { params: { path: { branchId, paymentId } } })),
    refetchInterval,
  });
}

/** Ask for a new link this long before the old one runs out (links live 5 minutes, Decision BH8). */
const LINK_MARGIN_MS = 30_000;

/** After a renewal failed, wait this long before asking again (not every second while the old link has run out). */
const LINK_RETRY_MS = 30_000;

/** When to renew a shown link: before it runs out, or a while after a failed renewal. */
export function linkRenewal(state: { data?: DownloadLink; status: string }): number | false {
  if (!state.data) return false;
  if (state.status === "error") return LINK_RETRY_MS;
  return Math.max(linkLife(state.data), 1_000);
}

/** A signed link to the transfer evidence, fetched when shown and again before it expires. */
export function evidenceLinkQuery(api: BackofficeClient, branchId: string, paymentId: string, transactionId: string) {
  return queryOptions({
    queryKey: reviewKeys.evidence(branchId, paymentId, transactionId),
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/payments/{paymentId}/transactions/{transactionId}/evidence", {
          params: { path: { branchId, paymentId, transactionId } },
        }),
      ),
    staleTime: (query) => linkLife(query.state.data),
    refetchInterval: (query) => linkRenewal(query.state),
    // A new list event must not swap the picture under the Staff while they look at it.
    refetchOnWindowFocus: false,
  });
}

/**
 * A signed link to a completed refund's evidence (BE #203, `PAYMENT_VIEW`): 5 minutes, `no-store`. Asked for only
 * when the Staff opens it (`enabled`), then again before it expires while shown.
 */
export function refundEvidenceLinkQuery(api: BackofficeClient, branchId: string, paymentId: string, refundId: string, enabled: boolean) {
  return queryOptions({
    queryKey: reviewKeys.refundEvidence(branchId, paymentId, refundId),
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/payments/{paymentId}/refunds/{refundId}/evidence", {
          params: { path: { branchId, paymentId, refundId } },
        }),
      ),
    enabled,
    retry: false,
    staleTime: (query) => linkLife(query.state.data),
    refetchInterval: (query) => linkRenewal(query.state),
    refetchOnWindowFocus: false,
  });
}

function linkLife(link: DownloadLink | undefined): number {
  return link ? Math.max(Date.parse(link.expiresAt) - Date.now() - LINK_MARGIN_MS, 0) : 0;
}
