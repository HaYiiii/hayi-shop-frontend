"use client";

import type { CustomerComponents } from "@hayi/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { type CustomerClient, unwrap, useCustomerApi } from "../../lib/customer-api";
import type { CheckoutPreview, PaymentMethod, PickupChoice } from "./checkout-view";

type PreviewRequest = CustomerComponents["schemas"]["CheckoutPreviewRequest"];

export interface Recipient {
  name: string;
  phone: string;
}

/** What the customer chose on screen 5; each change asks for a new preview. */
export interface CheckoutInput {
  pickup: PickupChoice | null;
  paymentMethod: PaymentMethod;
  /** `null`: the profile name and sign-in phone (Decision AZ4). */
  recipient: Recipient | null;
}

/** `POST /branches/{branchId}/checkout/preview` (API 03 §2, Decision AZ): reprices the server cart; writes nothing. */
export function previewCheckout(api: CustomerClient, branchId: string, input: CheckoutInput & { pickup: PickupChoice }): Promise<CheckoutPreview> {
  const body: PreviewRequest = {
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: input.pickup.date, slotStart: input.pickup.slotStart },
    paymentMethod: input.paymentMethod,
    ...(input.recipient && { recipient: input.recipient }),
    // No coupon in the customer checkout yet: the server's default. Tracking an earlier APPLIED coupon (Decision BT2)
    // comes with the customer coupon ticket (FE #210).
    couponAppliedBefore: false,
  };
  return unwrap(api.POST("/branches/{branchId}/checkout/preview", { params: { path: { branchId } }, body }));
}

export const previewKey = (branchId: string, input: CheckoutInput) => ["checkout", "preview", branchId, input] as const;

/**
 * The checkout preview for the current choices: asked again whenever the pickup time, payment method or recipient
 * changes. `REQUIRES_ACKNOWLEDGMENT` needs the customer's agreement to that very preview: agreeing records its
 * `fingerprint`, and a new preview (new fingerprint) asks again. `fingerprint` is the latest preview's, kept for
 * Create Order (S5, `acknowledgedFingerprint`).
 */
export function useCheckoutPreview(branchId: string, input: CheckoutInput) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const { pickup } = input;
  const query = useQuery({
    queryKey: previewKey(branchId, input),
    queryFn: () => previewCheckout(api, branchId, { ...input, pickup: pickup as PickupChoice }),
    enabled: pickup !== null,
  });
  const [acknowledged, setAcknowledged] = useState<string | null>(null);
  const preview = query.data;
  const fingerprint = preview?.fingerprint ?? null;
  const agreed = fingerprint !== null && acknowledged === fingerprint;
  const canOrder = preview?.pricingResult === "VALID" || (preview?.pricingResult === "REQUIRES_ACKNOWLEDGMENT" && agreed);

  return {
    preview,
    loading: query.isFetching,
    error: query.error,
    retry: () => void query.refetch(),
    fingerprint,
    agreed,
    agree: (yes: boolean) => setAcknowledged(yes ? fingerprint : null),
    /** Ordering is allowed by the preview: `VALID`, or `REQUIRES_ACKNOWLEDGMENT` agreed to. */
    canOrder,
    /** Show a preview the server sent with a Create Order refusal (`pricing`, API 03 §3) as the current one. */
    replace: (pricing: CheckoutPreview) => queryClient.setQueryData(previewKey(branchId, input), pricing),
  };
}
