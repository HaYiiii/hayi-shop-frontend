"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, EmptyState, Skeleton, SkeletonGroup, buttonVariants, cn, focusRing } from "@hayi/ui";
import Link from "next/link";
import { errorCode } from "../../../lib/customer-api";
import { priceErrorText } from "../cart-view";
import { MAX_QUANTITY } from "../local-cart";
import { usePickupAt } from "../../fulfillment/use-pickup-choice";
import { type CartItemView, type CartView, useCart } from "../use-cart";
import { useCartCoupon } from "../use-cart-coupon";
import { CouponChip, CouponEntry } from "./coupon";

interface CartScreenProps {
  branchId: string;
  branchCode: string;
  branchName: string;
  /** The Branch's earliest pickup: the cart is priced then when no time is chosen (FE #85). */
  earliestPickupAt?: string | null;
}

/** Why a change to the account's cart was refused (Problem `code`, API 03 §1). */
function changeErrorText(code: string | undefined): string {
  switch (code) {
    case "CART_ITEM_QUANTITY_LIMIT":
      return "Mỗi món tối đa 99 phần.";
    case "CART_ITEM_NOT_FOUND":
      return "Món này không còn trong giỏ. Giỏ hàng đã được tải lại.";
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.";
    default:
      return "Chưa lưu được thay đổi. Kiểm tra kết nối rồi thử lại.";
  }
}

/**
 * D3a screen 4: the Branch's cart. A guest's cart lives on this device and is priced by resolve (API 02 §2.3); once
 * signed in it is the account's cart (API 03 §1), with this device's cart merged into it once (Cart §6.8). Every
 * price, the subtotal and each issue come from the server.
 */
export function CartScreen({ branchId, branchCode, branchName, earliestPickupAt = null }: CartScreenProps) {
  const cart = useCart(branchId, usePickupAt(branchId, earliestPickupAt));
  const base = `/b/${encodeURIComponent(branchCode)}`;
  const menuHref = `${base}/menu`;
  const cartHref = `${base}/cart`;

  return (
    <div className="mx-auto grid min-h-dvh w-full max-w-content grid-rows-[auto_1fr_auto] bg-cream">
      <header className="flex items-center gap-2 border-b border-line bg-paper py-2 pr-2 pl-1">
        <Link href={menuHref} aria-label="Quay lại menu" className={cn("grid size-11 place-items-center rounded-full text-ink", focusRing)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <div className="grid min-w-0">
          <h1 className="text-title">Giỏ hàng</h1>
          <span className="text-caption text-ink-muted break-words">{branchName}</span>
        </div>
      </header>

      <main className="grid content-start gap-3 px-4 py-3">
        {cart.mergeFailed ? (
          <div role="alert" className="grid justify-items-start gap-2 rounded-lg bg-warning-soft p-3">
            <p className="text-body">Chưa chuyển được giỏ trên máy này vào tài khoản. Các món vẫn được giữ trên máy.</p>
            <Button variant="outline" density="compact" onClick={cart.retryMerge}>
              Thử lại
            </Button>
          </div>
        ) : null}
        {cart.mergeNotes.length > 0 ? <MergeNotice cart={cart} /> : null}
        {!cart.ready && !(cart.source === "server" && cart.loadError) ? (
          <SkeletonGroup label="Đang tải giỏ hàng…" className="grid gap-3">
            <Skeleton className="h-40 rounded-lg" />
            <Skeleton className="h-24 rounded-lg" />
          </SkeletonGroup>
        ) : cart.ready && cart.items.length === 0 ? (
          <EmptyState.Root>
            <EmptyState.Title>Giỏ hàng đang trống</EmptyState.Title>
            <EmptyState.Body>Chọn món trong menu để thêm vào giỏ.</EmptyState.Body>
            <Link href={menuHref} className={cn(buttonVariants({ variant: "outline" }), "no-underline")}>
              Xem menu
            </Link>
          </EmptyState.Root>
        ) : (
          <>
            {cart.items.length > 0 ? (
              <Card className="gap-0 py-1" aria-label="Các món" role="region">
                <ul className="grid divide-y divide-line">
                  {cart.items.map((item) => (
                    <li key={item.id}>
                      <CartItem
                        item={item}
                        editHref={`${base}/p/${encodeURIComponent(item.productKey)}?edit=${encodeURIComponent(item.id)}`}
                        busy={cart.changing}
                        onQuantity={(q) => cart.setQuantity(item.id, q)}
                        onRemove={() => cart.remove(item.id)}
                      />
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            {cart.changeError ? (
              <p role="alert" className="text-body text-danger">
                {changeErrorText(errorCode(cart.changeError))}
              </p>
            ) : null}

            {cart.source === "server" ? <CartCoupon branchId={branchId} code={cart.couponCode} /> : null}

            <Card aria-label="Tạm tính" role="region" className="gap-2">
              {cart.loadError ? (
                <div role="alert" className="grid justify-items-start gap-2">
                  <p className="text-body">{priceErrorText(errorCode(cart.loadError))}</p>
                  <Button variant="outline" density="compact" onClick={cart.retry}>
                    Thử lại
                  </Button>
                </div>
              ) : (
                <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-body">
                  <dt className="text-ink-muted">{`Tạm tính (${cart.pricedItems} món)`}</dt>
                  <dd className="text-right font-semibold tabular-nums" aria-busy={cart.loading || undefined}>
                    {cart.subtotal === null ? "…" : formatVnd(cart.subtotal)}
                  </dd>
                </dl>
              )}
              <p className="text-caption text-ink-muted">
                Giảm giá và tổng tiền hiện ở bước đặt đơn. Giá được kiểm tra lại khi đặt; nếu có thay đổi, bạn sẽ thấy trước khi xác nhận.
              </p>
            </Card>
          </>
        )}
      </main>

      {cart.ready && cart.items.length > 0 ? <ContinueBar cart={cart} cartHref={cartHref} /> : null}
    </div>
  );
}

/**
 * D3o 4c: the account cart's one coupon. The cart only holds the code (Decision BT3): a wrong format shows here,
 * whether it applies shows at checkout.
 */
function CartCoupon({ branchId, code }: { branchId: string; code: string | null }) {
  const coupon = useCartCoupon(branchId);
  return (
    <Card role="region" aria-labelledby="h-coupon" className="gap-2.5">
      <h2 id="h-coupon" className="text-body-lg font-semibold">
        Mã giảm giá
      </h2>
      {code ? (
        <>
          <CouponChip code={code} state="đã gắn vào giỏ" onRemove={() => void coupon.remove().catch(() => undefined)} removing={coupon.removing} />
          <p className="text-caption text-ink-muted">Mã được kiểm tra ở bước đặt đơn. Nếu chưa áp được, bạn vẫn đặt đơn bình thường.</p>
          {coupon.error ? (
            <p role="alert" className="text-caption font-medium text-danger">
              {coupon.error}
            </p>
          ) : null}
        </>
      ) : (
        <CouponEntry onApply={coupon.attach} busy={coupon.busy} error={coupon.error} />
      )}
      <p className="text-caption text-ink-muted">Mỗi đơn dùng một mã. Khuyến mãi tự động (nếu có) được áp thêm, không cần nhập.</p>
    </Card>
  );
}

/** "Tiếp tục đặt đơn": held back by issues or a missing price; a guest signs in first (screen 8). */
function ContinueBar({ cart, cartHref }: { cart: CartView; cartHref: string }) {
  const priced = cart.subtotal !== null && !cart.loadError;
  const reason =
    cart.blocked > 0
      ? // "Sửa" only when changing a blocked item can help (FE #167: a product sold out as a whole can only go).
        `${cart.items.some((i) => i.problem !== null && i.editable) ? "Sửa hoặc xoá" : "Xoá"} ${cart.blocked} món chưa đặt được để tiếp tục.`
      : cart.loadError
        ? "Chưa lấy được giá."
        : !priced
          ? "Đang kiểm tra giá…"
          : null;
  // Signed in: on to checkout (screen 5). A guest signs in first (screen 8) and comes back to this cart.
  const next = cart.source === "server" ? cartHref.replace(/\/cart$/, "/checkout") : `/login?next=${encodeURIComponent(cartHref)}`;
  return (
    <div className="sticky bottom-0 grid gap-1.5 border-t border-line bg-paper px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {reason ? (
        <>
          <Button block density="touch" disabled aria-describedby="cart-blocked">
            Tiếp tục đặt đơn
          </Button>
          <span id="cart-blocked" className="text-center text-caption text-ink-muted">
            {reason}
          </span>
        </>
      ) : (
        <Link href={next} className={cn(buttonVariants({ block: true, density: "touch" }), "no-underline")}>
          Tiếp tục đặt đơn
        </Link>
      )}
    </div>
  );
}

/** What happened to this device's cart when it joined the account's cart (Cart §6.8): only the lines to know about. */
function MergeNotice({ cart }: { cart: CartView }) {
  return (
    <Card role="status" aria-label="Giỏ hàng trên máy này" className="gap-2 bg-warning-soft">
      <p className="text-body font-semibold">Giỏ hàng trên máy này đã được chuyển vào tài khoản. Một số món cần bạn xem lại:</p>
      <ul className="grid gap-1.5 text-body">
        {cart.mergeNotes.map((note) => (
          <li key={note.ref} className="break-words">
            <span className="font-semibold">{note.productName}</span>
            {`: ${note.text}`}
          </li>
        ))}
      </ul>
      <Button variant="link" className="justify-self-start" onClick={cart.dismissMergeNotes}>
        Đã hiểu
      </Button>
    </Card>
  );
}

interface CartItemProps {
  item: CartItemView;
  editHref: string;
  busy: boolean;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}

function CartItem({ item, editHref, busy, onQuantity, onRemove }: CartItemProps) {
  const choice = [item.variantName, ...item.options.map((o) => o.name)].filter(Boolean).join(" · ");
  const { problem } = item;
  return (
    <article aria-label={item.productName} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-start gap-3 py-3">
      {item.imageUrl ? (
        // Image hosts differ per environment (storage `publicUrl`); see branch-menu.tsx.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" width={56} height={56} loading="lazy" className={cn("size-14 rounded-md object-cover", problem && "opacity-55")} />
      ) : (
        <div aria-hidden="true" className="size-14 rounded-md bg-sunken" />
      )}
      <div className="grid min-w-0 justify-items-start gap-0.5">
        <p className={cn("text-body-lg font-semibold break-words", problem && "text-ink-muted")}>{item.productName}</p>
        {choice ? <p className="text-body text-ink-muted break-words">{choice}</p> : null}
        {item.note ? <p className="text-body text-ink-muted break-words">{`Ghi chú: ${item.note}`}</p> : null}
        {problem ? (
          <>
            <p className="mt-1.5 text-body font-medium text-danger">{problem}</p>
            <div className="mt-2 flex gap-2">
              {item.editable ? (
                <Link href={editHref} className={cn(buttonVariants({ variant: "outline", density: "compact" }), "no-underline")}>
                  Sửa món
                </Link>
              ) : null}
              <Button variant="ghost" density="compact" onClick={onRemove} disabled={busy} aria-label={`Xoá ${item.productName}`}>
                Xoá
              </Button>
            </div>
          </>
        ) : (
          <div className="mt-2 flex items-center gap-2">
            <QuantityStepper name={item.productName} quantity={item.quantity} busy={busy} onChange={onQuantity} />
            <Button variant="link-muted" onClick={onRemove} disabled={busy} aria-label={`Xoá ${item.productName}`}>
              Xoá
            </Button>
          </div>
        )}
      </div>
      <p className={cn("text-right text-body-lg font-semibold tabular-nums", problem && "text-ink-subtle")}>
        {item.lineTotal != null ? formatVnd(item.lineTotal) : item.lineTotal === null ? "—" : "…"}
      </p>
    </article>
  );
}

function QuantityStepper({ name, quantity, busy, onChange }: { name: string; quantity: number; busy: boolean; onChange: (q: number) => void }) {
  const step = cn(
    "grid size-9 touch-manipulation place-items-center rounded-full text-body-lg font-semibold text-ink",
    "cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:text-ink-subtle disabled:hover:bg-transparent",
    focusRing,
  );
  return (
    <div className="inline-flex items-center rounded-full border border-line-strong">
      <button type="button" className={step} aria-label={`Bớt 1 ${name}`} disabled={busy || quantity <= 1} onClick={() => onChange(quantity - 1)}>
        −
      </button>
      <span aria-live="polite" className="min-w-6 text-center tabular-nums">
        <span className="sr-only">Số lượng </span>
        {quantity}
      </span>
      <button type="button" className={step} aria-label={`Thêm 1 ${name}`} disabled={busy || quantity >= MAX_QUANTITY} onClick={() => onChange(quantity + 1)}>
        +
      </button>
    </div>
  );
}
