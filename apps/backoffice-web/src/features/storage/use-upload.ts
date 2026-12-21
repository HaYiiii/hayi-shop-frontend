import { putToStorage, sha256Hex } from "@hayi/api-client";
import { useCallback, useRef, useState } from "react";
import { useApi } from "../../lib/api";
import { type UploadFinalized, type UploadMimeType, type UploadPurpose, createUpload, finalizeUpload } from "./api/uploads";

export interface UploadProgress {
  fileName: string;
  /** 0..1 of the bytes sent to storage. */
  progress: number;
  /** The bytes are stored; the server checks them (cannot be cancelled). */
  checking: boolean;
}

/** Thrown when finalize answers `QUARANTINED`: the file is stored but cannot be used (API 06 §1, Decision AF2). */
export class UnusableUploadError extends Error {
  constructor() {
    super("Uploaded file quarantined");
    this.name = "UnusableUploadError";
  }
}

/**
 * The pre-signed upload of one file (API 06 §1, Decision G8): intent → PUT to storage (progress, cancel) → finalize.
 * Resolves with the finalized object; the caller uses it (Product image, Category image, refund evidence). Each call
 * makes a new intent, so picking the file again is the way to restart (e.g. after `409 UPLOAD_EXPIRED`).
 */
export function useUpload(purpose: UploadPurpose) {
  const api = useApi();
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const controller = useRef<AbortController | null>(null);

  async function upload(file: File, contentType: UploadMimeType): Promise<UploadFinalized> {
    const abort = new AbortController();
    controller.current = abort;
    setUploading({ fileName: file.name, progress: 0, checking: false });
    try {
      const checksumSha256 = await sha256Hex(file);
      const intent = await createUpload(api, { purpose, fileName: file.name, contentType, sizeBytes: file.size, checksumSha256 });
      await putToStorage(intent.upload, file, {
        signal: abort.signal,
        onProgress: (progress) => setUploading({ fileName: file.name, progress, checking: false }),
      });
      setUploading({ fileName: file.name, progress: 1, checking: true });
      const finalized = await finalizeUpload(api, intent.storedObjectId);
      if (finalized.status !== "ACTIVE") throw new UnusableUploadError();
      return finalized;
    } finally {
      controller.current = null;
      setUploading(null);
    }
  }

  /** "Huỷ tải": stops the PUT; `upload` then rejects as aborted. */
  const cancel = useCallback(() => controller.current?.abort(), []);

  return { uploading, upload, cancel };
}
