"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Button, cn, focusRing } from "@hayi/ui";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { errorCode } from "../../../lib/customer-api";
import { useResolve } from "../../cart/api/resolve";
import { priceErrorText } from "../../cart/cart-view";
import { type CartIntent, MAX_QUANTITY, addLine, replaceLine } from "../../cart/local-cart";
import { useLocalCart } from "../../cart/use-local-cart";
import { type ProductDetail, type Selection, initialSelection, missing, pickedItems, selectionFrom } from "../option-selection";
import { ProductOptions } from "./product-options";

interface ProductOrderProps {
  product: ProductDetail;
  branchId: string;
  branchCode: string;
  /** Outside the selling hours (D3a screen 3b): choices and the button are locked. */
  locked: boolean;
  /** "Sửa món": the cart line being changed (`?edit=`); unknown refs just add. */
  editRef?: string | undefined;
}

/** The value once it has stopped changing for a moment (so quick taps make one price request, not many). */
function useSettled<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * D3a screen 3: the choices, a quantity and "Thêm vào giỏ" with the total for this item. The total is the server's
 * `lineTotal` for the choice (resolve, API 02 §2.3), never worked out here. Adding saves the intent in the guest
 * cart (Cart §6.3: an equal item adds its quantity) and opens the cart (screen 4).
 */
export function ProductOrder({ product, branchId, branchCode, locked, editRef }: ProductOrderProps) {
  const router = useRouter();
  const { lines, update } = useLocalCart(branchId);
  const editing = editRef ? lines.find((l) => l.ref === editRef && l.productId === product.productId) : undefined;

  const [selection, setSelection] = useState<Selection>(() => (locked ? { variantId: null, items: {} } : initialSelection(product)));
  const [quantity, setQuantity] = useState(1);
  // The cart is read after hydration: take the edited line's choice once it is known.
  const [adopted, setAdopted] = useState<string | null>(null);
  if (editing && adopted !== editing.ref && !locked) {
    setAdopted(editing.ref);
    setSelection(selectionFrom(product, editing));
    setQuantity(editing.quantity);
  }

  const complete = !locked && selection.variantId !== null && missing(product, selection).length === 0;
  const picked = useMemo(() => pickedItems(product, selection), [product, selection]);
  const request = useMemo(
    () =>
      complete && selection.variantId
        ? [{ ref: "detail", productId: product.productId, variantId: selection.variantId, optionItemIds: picked.map((p) => p.optionItemId), quantity }]
        : [],
    [complete, selection.variantId, product.productId, picked, quantity],
  );
  const settled = useSettled(request);
  const priced = useResolve(branchId, settled);
  // A total for an older choice (still settling, or the previous answer kept while re-pricing) is never shown.
  const current = settled === request && !priced.isPlaceholderData && !priced.isError;
  const lineTotal = complete && current ? priced.data?.get("detail")?.lineTotal : undefined;
  const priceError = complete && priced.isError ? priceErrorText(errorCode(priced.error)) : null;

  function add() {
    const variant = product.variants.find((v) => v.variantId === selection.variantId);
    if (!complete || !variant) return;
    const image = product.images.find((i) => i.isPrimary && i.url) ?? product.images.find((i) => i.url);
    const intent: CartIntent = {
      productId: product.productId,
      productSlug: product.slug,
      variantId: variant.variantId,
      optionItemIds: picked.map((p) => p.optionItemId),
      note: editing?.note ?? null,
      quantity,
      label: { productName: product.name, variantName: variant.name, options: picked, imageUrl: image?.url ?? null },
    };
    update((all) => (editing ? replaceLine(all, editing.ref, intent) : addLine(all, intent)));
    // After "Sửa món" the edit page is not kept in history (Back from the cart goes where the customer came from).
    const cartHref = `/b/${encodeURIComponent(branchCode)}/cart`;
    if (editing) router.replace(cartHref);
    else router.push(cartHref);
  }

  const action = editing ? "Cập nhật giỏ" : "Thêm vào giỏ";
  const step = cn(
    "grid size-11 touch-manipulation place-items-center rounded-full text-heading-lg leading-none font-semibold text-ink",
    "cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:text-ink-subtle disabled:hover:bg-transparent",
    focusRing,
  );

  return (
    <>
      <ProductOptions product={product} selection={selection} onChange={setSelection} locked={locked} />
      <div className="sticky bottom-0 -mx-4 mt-2 grid gap-2 border-t border-line bg-paper px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {priceError ? (
          // The item can still be added; the cart prices it again.
          <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 text-caption text-ink-muted">{priceError}</p>
            <Button variant="link" onClick={() => void priced.refetch()}>
              Thử lại
            </Button>
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-full border border-line-strong p-0.5">
            <button type="button" className={step} aria-label="Giảm số lượng" disabled={locked || quantity <= 1} onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
              −
            </button>
            <span aria-live="polite" className="min-w-5 text-center text-body-lg font-semibold tabular-nums">
              <span className="sr-only">Số lượng </span>
              {quantity}
            </span>
            <button
              type="button"
              className={step}
              aria-label="Tăng số lượng"
              disabled={locked || quantity >= MAX_QUANTITY}
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
            >
              +
            </button>
          </div>
          <Button density="touch" className="min-w-0 flex-1 justify-between" onClick={add} disabled={!complete}>
            <span>{action}</span>{" "}
            {complete && !priceError ? (
              <span className="tabular-nums" aria-busy={priced.isFetching || undefined}>
                {lineTotal != null ? formatVnd(lineTotal) : "…"}
              </span>
            ) : null}
          </Button>
        </div>
      </div>
    </>
  );
}
