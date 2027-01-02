"use client";

import type { CustomerComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type CustomerClient, unwrap } from "../../../lib/customer-api";

type Schemas = CustomerComponents["schemas"];
export type ServerCart = Schemas["Cart"];
export type ServerCartItem = Schemas["CartItem"];
export type MergeLineResult = Schemas["CartMergeLineResult"];
export type AddCartItem = Schemas["AddCartItemRequest"];
export type CartItemPatch = Schemas["CartItemPatch"];
export type CartMergeLine = Schemas["CartMergeLine"];

/**
 * The signed-in Customer's cart at a Branch (API 03 §1; one ACTIVE cart per Customer–Branch), as priced at the
 * pickup time `at`. Without `at`: every pricing of it (prefix, for invalidating).
 */
export const serverCartKey = (branchId: string, at?: string) =>
  (at === undefined ? ["cart", "server", branchId] : ["cart", "server", branchId, at]) as readonly unknown[];
/** All the Customer's carts, for the item count (`GET /carts`). */
export const cartsKey = ["cart", "list"] as const;

/**
 * `GET /branches/{branchId}/cart?at=`: an empty cart when there is none yet; items resolved at the pickup time
 * (Decision AV, default now); writes nothing.
 */
export function serverCartQuery(api: CustomerClient, branchId: string, at: string | undefined) {
  return queryOptions({
    queryKey: serverCartKey(branchId, at ?? "now"),
    queryFn: () => unwrap(api.GET("/branches/{branchId}/cart", { params: { path: { branchId }, ...(at && { query: { at } }) } })),
  });
}

/** `GET /carts`: `{ cartId, branchId, itemCount }` per Branch, newest first (Decision AV). */
export function cartsQuery(api: CustomerClient) {
  return queryOptions({ queryKey: cartsKey, queryFn: () => unwrap(api.GET("/carts")) });
}

/** Adds an item; an equivalent item adds its quantity (API 03 §1). `422 CART_ITEM_INVALID` carries `issues[]`. */
export function addCartItem(api: CustomerClient, branchId: string, body: AddCartItem) {
  return unwrap(api.POST("/branches/{branchId}/cart/items", { params: { path: { branchId } }, body }));
}

/** Changes an item; when it now equals another item they merge (Decision AW). */
export function updateCartItem(api: CustomerClient, branchId: string, cartItemId: string, body: CartItemPatch) {
  return unwrap(api.PATCH("/branches/{branchId}/cart/items/{cartItemId}", { params: { path: { branchId, cartItemId } }, body }));
}

export function removeCartItem(api: CustomerClient, branchId: string, cartItemId: string) {
  return unwrap(api.DELETE("/branches/{branchId}/cart/items/{cartItemId}", { params: { path: { branchId, cartItemId } } }));
}

/**
 * Merges this device's guest cart for the Branch after sign-in (Cart §6.8, Decision AX). Sending the same lines again
 * changes nothing (`quantity = max(server, local)`).
 */
export function mergeGuestCart(api: CustomerClient, branchId: string, lines: CartMergeLine[], at?: string) {
  return unwrap(api.POST("/branches/{branchId}/cart/merge", { params: { path: { branchId } }, body: { lines, ...(at && { at }) } }));
}

/**
 * `PUT …/cart/coupon`: holds the code as the Cart's one coupon, upper case (Decision BT3). Only the format is checked
 * (`400 VALIDATION_FAILED`); whether it applies shows in the checkout preview.
 */
export function attachCartCoupon(api: CustomerClient, branchId: string, couponCode: string) {
  return unwrap(api.PUT("/branches/{branchId}/cart/coupon", { params: { path: { branchId } }, body: { couponCode } }));
}

/** `DELETE …/cart/coupon`: the Cart without its coupon. */
export function removeCartCoupon(api: CustomerClient, branchId: string) {
  return unwrap(api.DELETE("/branches/{branchId}/cart/coupon", { params: { path: { branchId } } }));
}
