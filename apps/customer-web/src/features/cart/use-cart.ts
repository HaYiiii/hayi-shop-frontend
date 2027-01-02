"use client";

import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useCustomerApi } from "../../lib/customer-api";
import { meQuery } from "../identity/api/session";
import { useResolve } from "./api/resolve";
import {
  type ServerCart,
  type ServerCartItem,
  addCartItem,
  cartsKey,
  mergeGuestCart,
  removeCartItem,
  serverCartKey,
  serverCartQuery,
  updateCartItem,
} from "./api/server-cart";
import { canEditWith, cartSummary, issueText, issuesText } from "./cart-view";
import { type CartIntent, type CartLine, addLine, removeLine, replaceLine, setQuantity } from "./local-cart";
import { type MergeNote, mergeNotes, toMergeLines } from "./merge-report";
import { useHydrated, useLocalCart } from "./use-local-cart";

/** Where the cart lives: not known yet, this device (guest, Cart §6.2) or the account (signed in, API 03 §1). */
export type CartSource = "pending" | "guest" | "server";

/** One cart line as the screens show it, whichever the source. */
export interface CartItemView {
  /** Local `ref` (guest) or `cartItemId` (server). */
  id: string;
  productId: string;
  /** For "Sửa món": the slug (guest) or the product id (server cart items carry no slug; API 02 §2.2 takes both). */
  productKey: string;
  productName: string;
  variantId: string;
  variantName: string | null;
  optionItemIds: string[];
  options: { optionItemId: string; name: string | null }[];
  note: string | null;
  quantity: number;
  imageUrl: string | null;
  /** The server's line total; `null` = not known for this item, `undefined` = not priced yet. */
  lineTotal: number | null | undefined;
  /** Why it cannot be ordered (BLOCKING issue), or `null`. */
  problem: string | null;
  /** "Sửa món" can help (the product is still on the menu). */
  editable: boolean;
}

export interface CartView {
  source: CartSource;
  /** The lines are known (device cart read, or server cart loaded). */
  ready: boolean;
  items: CartItemView[];
  /** Σ quantity. */
  itemCount: number;
  /** Items counted in `subtotal`. */
  pricedItems: number;
  /** The server's provisional subtotal (Σ known line totals); `null` until it is known. */
  subtotal: number | null;
  /** Lines with a BLOCKING issue. */
  blocked: number;
  /** The coupon the account's cart holds (Decision BT3); a device cart holds none. */
  couponCode: string | null;
  /** Loading or pricing the cart failed (Problem `code` on it). */
  loadError: unknown;
  loading: boolean;
  retry: () => void;
  setQuantity: (id: string, quantity: number) => void;
  remove: (id: string) => void;
  /** A change to the server cart failed. */
  changeError: unknown;
  changing: boolean;
  /** Lines of this device's cart that did not simply join the account's cart. */
  mergeNotes: MergeNote[];
  dismissMergeNotes: () => void;
  /** Sending this device's cart to the account failed (it is kept on the device). */
  mergeFailed: boolean;
  retryMerge: () => void;
}

const mergeNotesKey = (branchId: string) => ["cart", "merge-notes", branchId] as const;
/** Branches whose guest cart is being merged right now (one request even with several islands on the page). */
const merging = new Set<string>();

/** Signed in, signed out, or not known yet (`GET /auth/me`). */
export function useCartSource(): CartSource {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  if (me.isPending) return "pending";
  return me.data ? "server" : "guest";
}

const guestItem = (line: CartLine, resolved: ReturnType<typeof useResolve>["data"]): CartItemView => {
  const answer = resolved?.get(line.ref);
  return {
    id: line.ref,
    productId: line.productId,
    productKey: line.productSlug,
    productName: line.label.productName,
    variantId: line.variantId,
    variantName: line.label.variantName,
    optionItemIds: line.optionItemIds,
    options: line.label.options,
    note: line.note,
    quantity: line.quantity,
    imageUrl: line.label.imageUrl,
    lineTotal: answer ? answer.lineTotal : undefined,
    problem: answer ? issueText(line, answer) : null,
    editable: canEditWith(answer?.issues),
  };
};

const serverItem = (item: ServerCartItem): CartItemView => {
  const options = item.options.map((o) => ({ optionItemId: o.optionItemId, name: o.optionItemName }));
  return {
    id: item.cartItemId,
    productId: item.productId,
    productKey: item.productId,
    productName: item.productName ?? "Món không còn trong menu",
    variantId: item.variantId,
    variantName: item.variantName,
    optionItemIds: item.options.map((o) => o.optionItemId),
    options,
    note: item.note,
    quantity: item.quantity,
    imageUrl: null,
    lineTotal: item.lineTotal,
    problem: issuesText({ variantName: item.variantName, options }, item.issues),
    editable: canEditWith(item.issues),
  };
};

/**
 * The cart of a Branch, from the right place: this device for a guest, the account once signed in. Right after
 * sign-in, this device's cart for the Branch is merged into the account's once (Cart §6.8) and then cleared; the
 * device's carts for other Branches stay.
 */
export function useCart(branchId: string, at?: string): CartView {
  // `at`: the pickup time the cart is priced at (FE #85, Decision AV / AK4); none = now.
  const atKey = at ?? "now";
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const source = useCartSource();
  const hydrated = useHydrated();
  const local = useLocalCart(branchId);

  // Guest: price the device's lines with resolve. Signed in: the server cart prices itself.
  const request = useMemo(
    () =>
      source === "guest"
        ? local.lines.map(({ ref, productId, variantId, optionItemIds, quantity }) => ({ ref, productId, variantId, optionItemIds, quantity }))
        : [],
    [source, local.lines],
  );
  const resolve = useResolve(branchId, request, at);

  // The latest merge of this Branch's device cart, whichever island on the page started it.
  const mergeKey = ["cart", "merge", branchId] as const;
  const mergeStatus = useMutationState({ filters: { mutationKey: mergeKey }, select: (m) => m.state.status }).at(-1);
  const mergeFailed = mergeStatus === "error";
  // The account's cart is read only once this device's cart has joined it (or the merge failed): a read that started
  // before the merge could answer after it and show the cart without the merged items.
  const waitingForMerge = mergeStatus === "pending" || (local.lines.length > 0 && !mergeFailed);
  const server = useQuery({ ...serverCartQuery(api, branchId, at), enabled: source === "server" && !waitingForMerge });

  const merge = useMutation({
    mutationKey: mergeKey,
    mutationFn: (lines: CartLine[]) => mergeGuestCart(api, branchId, toMergeLines(lines), at),
    onSuccess: async (answer, lines) => {
      await queryClient.cancelQueries({ queryKey: serverCartKey(branchId) });
      queryClient.setQueryData(serverCartKey(branchId, atKey), answer.cart);
      void queryClient.invalidateQueries({ queryKey: cartsKey });
      const notes = mergeNotes(lines, answer.mergeResults);
      if (notes.length > 0) queryClient.setQueryData(mergeNotesKey(branchId), notes);
      // Only the lines that were sent: anything added on this device meanwhile is merged next time.
      const sent = new Set(lines.map((l) => l.ref));
      local.update((all) => all.filter((l) => !sent.has(l.ref)));
    },
    onSettled: () => merging.delete(branchId),
  });
  const { mutate: startMerge } = merge;
  useEffect(() => {
    if (source !== "server" || local.lines.length === 0 || merging.has(branchId)) return;
    merging.add(branchId);
    startMerge(local.lines);
  }, [source, local.lines, branchId, startMerge]);

  const notes = useQuery({ queryKey: mergeNotesKey(branchId), queryFn: () => [] as MergeNote[], enabled: false });

  const setCart = (cart: ServerCart) => {
    queryClient.setQueryData(serverCartKey(branchId, atKey), cart);
    void queryClient.invalidateQueries({ queryKey: cartsKey });
  };
  const change = useMutation({
    mutationFn: (action: { id: string; quantity?: number; remove?: boolean }) =>
      action.remove
        ? removeCartItem(api, branchId, action.id).then(() => null)
        : updateCartItem(api, branchId, action.id, { quantity: action.quantity, ...(at && { at }) }).then((r) => r.cart),
    // A removal answers with the cart priced now: read it again at the pickup time instead.
    onSuccess: (cart) => (cart ? setCart(cart) : void queryClient.invalidateQueries({ queryKey: serverCartKey(branchId) })),
    // Whatever was refused, show the cart as the server has it now.
    onError: () => void queryClient.invalidateQueries({ queryKey: serverCartKey(branchId) }),
  });

  const base = {
    mergeFailed,
    retryMerge: () => {
      if (merging.has(branchId) || local.lines.length === 0) return;
      merge.reset();
      merging.add(branchId);
      startMerge(local.lines);
    },
    mergeNotes: notes.data ?? [],
    dismissMergeNotes: () => queryClient.setQueryData(mergeNotesKey(branchId), []),
    changeError: change.error,
    changing: change.isPending,
  };

  if (source === "server") {
    const cart = server.data;
    const items = cart?.items.map(serverItem) ?? [];
    return {
      ...base,
      source,
      ready: cart !== undefined && !waitingForMerge,
      items,
      itemCount: items.reduce((n, i) => n + i.quantity, 0),
      pricedItems: items.filter((i) => i.lineTotal != null).reduce((n, i) => n + i.quantity, 0),
      subtotal: cart?.provisionalSubtotal ?? null,
      blocked: items.filter((i) => i.problem !== null).length,
      couponCode: cart?.couponCode ?? null,
      loadError: server.error,
      loading: server.isFetching || mergeStatus === "pending",
      retry: () => void server.refetch(),
      setQuantity: (id, quantity) => change.mutate({ id, quantity }),
      remove: (id) => change.mutate({ id, remove: true }),
    };
  }

  const summary = cartSummary(local.lines, resolve.data);
  return {
    ...base,
    source,
    ready: source === "guest" && hydrated,
    items: local.lines.map((l) => guestItem(l, resolve.data)),
    itemCount: summary.items,
    pricedItems: summary.pricedItems,
    subtotal: summary.subtotal,
    blocked: summary.blocked,
    couponCode: null,
    loadError: resolve.error,
    loading: resolve.isFetching,
    retry: () => void resolve.refetch(),
    setQuantity: (id, quantity) => local.update((all) => setQuantity(all, id, quantity)),
    remove: (id) => local.update((all) => removeLine(all, id)),
  };
}

/**
 * "Thêm vào giỏ" / "Cập nhật giỏ" on the product page: into the device's cart for a guest, the account's cart once
 * signed in (`POST …/cart/items`, or `PATCH` for "Sửa món"). Server refusals come back as `ApiError` (`code`, and
 * `issues[]` on `422 CART_ITEM_INVALID`).
 */
export function useAddToCart(branchId: string, at?: string) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const source = useCartSource();
  const local = useLocalCart(branchId);
  const mutation = useMutation({
    mutationFn: async ({ intent, editId }: { intent: CartIntent; editId?: string | undefined }): Promise<void> => {
      if (source !== "server") {
        local.update((all) => (editId ? replaceLine(all, editId, intent) : addLine(all, intent)));
        return;
      }
      const { productId, variantId, optionItemIds, quantity, note } = intent;
      const cart = editId
        ? (await updateCartItem(api, branchId, editId, { variantId, optionItemIds, quantity, ...(at && { at }) })).cart
        : await addCartItem(api, branchId, { productId, variantId, optionItemIds, quantity, note, ...(at && { at }) });
      queryClient.setQueryData(serverCartKey(branchId, at ?? "now"), cart);
      void queryClient.invalidateQueries({ queryKey: cartsKey });
    },
  });
  return { source, add: mutation.mutateAsync, adding: mutation.isPending, error: mutation.error, reset: mutation.reset };
}
