"use client";

import { formatVnd } from "@hayi/domain-utils";
import { buttonVariants, cn } from "@hayi/ui";
import Link from "next/link";
import { useMemo } from "react";
import { useResolve } from "../api/resolve";
import { cartSummary } from "../cart-view";
import { useLocalCart } from "../use-local-cart";

/**
 * D3a screen 2: "Giỏ hàng · n món" above the tab bar while the guest cart has items, with the server's subtotal
 * (resolve, API 02 §2.3). Nothing shows for an empty cart (or before the device's cart is read).
 */
export function CartButton({ branchId, branchCode }: { branchId: string; branchCode: string }) {
  const { lines } = useLocalCart(branchId);
  const request = useMemo(
    () => lines.map(({ ref, productId, variantId, optionItemIds, quantity }) => ({ ref, productId, variantId, optionItemIds, quantity })),
    [lines],
  );
  const resolve = useResolve(branchId, request);
  if (lines.length === 0) return null;
  const summary = cartSummary(lines, resolve.data);

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 px-4 pb-3">
      <Link
        href={`/b/${encodeURIComponent(branchCode)}/cart`}
        className={cn(buttonVariants({ block: true, density: "touch" }), "mx-auto max-w-content justify-between no-underline")}
      >
        <span>{`Giỏ hàng · ${summary.items} món`}</span>{" "}
        {summary.subtotal !== null ? <span className="tabular-nums">{formatVnd(summary.subtotal)}</span> : null}
      </Link>
    </div>
  );
}
