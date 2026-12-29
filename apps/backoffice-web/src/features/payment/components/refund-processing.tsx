import { formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field, cn } from "@hayi/ui";
import { type DragEvent, type FormEvent, useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useUpload } from "../../storage/use-upload";
import { type BranchRefund, refundEvidenceLinkQuery } from "../api/payment-review";
import type { RefundDecision } from "../api/refunds";
import {
  EVIDENCE_ACCEPT,
  PROVIDER_REFERENCE_MAX,
  type ProcessErrors,
  type ProcessFailure,
  type RefundProcessKind,
  type UploadedEvidence,
  checkEvidenceFile,
  evidenceUploadText,
  fileSize,
  validateComplete,
  validateFail,
} from "../refunds";
import { Actions, ReasonField } from "./refund-decisions";

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),520px)] overflow-y-auto overscroll-contain p-6";

interface ProcessDialogProps {
  kind: RefundProcessKind;
  /** The refund as the live Payment has it now (`PROCESSING`). */
  refund: BranchRefund;
  busy: boolean;
  /** The server's answer to the last attempt; a conflict never reaches here (the panel shows it). */
  failure: ProcessFailure | null;
  onDecide: (decision: RefundDecision) => void;
}

/** D3k screen 40 (BK7): the content of the complete / fail dialog. Render it inside an open `Dialog.Root`. */
export function ProcessDialog(props: ProcessDialogProps) {
  return <Dialog.Content className={dialogBox}>{props.kind === "complete" ? <CompleteForm {...props} /> : <FailForm {...props} />}</Dialog.Content>;
}

/** Local errors from the last submit, else the server's error for that field until the user changes it. */
function useProcessErrors(failure: ProcessFailure | null) {
  const [local, setLocal] = useState<ProcessErrors>({});
  const [answered, setAnswered] = useState<ProcessFailure | null>(null);
  const server = failure && failure !== answered ? failure : null;
  return {
    server,
    of: (field: keyof ProcessErrors) => local[field] ?? (server?.field === field ? server.text : undefined),
    touch: (field: keyof ProcessErrors) => {
      setLocal((l) => ({ ...l, [field]: undefined }));
      setAnswered(failure);
    },
    clear: () => setLocal({}),
    /** Show the errors and focus the first field in error, in form order. */
    reject: (form: HTMLFormElement, errors: ProcessErrors) => {
      setLocal(errors);
      const first = (["providerReference", "evidence", "reason"] as const).find((f) => errors[f]);
      if (first) form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    },
  };
}

function CompleteForm({ refund, busy, failure, onDecide }: ProcessDialogProps) {
  const [reference, setReference] = useState(refund.providerReference ?? "");
  const [picked, setPicked] = useState<UploadedEvidence | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { uploading, upload, cancel } = useUpload("REFUND_EVIDENCE");
  const errors = useProcessErrors(failure);
  // Closing the dialog stops an upload in flight.
  useEffect(() => cancel, [cancel]);
  // The server would not use this evidence (400 NOT_USABLE): it is gone until another file is picked.
  const evidence = errors.server?.field === "evidence" ? null : picked;
  const cash = refund.method === "CASH";

  async function pick(file: File) {
    // Picking replaces the kept file at once: a refused pick must not bring back one the server refused (NOT_USABLE).
    setPicked(null);
    setUploadError(null);
    errors.touch("evidence");
    const checked = checkEvidenceFile(file);
    if (!checked.ok) return setUploadError(checked.message);
    try {
      const stored = await upload(file, checked.contentType);
      setPicked({ storedObjectId: stored.storedObjectId, name: file.name, sizeBytes: stored.sizeBytes });
    } catch (error) {
      setUploadError(evidenceUploadText(error, file.name));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || uploading) return;
    const result = validateComplete({ method: refund.method, providerReference: reference, evidence });
    if (!result.ok) return errors.reject(event.currentTarget, result.errors);
    errors.clear();
    onDecide({ kind: "complete", refundId: refund.refundId, body: result.body });
  }

  const referenceError = errors.of("providerReference");
  const evidenceError = uploadError ?? errors.of("evidence");
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Dialog.Title>{`Xác nhận đã hoàn ${formatVnd(refund.amount)}`}</Dialog.Title>
      <Dialog.Description>
        Chỉ bấm khi tiền đã chuyển cho khách. Bước này không hoàn tác; số đã hoàn được trừ vào doanh thu ngày hôm nay.
      </Dialog.Description>
      <Field.Root>
        <Field.Label>
          Mã giao dịch ngân hàng{cash ? <span className="font-normal text-ink-muted"> (không bắt buộc)</span> : null}
        </Field.Label>
        <Field.Input
          name="providerReference"
          autoComplete="off"
          spellCheck={false}
          translate="no"
          maxLength={PROVIDER_REFERENCE_MAX}
          value={reference}
          aria-invalid={referenceError ? true : undefined}
          onChange={(e) => {
            setReference(e.currentTarget.value);
            errors.touch("providerReference");
          }}
        />
        {referenceError ? <Field.Error>{referenceError}</Field.Error> : <Field.Hint>Tiền mặt tại quầy: ghi số phiếu chi.</Field.Hint>}
      </Field.Root>
      <EvidenceField evidence={evidence} uploading={uploading} error={evidenceError} onFile={(file) => void pick(file)} onCancel={cancel} />
      {errors.server && !errors.server.field ? <FormAlert tone="danger">{errors.server.text}</FormAlert> : null}
      <Dialog.Actions>
        <Dialog.Close asChild>
          <Button variant="outline">Quay lại</Button>
        </Dialog.Close>
        {uploading ? (
          // Kept focusable and announced, unlike `disabled`; submit ignores it while the upload runs.
          <Button type="submit" aria-disabled="true">
            Đợi tải xong chứng từ…
          </Button>
        ) : (
          <Button type="submit" busy={busy}>
            Xác nhận đã hoàn
          </Button>
        )}
      </Dialog.Actions>
    </form>
  );
}

interface EvidenceFieldProps {
  evidence: UploadedEvidence | null;
  uploading: ReturnType<typeof useUpload>["uploading"];
  error: string | null | undefined;
  onFile: (file: File) => void;
  onCancel: () => void;
}

/** D3k screen 40 "Chứng từ hoàn tiền": drop zone or "Chọn tệp", the file while it uploads, then the file kept. */
function EvidenceField({ evidence, uploading, error, onFile, onCancel }: EvidenceFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const [over, setOver] = useState(false);
  const percent = uploading ? Math.round(uploading.progress * 100) : 0;

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file && !uploading) onFile(file);
  }

  return (
    <fieldset className="grid gap-2" aria-describedby={error ? errorId : undefined}>
      <legend className="pb-2 text-label font-semibold">Chứng từ hoàn tiền</legend>
      {uploading ? (
        <div className="grid gap-2 rounded-lg border border-line bg-paper p-3">
          <p translate="no" className="text-label break-all">
            {uploading.fileName}
          </p>
          <div
            role="progressbar"
            aria-label="Đang tải chứng từ"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 w-full overflow-hidden rounded-full bg-sunken"
          >
            <div className="h-full bg-matcha-700 transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="text-caption text-ink-muted tabular-nums">{uploading.checking ? "Đang kiểm tra tệp…" : `Đang tải ${percent}%`}</p>
          {uploading.checking ? null : (
            <Button variant="ghost" density="compact" className="justify-self-start" onClick={onCancel}>
              Huỷ tải
            </Button>
          )}
        </div>
      ) : null}
      {evidence && !uploading ? (
        <p className="rounded-md bg-sunken px-3 py-2 text-label">
          <span translate="no" className="break-all">
            {evidence.name}
          </span>
          <span className="text-ink-muted tabular-nums">{` · ${fileSize(evidence.sizeBytes)}`}</span>
        </p>
      ) : null}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "grid place-items-center gap-2 rounded-lg border-2 border-dashed border-line-strong p-4 text-center transition-colors",
          over && "border-matcha-700 bg-matcha-50",
          uploading && "hidden",
        )}
      >
        <span className="text-caption text-ink-muted">Ảnh hoặc PDF, tối đa 5 MB (jpg, png, webp, pdf)</span>
        <label
          htmlFor={inputId}
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line-strong px-4 text-label font-semibold",
            "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
          )}
        >
          {evidence ? "Chọn tệp khác" : "Chọn tệp"}
          <input
            id={inputId}
            name="evidence"
            type="file"
            accept={EVIDENCE_ACCEPT}
            disabled={uploading !== null}
            aria-invalid={error ? true : undefined}
            className="sr-only"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              // The same file can be picked again after an error.
              e.currentTarget.value = "";
              if (file) onFile(file);
            }}
          />
        </label>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-caption font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function FailForm({ refund, busy, failure, onDecide }: ProcessDialogProps) {
  const [reason, setReason] = useState("");
  const errors = useProcessErrors(failure);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateFail({ reason });
    if (!result.ok) return errors.reject(event.currentTarget, result.errors);
    errors.clear();
    onDecide({ kind: "fail", refundId: refund.refundId, body: result.body });
  }

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Dialog.Title>{`Không hoàn được ${formatVnd(refund.amount)}?`}</Dialog.Title>
      <Dialog.Description>
        Hoàn tiền chuyển sang “Không hoàn được”. Khách chưa nhận tiền; tiệm cần liên hệ khách và tạo yêu cầu mới.
      </Dialog.Description>
      <ReasonField
        label="Lý do"
        value={reason}
        error={errors.of("reason")}
        onChange={(next) => {
          setReason(next);
          errors.touch("reason");
        }}
      />
      {errors.server && !errors.server.field ? <FormAlert tone="danger">{errors.server.text}</FormAlert> : null}
      <Actions busy={busy} submit="Đánh dấu không hoàn được" danger />
    </form>
  );
}

/**
 * The button that asked for the link is gone once it shows, so focus fell to the page: move it to the link, once (a
 * stable ref). Focus that went elsewhere meanwhile (a dialog, another field) stays there.
 */
const focusOnMount = (node: HTMLAnchorElement | null) => {
  if (node && (document.activeElement === null || document.activeElement === document.body)) node.focus();
};

interface RefundEvidenceLinkProps {
  branchId: string;
  paymentId: string;
  refundId: string;
}

/**
 * "Xem chứng từ" on a completed refund with evidence (BE #203): the signed link is asked for only on click (each ask
 * is a view), then kept fresh while shown. Private evidence never gets a preview here, only the link.
 */
export function RefundEvidenceLink({ branchId, paymentId, refundId }: RefundEvidenceLinkProps) {
  const api = useApi();
  const [wanted, setWanted] = useState(false);
  const link = useQuery(refundEvidenceLinkQuery(api, branchId, paymentId, refundId, wanted));
  if (!wanted)
    return (
      <Button variant="ghost" density="compact" className="justify-self-start" onClick={() => setWanted(true)}>
        Xem chứng từ
      </Button>
    );
  if (link.error && !link.data) {
    if (errorCode(link.error) === "PAYMENT_EVIDENCE_NOT_FOUND")
      return (
        <span role="alert" className="text-caption text-danger">
          Không còn chứng từ cho hoàn tiền này.
        </span>
      );
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span role="alert" className="text-caption text-danger">
          Chưa mở được chứng từ.
        </span>
        <Button variant="outline" density="compact" busy={link.isFetching} onClick={() => void link.refetch()}>
          Thử lại
        </Button>
      </span>
    );
  }
  if (!link.data)
    return (
      <span role="status" className="text-caption text-ink-muted">
        Đang lấy liên kết…
      </span>
    );
  return (
    <a
      ref={focusOnMount}
      href={link.data.url}
      target="_blank"
      rel="noreferrer"
      className="text-caption font-semibold text-matcha-700 underline-offset-2 hover:underline"
    >
      Mở chứng từ<span className="sr-only"> (mở cửa sổ mới)</span>
      <span className="font-normal text-ink-muted"> · liên kết tạm 5 phút</span>
    </a>
  );
}
