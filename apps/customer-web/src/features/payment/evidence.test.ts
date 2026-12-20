import { ApiError, StorageUploadError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import { EVIDENCE_MAX_BYTES, UnusableEvidenceError, evidenceProblem, evidenceType, fileSize, uploadErrorText } from "./evidence";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });
const problem = (status: number, code: string) => new ApiError({ status, code, title: code });

describe("transfer evidence (API 06 §1, D3j screen 6b)", () => {
  it("accepts JPG, PNG, WEBP and PDF, by the browser's type or else the extension", () => {
    expect(evidenceType(file("a.jpg", "image/jpeg"))).toBe("image/jpeg");
    expect(evidenceType(file("a.pdf", "application/pdf"))).toBe("application/pdf");
    expect(evidenceType(file("IMG_1.WEBP", ""))).toBe("image/webp");
    expect(evidenceType(file("a.heic", "image/heic"))).toBeNull();
    expect(evidenceType(file("a.txt", ""))).toBeNull();
  });

  it("refuses a wrong type, an empty file or one over 5 MB before uploading", () => {
    expect(evidenceProblem(file("a.png", "image/png", EVIDENCE_MAX_BYTES))).toBeNull();
    expect(evidenceProblem(file("a.png", "image/png", EVIDENCE_MAX_BYTES + 1))).toBe("Ảnh lớn hơn 5 MB. Chọn ảnh khác hoặc chụp lại màn hình.");
    expect(evidenceProblem(file("a.heic", "image/heic"))).toBe("Chỉ nhận ảnh JPG, PNG, WEBP hoặc tệp PDF.");
    expect(evidenceProblem(file("a.png", "image/png", 0))).toBe("Tệp trống. Chọn ảnh khác.");
  });

  it("explains a failed upload by its code; a cancelled one needs no words", () => {
    expect(uploadErrorText(problem(422, "UPLOAD_TOO_LARGE"))).toBe("Ảnh lớn hơn 5 MB. Chọn ảnh khác hoặc chụp lại màn hình.");
    expect(uploadErrorText(problem(422, "UPLOAD_MIME_MISMATCH"))).toBe("Tệp không đúng định dạng. Chỉ nhận ảnh JPG, PNG, WEBP hoặc tệp PDF.");
    expect(uploadErrorText(problem(422, "UPLOAD_CHECKSUM_MISMATCH"))).toBe("Ảnh chưa tải lên được. Chọn lại ảnh nhé.");
    expect(uploadErrorText(new UnusableEvidenceError())).toBe("Ảnh này chưa dùng được. Chọn ảnh khác.");
    expect(uploadErrorText(new StorageUploadError("network"))).toBe("Ảnh chưa tải lên được. Kiểm tra kết nối rồi chọn lại ảnh.");
    expect(uploadErrorText(new StorageUploadError("aborted"))).toBeNull();
  });

  it("asks to pick the image again when the upload session expired (409 UPLOAD_EXPIRED, Decision AF2)", () => {
    expect(uploadErrorText(problem(409, "UPLOAD_EXPIRED"))).toBe("Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.");
  });

  it("writes sizes the Vietnamese way", () => {
    expect(fileSize(1_258_291)).toBe("1,2 MB");
    expect(fileSize(839_680)).toBe("820 KB");
    expect(fileSize(10)).toBe("1 KB");
  });
});
