import { StorageUploadError } from "@hayi/api-client";
import { Button } from "@hayi/ui";
import { useEffect, useId, useState } from "react";
import { errorCode } from "../../../lib/api";
import type { UploadMimeType } from "../../storage/api/uploads";
import { UnusableUploadError, useUpload } from "../../storage/use-upload";

const TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_BYTES = 5 * 1024 * 1024;

function uploadText(error: unknown, name: string): string | null {
  if (error instanceof StorageUploadError && error.kind === "aborted") return null;
  if (error instanceof UnusableUploadError) return `Tệp “${name}” không dùng được. Chọn tệp khác.`;
  if (errorCode(error) === "UPLOAD_MIME_MISMATCH") return `Tệp “${name}” không đúng định dạng đã chọn. Chọn tệp khác.`;
  if (errorCode(error) === "UPLOAD_TOO_LARGE") return `Tệp “${name}” lớn hơn 5 MB. Chọn tệp khác.`;
  if (errorCode(error) === "PERMISSION_DENIED") return "Bạn không có quyền tải ảnh hoá đơn.";
  return `Chưa tải được “${name}”. Chọn lại tệp để thử lại.`;
}

/**
 * The receipt chosen on the form. `value` is what to send as `receiptObjectId`: `undefined` keeps what the entry
 * has (nothing, for a new one), `null` removes it.
 */
export function useReceipt(storedId: string | null) {
  const { uploading, upload, cancel } = useUpload("EXPENSE_RECEIPT");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closing the dialog stops an upload in flight.
  useEffect(() => cancel, [cancel]);

  function reset() {
    cancel();
    setPicked(null);
    setRemoved(false);
    setError(null);
  }

  async function pick(file: File) {
    setError(null);
    if (!TYPES.includes(file.type) || file.size > MAX_BYTES) {
      setError(`“${file.name}”: chỉ nhận JPEG, PNG, WebP, PDF, tối đa 5 MB.`);
      return;
    }
    try {
      const stored = await upload(file, file.type as UploadMimeType);
      setPicked({ id: stored.storedObjectId, name: file.name });
    } catch (failure) {
      setError(uploadText(failure, file.name));
    }
  }

  /** Drops the file just picked; with none picked, removes the entry's own. */
  function remove() {
    setError(null);
    if (picked) setPicked(null);
    else setRemoved(storedId !== null);
  }

  const value = picked ? picked.id : removed ? null : undefined;
  const name = picked ? picked.name : !removed && storedId !== null ? "Ảnh hoá đơn đang lưu" : null;
  return { value, name, uploading, error, pick, remove, cancel, reset };
}

interface ReceiptFieldProps {
  receipt: ReturnType<typeof useReceipt>;
  serverError: string | undefined;
  /** Another file was picked or the file was removed: what the server said about the old one no longer holds. */
  onChange: () => void;
}

export function ReceiptField({ receipt, serverError, onChange }: ReceiptFieldProps) {
  const inputId = useId();
  const { uploading, name } = receipt;
  const error = receipt.error ?? serverError;
  const percent = uploading ? Math.round(uploading.progress * 100) : 0;

  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className="mb-2 text-label text-ink">Ảnh hoá đơn (tuỳ chọn)</legend>
      {uploading ? (
        <div className="grid gap-2 rounded-md border border-line p-3">
          <p translate="no" className="text-label break-all">
            {uploading.fileName}
          </p>
          <progress aria-label="Đang tải ảnh hoá đơn" max={100} value={percent} className="h-2 w-full accent-matcha-700" />
          <p className="text-caption text-ink-muted tabular-nums">{uploading.checking ? "Đang kiểm tra tệp…" : `Đang tải ${percent}%`}</p>
          {uploading.checking ? null : (
            <Button type="button" variant="ghost" density="compact" className="justify-self-start" onClick={receipt.cancel}>
              Huỷ tải
            </Button>
          )}
        </div>
      ) : (
        <div className="grid justify-items-start gap-2 rounded-md border border-dashed border-line-strong p-3">
          {name ? (
            <div className="flex flex-wrap items-center gap-2">
              <span translate="no" className="text-body break-all">
                {name}
              </span>
              <Button type="button" variant="ghost" density="compact" onClick={() => {
                  onChange();
                  receipt.remove();
                }}>
                Gỡ ảnh
              </Button>
            </div>
          ) : null}
          {/* The native button reads in the browser's language, so the input is hidden behind a Vietnamese label. */}
          <input
            id={inputId}
            type="file"
            accept={TYPES.join(",")}
            className="peer sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Picking the same file again must retry it.
              event.target.value = "";
              if (!file) return;
              onChange();
              void receipt.pick(file);
            }}
          />
          <label
            htmlFor={inputId}
            className="inline-flex h-control-default cursor-pointer items-center rounded-md border border-line-strong bg-paper px-4 text-body font-semibold hover:bg-sunken peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
          >
            {name ? "Đổi ảnh hoặc PDF" : "Chọn ảnh hoặc PDF"}
          </label>
          <p className="text-caption text-ink-muted">JPEG, PNG, WebP hoặc PDF, tối đa 5 MB.</p>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-caption font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
