"use client";

import { putToStorage, sha256Hex } from "@hayi/api-client";
import { useRef, useState } from "react";
import { useCustomerApi } from "../../lib/customer-api";
import { createUpload, finalizeUpload } from "./api/payment";
import { UnusableEvidenceError, evidenceProblem, evidenceType, uploadErrorText } from "./evidence";

/** The transfer screenshot picked on the QR screen (D3j screen 6b). */
export type Evidence =
  | { state: "none" }
  | { state: "uploading"; name: string; size: number; progress: number }
  | { state: "ready"; name: string; size: number; storedObjectId: string }
  | { state: "failed"; message: string };

/**
 * The customer's `PAYMENT_EVIDENCE` upload (API 06 §1, BG1–BG3): checked here first (type, 5 MB), then intent →
 * PUT to private storage (progress) → finalize. "Bỏ ảnh" cancels a running upload or forgets the finished one.
 */
export function useEvidenceUpload() {
  const api = useCustomerApi();
  const [evidence, setEvidence] = useState<Evidence>({ state: "none" });
  const running = useRef<AbortController | null>(null);

  async function pick(file: File) {
    running.current?.abort();
    const refused = evidenceProblem(file);
    const contentType = evidenceType(file);
    if (refused || !contentType) {
      setEvidence({ state: "failed", message: refused ?? "" });
      return;
    }
    const abort = new AbortController();
    running.current = abort;
    const base = { name: file.name, size: file.size };
    setEvidence({ state: "uploading", ...base, progress: 0 });
    try {
      const checksumSha256 = await sha256Hex(file);
      const intent = await createUpload(api, { purpose: "PAYMENT_EVIDENCE", fileName: file.name, contentType, sizeBytes: file.size, checksumSha256 });
      await putToStorage(intent.upload, file, {
        signal: abort.signal,
        onProgress: (progress) => {
          if (running.current === abort) setEvidence({ state: "uploading", ...base, progress });
        },
      });
      const finalized = await finalizeUpload(api, intent.storedObjectId);
      if (finalized.status !== "ACTIVE") throw new UnusableEvidenceError();
      if (running.current === abort) setEvidence({ state: "ready", ...base, storedObjectId: finalized.storedObjectId });
    } catch (error) {
      if (running.current !== abort) return;
      const message = uploadErrorText(error);
      setEvidence(message ? { state: "failed", message } : { state: "none" });
    } finally {
      if (running.current === abort) running.current = null;
    }
  }

  function remove() {
    running.current?.abort();
    running.current = null;
    setEvidence({ state: "none" });
  }

  return { evidence, pick, remove };
}
