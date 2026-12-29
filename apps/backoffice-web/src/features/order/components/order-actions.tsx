import { Button, Dialog } from "@hayi/ui";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import type { BranchOrderDetail, StaffOrderAction } from "../api/orders";
import { formatVnd } from "@hayi/domain-utils";
import { actionLabel, cancelRefund, cancelRefundDone, doneLabel, failureReason, holdsMoney } from "../order-board";
import { branchPaymentQuery } from "../../payment/api/payment-review";
import { type PrepaymentShortfall, prepaymentShortfall } from "../../payment/payment-actions";
import { CancelDialog, OverrideDialog, useOrderCommand } from "./order-commands";
import { PrepaymentDialog } from "./prepayment-dialog";

type Notice = { tone: "success" | "danger" | "warning"; text: string };
type Open = "cancel" | "override" | null;

/** Sentence for a failed command on this screen. */
function failureNotice(error: unknown): Notice {
  const code = errorCode(error);
  if (code === "ORDER_INVALID_TRANSITION")
    return { tone: "warning", text: "Đơn vừa đổi trạng thái ở nơi khác. Đã tải lại đơn, bạn xem trạng thái mới rồi thao tác tiếp." };
  const reason = failureReason(code);
  return { tone: "danger", text: `Chưa thực hiện được: ${reason}.` };
}

/**
 * D3i screen 30, "Thao tác": only the commands the server allows (`allowedActions`, API 04 §3.1). Mark ready with
 * an unfinished checklist offers the override when the user holds ORDER_READY_OVERRIDE (UX only; the API decides).
 */
export function OrderActions({ order, branchId }: { order: BranchOrderDetail; branchId: string }) {
  const { permissions } = useWorkspace();
  const command = useOrderCommand(branchId);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [pending, setPending] = useState<StaffOrderAction | null>(null);
  const [refused, setRefused] = useState<{ action: StaffOrderAction; shortfall: PrepaymentShortfall } | null>(null);
  const api = useApi();
  // G6: cancelling creates a Refund of what is not yet asked back; that amount comes from the Payment (API 05 §3.4),
  // read when the cancel dialog opens, for those who may see it.
  const holds = holdsMoney(order.payment.settlementStatus);
  const paymentForCancel = useQuery({
    ...branchPaymentQuery(api, branchId, order.payment.paymentId, false),
    enabled: holds && open === "cancel" && permissions.has("PAYMENT_VIEW"),
    retry: false,
  });
  // A failed read gives no amount, even if an older one is cached.
  const refund = holds ? cancelRefund(paymentForCancel.isError ? undefined : paymentForCancel.data) : null;

  function run(action: StaffOrderAction, body?: Parameters<typeof command.mutate>[0]["body"]) {
    if (command.isPending) return;
    setNotice(null);
    setDialogError(null);
    setPending(action);
    command.mutate(
      { orderId: order.orderId, action, ...(body && { body }) },
      {
        onSuccess: () => {
          setOpen(null);
          const done = `${doneLabel(action)} đơn ${order.orderCode}.`;
          setNotice({ tone: "success", text: done + (action === "CANCEL" ? cancelRefundDone(refund, formatVnd) : "") });
        },
        onError: (error) => {
          const code = errorCode(error);
          const shortfall = prepaymentShortfall(error);
          if (shortfall) {
            setRefused({ action, shortfall });
            return;
          }
          if (action === "MARK_READY" && code === "CHECKLIST_INCOMPLETE" && !body?.override) {
            if (permissions.has("ORDER_READY_OVERRIDE")) {
              setOpen("override");
              return;
            }
            setNotice({ tone: "warning", text: "Checklist pha chế chưa xong. Đánh dấu các ly xong ở Màn pha chế rồi báo sẵn sàng." });
            return;
          }
          // Inside a dialog the message stays there; a changed Order closes it so the new state shows.
          if (open && code !== "ORDER_INVALID_TRANSITION") {
            setDialogError(failureNotice(error).text);
            return;
          }
          setOpen(null);
          setNotice(failureNotice(error));
        },
        onSettled: () => setPending(null),
      },
    );
  }

  const forward = order.allowedActions.filter((a) => a !== "CANCEL");
  const canCancel = order.allowedActions.includes("CANCEL");

  return (
    <>
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      {refused ? (
        <PrepaymentDialog
          orderCode={order.orderCode}
          verb={refused.action === "START_PREPARING" ? "bắt đầu pha" : "xác nhận"}
          shortfall={refused.shortfall}
          onClose={() => setRefused(null)}
          next={
            permissions.has("PAYMENT_VIEW") ? (
              <Button asChild>
                <Link to="/branches/$branchId/payments/$paymentId" params={{ branchId, paymentId: order.payment.paymentId }}>
                  Mở thanh toán
                </Link>
              </Button>
            ) : null
          }
        />
      ) : null}
      {order.allowedActions.length === 0 ? (
        <p className="text-caption text-ink-muted">Không còn thao tác nào cho đơn này.</p>
      ) : (
        <p className="text-caption text-ink-muted">Chỉ hiện nút được phép theo trạng thái đơn và quyền của bạn.</p>
      )}
      {forward.map((action, index) => (
        <Button
          key={action}
          variant={index === 0 ? "primary" : "outline"}
          className="w-full"
          busy={pending === action}
          onClick={() => run(action)}
        >
          {actionLabel(action)}
        </Button>
      ))}
      <Dialog.Root
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) {
            setOpen(null);
            setDialogError(null);
          }
        }}
      >
        {canCancel ? (
          <Button variant="outline" className="w-full border-danger text-danger" onClick={() => setOpen("cancel")}>
            Huỷ đơn
          </Button>
        ) : null}
        {open === "cancel" ? (
          <CancelDialog
            orderCode={order.orderCode}
            status={order.status}
            busy={pending === "CANCEL"}
            error={dialogError}
            onCancel={(body) => run("CANCEL", body)}
            refund={refund}
          />
        ) : null}
        {open === "override" ? (
          <OverrideDialog
            busy={pending === "MARK_READY"}
            error={dialogError}
            onConfirm={(reason) => run("MARK_READY", { reason, override: true })}
          />
        ) : null}
      </Dialog.Root>
    </>
  );
}
