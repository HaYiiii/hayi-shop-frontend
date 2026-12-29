import { formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field } from "@hayi/ui";
import { type FormEvent, type ReactNode, useState } from "react";
import { FormAlert } from "../../../lib/form-alert";
import type { BranchPayment, BranchRefund } from "../api/payment-review";
import type { RefundDecision } from "../api/refunds";
import {
  type AdjustDraft,
  type DecisionErrors,
  type DecisionFailure,
  REFUND_TEXT_MAX,
  type RefundDecisionKind,
  type RefundMethod,
  refundMethod,
  refundMethods,
  refundReason,
  refundRequester,
  refundTime,
  validateAdjust,
  validateReject,
} from "../refunds";

const verbs: Record<RefundDecisionKind, string> = { approve: "duyệt", adjust: "sửa", reject: "từ chối" };

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),480px)] overflow-y-auto overscroll-contain p-6";

interface DecisionDialogProps {
  kind: RefundDecisionKind;
  /** The refund as the live Payment has it now. */
  refund: BranchRefund;
  /** Its amount when the dialog opened: a difference means someone adjusted it meanwhile. */
  openedAmount: number;
  /** Its method when the dialog opened (BK9): a difference means someone changed it meanwhile. */
  openedMethod: RefundMethod;
  payment: BranchPayment;
  meId: string;
  busy: boolean;
  /** The server's answer to the last attempt; a conflict never reaches here (the panel shows it). */
  failure: DecisionFailure | null;
  onDecide: (decision: RefundDecision) => void;
}

/** D3k screen 40: the content of the approve / adjust / reject dialog. Render it inside an open `Dialog.Root`. */
export function DecisionDialog(props: DecisionDialogProps) {
  const { kind, refund, openedAmount, openedMethod } = props;
  // What a colleague changed while this dialog was open (the Payment reloaded from the stream or after a 412).
  const changes = [
    refund.amount !== openedAmount ? `số tiền từ ${formatVnd(openedAmount)} thành ${formatVnd(refund.amount)}` : null,
    refund.method !== openedMethod ? `cách hoàn từ “${refundMethod(openedMethod)}” thành “${refundMethod(refund.method)}”` : null,
  ].filter(Boolean);
  return (
    <Dialog.Content className={dialogBox}>
      {changes.length ? (
        <div className="mb-4">
          <FormAlert tone="warning">{`Vừa có người sửa ${changes.join(" và ")}. Kiểm tra lại trước khi ${verbs[kind]}.`}</FormAlert>
        </div>
      ) : null}
      {kind === "approve" ? <ApproveForm {...props} /> : props.kind === "adjust" ? <AdjustForm {...props} /> : <RejectForm {...props} />}
    </Dialog.Content>
  );
}

function ApproveForm({ refund, payment, meId, busy, failure, onDecide }: DecisionDialogProps) {
  const self = refund.requestedByUserId === meId;
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onDecide({ kind: "approve", refundId: refund.refundId });
      }}
    >
      <Dialog.Title>{`Duyệt hoàn ${formatVnd(refund.amount)}?`}</Dialog.Title>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-body">
        <Row label="Mã">
          <span translate="no">{refund.refundCode}</span>
        </Row>
        <Row label="Cách hoàn">{refundMethod(refund.method)}</Row>
        <Row label="Lý do">{refundReason(refund.reasonCode)}</Row>
        <Row label="Người tạo">{`${refundRequester(refund, meId)} · ${refundTime(refund.createdAt)}`}</Row>
        <Row label="Đã xác minh · đã hoàn">{`${formatVnd(payment.verifiedNetPaidAmount)} · ${formatVnd(payment.refundedAmount)}`}</Row>
      </dl>
      {self ? (
        <p className="rounded-md bg-sunken px-3 py-2 text-caption text-ink">
          Bạn là người tạo yêu cầu này. Bạn được tự duyệt vì có quyền duyệt hoàn tiền; nhật ký ghi “tự duyệt” để quản lý kiểm tra sau.
        </p>
      ) : null}
      <Dialog.Description>
        Bước tiếp theo bạn cần xác thực lại (mã 2 lớp hoặc mật khẩu). Sau khi duyệt, người xử lý chuyển tiền cho khách rồi bấm “Đã hoàn”.
      </Dialog.Description>
      {failure ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
      <Actions busy={busy} submit="Duyệt hoàn tiền" />
    </form>
  );
}

function AdjustForm({ refund, busy, failure, onDecide }: DecisionDialogProps) {
  const [draft, setDraft] = useState<AdjustDraft>(() => ({ amount: formatVnd(refund.amount).replace(/\s*₫$/, ""), reason: "" }));
  const errors = useDecisionErrors(failure);
  const parsed = validateAdjust({ ...draft, reason: "x" });
  const system = refund.requestedByUserId === null && refund.reasonCode === "ORDER_CANCELLED";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateAdjust(draft, refund.method);
    if (!result.ok) return errors.reject(event.currentTarget, result.errors);
    errors.clear();
    onDecide({ kind: "adjust", refundId: refund.refundId, body: result.body });
  }

  const change = (patch: Partial<typeof draft>, field: keyof DecisionErrors) => {
    setDraft((d) => ({ ...d, ...patch }));
    errors.touch(field);
  };
  const amountError = errors.of("amount");
  const reasonError = errors.of("reason");
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Dialog.Title>
        Sửa số tiền hoàn <span translate="no">{refund.refundCode}</span>
      </Dialog.Title>
      <Dialog.Description>
        {system
          ? `Hệ thống tạo khi huỷ đơn, mặc định hoàn toàn bộ ${formatVnd(refund.amount)}. Chỉ sửa được khi còn “Chờ duyệt”, ví dụ khi chính sách cho giữ lại một phần.`
          : `Đang là ${formatVnd(refund.amount)}. Chỉ sửa được khi còn “Chờ duyệt”.`}
      </Dialog.Description>
      <Field.Root>
        <Field.Label>Số tiền hoàn mới</Field.Label>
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
      {/* Decision BK9: the method may change while the refund waits for approval. */}
      <fieldset className="grid gap-2">
        <legend className="pb-2 text-label font-semibold">Cách hoàn</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {refundMethods.map((m) => (
            <label key={m.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-label font-medium">
              <input
                type="radio"
                name="method"
                value={m.value}
                checked={(draft.method ?? refund.method) === m.value}
                onChange={() => setDraft((d) => ({ ...d, method: m.value }))}
                className="size-5 accent-matcha-700"
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>
      <ReasonField label="Lý do sửa" value={draft.reason} error={reasonError} onChange={(reason) => change({ reason }, "reason")} />
      {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
      <Actions busy={busy} submit={parsed.ok && parsed.body.amount ? `Lưu số tiền ${formatVnd(parsed.body.amount)}` : "Lưu số tiền"} />
    </form>
  );
}

function RejectForm({ refund, busy, failure, onDecide }: DecisionDialogProps) {
  const [reason, setReason] = useState("");
  const errors = useDecisionErrors(failure);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateReject({ reason });
    if (!result.ok) return errors.reject(event.currentTarget, result.errors);
    errors.clear();
    onDecide({ kind: "reject", refundId: refund.refundId, body: result.body });
  }

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Dialog.Title>{`Từ chối hoàn ${formatVnd(refund.amount)}?`}</Dialog.Title>
      <Dialog.Description>Yêu cầu chuyển sang “Đã từ chối” và không hoàn tiền. Số tiền này lại có thể hoàn bằng một yêu cầu mới.</Dialog.Description>
      <ReasonField
        label="Lý do"
        value={reason}
        error={errors.of("reason")}
        onChange={(next) => {
          setReason(next);
          errors.touch("reason");
        }}
      />
      {failure && !failure.field ? <FormAlert tone="danger">{failure.text}</FormAlert> : null}
      <Actions busy={busy} submit="Từ chối hoàn tiền" danger />
    </form>
  );
}

/** Local errors from the last submit, else the server's error for that field until the field changes. */
function useDecisionErrors(failure: DecisionFailure | null) {
  const [local, setLocal] = useState<DecisionErrors>({});
  const [answered, setAnswered] = useState<DecisionFailure | null>(null);
  const server = failure && failure !== answered ? failure : null;
  return {
    of: (field: keyof DecisionErrors) => local[field] ?? (server?.field === field ? server.text : undefined),
    touch: (field: keyof DecisionErrors) => {
      setLocal((l) => ({ ...l, [field]: undefined }));
      setAnswered(failure);
    },
    clear: () => setLocal({}),
    /** Show the errors and focus the first field in error, in form order. */
    reject: (form: HTMLFormElement, errors: DecisionErrors) => {
      setLocal(errors);
      const first = (["amount", "reason"] as const).find((f) => errors[f]);
      if (first) form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    },
  };
}

export function ReasonField({ label, value, error, onChange }: { label: string; value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <Field.Root>
      <Field.Label>
        {label} <span className="font-normal text-ink-muted">(bắt buộc)</span>
      </Field.Label>
      <Field.Textarea
        name="reason"
        autoComplete="off"
        maxLength={REFUND_TEXT_MAX}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      {error ? <Field.Error>{error}</Field.Error> : null}
    </Field.Root>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="m-0 text-right tabular-nums">{children}</dd>
    </>
  );
}

export function Actions({ busy, submit, danger = false }: { busy: boolean; submit: string; danger?: boolean }) {
  return (
    <Dialog.Actions>
      <Dialog.Close asChild>
        <Button variant="outline">Quay lại</Button>
      </Dialog.Close>
      <Button type="submit" variant={danger ? "danger" : "primary"} busy={busy}>
        {submit}
      </Button>
    </Dialog.Actions>
  );
}
