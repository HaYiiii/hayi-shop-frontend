import { formatBranchDate, formatBranchDayMonth, formatBranchTime, formatVnd } from "@hayi/domain-utils";
import { Button, Card, Dialog, Field, StatusBadge, Table } from "@hayi/ui";
import { type FormEvent, useState } from "react";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import type { BranchPayment, BranchRefund } from "../api/payment-review";
import { type RefundRequestBody, useRequestRefund } from "../api/refunds";
import {
  REFUND_TEXT_MAX,
  type RefundDraft,
  type RefundErrors,
  type RefundFailure,
  refundFailure,
  refundMethod,
  refundMethods,
  refundReason,
  refundReasons,
  refundStatus,
  validateRefund,
} from "../refunds";

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),520px)] overflow-y-auto overscroll-contain p-6";
const optionBox = "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-label font-medium";

interface RefundPanelProps {
  branchId: string;
  payment: BranchPayment;
}

/**
 * D3k screens 38–39 (API 05 §3.4): the Payment's refunds, oldest first, and "Tạo hoàn tiền…" for REFUND_REQUEST
 * (UX only; the server enforces). The list follows the cached Payment, which the Branch stream reloads.
 */
export function RefundPanel({ branchId, payment }: RefundPanelProps) {
  const { permissions } = useWorkspace();
  const canRequest = permissions.has("REFUND_REQUEST") && payment.verifiedNetPaidAmount > 0;
  const request = useRequestRefund(branchId, payment.paymentId);
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<RefundFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function send(body: RefundRequestBody) {
    if (request.isPending) return;
    setFailure(null);
    setNotice(null);
    request.mutate(body, {
      onSuccess: ({ refundId, payment: next }) => {
        const code = next.refunds.find((r) => r.refundId === refundId)?.refundCode;
        setOpen(false);
        setNotice(`Đã tạo yêu cầu hoàn ${formatVnd(body.amount)}${code ? ` (${code})` : ""}. Chờ người có quyền duyệt.`);
      },
      onError: (error) => setFailure(refundFailure(error)),
    });
  }

  return (
    <Card role="region" aria-labelledby="pay-rf" className="gap-3 p-5">
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setFailure(null);
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="pay-rf" className="text-title">
            Hoàn tiền
          </h2>
          {canRequest ? (
            <Dialog.Trigger asChild>
              <Button variant="outline" density="compact" className="ml-auto" onClick={() => setNotice(null)}>
                Tạo hoàn tiền…
              </Button>
            </Dialog.Trigger>
          ) : null}
        </div>
        {open ? <CreateDialog orderCode={payment.orderCode} busy={request.isPending} failure={failure} onCreate={send} /> : null}
      </Dialog.Root>
      {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
      {payment.refunds.length ? (
        <Table.Root aria-label="Các hoàn tiền">
          <Table.Head>
            <Table.Row>
              <Table.HeaderCell>Mã</Table.HeaderCell>
              <Table.HeaderCell numeric>Số tiền</Table.HeaderCell>
              <Table.HeaderCell>Cách hoàn · lý do</Table.HeaderCell>
              <Table.HeaderCell>Trạng thái</Table.HeaderCell>
            </Table.Row>
          </Table.Head>
          <Table.Body>
            {payment.refunds.map((refund) => (
              <RefundRow key={refund.refundId} refund={refund} />
            ))}
          </Table.Body>
        </Table.Root>
      ) : (
        <p className="text-body text-ink-muted">Chưa có hoàn tiền nào. Hoàn một phần được, kể cả khi đơn không huỷ.</p>
      )}
    </Card>
  );
}

/** "12:40", or "14/12 12:40" for another day (Branch time). */
function when(instant: string): string {
  const time = formatBranchTime(instant);
  return formatBranchDate(instant) === formatBranchDate(new Date().toISOString()) ? time : `${formatBranchDayMonth(instant)} ${time}`;
}

function RefundRow({ refund }: { refund: BranchRefund }) {
  const status = refundStatus(refund.status);
  const reason = refundReason(refund.reasonCode);
  return (
    <Table.Row>
      <Table.Cell>
        <span translate="no" className="block font-semibold">
          {refund.refundCode}
        </span>
        <span className="block text-caption text-ink-muted">
          {/* The API gives only the user id; null is the system (Decision G6). */}
          {`${when(refund.createdAt)} · ${refund.requestedByUserId ? "Nhân viên" : "Hệ thống"}`}
        </span>
      </Table.Cell>
      <Table.Cell numeric>{formatVnd(refund.amount)}</Table.Cell>
      <Table.Cell>
        <span className="block">{refundMethod(refund.method)}</span>
        <span className="block text-caption break-words text-ink-muted">{refund.reasonText ? `${reason} · “${refund.reasonText}”` : reason}</span>
      </Table.Cell>
      <Table.Cell>
        <span className="grid justify-items-start gap-0.5">
          <StatusBadge tone={status.tone} dot>
            {status.label}
          </StatusBadge>
          {refund.completedAt ? <span className="text-caption text-ink-muted">{when(refund.completedAt)}</span> : null}
        </span>
      </Table.Cell>
    </Table.Row>
  );
}

interface CreateDialogProps {
  orderCode: string;
  busy: boolean;
  failure: RefundFailure | null;
  onCreate: (body: RefundRequestBody) => void;
}

function CreateDialog({ orderCode, busy, failure, onCreate }: CreateDialogProps) {
  const [draft, setDraft] = useState<RefundDraft>({ amount: "", method: "MANUAL_BANK_TRANSFER", reasonCode: undefined, reasonText: "" });
  const [local, setLocal] = useState<RefundErrors>({});
  // A server failure belongs to the draft it answered: typing again clears it.
  const [answered, setAnswered] = useState<RefundFailure | null>(null);
  const server = failure && failure !== answered ? failure : null;

  const change = (patch: Partial<RefundDraft>, field: keyof RefundErrors) => {
    setDraft((d) => ({ ...d, ...patch }));
    setLocal((l) => ({ ...l, [field]: undefined }));
    setAnswered(failure);
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateRefund(draft);
    if (!result.ok) {
      setLocal(result.errors);
      // Focus the first field in error, in form order.
      const first = (["amount", "reasonCode", "reasonText"] as const).find((f) => result.errors[f]);
      if (first) event.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setLocal({});
    onCreate(result.body);
  }

  const errorOf = (field: keyof RefundErrors) => local[field] ?? (server?.field === field ? server.text : undefined);
  const amountError = errorOf("amount");
  const reasonError = errorOf("reasonCode");
  const textError = errorOf("reasonText");
  const parsed = validateRefund({ ...draft, reasonCode: draft.reasonCode ?? "CUSTOMER_REQUEST", reasonText: "x" });
  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Dialog.Title>
          Tạo hoàn tiền cho đơn <span translate="no">{orderCode}</span>
        </Dialog.Title>
        <Dialog.Description>Yêu cầu chờ người có quyền duyệt; tiền chưa chuyển cho khách ở bước này. Hoàn một phần được.</Dialog.Description>
        <Field.Root>
          <Field.Label>Số tiền hoàn</Field.Label>
          <Field.Input
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            className="tabular-nums"
            value={draft.amount}
            aria-invalid={amountError ? true : undefined}
            onChange={(e) => change({ amount: e.currentTarget.value }, "amount")}
          />
          {amountError ? <Field.Error>{amountError}</Field.Error> : null}
        </Field.Root>
        <fieldset className="grid gap-2">
          <legend className="pb-2 text-label font-semibold">Cách hoàn</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {refundMethods.map((m) => (
              <label key={m.value} className={optionBox}>
                <input
                  type="radio"
                  name="method"
                  value={m.value}
                  checked={draft.method === m.value}
                  onChange={() => change({ method: m.value }, "method")}
                  className="size-5 accent-matcha-700"
                />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="grid gap-2" aria-describedby={reasonError ? "refund-reason-error" : undefined}>
          <legend className="pb-2 text-label font-semibold">Lý do</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {refundReasons.map((r) => (
              <label key={r.value} className={optionBox}>
                <input
                  type="radio"
                  name="reasonCode"
                  value={r.value}
                  checked={draft.reasonCode === r.value}
                  onChange={() => change({ reasonCode: r.value }, "reasonCode")}
                  className="size-5 accent-matcha-700"
                />
                {r.label}
              </label>
            ))}
          </div>
          {reasonError ? (
            <p id="refund-reason-error" role="alert" className="text-caption font-medium text-danger">
              {reasonError}
            </p>
          ) : null}
        </fieldset>
        <Field.Root>
          <Field.Label>
            Ghi rõ <span className="font-normal text-ink-muted">{draft.reasonCode === "OTHER" ? "(bắt buộc khi chọn “Khác”)" : "(không bắt buộc)"}</span>
          </Field.Label>
          <Field.Textarea
            name="reasonText"
            autoComplete="off"
            maxLength={REFUND_TEXT_MAX}
            value={draft.reasonText}
            aria-invalid={textError ? true : undefined}
            onChange={(e) => change({ reasonText: e.currentTarget.value }, "reasonText")}
          />
          {textError ? <Field.Error>{textError}</Field.Error> : null}
        </Field.Root>
        {server && !server.field ? <FormAlert tone="danger">{server.text}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={busy}>
            {parsed.ok ? `Tạo yêu cầu hoàn ${formatVnd(parsed.body.amount)}` : "Tạo yêu cầu hoàn"}
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}
