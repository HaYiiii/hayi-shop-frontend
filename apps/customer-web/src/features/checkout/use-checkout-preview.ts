"use client";

import type { CustomerComponents } from "@hayi/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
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
  /** The coupon the cart holds (Decision BT1: the preview tries the cart's); a new one asks again. */
  couponCode: string | null;
}

/**
 * `POST /branches/{branchId}/checkout/preview` (API 03 §2, Decision AZ): reprices the server cart; writes nothing.
 * `couponAppliedBefore`: the last preview applied this coupon, so losing it now asks for agreement (Decision BT2).
 */
export function previewCheckout(
  api: CustomerClient,
  branchId: string,
  input: CheckoutInput & { pickup: PickupChoice },
  couponAppliedBefore = false,
): Promise<CheckoutPreview> {
  const body: PreviewRequest = {
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: input.pickup.date, slotStart: input.pickup.slotStart },
    paymentMethod: input.paymentMethod,
    ...(input.recipient && { recipient: input.recipient }),
    couponAppliedBefore,
  };
  return unwrap(api.POST("/branches/{branchId}/checkout/preview", { params: { path: { branchId } }, body }));
}

export const previewKey = (branchId: string, input: CheckoutInput) => ["checkout", "preview", branchId, input] as const;

/**
 * The checkout preview for the current choices: asked again whenever the pickup time, payment method, recipient or
 * coupon changes. `REQUIRES_ACKNOWLEDGMENT` needs the customer's agreement to that very preview: agreeing records its
 * `fingerprint`, and a new preview (new fingerprint) asks again. `fingerprint` is the latest preview's, kept for
 * Create Order (`acknowledgedFingerprint`). `before` is the preview shown until this one came, for saying what rose
 * (Decisions BT2, BU8).
 */
export function useCheckoutPreview(branchId: string, input: CheckoutInput) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const { pickup } = input;
  // The coupon the last answer applied (upper case, as the server keeps it). Not in the query key: it only raises
  // a lost coupon to ACK_REQUIRED on the next preview, never changes the amounts (BT2).
  const appliedCode = useRef<string | null>(null);
  // The total of the last answer in which a coupon applied: what a lost coupon's new total is compared with (5e).
  const [lastApplied, setLastApplied] = useState<{ code: string; total: number } | null>(null);
  const answered = (answer: CheckoutPreview) => {
    const applied = answer.coupon?.status === "APPLIED" ? answer.coupon.code : null;
    appliedCode.current = applied;
    if (applied) setLastApplied({ code: applied, total: answer.totals.grandTotal });
  };
  const query = useQuery({
    queryKey: previewKey(branchId, input),
    queryFn: async () => {
      const before = appliedCode.current !== null && appliedCode.current === input.couponCode?.toUpperCase();
      const answer = await previewCheckout(api, branchId, { ...input, pickup: pickup as PickupChoice }, before);
      answered(answer);
      return answer;
    },
    enabled: pickup !== null,
  });
  const [acknowledged, setAcknowledged] = useState<string | null>(null);
  const preview = query.data;
  const fingerprint = preview?.fingerprint ?? null;
  const agreed = fingerprint !== null && acknowledged === fingerprint;
  const canOrder = preview?.pricingResult === "VALID" || (preview?.pricingResult === "REQUIRES_ACKNOWLEDGMENT" && agreed);

  // The preview on screen and the one before it, moved along when a new one arrives.
  const [shown, setShown] = useState<{ current: CheckoutPreview | undefined; before: CheckoutPreview | undefined }>({
    current: preview,
    before: undefined,
  });
  if (preview !== shown.current && preview !== undefined) setShown({ current: preview, before: shown.current });

  return {
    preview,
    /** The preview shown before this one, if any. */
    before: shown.current === preview ? shown.before : shown.current,
    /** The total when the cart's coupon last applied; `null` if it has not applied yet. */
    appliedTotal: lastApplied && lastApplied.code === input.couponCode?.toUpperCase() ? lastApplied.total : null,
    loading: query.isFetching,
    error: query.error,
    retry: () => void query.refetch(),
    fingerprint,
    agreed,
    agree: (yes: boolean) => setAcknowledged(yes ? fingerprint : null),
    /** Ordering is allowed by the preview: `VALID`, or `REQUIRES_ACKNOWLEDGMENT` agreed to. */
    canOrder,
    /** Show a preview the server sent with a Create Order refusal (`pricing`, API 03 §3) as the current one. */
    replace: (pricing: CheckoutPreview) => {
      answered(pricing);
      queryClient.setQueryData(previewKey(branchId, input), pricing);
    },
  };
}
