"use client";

import { ApiError } from "@hayi/api-client";
import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, Chip, Field, Skeleton, SkeletonGroup, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import type { CreateOrderRequest } from "../../order/api/orders";
import { type PlaceError, placeError } from "../../order/order-view";
import { usePlaceOrder } from "../../order/use-place-order";
import { errorCode } from "../../../lib/customer-api";
import { usePublicApi } from "../../../lib/public-query";
import { type CartView, useCart } from "../../cart/use-cart";
import { pickupSlotsQuery } from "../../fulfillment/api/slots";
import {
  type CheckoutPreview,
  type ItemLabel,
  type PaymentMethod,
  type PickupChoice,
  type PickupSlots,
  bookable,
  checkoutNotes,
  dayLabel,
  dayPhrase,
  firstOpenSlot,
  hasDiscount,
  paymentText,
} from "../checkout-view";
import { type PaymentOption, type Prepayment, prepayment, qrOptionNote } from "../../payment/payment-view";
import { stillBookable } from "../../fulfillment/pickup-choice";
import { savePickupChoice, usePickupChoice } from "../../fulfillment/use-pickup-choice";
import { type Recipient, useCheckoutPreview } from "../use-checkout-preview";

interface CheckoutScreenProps {
  branchId: string;
  branchCode: string;
  branchName: string;
}

/** Why the preview could not be had (Problem `code`). */
function previewErrorText(code: string | undefined): string {
  switch (code) {
    case "VALIDATION_FAILED":
      return "Thông tin người nhận chưa đúng. Kiểm tra lại tên và số điện thoại nhé.";
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.";
    case "BRANCH_NOT_FOUND":
      return "Chi nhánh này hiện không nhận đơn.";
    default:
      return "Chưa tính được đơn. Kiểm tra kết nối rồi thử lại.";
  }
}

/**
 * The typed recipient refused by the server (`400 VALIDATION_FAILED`, Decision AZ4): which field, from `errors[]`
 * when it names one (else the phone, the usual culprit). `null` for any other failure.
 */
function refusedRecipient(error: unknown): { name: boolean; phone: boolean } | null {
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_FAILED") return null;
  const fields = (error.problem.errors ?? []).map((e) => e.field.toLowerCase());
  const name = fields.some((f) => f.includes("name"));
  const phone = fields.some((f) => f.includes("phone"));
  return name || phone ? { name, phone } : { name: false, phone: true };
}

const slotNote: Partial<Record<PickupSlots["days"][number]["slots"][number]["status"], string>> = {
  FULL: "đầy",
  CUTOFF_PASSED: "đã qua giờ nhận",
  CLOSED: "nghỉ",
};

/**
 * D3a screen 5: pickup time, recipient, payment and the server's checkout preview (API 03 §2, Decision AZ). Every
 * change asks for a new preview; totals and prices are the server's. "Đặt đơn" opens with Create Order (S5).
 */
export function CheckoutScreen({ branchId, branchCode, branchName }: CheckoutScreenProps) {
  const cart = useCart(branchId);
  const base = `/b/${encodeURIComponent(branchCode)}`;
  const cartHref = `${base}/cart`;

  return (
    <div className="mx-auto grid min-h-dvh w-full max-w-content grid-rows-[auto_1fr] bg-cream">
      <header className="flex items-center gap-2 border-b border-line bg-paper py-2 pr-2 pl-1">
        <Link href={cartHref} aria-label="Quay lại giỏ hàng" className={cn("grid size-11 place-items-center rounded-full text-ink", focusRing)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <h1 className="text-title">Đặt đơn · lấy tại quầy</h1>
      </header>
      {cart.source === "guest" ? (
        <main className="grid content-start justify-items-start gap-3 px-4 py-6">
          <p className="text-body">Bạn cần đăng nhập để đặt đơn.</p>
          <Link href={`/login?next=${encodeURIComponent(`${base}/checkout`)}`} className={cn(buttonVariants({ density: "touch" }), "no-underline")}>
            Đăng nhập
          </Link>
        </main>
      ) : !cart.ready ? (
        <SkeletonGroup label="Đang tải…" className="grid content-start gap-3 px-4 py-3">
          <Skeleton className="h-32 rounded-lg" />
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
        </SkeletonGroup>
      ) : (
        <CheckoutForm branchId={branchId} branchName={branchName} cart={cart} cartHref={cartHref} />
      )}
    </div>
  );
}

function CheckoutForm({ branchId, branchName, cart, cartHref }: { branchId: string; branchName: string; cart: CartView; cartHref: string }) {
  const publicApi = usePublicApi();
  const slots = useQuery(pickupSlotsQuery(publicApi, branchId, cart.itemCount));
  // The pickup time chosen on the menu (D3g) or here, shared (FE #85); the earliest open slot when none is still open.
  const saved = usePickupChoice(branchId);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("PAY_AT_STORE");
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  // The slot a Create Order found full (422 SLOT_FULL): kept as the choice, never switched for another (API 03 §3,
  // D3h 5b) until the customer picks a time themselves.
  const [fullSlot, setFullSlot] = useState<PickupChoice | null>(null);
  const pickup = fullSlot ?? (slots.data ? (saved && stillBookable(slots.data, saved) ? saved : firstOpenSlot(slots.data)) : null);
  // The time chosen earlier is no longer open (full, past): say so rather than switching silently.
  const moved = !fullSlot && saved && slots.data && pickup && !stillBookable(slots.data, saved) ? saved : null;
  const checkout = useCheckoutPreview(branchId, { pickup, paymentMethod, recipient });
  const { preview } = checkout;

  // "Đặt đơn" (FE #93, API 03 §3, D3h 5b).
  const router = useRouter();
  const queryClient = useQueryClient();
  const placing = usePlaceOrder();
  const failure = placing.error ? placeError(placing.error) : null;
  const { reset: resetPlacing } = placing;
  // A refusal is about the request that was sent: it goes once the pickup time, payment or recipient changes.
  useEffect(() => resetPlacing(), [pickup?.date, pickup?.slotStart, paymentMethod, recipient, resetPlacing]);
  // The server's answer to a refusal: the new preview (prices, issues) or a fresh look at slots and the cart.
  const { replace, retry: refreshPreview } = checkout;
  useEffect(() => {
    if (!failure) return;
    if (failure.kind === "PRICING_ACK_REQUIRED") replace(failure.pricing);
    else if (failure.kind === "CHECKOUT_BLOCKED") {
      if (failure.pricing) replace(failure.pricing);
      else refreshPreview();
      void slots.refetch();
    } else if (failure.kind === "SLOT_FULL") {
      // The slots again, so the one that filled up shows "đầy".
      void slots.refetch();
    }
    // `failure` is a new object each render; the error itself is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing.error]);

  function order() {
    if (!preview || !pickup || !checkout.canOrder) return;
    const body: CreateOrderRequest = {
      branchId,
      cartVersion: preview.cartVersion,
      fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: pickup.date, slotStart: pickup.slotStart },
      paymentMethod,
      ...(recipient && { recipient }),
      ...(preview.pricingResult === "REQUIRES_ACKNOWLEDGMENT" && { acknowledgedFingerprint: preview.fingerprint }),
    };
    const sentSlot = pickup;
    placing.place(
      body,
      (placed) => {
        // The cart became the order (Decision BA4): read it again wherever it shows.
        void queryClient.invalidateQueries({ queryKey: ["cart"] });
        const order = `/orders/${encodeURIComponent(placed.orderId)}`;
        // A QR order goes straight to its QR (Decision BE3).
        router.push(placed.payment.nextAction === "PAY_BY_QR" ? `${order}/pay` : `${order}?placed=1`);
      },
      (error) => {
        // Keep the slot that filled up as the choice (it will show "đầy"), until the customer picks another.
        if (placeError(error).kind === "SLOT_FULL") setFullSlot(sentSlot);
      },
    );
  }
  function reviewAgain() {
    resetPlacing();
    refreshPreview();
    void queryClient.invalidateQueries({ queryKey: ["cart"] });
  }

  const names = useMemo(
    () => new Map<string, ItemLabel>(cart.items.map((i) => [i.id, { productName: i.productName, variantName: i.variantName, options: i.options }])),
    [cart.items],
  );
  const notes = preview ? checkoutNotes(preview, names) : null;
  // The QR option chosen (D3j screen 5c): what to transfer right after placing, from the server's numbers.
  const qrOption = paymentMethod === "MANUAL_QR_TRANSFER" ? preview?.availablePaymentMethods.find((o) => o.method === paymentMethod) : undefined;
  const qr = preview && qrOption ? prepayment(qrOption, preview.totals.grandTotal) : null;
  const recipientInvalid = recipient ? refusedRecipient(checkout.error) : null;

  return (
    <>
      <main className="grid content-start gap-3 px-4 py-3 pb-48">
        {failure ? <PlaceFailure failure={failure} onReview={reviewAgain} /> : null}
        {moved && pickup ? (
          <p role="status" className="rounded-md bg-info-soft px-3 py-2 text-body">
            {`Giờ lấy ${moved.slotStart} ${dayPhrase(moved.date)} không còn nhận đơn, đã chuyển sang ${pickup.slotStart} ${dayPhrase(pickup.date)}.`}
          </p>
        ) : null}
        <PickupCard
          branchName={branchName}
          slots={slots}
          pickup={pickup}
          onPick={(choice) => {
            setFullSlot(null);
            savePickupChoice(branchId, choice);
          }}
        />
        <RecipientCard current={preview?.recipient ?? null} chosen={recipient} invalid={recipientInvalid} onChange={setRecipient} />

        <PaymentCard options={preview?.availablePaymentMethods ?? null} chosen={paymentMethod} loading={checkout.loading} onChoose={setPaymentMethod} />
        {preview && qr ? <PrepaymentCard grandTotal={preview.totals.grandTotal} prepay={qr} /> : null}

        {notes && notes.acknowledge.length > 0 ? (
          <div role="alert" className="grid gap-2 rounded-md bg-warning-soft p-3 text-body font-medium text-warning">
            {notes.acknowledge.map((text) => (
              <p key={text}>{text}</p>
            ))}
            <label className="flex min-h-8 items-center gap-2.5 text-ink">
              <input
                type="checkbox"
                name="acceptPriceChange"
                checked={checkout.agreed}
                onChange={(e) => checkout.agree(e.target.checked)}
                className="size-5 accent-matcha-700"
              />
              Tôi đồng ý với giá mới
            </label>
          </div>
        ) : null}
        {notes && notes.blocking.length > 0 ? (
          <div role="alert" className="grid justify-items-start gap-2 rounded-md bg-danger-soft p-3 text-body text-danger">
            <p className="font-semibold">Đơn chưa đặt được:</p>
            <ul className="grid list-disc gap-1 pl-5">
              {notes.blocking.map((note) => (
                <li key={note.text}>{note.text}</li>
              ))}
            </ul>
            {notes.blocking.some((n) => n.fixInCart) ? (
              <Link href={cartHref} className={cn(buttonVariants({ variant: "outline", density: "compact" }), "no-underline")}>
                Sửa trong giỏ hàng
              </Link>
            ) : null}
          </div>
        ) : null}
        {notes && notes.info.length > 0 ? (
          <div role="status" className="grid gap-1 rounded-md bg-info-soft p-3 text-body text-ink">
            {notes.info.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
        ) : null}
        {checkout.error && !recipientInvalid ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body">{previewErrorText(errorCode(checkout.error))}</p>
            <Button variant="outline" density="compact" onClick={checkout.retry}>
              Thử lại
            </Button>
          </div>
        ) : null}
      </main>

      <OrderBar
        preview={preview}
        loading={checkout.loading}
        canOrder={checkout.canOrder && !checkout.loading && !fullSlot}
        slotFull={fullSlot !== null}
        placing={placing.placing}
        retry={failure?.kind === "RETRY"}
        qr={qr}
        onOrder={order}
      />
    </>
  );
}

interface PaymentCardProps {
  /** The Branch's methods from the last preview; `null` until the first one. */
  options: PaymentOption[] | null;
  chosen: PaymentMethod;
  loading: boolean;
  onChoose: (method: PaymentMethod) => void;
}

/** How to pay (D3j screen 5c): a choice when the Branch takes QR, else pay at store only. */
function PaymentCard({ options, chosen, loading, onChoose }: PaymentCardProps) {
  const storeOnly = options?.length === 1 && options[0]?.method === "PAY_AT_STORE";
  return (
    <Card role="group" aria-labelledby="h-pay" className="gap-2">
      <h2 id="h-pay" className="text-body-lg font-semibold">
        Thanh toán
      </h2>
      {storeOnly ? (
        <div className="flex items-start gap-3 rounded-md border border-matcha-700 bg-matcha-50 p-3">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" className="mt-0.5 shrink-0 text-matcha-700">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="grid">
            <span className="text-body font-semibold">{paymentText.PAY_AT_STORE.title}</span>
            <span className="text-caption text-ink-muted">{`${paymentText.PAY_AT_STORE.detail} Chi nhánh này chưa nhận chuyển khoản qua app.`}</span>
          </span>
        </div>
      ) : (
        (options ?? []).map((option) => (
          <label
            key={option.method}
            className={cn("flex cursor-pointer items-start gap-3 rounded-md border border-line p-3", chosen === option.method && "border-matcha-700 bg-matcha-50")}
          >
            <input
              type="radio"
              name="paymentMethod"
              value={option.method}
              checked={chosen === option.method}
              onChange={() => onChoose(option.method)}
              className="mt-0.5 size-5 accent-matcha-700"
            />
            <span className="grid">
              <span className="text-body font-semibold">{paymentText[option.method].title}</span>
              <span className="text-caption text-ink-muted">{option.method === "MANUAL_QR_TRANSFER" ? qrOptionNote(option) : paymentText[option.method].detail}</span>
            </span>
          </label>
        ))
      )}
      {!options && loading ? <Skeleton className="h-16 rounded-md" /> : null}
    </Card>
  );
}

/** What QR asks for (D3j screen 5c "Trả trước"): the server's total and prepayment, and the time to transfer in. */
function PrepaymentCard({ grandTotal, prepay }: { grandTotal: number; prepay: Prepayment }) {
  const row = "flex justify-between gap-3 text-body";
  return (
    <Card role="region" aria-labelledby="h-pre" className="gap-1.5">
      <h2 id="h-pre" className="text-body-lg font-semibold">
        Trả trước
      </h2>
      <p className={row}>
        <span className="text-ink-muted">Tổng đơn</span>
        <span className="tabular-nums">{formatVnd(grandTotal)}</span>
      </p>
      <p className={cn(row, "font-semibold")}>
        <span>Cần trả trước</span>
        <span className="tabular-nums">{formatVnd(prepay.now)}</span>
      </p>
      {prepay.atStore > 0 ? (
        <p className={row}>
          <span className="text-ink-muted">Trả tại quầy khi lấy</span>
          <span className="tabular-nums">{formatVnd(prepay.atStore)}</span>
        </p>
      ) : null}
      <p className="text-caption text-ink-muted">
        {prepay.dueMinutes ? `Chuyển trong ${prepay.dueMinutes} phút sau khi đặt để giữ khung giờ. ` : ""}Tiệm kiểm tra tiền rồi mới xác nhận đơn.
      </p>
    </Card>
  );
}

function PickupCard({
  branchName,
  slots,
  pickup,
  onPick,
}: {
  branchName: string;
  slots: ReturnType<typeof useQuery<PickupSlots>>;
  pickup: PickupChoice | null;
  onPick: (choice: PickupChoice) => void;
}) {
  const days = slots.data?.days.filter((d) => d.isOpen) ?? [];
  const day = days.find((d) => d.date === pickup?.date) ?? days[0];
  return (
    <Card role="group" aria-labelledby="h-time" className="gap-2.5">
      <h2 id="h-time" className="text-body-lg font-semibold">
        Giờ lấy <span className="font-normal text-ink-muted">{`· ${branchName}`}</span>
      </h2>
      {slots.isPending ? (
        <Skeleton className="h-20 rounded-md" />
      ) : slots.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Chưa tải được khung giờ lấy.</p>
          <Button variant="outline" density="compact" onClick={() => void slots.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : days.length === 0 || !pickup ? (
        <p className="text-body text-ink-muted">Chưa có khung giờ nào nhận đơn trong những ngày tới.</p>
      ) : (
        <>
          <div role="group" aria-label="Ngày" className="flex flex-wrap gap-2">
            {days.map((d) => {
              const first = d.slots.find((s) => bookable(s.status));
              return (
                <Chip
                  key={d.date}
                  pressed={d.date === day?.date}
                  unavailable={!first}
                  onClick={() => first && onPick({ date: d.date, slotStart: first.slotStart })}
                >
                  {dayLabel(d.date)}
                </Chip>
              );
            })}
          </div>
          <div role="group" aria-label="Khung giờ" className="flex flex-wrap gap-2">
            {day?.slots.map((s) => {
              const note = slotNote[s.status];
              return (
                <Chip
                  key={s.slotStart}
                  pressed={pickup.date === day.date && pickup.slotStart === s.slotStart}
                  unavailable={!bookable(s.status)}
                  onClick={() => bookable(s.status) && onPick({ date: day.date, slotStart: s.slotStart })}
                  className="tabular-nums"
                >
                  {note ? `${s.slotStart} · ${note}` : s.slotStart}
                </Chip>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}

interface RecipientCardProps {
  /** Who the last preview used (the profile name and sign-in phone unless changed). */
  current: CheckoutPreview["recipient"] | null;
  /** What the customer typed, if anything; shown and kept even when the server refuses it. */
  chosen: Recipient | null;
  /** The server refused `chosen` (`400 VALIDATION_FAILED`): which field, if it said. */
  invalid: { name: boolean; phone: boolean } | null;
  onChange: (recipient: Recipient | null) => void;
}

function RecipientCard({ current, chosen, invalid, onChange }: RecipientCardProps) {
  const [editingNow, setEditing] = useState(false);
  // A refused recipient opens the form again, with what was typed.
  const editing = editingNow || invalid !== null;
  const shown = chosen ?? current;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => {
      const value = data.get(key);
      return typeof value === "string" ? value.trim() : "";
    };
    const name = text("recipientName");
    const phone = text("recipientPhone");
    if (!name || !phone) return;
    onChange({ name, phone });
    setEditing(false);
  }
  return (
    <Card role="group" aria-labelledby="h-who" className="gap-1.5">
      <h2 id="h-who" className="text-body-lg font-semibold">
        Người nhận
      </h2>
      {editing ? (
        <form onSubmit={save} className="grid gap-3">
          <Field.Root>
            <Field.Label>Tên người nhận</Field.Label>
            <Field.Input name="recipientName" autoComplete="name" defaultValue={shown?.name ?? ""} required maxLength={128} density="touch" />
            {invalid?.name ? <Field.Error>Tên người nhận chưa đúng.</Field.Error> : null}
          </Field.Root>
          <Field.Root>
            <Field.Label>Số điện thoại</Field.Label>
            <Field.Input name="recipientPhone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={shown?.phone ?? ""} required density="touch" />
            {invalid?.phone ? <Field.Error>Số điện thoại chưa đúng. Ví dụ: 0901 234 567.</Field.Error> : null}
          </Field.Root>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" density="compact">
              Lưu
            </Button>
            {chosen ? (
              <Button
                type="button"
                variant="ghost"
                density="compact"
                onClick={() => {
                  onChange(null);
                  setEditing(false);
                }}
              >
                Dùng thông tin tài khoản
              </Button>
            ) : (
              <Button type="button" variant="ghost" density="compact" onClick={() => setEditing(false)}>
                Huỷ
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 text-body">
          {shown ? (
            <span className="break-words">
              {[shown.name, shown.phone].filter(Boolean).join(" · ") || "Chưa có tên và số điện thoại"}
            </span>
          ) : (
            <Skeleton className="h-5 w-40" />
          )}
          <Button variant="link" onClick={() => setEditing(true)}>
            Đổi
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * Why the order was not created (D3h screen 5b). The details that need acting on (new prices to agree to, blocking
 * issues, the slot that filled up) show in the cards below, from the server's new preview and slots.
 */
function PlaceFailure({ failure, onReview }: { failure: PlaceError; onReview: () => void }) {
  const box = "grid justify-items-start gap-2 rounded-md p-3 text-body";
  switch (failure.kind) {
    case "SLOT_FULL":
      return (
        <div role="alert" className={cn(box, "bg-warning-soft")}>
          <p className="font-semibold">Khung giờ vừa đầy</p>
          <p>Đơn chưa được tạo, giỏ hàng vẫn giữ nguyên. Chọn một giờ khác rồi đặt lại.</p>
        </div>
      );
    case "CART_CHANGED":
      return (
        <div role="alert" className={cn(box, "bg-warning-soft")}>
          <p className="font-semibold">Giỏ hàng vừa thay đổi</p>
          <p>Giỏ đã được sửa ở nơi khác (thiết bị khác hoặc tab khác). Xem lại đơn rồi đặt.</p>
          <Button variant="outline" density="compact" onClick={onReview}>
            Xem lại đơn
          </Button>
        </div>
      );
    case "PRICING_ACK_REQUIRED":
      return (
        <div role="alert" className={cn(box, "bg-warning-soft")}>
          <p className="font-semibold">Giá vừa thay đổi</p>
          <p>Xem giá mới bên dưới, đồng ý rồi đặt lại.</p>
        </div>
      );
    case "CHECKOUT_BLOCKED":
      return (
        <div role="alert" className={cn(box, "bg-danger-soft")}>
          <p className="font-semibold">Chưa đặt được đơn</p>
          <p>Xem lý do bên dưới, sửa rồi đặt lại.</p>
        </div>
      );
    case "RETRY":
      return (
        <div role="alert" className={cn(box, "bg-sunken")}>
          <p className="font-semibold">Chưa kết nối được tới tiệm</p>
          <p>Đơn chưa được tạo. Bấm “Thử lại”: dù bấm mấy lần cũng chỉ có một đơn.</p>
        </div>
      );
    case "OTHER":
      return (
        <div role="alert" className={cn(box, "bg-sunken")}>
          <p>{failure.code === "RATE_LIMITED" ? "Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé." : "Chưa đặt được đơn. Thử lại sau nhé."}</p>
        </div>
      );
  }
}

interface OrderBarProps {
  preview: CheckoutPreview | undefined;
  loading: boolean;
  /** The preview allows ordering (`VALID`, or a price increase agreed to). */
  canOrder: boolean;
  placing: boolean;
  /** The last attempt did not reach the server: "Thử lại" sends the same request (same key, one order). */
  retry: boolean;
  /** The chosen slot filled up: "Chọn giờ khác" until another time is picked (D3h 5b). */
  slotFull: boolean;
  /** QR chosen: the bar asks for the transfer (D3j screen 5c). */
  qr: Prepayment | null;
  onOrder: () => void;
}

/** Total from the server, and "Đặt đơn" (API 03 §3). */
function OrderBar({ preview, loading, canOrder, placing, retry, slotFull, qr, onOrder }: OrderBarProps) {
  const discount = preview && hasDiscount(preview) ? preview.totals.productDiscountTotal + preview.totals.orderDiscountTotal : 0;
  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-line bg-paper px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto grid max-w-content gap-1.5">
        {preview && discount > 0 ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-body text-ink-muted">
            <dt>Tạm tính</dt>
            <dd className="text-right tabular-nums">{formatVnd(preview.totals.grossProductSubtotal)}</dd>
            <dt>Khuyến mãi</dt>
            <dd className="text-right tabular-nums">{`−${formatVnd(discount)}`}</dd>
          </dl>
        ) : null}
        <div className="flex justify-between text-body-lg font-semibold">
          <span>{qr ? "Chuyển ngay" : "Tổng cộng"}</span>
          <span className="tabular-nums" aria-busy={loading || undefined}>
            {qr ? formatVnd(qr.now) : preview ? formatVnd(preview.totals.grandTotal) : "…"}
          </span>
        </div>
        <Button block density="touch" disabled={!canOrder} busy={placing} onClick={onOrder}>
          {placing ? "Đang đặt đơn…" : slotFull ? "Chọn giờ khác" : retry ? "Thử lại" : qr ? "Đặt đơn và lấy mã QR" : "Đặt đơn"}
        </Button>
      </div>
    </div>
  );
}
