import { formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import {
  type BulkAction,
  type BulkResult,
  type CancelReason,
  type OrderCommandBody,
  type OrderStatus,
  type StaffOrderAction,
  cancelReasons,
  orderKeys,
  runBulkCommand,
  runOrderCommand,
} from "../api/orders";
import { type CancelRefund, cancelReasonLabel, isPrivilegedCancel } from "../order-board";

export interface CommandInput {
  orderId: string;
  action: StaffOrderAction;
  body?: OrderCommandBody;
}

/**
 * One command on one Order (API 04 §3.2), a new `Idempotency-Key` per attempt. The answer replaces the cached
 * detail and the board reloads; `ORDER_INVALID_TRANSITION` reloads the Order too, so the screen shows its new state.
 */
export function useOrderCommand(branchId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reloadBoard = () => queryClient.invalidateQueries({ queryKey: [...orderKeys.all(branchId), "board"] });
  return useMutation({
    mutationFn: ({ orderId, action, body }: CommandInput) =>
      runOrderCommand(api, branchId, orderId, action, body ?? { override: false }, crypto.randomUUID()),
    onSuccess: (order) => {
      queryClient.setQueryData(orderKeys.detail(branchId, order.orderId), order);
      void reloadBoard();
    },
    onError: (error, { orderId }) => {
      if (errorCode(error) !== "ORDER_INVALID_TRANSITION") return;
      void queryClient.invalidateQueries({ queryKey: orderKeys.detail(branchId, orderId) });
      void reloadBoard();
    },
  });
}

/** A bulk command on the selected Orders; the key is required (API 04 §3.2). */
export function useBulkCommand(branchId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, orderIds }: { action: BulkAction; orderIds: string[] }) =>
      runBulkCommand(api, branchId, action, orderIds, crypto.randomUUID()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: orderKeys.all(branchId) }),
  });
}

export type { BulkResult };

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),480px)] overflow-y-auto overscroll-contain p-6";

interface CancelDialogProps {
  orderCode: string;
  status: OrderStatus;
  busy: boolean;
  error: string | null;
  onCancel: (body: OrderCommandBody) => void;
  /** The verified money the cancel gives back as a Refund (G6), or `null`. */
  refund?: CancelRefund | null;
}

/**
 * D3i screen 30, cancel: a reason from the fixed list; from PREPARING/READY a written reason too. An Order the shop
 * holds money for says the cancel creates a refund of it (G6, D3k OrderCancelPaid). Render in `<Dialog.Root>`.
 */
export function CancelDialog({ orderCode, status, busy, error, onCancel, refund = null }: CancelDialogProps) {
  const privileged = isPrivilegedCancel(status);
  const [reasonCode, setReasonCode] = useState<CancelReason>("CUSTOMER_REQUEST");
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const text = reason.trim();
    if (privileged && !text) {
      setMissing(true);
      return;
    }
    onCancel({ reasonCode, ...(text && { reason: text }), override: false });
  }

  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} aria-label={`Huỷ đơn ${orderCode}`}>
        <Dialog.Title>
          Huỷ đơn <span className="tabular-nums">{orderCode}</span>?
        </Dialog.Title>
        {privileged ? (
          <p role="note" className="rounded-md bg-warning-soft p-3 text-label font-medium">
            Đơn đang pha hoặc đã sẵn sàng: cần quyền huỷ đặc biệt, bắt buộc ghi lý do. Thao tác được ghi nhật ký.
          </p>
        ) : (
          <Dialog.Description>Khách sẽ được báo đơn đã bị huỷ. Thao tác này không hoàn tác được.</Dialog.Description>
        )}
        {refund ? (
          <p role="note" className="rounded-md bg-info-soft p-3 text-label font-medium text-info">
            <CancelRefundNote refund={refund} />
          </p>
        ) : null}
        <fieldset className="grid gap-2">
          <legend className="pb-2 text-label font-semibold">Lý do huỷ</legend>
          {cancelReasons.map((code) => (
            <label key={code} className="flex cursor-pointer items-center gap-2 text-body">
              <input
                type="radio"
                name="reasonCode"
                value={code}
                checked={reasonCode === code}
                onChange={() => setReasonCode(code)}
                className="size-4 accent-matcha-700"
              />
              {cancelReasonLabel(code)}
            </label>
          ))}
        </fieldset>
        <Field.Root>
          <Field.Label>{privileged ? "Ghi rõ lý do (bắt buộc)" : "Ghi thêm (không bắt buộc)"}</Field.Label>
          <Field.Textarea
            name="reason"
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setMissing(false);
            }}
          />
          {missing ? <Field.Error>Ghi rõ lý do huỷ đơn này.</Field.Error> : null}
        </Field.Root>
        {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Giữ đơn</Button>
          </Dialog.Close>
          <Button type="submit" variant="danger" busy={busy}>
            {refund && refund.kind !== "covered" ? "Huỷ đơn và tạo hoàn tiền" : "Huỷ đơn"}
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

/** D3k OrderCancelPaid: what cancelling does with the money the shop holds (G6, API 05 §3.4). */
function CancelRefundNote({ refund }: { refund: CancelRefund }) {
  const money = (amount: number) => <strong className="tabular-nums">{formatVnd(amount)}</strong>;
  const after = " Tiền chưa chuyển lại cho khách ngay.";
  switch (refund.kind) {
    case "unknown":
      return <>Đơn đã có tiền được xác minh. Huỷ đơn sẽ tạo yêu cầu hoàn cho phần chưa có yêu cầu hoàn (nếu còn), chờ người có quyền duyệt.{after}</>;
    case "covered":
      return <>Tiệm đã nhận {money(refund.held)} và đã có yêu cầu hoàn cho toàn bộ số tiền này. Huỷ đơn không tạo thêm yêu cầu hoàn.</>;
    case "amount":
      return (
        <>
          Tiệm đã nhận {money(refund.held)}
          {refund.deposit ? " (tiền cọc)" : ""}. Huỷ đơn sẽ tạo yêu cầu hoàn {money(refund.amount)}
          {refund.amount < refund.held ? " (phần chưa có yêu cầu hoàn)" : ""}, chờ người có quyền duyệt.{after}
        </>
      );
  }
}

interface OverrideDialogProps {
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
}

/** D3i screen 30, mark ready with an unfinished checklist (`ORDER_READY_OVERRIDE`, reason required). In `<Dialog.Root>`. */
export function OverrideDialog({ busy, error, onConfirm }: OverrideDialogProps) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const text = reason.trim();
    if (!text) {
      setMissing(true);
      return;
    }
    onConfirm(text);
  }

  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} aria-label="Báo sẵn sàng khi checklist chưa xong">
        <Dialog.Title>Báo sẵn sàng khi checklist chưa xong?</Dialog.Title>
        <Dialog.Description>
          Còn ly chưa đánh dấu xong. Chỉ người có quyền bỏ qua checklist mới làm được; bắt buộc ghi lý do.
        </Dialog.Description>
        <Field.Root>
          <Field.Label>Lý do (bắt buộc)</Field.Label>
          <Field.Textarea
            name="reason"
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setMissing(false);
            }}
          />
          {missing ? <Field.Error>Ghi lý do báo sẵn sàng khi chưa xong checklist.</Field.Error> : null}
        </Field.Root>
        {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={busy}>
            Báo sẵn sàng
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}
