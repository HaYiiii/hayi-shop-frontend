"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, EmptyState, Skeleton, SkeletonGroup, buttonVariants, cn, focusRing } from "@hayi/ui";
import Link from "next/link";
import { useMemo } from "react";
import { errorCode } from "../../../lib/customer-api";
import { type ResolveLine, useResolve } from "../api/resolve";
import { canEdit, cartSummary, issueText } from "../cart-view";
import { type CartLine, MAX_QUANTITY, removeLine, setQuantity } from "../local-cart";
import { useHydrated, useLocalCart } from "../use-local-cart";

interface CartScreenProps {
  branchId: string;
  branchCode: string;
  branchName: string;
}

/** What resolve is asked: the intent only (never a local price). */
const toRequest = (lines: CartLine[]) =>
  lines.map(({ ref, productId, variantId, optionItemIds, quantity }) => ({ ref, productId, variantId, optionItemIds, quantity }));

/**
 * D3a screen 4 for a guest: the cart kept on this device for the Branch. Every price, the subtotal and each issue
 * come from `POST /catalog/resolve` (API 02 §2.3); quantity changes and removals are saved locally at once.
 */
export function CartScreen({ branchId, branchCode, branchName }: CartScreenProps) {
  const hydrated = useHydrated();
  const { lines, update } = useLocalCart(branchId);
  const request = useMemo(() => toRequest(lines), [lines]);
  const resolve = useResolve(branchId, request);
  const resolved = resolve.data;
  const summary = cartSummary(lines, resolved);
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
        {!hydrated ? (
          <SkeletonGroup label="Đang tải giỏ hàng…" className="grid gap-3">
            <Skeleton className="h-40 rounded-lg" />
            <Skeleton className="h-24 rounded-lg" />
          </SkeletonGroup>
        ) : lines.length === 0 ? (
          <EmptyState.Root>
            <EmptyState.Title>Giỏ hàng đang trống</EmptyState.Title>
            <EmptyState.Body>Chọn món trong menu để thêm vào giỏ.</EmptyState.Body>
            <Link href={menuHref} className={cn(buttonVariants({ variant: "outline" }), "no-underline")}>
              Xem menu
            </Link>
          </EmptyState.Root>
        ) : (
          <>
            <Card className="gap-0 py-1" aria-label="Các món" role="region">
              <ul className="grid divide-y divide-line">
                {lines.map((line) => (
                  <li key={line.ref}>
                    <CartItem
                      line={line}
                      resolved={resolved?.get(line.ref)}
                      editHref={`${base}/p/${encodeURIComponent(line.productSlug)}?edit=${encodeURIComponent(line.ref)}`}
                      onQuantity={(q) => update((all) => setQuantity(all, line.ref, q))}
                      onRemove={() => update((all) => removeLine(all, line.ref))}
                    />
                  </li>
                ))}
              </ul>
            </Card>

            <Card aria-label="Tạm tính" role="region" className="gap-2">
              {resolve.isError ? (
                <div role="alert" className="grid justify-items-start gap-2">
                  <p className="text-body">{priceErrorText(errorCode(resolve.error))}</p>
                  <Button variant="outline" density="compact" onClick={() => void resolve.refetch()}>
                    Thử lại
                  </Button>
                </div>
              ) : (
                <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-body">
                  <dt className="text-ink-muted">{`Tạm tính (${summary.pricedItems} món)`}</dt>
                  <dd className="text-right font-semibold tabular-nums" aria-busy={resolve.isFetching || undefined}>
                    {summary.subtotal === null ? "…" : formatVnd(summary.subtotal)}
                  </dd>
                </dl>
              )}
              <p className="text-caption text-ink-muted">Giá được kiểm tra lại khi đặt đơn. Nếu có thay đổi, bạn sẽ thấy trước khi xác nhận.</p>
            </Card>
          </>
        )}
      </main>

      {hydrated && lines.length > 0 ? (
        <div className="sticky bottom-0 grid gap-1.5 border-t border-line bg-paper px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {summary.blocked > 0 || !resolved ? (
            <>
              <Button block density="touch" disabled aria-describedby="cart-blocked">
                Tiếp tục đặt đơn
              </Button>
              <span id="cart-blocked" className="text-center text-caption text-ink-muted">
                {summary.blocked > 0 ? `Sửa hoặc xoá ${summary.blocked} món chưa đặt được để tiếp tục.` : "Đang kiểm tra giá…"}
              </span>
            </>
          ) : (
            // Ordering needs an account (screen 8); after signing in the customer comes back here.
            <Link href={`/login?next=${encodeURIComponent(cartHref)}`} className={cn(buttonVariants({ block: true, density: "touch" }), "no-underline")}>
              Tiếp tục đặt đơn
            </Link>
          )}
        </div>
      ) : null}
    </div>
  );
}

function priceErrorText(code: string | undefined): string {
  switch (code) {
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.";
    case "BRANCH_NOT_FOUND":
      return "Chi nhánh này hiện không nhận đơn.";
    default:
      return "Chưa lấy được giá. Kiểm tra kết nối rồi thử lại.";
  }
}

interface CartItemProps {
  line: CartLine;
  resolved: ResolveLine | undefined;
  editHref: string;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}

function CartItem({ line, resolved, editHref, onQuantity, onRemove }: CartItemProps) {
  const { label } = line;
  const problem = resolved ? issueText(line, resolved) : null;
  const choice = [label.variantName, ...label.options.map((o) => o.name)].join(" · ");
  return (
    <article aria-label={label.productName} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-start gap-3 py-3">
      {label.imageUrl ? (
        // Image hosts differ per environment (storage `publicUrl`); see branch-menu.tsx.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={label.imageUrl} alt="" width={56} height={56} loading="lazy" className={cn("size-14 rounded-md object-cover", problem && "opacity-55")} />
      ) : (
        <div aria-hidden="true" className="size-14 rounded-md bg-sunken" />
      )}
      <div className="grid min-w-0 justify-items-start gap-0.5">
        <p className={cn("text-body-lg font-semibold break-words", problem && "text-ink-muted")}>{label.productName}</p>
        <p className="text-body text-ink-muted break-words">{choice}</p>
        {line.note ? <p className="text-body text-ink-muted break-words">{`Ghi chú: ${line.note}`}</p> : null}
        {problem ? (
          <>
            <p className="mt-1.5 text-body font-medium text-danger">{problem}</p>
            <div className="mt-2 flex gap-2">
              {canEdit(resolved) ? (
                <Link href={editHref} className={cn(buttonVariants({ variant: "outline", density: "compact" }), "no-underline")}>
                  Sửa món
                </Link>
              ) : null}
              <Button variant="ghost" density="compact" onClick={onRemove} aria-label={`Xoá ${label.productName}`}>
                Xoá
              </Button>
            </div>
          </>
        ) : (
          <div className="mt-2 flex items-center gap-2">
            <QuantityStepper name={label.productName} quantity={line.quantity} onChange={onQuantity} />
            <Button variant="link-muted" onClick={onRemove} aria-label={`Xoá ${label.productName}`}>
              Xoá
            </Button>
          </div>
        )}
      </div>
      <p className={cn("text-right text-body-lg font-semibold tabular-nums", problem && "text-ink-subtle")}>
        {resolved?.lineTotal != null ? formatVnd(resolved.lineTotal) : resolved ? "—" : "…"}
      </p>
    </article>
  );
}

function QuantityStepper({ name, quantity, onChange }: { name: string; quantity: number; onChange: (q: number) => void }) {
  const step = cn(
    "grid size-9 touch-manipulation place-items-center rounded-full text-body-lg font-semibold text-ink",
    "cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:text-ink-subtle disabled:hover:bg-transparent",
    focusRing,
  );
  return (
    <div className="inline-flex items-center rounded-full border border-line-strong">
      <button type="button" className={step} aria-label={`Bớt 1 ${name}`} disabled={quantity <= 1} onClick={() => onChange(quantity - 1)}>
        −
      </button>
      <span aria-live="polite" className="min-w-6 text-center tabular-nums">
        <span className="sr-only">Số lượng </span>
        {quantity}
      </span>
      <button type="button" className={step} aria-label={`Thêm 1 ${name}`} disabled={quantity >= MAX_QUANTITY} onClick={() => onChange(quantity + 1)}>
        +
      </button>
    </div>
  );
}
