"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorCode, useCustomerApi } from "../../lib/customer-api";
import { attachCartCoupon, removeCartCoupon, serverCartKey } from "./api/server-cart";

/** Why the code was not held (Problem `code`); the format is the one thing the cart checks (Decision BT3). */
export function couponErrorText(error: unknown): string | null {
  if (!error) return null;
  return errorCode(error) === "VALIDATION_FAILED"
    ? "Mã chỉ gồm chữ, số, dấu - hoặc _, dài 3 đến 64 ký tự."
    : "Chưa gắn được mã. Kiểm tra kết nối rồi thử lại.";
}

/**
 * The account cart's one coupon (API 03 §1, D3o 4c): `attach(code)` holds it, `remove()` drops it. The cart and the
 * checkout preview are read again, so the preview says whether the code applies.
 */
export function useCartCoupon(branchId: string) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (code: string | null) => (code ? attachCartCoupon(api, branchId, code) : removeCartCoupon(api, branchId)),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: serverCartKey(branchId) }),
        queryClient.invalidateQueries({ queryKey: ["checkout", "preview", branchId] }),
      ]),
  });
  return {
    attach: (code: string) => mutation.mutateAsync(code),
    remove: () => mutation.mutateAsync(null),
    busy: mutation.isPending,
    /** What is being done: holding a code, or dropping it. */
    removing: mutation.isPending && mutation.variables === null,
    error: couponErrorText(mutation.error),
    reset: mutation.reset,
  };
}
