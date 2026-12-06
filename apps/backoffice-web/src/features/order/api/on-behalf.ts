import { ApiError, type BackofficeComponents, type PublicComponents, createPublicClient, toProblem } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];
export type CustomerLookup = Schemas["CustomerLookup"];
export type OnBehalfPreviewRequest = Schemas["OrderOnBehalfPreviewRequest"];
export type OnBehalfLine = Schemas["OrderOnBehalfLine"];
export type PricingResult = Schemas["CheckoutPricingResult"];
export type CheckoutIssue = Schemas["CheckoutIssue"];
export type OrderPlaced = Schemas["OrderPlaced"];
export type MenuCategory = PublicComponents["schemas"]["MenuCategory"];
export type MenuProduct = PublicComponents["schemas"]["MenuProduct"];
export type ProductDetail = PublicComponents["schemas"]["PublicProductDetail"];
export type PickupSlots = PublicComponents["schemas"]["PickupSlots"];
export type SlotStatus = PublicComponents["schemas"]["SlotStatus"];

/** The Branch menu, product details and pickup slots are public data (API 08 §3, API 09 §3): no sign-in needed. */
const publicApi = () => createPublicClient({ baseUrl: import.meta.env.VITE_API_ORIGIN ?? globalThis.location.origin });

/** `GET /customers?phone=` (API 04 §3.5 (e)): exact match on the normalized phone; `[]` when nobody has it. */
export function findCustomers(api: BackofficeClient, phone: string) {
  return unwrap(api.GET("/customers", { params: { query: { phone } } })).then((r) => r.items);
}

export function menuQuery(branchId: string) {
  return queryOptions({
    queryKey: ["public", "menu", branchId] as const,
    queryFn: () => unwrap(publicApi().GET("/branches/{branchId}/menu", { params: { path: { branchId } } })),
    staleTime: 30_000,
  });
}

export function productQuery(branchId: string, productId: string) {
  return queryOptions({
    queryKey: ["public", "product", branchId, productId] as const,
    queryFn: () =>
      unwrap(publicApi().GET("/branches/{branchId}/products/{productIdOrSlug}", { params: { path: { branchId, productIdOrSlug: productId } } })),
  });
}

export function slotsQuery(branchId: string) {
  return queryOptions({
    queryKey: ["public", "slots", branchId] as const,
    queryFn: () =>
      unwrap(publicApi().GET("/branches/{branchId}/fulfillment/slots", { params: { path: { branchId }, query: { fulfillmentType: "PICKUP" } } })),
    refetchInterval: 60_000,
  });
}

/** `POST /orders/preview` (API 04 §3.5 (g)): the same pricing result as the Customer's checkout, lines in request order. */
export function previewQuery(api: BackofficeClient, branchId: string, body: OnBehalfPreviewRequest) {
  return queryOptions({
    queryKey: ["branches", branchId, "orders", "on-behalf-preview", body] as const,
    queryFn: () => unwrap(api.POST("/branches/{branchId}/orders/preview", { params: { path: { branchId } }, body })),
  });
}

/**
 * `POST /orders` on the Customer's behalf (API 04 §3.5). `Idempotency-Key` is required: the caller keeps one key per
 * request body, so a retry or a double click never makes a second order. Refusals throw `ApiError`; on
 * `422 PRICING_ACK_REQUIRED` / `CHECKOUT_BLOCKED` the new `pricing` / `issues` come along.
 */
export async function createOnBehalf(api: BackofficeClient, branchId: string, body: OnBehalfPreviewRequest, fingerprint: string, key: string) {
  const { data, error, response } = await api.POST("/branches/{branchId}/orders", {
    params: { path: { branchId }, header: { "Idempotency-Key": key } },
    body: { ...body, acknowledgedFingerprint: fingerprint },
  });
  if (!response.ok || !data) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw new ApiError({ ...toProblem(response.status, error), ...(retryAfter > 0 && { retryAfterSeconds: retryAfter }) });
  }
  return data;
}

/** The `pricing` / `issues` a refused create carries (CheckoutProblem). */
export function problemDetails(error: unknown): { pricing?: PricingResult; issues?: CheckoutIssue[] } {
  if (!(error instanceof ApiError)) return {};
  const extra = error.problem as { pricing?: PricingResult; issues?: CheckoutIssue[] };
  return { ...(extra.pricing && { pricing: extra.pricing }), ...(extra.issues && { issues: extra.issues }) };
}
