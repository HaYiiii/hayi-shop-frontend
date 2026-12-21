import type { BackofficeComponents } from "@hayi/api-client";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];
export type UploadPurpose = Schemas["UploadPurpose"];
export type UploadMimeType = Schemas["UploadMimeType"];
export type UploadIntent = Schemas["UploadIntent"];
export type UploadFinalized = Schemas["UploadFinalized"];

/** Step 1 of the pre-signed upload (API 06 §1, Decision AF): an intent with the URL to PUT to. */
export function createUpload(api: BackofficeClient, body: Schemas["UploadIntentRequest"]) {
  return unwrap(api.POST("/uploads", { body }));
}

/** Step 3: the server checks the stored bytes (size, real MIME, SHA-256, dimensions). */
export function finalizeUpload(api: BackofficeClient, storedObjectId: string) {
  return unwrap(api.POST("/uploads/{storedObjectId}/finalize", { params: { path: { storedObjectId } } }));
}
