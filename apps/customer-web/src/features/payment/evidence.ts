import { ApiError, type CustomerComponents, StorageUploadError } from "@hayi/api-client";

export type EvidenceType = CustomerComponents["schemas"]["UploadIntentRequest"]["contentType"];

/** `PAYMENT_EVIDENCE` policy (API 06 §1): private, 5 MB, jpeg/png/webp/pdf. */
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const EVIDENCE_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

const BY_EXTENSION: Record<string, EvidenceType> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
const TYPES = new Set<string>(Object.values(BY_EXTENSION));

/** The type to declare for a picked file: the browser's, else from the extension; `null` when not allowed. */
export function evidenceType(file: Pick<File, "name" | "type">): EvidenceType | null {
  if (TYPES.has(file.type)) return file.type as EvidenceType;
  if (file.type) return null;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXTENSION[extension] ?? null;
}

const TOO_LARGE = "Ảnh lớn hơn 5 MB. Chọn ảnh khác hoặc chụp lại màn hình.";
const WRONG_TYPE = "Chỉ nhận ảnh JPG, PNG, WEBP hoặc tệp PDF.";

/** Why a picked file cannot be sent, checked before any upload; `null` when it can. */
export function evidenceProblem(file: Pick<File, "name" | "type" | "size">): string | null {
  if (!evidenceType(file)) return WRONG_TYPE;
  if (file.size === 0) return "Tệp trống. Chọn ảnh khác.";
  if (file.size > EVIDENCE_MAX_BYTES) return TOO_LARGE;
  return null;
}

/** The server kept the file but cannot use it (finalize → `QUARANTINED`). */
export class UnusableEvidenceError extends Error {
  constructor() {
    super("Evidence quarantined");
    this.name = "UnusableEvidenceError";
  }
}

/** Why an upload failed, by Problem `code` (API 06 §1) or the storage step's failure. `null` = cancelled. */
export function uploadErrorText(error: unknown): string | null {
  if (error instanceof StorageUploadError) return error.kind === "aborted" ? null : "Ảnh chưa tải lên được. Kiểm tra kết nối rồi chọn lại ảnh.";
  if (error instanceof UnusableEvidenceError) return "Ảnh này chưa dùng được. Chọn ảnh khác.";
  if (!(error instanceof ApiError)) return "Ảnh chưa tải lên được. Kiểm tra kết nối rồi chọn lại ảnh.";
  switch (error.code) {
    case "UPLOAD_TOO_LARGE":
      return TOO_LARGE;
    case "UPLOAD_MIME_MISMATCH":
    case "VALIDATION_FAILED":
      return `Tệp không đúng định dạng. ${WRONG_TYPE}`;
    case "UPLOAD_EXPIRED":
      // The intent passed its 10 minutes (Decision AF2): picking the file again starts a new one.
      return "Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.";
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Đợi một chút rồi chọn lại ảnh.";
    default:
      // UPLOAD_CHECKSUM_MISMATCH, UPLOAD_NOT_FOUND_IN_STORAGE, 5xx: the bytes did not arrive whole.
      return "Ảnh chưa tải lên được. Chọn lại ảnh nhé.";
  }
}

/** "1,2 MB", "820 KB" (D3j screen 6b file row). */
export function fileSize(bytes: number): string {
  const format = (n: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(n);
  return bytes >= 1024 * 1024 ? `${format(bytes / (1024 * 1024))} MB` : `${format(Math.max(bytes / 1024, 1))} KB`;
}
