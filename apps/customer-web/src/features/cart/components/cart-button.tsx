"use client";

import { formatVnd } from "@hayi/domain-utils";
import { buttonVariants, cn } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useCustomerApi } from "../../../lib/customer-api";
import { cartsQuery } from "../api/server-cart";
import { useCart } from "../use-cart";
import { usePickupAt } from "../../fulfillment/use-pickup-choice";

/**
 * D3a screen 2: "Giỏ hàng · n món" above the tab bar while the Branch's cart has items, with the server's subtotal.
 * Signed in, the count is the account's (`GET /carts`, API 03 §1); a guest's is this device's. Nothing shows for an
 * empty cart (or before the cart is known).
 */
export function CartButton({ branchId, branchCode, earliestPickupAt = null }: { branchId: string; branchCode: string; earliestPickupAt?: string | null }) {
  const api = useCustomerApi();
  const cart = useCart(branchId, usePickupAt(branchId, earliestPickupAt));
  const carts = useQuery({ ...cartsQuery(api), enabled: cart.source === "server" });
  const count = cart.source === "server" ? carts.data?.items.find((c) => c.branchId === branchId)?.itemCount : cart.itemCount;
  if (!cart.ready || !count) return null;

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 px-4 pb-3">
      <Link
        href={`/b/${encodeURIComponent(branchCode)}/cart`}
        className={cn(buttonVariants({ block: true, density: "touch" }), "mx-auto max-w-content justify-between no-underline")}
      >
        <span>{`Giỏ hàng · ${count} món`}</span>{" "}
        {cart.subtotal !== null ? <span className="tabular-nums">{formatVnd(cart.subtotal)}</span> : null}
      </Link>
    </div>
  );
}
