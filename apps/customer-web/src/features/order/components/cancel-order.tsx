"use client";

import { formatBranchTime, formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Dialog, buttonVariants, cn } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { dayPhrase } from "../../fulfillment/pickup-choice";
import { type CancelOrderRequest, cancelOrder, orderKey } from "../api/orders";
import type { OrderDetail } from "../order-view";
import { paymentKey } from "../../payment/api/payment";

type Step = "closed" | "confirm" | "notAllowed" | "done";

/**
 * "Huỷ đơn" on the order screen (D3h screen 7c, API 04 §2): shown only when the server lists `CANCEL` in
 * `allowedActions`. Asks for a reason, cancels, and puts the CANCELLED order in the cache, so the order screen and the
 * history change without a reload. A paid order says the shop will refund it (G6, FE #147).
 * A refusal (`409 ORDER_SELF_CANCEL_NOT_ALLOWED`) says it is too late.
 */
export function CancelOrder({ order }: { order: OrderDetail }) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("closed");
  const [reasonCode, setReasonCode] = useState<CancelOrderRequest["reasonCode"]>("CHANGED_MIND");
  const [reasonText, setReasonText] = useState("");
  // Whether the cancel asked for a refund, kept for the done step (the cancelled order no longer says it was paid).
  const [refundAsked, setRefundAsked] = useState(false);
  const noteId = useId();

  const cancel = useMutation({
    mutationFn: () => cancelOrder(api, order.orderId, { reasonCode, reasonText: reasonText.trim() || null }),
    onSuccess: (cancelled) => {
      queryClient.setQueryData(orderKey(order.orderId), cancelled);
      // Its Payment moved too (a paid order gets a refund, G6): reload it, the stream may be down (FE #148).
      void queryClient.invalidateQueries({ queryKey: paymentKey(order.orderId) });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      setStep("done");
    },
    onError: (error) => {
      if (errorCode(error) === "ORDER_SELF_CANCEL_NOT_ALLOWED") {
        setStep("notAllowed");
        // Show the order as it is now (confirmed, being made …), without the button.
        void queryClient.invalidateQueries({ queryKey: orderKey(order.orderId) });
      }
    },
  });

  const canCancel = order.allowedActions.includes("CANCEL");
  // The shop holds money for it: cancelling creates a refund (Decision G6). The amount is the shop's to decide.
  const { settlementStatus, paidAmount, method } = order.payment;
  const holds = settlementStatus === "PAID" || settlementStatus === "PARTIALLY_PAID" || settlementStatus === "PARTIALLY_REFUNDED";
  const deadline = order.selfCancelDeadline;
  const slot = order.fulfillment.slotStart ? `${order.fulfillment.slotStart} ${dayPhrase(order.fulfillment.requestedDate)}` : dayPhrase(order.fulfillment.requestedDate);

  return (
    <>
      {canCancel ? (
        <div className="grid gap-1.5">
          <Button variant="outline" block density="touch" onClick={() => setStep("confirm")} aria-describedby={deadline ? noteId : undefined}>
            Huỷ đơn
          </Button>
          {deadline ? (
            <span id={noteId} className="text-center text-caption text-ink-muted tabular-nums">
              {`Tự huỷ được đến ${formatBranchTime(deadline)} ${dayPhrase(todayInBranch(new Date(deadline)))}.`}
            </span>
          ) : null}
        </div>
      ) : null}

      <Dialog.Root open={step !== "closed"} onOpenChange={(open) => !open && !cancel.isPending && setStep("closed")}>
        <Dialog.Content className="w-[min(calc(100%-32px),400px)] p-6">
          {step === "confirm" ? (
            <form
              className="grid gap-3.5"
              onSubmit={(event) => {
                event.preventDefault();
                // Enter while the first cancel is on its way must not send a second one (it would answer 409).
                if (cancel.isPending) return;
                setRefundAsked(holds);
                cancel.mutate();
              }}
            >
              <Dialog.Title>
                Huỷ đơn <span className="tabular-nums">{order.orderCode}</span>?
              </Dialog.Title>
              <Dialog.Description>
                {`Khung giờ ${slot} sẽ được nhả cho người khác.${
                  holds
                    ? ` Bạn đã trả ${formatVnd(paidAmount)}: huỷ đơn thì tiệm sẽ xem và hoàn lại tiền cho bạn, theo chính sách hoàn tiền của tiệm.`
                    : method === "PAY_AT_STORE" && paidAmount === 0
                      ? " Đơn trả tại quầy nên bạn chưa trả gì."
                      : ""
                }`}
              </Dialog.Description>
              <fieldset className="grid gap-2">
                <legend className="pb-2 text-body font-semibold">Lý do huỷ</legend>
                {(
                  [
                    ["CHANGED_MIND", "Đổi ý, không cần nữa"],
                    ["OTHER", "Lý do khác"],
                  ] as const
                ).map(([code, label]) => (
                  <label key={code} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-body font-medium">
                    <input type="radio" name="reasonCode" value={code} checked={reasonCode === code} onChange={() => setReasonCode(code)} className="size-5 accent-matcha-700" />
                    {label}
                  </label>
                ))}
              </fieldset>
              <label className="grid gap-1.5 text-label font-medium">
                Ghi thêm (không bắt buộc)
                <textarea
                  name="reasonText"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="Ví dụ: đặt nhầm chi nhánh…"
                  autoComplete="off"
                  className="min-h-18 w-full resize-none rounded-md border border-line-strong bg-paper px-3 py-2.5 text-body text-ink"
                />
              </label>
              {cancel.isError && errorCode(cancel.error) !== "ORDER_SELF_CANCEL_NOT_ALLOWED" ? (
                <p role="alert" className="text-body text-danger">
                  Chưa huỷ được đơn. Kiểm tra kết nối rồi thử lại.
                </p>
              ) : null}
              <Dialog.Actions>
                <Button type="button" variant="outline" density="touch" onClick={() => setStep("closed")} disabled={cancel.isPending}>
                  Giữ đơn
                </Button>
                <Button type="submit" variant="danger" density="touch" busy={cancel.isPending}>
                  {cancel.isPending ? "Đang huỷ…" : "Huỷ đơn"}
                </Button>
              </Dialog.Actions>
            </form>
          ) : step === "notAllowed" ? (
            <div className="grid gap-3">
              <Dialog.Title>Không tự huỷ được nữa</Dialog.Title>
              <Dialog.Description>Đơn đã qua hạn tự huỷ hoặc tiệm đã bắt đầu pha. Cần đổi hay huỷ, bạn liên hệ tiệm nhé.</Dialog.Description>
              <Button block density="touch" onClick={() => setStep("closed")}>
                Xem đơn
              </Button>
            </div>
          ) : step === "done" ? (
            <div className="grid justify-items-center gap-3 text-center">
              <Dialog.Title>
                Đã huỷ đơn <span className="tabular-nums">{order.orderCode}</span>
              </Dialog.Title>
              <Dialog.Description>
                {refundAsked ? "Tiệm sẽ xem và hoàn lại tiền cho bạn. Theo dõi ở mục Hoàn tiền của đơn." : "Đơn vẫn nằm trong “Đơn của tôi”, mục Trước đây."}
              </Dialog.Description>
              <Link href="/" className={cn(buttonVariants({ block: true, density: "touch" }), "no-underline")}>
                Về menu
              </Link>
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Root>
    </>
  );
}
