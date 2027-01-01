import { formatBranchTime, formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field } from "@hayi/ui";
import { type FormEvent, useState } from "react";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { parsePrice } from "../../catalog/product-form";
import { failureReason } from "../../order/order-board";
import { useOrderCommand } from "../../order/components/order-commands";
import { type CollectBody, type PaymentAction, type PaymentHold, usePaymentAction } from "../api/payment-actions";
import type { BranchPayment, BranchPaymentTransaction } from "../api/payment-review";
import { errorCode } from "../../../lib/api";
import { type ActionFailure, actionFailure, branchInputToIso, canReject, canVerify, isLateTransfer, isOpen, isoToBranchInput } from "../payment-actions";
import { outstandingDeposit } from "../payment-review";

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),480px)] overflow-y-auto overscroll-contain p-6";
const REASON_MAX = 500;
/** "Giữ chờ thêm" starts half an hour from now. */
const DEFAULT_HOLD_MS = 30 * 60 * 1000;

type Open = { kind: "reject" } | { kind: "collect"; amount: number } | { kind: "hold" } | null;

/** What verify / collect recorded, shown in place of the form (D3j screen 34 "verifiedOk" / "verifiedUnder"). */
interface Recorded {
  amount: number;
  reference: string | null;
  eligible: boolean;
  missing: number;
  /** A late verify on a cancelled Order (Decision BR3, BR5): the amount of the Refund the system requested, if shown. */
  lateRefund?: number | null;
}

interface PanelProps {
  branchId: string;
  payment: BranchPayment;
  /** The transaction picked in the table. */
  tx: BranchPaymentTransaction | undefined;
}

/**
 * D3j screens 34–35, the actions on a Payment (API 05 §3.2–§3.3): verify the picked transfer, "không thấy tiền",
 * collect at the counter, hold. Buttons follow PAYMENT_VERIFY / PAYMENT_HOLD (UX only). Verify never confirms the
 * Order (Decision C): when the money is enough, "Xác nhận đơn" runs the Order command for a user with ORDER_CONFIRM.
 */
export function PaymentActions({ branchId, payment, tx }: PanelProps) {
  const { permissions } = useWorkspace();
  const canAct = permissions.has("PAYMENT_VERIFY");
  const canHold = permissions.has("PAYMENT_HOLD");
  const action = usePaymentAction(branchId, payment.paymentId);
  const [open, setOpen] = useState<Open>(null);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<{ txId: string | undefined; value: Recorded } | null>(null);

  function send(input: PaymentAction, done: (result: Awaited<ReturnType<typeof action.mutateAsync>>) => void) {
    if (action.isPending) return;
    setFailure(null);
    setNotice(null);
    action.mutate(input, {
      onSuccess: (result) => {
        setOpen(null);
        done(result);
      },
      onError: (error) => setFailure(actionFailure(error)),
    });
  }

  /** A verify belongs to its transfer; a collect (`txId` undefined) belongs to the Payment, whichever row is picked. */
  const record = (txId: string | undefined, amount: number, reference: string | null) => (result: { payment: BranchPayment; orderEligibleForConfirmation?: boolean }) =>
    setRecorded({
      txId,
      value: late
        ? { amount, reference, eligible: false, missing: 0, lateRefund: systemRefund(result.payment) }
        : { amount, reference, eligible: Boolean(result.orderEligibleForConfirmation), missing: outstandingDeposit(result.payment) },
    });

  const closeDialog = () => {
    setOpen(null);
    setFailure(null);
  };

  const shown = recorded && (recorded.txId === undefined || recorded.txId === tx?.transactionId) ? recorded.value : null;
  const open_ = isOpen(payment);
  const late = isLateTransfer(payment);
  const verifiable = canAct && tx && canVerify(tx, payment);
  const rejectable = canAct && tx && canReject(tx, payment);
  const collectAmount = outstandingDeposit(payment) || payment.outstandingAmount;

  if (!canAct && !canHold) return null;
  return (
    <>
      {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
      {shown ? (
        <RecordedResult
          branchId={branchId}
          payment={payment}
          recorded={shown}
          onCollect={() => {
            setFailure(null);
            setOpen({ kind: "collect", amount: shown.missing });
          }}
        />
      ) : verifiable ? (
        <VerifyForm
          key={tx.transactionId}
          tx={tx}
          busy={action.isPending && open === null}
          failure={open === null ? failure : null}
          onVerify={(body) => send({ kind: "verify", transactionId: tx.transactionId, body }, record(tx.transactionId, body.receivedAmount, body.providerReference))}
        />
      ) : null}
      <Dialog.Root open={open !== null} onOpenChange={(next) => (next ? undefined : closeDialog())}>
        <div className="flex flex-wrap gap-2">
          {rejectable ? (
            <Button variant="outline" className="flex-1" onClick={() => setOpen({ kind: "reject" })}>
              Không thấy tiền…
            </Button>
          ) : null}
          {canAct && open_ ? (
            <Button variant="outline" className="flex-1" onClick={() => setOpen({ kind: "collect", amount: collectAmount })}>
              Thu tại quầy…
            </Button>
          ) : null}
          {canHold && open_ ? (
            <Button variant="ghost" className="flex-1" onClick={() => setOpen({ kind: "hold" })}>
              Giữ chờ thêm…
            </Button>
          ) : null}
        </div>
        {open?.kind === "reject" && tx ? (
          <RejectDialog
            code={tx.transactionCode}
            busy={action.isPending}
            failure={failure}
            onReject={(reason) =>
              send({ kind: "reject", transactionId: tx.transactionId, reason }, () =>
                setNotice(`Đã đánh dấu không thấy tiền cho ${tx.transactionCode}. Khách có thể tạo mã QR mới.`),
              )
            }
          />
        ) : null}
        {open?.kind === "collect" ? (
          <CollectDialog
            initialAmount={open.amount}
            busy={action.isPending}
            failure={failure}
            onCollect={(body) => send({ kind: "collect", body }, record(undefined, body.amount, body.providerReference ?? null))}
          />
        ) : null}
        {open?.kind === "hold" ? (
          <HoldDialog busy={action.isPending} failure={failure} onHold={(body) => send({ kind: "hold", body }, () => undefined)} />
        ) : null}
      </Dialog.Root>
      <p className="text-caption text-ink-muted">Xác nhận tiền không tự xác nhận đơn. Mọi thao tác được ghi nhật ký.</p>
    </>
  );
}

/** The Refund the system requested for a late verify (G6, BR3): the newest open `ORDER_CANCELLED` one. */
function systemRefund(payment: BranchPayment): number | null {
  return payment.refunds.findLast((r) => r.reasonCode === "ORDER_CANCELLED" && r.requestedByUserId === null && r.status === "REQUESTED")?.amount ?? null;
}

function RecordedResult({ branchId, payment, recorded, onCollect }: { branchId: string; payment: BranchPayment; recorded: Recorded; onCollect: () => void }) {
  const { permissions } = useWorkspace();
  const confirm = useOrderCommand(branchId);
  const [outcome, setOutcome] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const head = `Đã ghi nhận ${formatVnd(recorded.amount)}`;
  if (recorded.lateRefund !== undefined) {
    return (
      <div role="status" aria-label="Kết quả xác nhận tiền" className="grid gap-2.5 rounded-md bg-warning-soft p-3 text-label">
        <strong className="tabular-nums">{`${head}${recorded.reference ? ` · ${recorded.reference}` : ""}`}</strong>
        <span className="text-body">
          {recorded.lateRefund === null
            ? "Đơn đã huỷ nên không xác nhận đơn. Hệ thống tạo yêu cầu hoàn tiền, xem ở mục Hoàn tiền."
            : `Đơn đã huỷ nên không xác nhận đơn. Hệ thống đã tạo yêu cầu hoàn ${formatVnd(recorded.lateRefund)}, xem ở mục Hoàn tiền.`}
        </span>
      </div>
    );
  }
  const title = recorded.eligible
    ? `${head}${recorded.reference ? ` · ${recorded.reference}` : ""}`
    : `${head} · thiếu ${formatVnd(recorded.missing)}`;
  const canConfirm = recorded.eligible && permissions.has("ORDER_CONFIRM");
  return (
    <div
      role="status"
      aria-label="Kết quả xác nhận tiền"
      className={`grid gap-2.5 rounded-md p-3 text-label ${recorded.eligible ? "bg-success-soft" : "bg-warning-soft"}`}
    >
      <strong className="tabular-nums">{title}</strong>
      <span className="text-body">
        {recorded.eligible
          ? canConfirm
            ? "Đơn đủ điều kiện xác nhận."
            : "Đơn đủ điều kiện xác nhận. Người có quyền xác nhận đơn sẽ xác nhận ở Bảng đơn."
          : "Trả trước chưa đủ nên chưa xác nhận đơn được. Khách có thể chuyển thêm bằng mã QR mới, hoặc thu phần thiếu tại quầy."}
      </span>
      {outcome ? <FormAlert tone={outcome.tone}>{outcome.text}</FormAlert> : null}
      {canConfirm && outcome?.tone !== "success" ? (
        <Button
          className="w-full"
          busy={confirm.isPending}
          onClick={() =>
            confirm.mutate(
              { orderId: payment.orderId, action: "CONFIRM" },
              {
                onSuccess: () => setOutcome({ tone: "success", text: `Đã xác nhận đơn ${payment.orderCode}.` }),
                onError: (e) => setOutcome({ tone: "danger", text: `Chưa xác nhận được đơn: ${failureReason(errorCode(e))}.` }),
              },
            )
          }
        >
          Xác nhận đơn
        </Button>
      ) : null}
      {!recorded.eligible && recorded.missing > 0 && permissions.has("PAYMENT_VERIFY") ? (
        <Button variant="outline" className="w-full" onClick={onCollect}>
          Thu phần thiếu tại quầy…
        </Button>
      ) : null}
    </div>
  );
}

interface VerifyFormProps {
  tx: BranchPaymentTransaction;
  busy: boolean;
  failure: ActionFailure | null;
  onVerify: (body: { receivedAmount: number; providerReference: string; note: string | null }) => void;
}

function VerifyForm({ tx, busy, failure, onVerify }: VerifyFormProps) {
  const [amount, setAmount] = useState(() => formatVnd(tx.amount).replace(/\s*₫$/, ""));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<{ amount?: string; reference?: string }>({});
  // A server refusal for a field stays until that field changes.
  const [stale, setStale] = useState<ActionFailure | null>(null);
  const serverField = failure && failure !== stale && failure.field ? failure : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const received = parsePrice(amount);
    const ref = reference.trim();
    const errors = {
      ...(!received && { amount: "Nhập số tiền thực nhận, lớn hơn 0." }),
      ...(!ref && { reference: "Nhập mã giao dịch ngân hàng." }),
    };
    setLocal(errors);
    if (!received || !ref) return;
    setStale(null);
    onVerify({ receivedAmount: received, providerReference: ref, note: note.trim() || null });
  }

  const amountError = local.amount ?? (serverField?.field === "receivedAmount" ? serverField.text : undefined);
  const referenceError = local.reference ?? (serverField?.field === "providerReference" ? serverField.text : undefined);
  return (
    <form className="grid gap-3" aria-labelledby="pay-verify" onSubmit={submit} noValidate>
      <h2 id="pay-verify" className="text-title">
        Xác nhận tiền cho <span translate="no">{tx.transactionCode}</span>
      </h2>
      <p role="note" className="rounded-md bg-info-soft p-3 text-label font-medium text-info">
        Mở app ngân hàng của tiệm, tìm giao dịch có nội dung{" "}
        <strong translate="no" className="tabular-nums">
          {tx.transactionCode}
        </strong>
        . Nhập đúng số tiền thực nhận.
      </p>
      <Field.Root>
        <Field.Label>Số tiền thực nhận</Field.Label>
        <Field.Input
          name="receivedAmount"
          inputMode="numeric"
          autoComplete="off"
          className="tabular-nums"
          value={amount}
          onChange={(e) => {
            setAmount(e.currentTarget.value);
            setLocal((l) => ({ ...l, amount: undefined }));
            setStale(failure);
          }}
          onBlur={(e) => {
            const value = parsePrice(e.currentTarget.value);
            if (value !== null) setAmount(formatVnd(value).replace(/\s*₫$/, ""));
          }}
        />
        {amountError ? <Field.Error>{amountError}</Field.Error> : <Field.Hint>Nhận thiếu hoặc dư vẫn ghi đúng số thực nhận.</Field.Hint>}
      </Field.Root>
      <Field.Root>
        <Field.Label>Mã giao dịch ngân hàng</Field.Label>
        <Field.Input
          name="providerReference"
          autoComplete="off"
          spellCheck={false}
          translate="no"
          maxLength={100}
          className="tabular-nums"
          value={reference}
          onChange={(e) => {
            setReference(e.currentTarget.value);
            setLocal((l) => ({ ...l, reference: undefined }));
            setStale(failure);
          }}
        />
        {referenceError ? <Field.Error>{referenceError}</Field.Error> : <Field.Hint>Mỗi mã chỉ dùng cho một lần xác nhận.</Field.Hint>}
      </Field.Root>
      <Field.Root>
        <Field.Label>
          Ghi chú <span className="font-normal text-ink-muted">(không bắt buộc)</span>
        </Field.Label>
        <Field.Textarea name="note" maxLength={REASON_MAX} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      </Field.Root>
      {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
      <Button type="submit" className="w-full" busy={busy}>
        Xác nhận đã nhận tiền
      </Button>
    </form>
  );
}

interface ReasonDialogProps {
  busy: boolean;
  failure: ActionFailure | null;
}

function RejectDialog({ code, busy, failure, onReject }: ReasonDialogProps & { code: string; onReject: (reason: string) => void }) {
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
    onReject(text);
  }
  const reasonError = missing ? "Ghi lý do không thấy tiền." : failure?.field === "reason" ? failure.text : undefined;
  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Dialog.Title>
          Không thấy khoản chuyển <span translate="no">{code}</span>?
        </Dialog.Title>
        <Dialog.Description>Giao dịch chuyển sang “không thành công”. Khách thấy thông báo và có thể tạo mã QR mới. Đơn chưa bị huỷ.</Dialog.Description>
        <Field.Root>
          <Field.Label>Lý do (bắt buộc)</Field.Label>
          <Field.Textarea
            name="reason"
            maxLength={REASON_MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setMissing(false);
            }}
          />
          {reasonError ? <Field.Error>{reasonError}</Field.Error> : null}
        </Field.Root>
        {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" variant="danger" busy={busy}>
            Đánh dấu không thấy tiền
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

const collectMethods: { value: CollectBody["method"]; label: string }[] = [
  { value: "PAY_AT_STORE", label: "Tiền mặt hoặc thẻ tại quầy" },
  { value: "MANUAL_QR_TRANSFER", label: "Chuyển khoản ngoài mã QR của app" },
];

function CollectDialog({ initialAmount, busy, failure, onCollect }: ReasonDialogProps & { initialAmount: number; onCollect: (body: CollectBody) => void }) {
  const [method, setMethod] = useState<CollectBody["method"]>("PAY_AT_STORE");
  const [amount, setAmount] = useState(() => (initialAmount > 0 ? formatVnd(initialAmount).replace(/\s*₫$/, "") : ""));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<{ amount?: string; reference?: string }>({});
  const transfer = method === "MANUAL_QR_TRANSFER";
  const parsed = parsePrice(amount);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const ref = reference.trim();
    const errors = {
      ...(!parsed && { amount: "Nhập số tiền thu, lớn hơn 0." }),
      ...(transfer && !ref && { reference: "Nhập mã giao dịch ngân hàng." }),
    };
    setLocal(errors);
    if (!parsed || (transfer && !ref)) return;
    onCollect({ method, amount: parsed, providerReference: ref || null, note: note.trim() || null });
  }

  const amountError = local.amount ?? (failure?.field === "amount" ? failure.text : undefined);
  const referenceError = local.reference ?? (failure?.field === "providerReference" ? failure.text : undefined);
  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Dialog.Title>Thu tiền tại quầy</Dialog.Title>
        <fieldset className="grid gap-2">
          <legend className="pb-2 text-label font-semibold">Cách khách trả</legend>
          {collectMethods.map((m) => (
            <label key={m.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-label font-medium">
              <input
                type="radio"
                name="method"
                value={m.value}
                checked={method === m.value}
                onChange={() => {
                  setMethod(m.value);
                  setLocal((l) => ({ ...l, reference: undefined }));
                }}
                className="size-5 accent-matcha-700"
              />
              {m.label}
            </label>
          ))}
        </fieldset>
        <Field.Root>
          <Field.Label>Số tiền thu</Field.Label>
          <Field.Input
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            className="tabular-nums"
            value={amount}
            onChange={(e) => {
              setAmount(e.currentTarget.value);
              setLocal((l) => ({ ...l, amount: undefined }));
            }}
          />
          {amountError ? <Field.Error>{amountError}</Field.Error> : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>
            Mã giao dịch <span className="font-normal text-ink-muted">{transfer ? "(bắt buộc khi chuyển khoản)" : "(không bắt buộc)"}</span>
          </Field.Label>
          <Field.Input
            name="providerReference"
            autoComplete="off"
            spellCheck={false}
            translate="no"
            maxLength={100}
            value={reference}
            onChange={(e) => {
              setReference(e.currentTarget.value);
              setLocal((l) => ({ ...l, reference: undefined }));
            }}
          />
          {referenceError ? <Field.Error>{referenceError}</Field.Error> : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>
            Ghi chú <span className="font-normal text-ink-muted">(không bắt buộc)</span>
          </Field.Label>
          <Field.Textarea name="note" maxLength={REASON_MAX} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        </Field.Root>
        {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={busy}>
            {parsed ? `Ghi nhận đã thu ${formatVnd(parsed)}` : "Ghi nhận đã thu"}
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

function HoldDialog({ busy, failure, onHold }: ReasonDialogProps & { onHold: (body: { reason: string; holdUntil: string }) => void }) {
  const [until, setUntil] = useState(() => isoToBranchInput(new Date(Date.now() + DEFAULT_HOLD_MS).toISOString()));
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<{ until?: string; reason?: string }>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const holdUntil = branchInputToIso(until);
    const text = reason.trim();
    const errors = {
      ...(!holdUntil && { until: "Chọn ngày và giờ giữ đến." }),
      ...(!text && { reason: "Ghi lý do giữ." }),
    };
    setLocal(errors);
    if (!holdUntil || !text) return;
    onHold({ reason: text, holdUntil });
  }

  const untilError = local.until ?? (failure?.field === "holdUntil" ? failure.text : undefined);
  const reasonError = local.reason ?? (failure?.field === "reason" ? failure.text : undefined);
  return (
    <Dialog.Content className={dialogBox}>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Dialog.Title>Giữ chờ thêm</Dialog.Title>
        <Dialog.Description>Trong lúc giữ, đơn không bị tự huỷ vì quá hạn. Hết giờ giữ, đơn quay lại “Cần xem lại”.</Dialog.Description>
        <Field.Root>
          <Field.Label>Giữ đến</Field.Label>
          <Field.Input
            name="holdUntil"
            type="datetime-local"
            className="tabular-nums"
            value={until}
            onChange={(e) => {
              setUntil(e.currentTarget.value);
              setLocal((l) => ({ ...l, until: undefined }));
            }}
          />
          {untilError ? <Field.Error>{untilError}</Field.Error> : <Field.Hint>Giờ của chi nhánh. Không nên quá giờ lấy của đơn.</Field.Hint>}
        </Field.Root>
        <Field.Root>
          <Field.Label>Lý do (bắt buộc)</Field.Label>
          <Field.Textarea
            name="reason"
            maxLength={REASON_MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setLocal((l) => ({ ...l, reason: undefined }));
            }}
          />
          {reasonError ? <Field.Error>{reasonError}</Field.Error> : null}
        </Field.Root>
        {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={busy}>
            Giữ đơn
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

/** D3j screen 35 "held": the active holds (Decision BJ), each with "Bỏ giữ" for PAYMENT_HOLD. */
export function HoldBanner({ branchId, payment }: { branchId: string; payment: BranchPayment }) {
  const { permissions } = useWorkspace();
  const action = usePaymentAction(branchId, payment.paymentId);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const release = (hold: PaymentHold) =>
    action.mutate(
      { kind: "release", holdId: hold.holdId },
      {
        onSuccess: () => setMessage({ tone: "success", text: "Đã bỏ giữ. Đơn lại có thể bị tự huỷ khi quá hạn." }),
        onError: (e) => setMessage({ tone: "danger", text: actionFailure(e).text }),
      },
    );

  return (
    <>
      {message ? <FormAlert tone={message.tone}>{message.text}</FormAlert> : null}
      {payment.holds.length ? (
        <div role="status" aria-label="Đang giữ" className="grid gap-2">
          {payment.holds.map((hold) => (
            <div key={hold.holdId} className="flex flex-wrap items-center gap-3 rounded-md bg-info-soft px-3.5 py-3 text-label font-medium text-info">
              <span className="min-w-0 flex-1">
                Đang giữ đến <strong className="tabular-nums">{formatBranchTime(hold.holdUntil)}</strong>: “{hold.reason}”. Đơn không bị tự huỷ trong lúc giữ.
              </span>
              {permissions.has("PAYMENT_HOLD") ? (
                <Button variant="outline" density="compact" busy={action.isPending} onClick={() => release(hold)}>
                  Bỏ giữ
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
