import type * as ApiClient from "@hayi/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { PublicApiProvider } from "../../../lib/public-query";
import { me } from "../../../test/customer-session";
import { anOrder } from "../../order/test/order";
import type { CustomerPayment } from "../payment-view";
import { aPayment, aQr } from "../test/payment";
import { PayQrScreen } from "./pay-qr-screen";

const storage = vi.hoisted(() => ({
  put: vi.fn<(target: unknown, body: Blob, options: { onProgress?: (f: number) => void; signal?: AbortSignal }) => Promise<void>>(),
}));
vi.mock("@hayi/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  putToStorage: storage.put,
}));

const problem = (status: number, code: string) => Response.json({ status, code }, { status, headers: { "Content-Type": "application/problem+json" } });

const qrOrder = anOrder({
  payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
});

const reportedPayment = aPayment({
  workflowState: "PENDING_VERIFICATION",
  transactions: [
    { transactionId: "t-1", transactionCode: "HYPAY7K2M9AB", method: "MANUAL_QR_TRANSFER", amount: 110000, status: "CUSTOMER_REPORTED", customerReportedAt: "2026-12-02T05:06:00Z", verifiedAt: null, expiresAt: "2026-12-02T05:15:00Z" },
  ],
});

interface Calls {
  intents: Record<string, unknown>[];
  finalized: string[];
  reports: { body: Record<string, unknown>; key: string | null }[];
}

/**
 * A QR order with its open QR. `finalize` answers `POST /uploads/{id}/finalize`, `report` each report (n from 1); a
 * successful report makes the Payment the answered one.
 */
function serve({
  finalize = () => Response.json({ storedObjectId: "o-ev", status: "ACTIVE", detectedMimeType: "image/jpeg", sizeBytes: 1200, width: 10, height: 10, publicUrl: null }),
  report = () => Response.json(reportedPayment),
  order = qrOrder,
}: { finalize?: () => Response; report?: (n: number) => Response; order?: typeof qrOrder } = {}) {
  let payment: CustomerPayment = aPayment();
  const calls: Calls = { intents: [], finalized: [], reports: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const path = new URL(input.url).pathname.replace("/api/customer/v1", "");
      if (path === "/auth/me") return Response.json(me);
      if (path === "/orders/o-1") return Response.json(order);
      if (path === "/orders/o-1/payment") return Response.json(payment);
      if (path === "/orders/o-1/payment/qr-transactions") return Response.json(aQr(), { status: 201 });
      if (path === "/uploads") {
        calls.intents.push((await input.json()) as Record<string, unknown>);
        return Response.json({
          storedObjectId: "o-ev",
          upload: { method: "PUT", url: "https://storage.test/put?sig=1", headers: { "Content-Type": "image/jpeg" }, expiresAt: "2026-12-02T05:15:00Z" },
          constraints: { maxSizeBytes: 5242880, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
        });
      }
      if (path === "/uploads/o-ev/finalize") {
        calls.finalized.push("o-ev");
        return finalize();
      }
      if (path === "/orders/o-1/payment/qr-transactions/t-1/report-transferred") {
        calls.reports.push({ body: (await input.json()) as Record<string, unknown>, key: input.headers.get("Idempotency-Key") });
        const answer = report(calls.reports.length);
        if (answer.ok) payment = (await answer.clone().json()) as CustomerPayment;
        return answer;
      }
      if (path === "/api/public/v1/branches/b-q1") return Response.json({ branchId: "b-q1", phone: "02812345678" });
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return {
    calls,
    setPayment: (next: CustomerPayment) => {
      payment = next;
    },
  };
}

const renderPay = () =>
  render(
    <CustomerProviders>
      <PublicApiProvider>
        <PayQrScreen orderId="o-1" />
      </PublicApiProvider>
    </CustomerProviders>,
  );

const screenshot = (size = 1_258_291, name = "IMG_0412.jpg", type = "image/jpeg") => {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T05:05:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  storage.put.mockReset();
});

describe("Report the transfer (D3j screens 6b → 6c, FE #123, API 05 §2, API 06 §1)", () => {
  it("uploads a screenshot with progress, reports with it, then waits for the shop without calling the order paid", async () => {
    let finish = () => {};
    storage.put.mockImplementation((_target, _body, options) => {
      options.onProgress?.(0.6);
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const { calls } = serve();
    const user = userEvent.setup({ applyAccept: false });
    renderPay();

    const report = await screen.findByRole("button", { name: "Tôi đã chuyển khoản" });
    expect(screen.getByText("Chỉ bấm sau khi app ngân hàng báo chuyển thành công.")).toBeInTheDocument();
    await user.upload(screen.getByLabelText(/Chọn ảnh chụp màn hình/), screenshot());

    const evidence = within(screen.getByRole("region", { name: /Ảnh chuyển khoản/ }));
    expect(await evidence.findByText("Đang tải lên… 60%")).toBeInTheDocument();
    expect(report).toBeDisabled();
    finish();
    expect(await evidence.findByText("1,2 MB · đã tải lên")).toBeInTheDocument();
    expect(evidence.getByText("IMG_0412.jpg")).toBeInTheDocument();
    expect(calls.intents).toEqual([
      { purpose: "PAYMENT_EVIDENCE", fileName: "IMG_0412.jpg", contentType: "image/jpeg", sizeBytes: 1_258_291, checksumSha256: expect.stringMatching(/^[0-9a-f]{64}$/) as string },
    ]);
    expect(calls.finalized).toEqual(["o-ev"]);

    await user.click(report);
    expect(await screen.findByRole("heading", { name: "Tiệm đang kiểm tra khoản chuyển" })).toBeInTheDocument();
    expect(calls.reports).toHaveLength(1);
    expect(calls.reports[0]?.body).toEqual({ evidenceObjectId: "o-ev" });
    expect(calls.reports[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText(/Bạn báo đã chuyển lúc/)).toHaveTextContent(
      "Bạn báo đã chuyển lúc 12:06. Thường mất vài phút. Bạn có thể rời màn này, trạng thái đơn tự cập nhật.",
    );
    const sent = within(screen.getByRole("region", { name: "Khoản chuyển" }));
    expect(sent.getByText("Số tiền").nextElementSibling).toHaveTextContent(/^110\.000\s₫$/);
    expect(sent.getByText("Nội dung").nextElementSibling).toHaveTextContent("HYPAY7K2M9AB");
    expect(sent.getByText("Ảnh chuyển khoản").nextElementSibling).toHaveTextContent("Đã gửi 1 ảnh");
    expect(sent.getByText("Trạng thái").nextElementSibling).toHaveTextContent("Chờ tiệm kiểm tra");
    // Reporting is not payment (Payment §9.7).
    expect(screen.queryByText(/Đã nhận|đã nhận tiền|trả trước đủ/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Mã QR/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem đơn" })).toHaveAttribute("href", "/orders/o-1");
  });

  it("reports without a screenshot", async () => {
    const { calls } = serve();
    const user = userEvent.setup();
    renderPay();
    await user.click(await screen.findByRole("button", { name: "Tôi đã chuyển khoản" }));
    expect(await screen.findByRole("heading", { name: "Tiệm đang kiểm tra khoản chuyển" })).toBeInTheDocument();
    expect(calls.reports[0]?.body).toEqual({});
    expect(storage.put).not.toHaveBeenCalled();
  });

  it("refuses a file over 5 MB or of another type before uploading anything", async () => {
    const { calls } = serve();
    const user = userEvent.setup({ applyAccept: false });
    renderPay();
    const input = await screen.findByLabelText(/Chọn ảnh chụp màn hình/);
    await user.upload(input, screenshot(5 * 1024 * 1024 + 1));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ảnh lớn hơn 5 MB. Chọn ảnh khác hoặc chụp lại màn hình.");
    await user.upload(input, screenshot(1000, "a.heic", "image/heic"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chỉ nhận ảnh JPG, PNG, WEBP hoặc tệp PDF.");
    expect(calls.intents).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Tôi đã chuyển khoản" })).toBeEnabled();
  });

  it("says why the server refused the file (UPLOAD_MIME_MISMATCH), and the transfer can still be reported", async () => {
    storage.put.mockResolvedValue();
    const { calls } = serve({ finalize: () => problem(422, "UPLOAD_MIME_MISMATCH") });
    const user = userEvent.setup();
    renderPay();
    await user.upload(await screen.findByLabelText(/Chọn ảnh chụp màn hình/), screenshot(2000));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tệp không đúng định dạng. Chỉ nhận ảnh JPG, PNG, WEBP hoặc tệp PDF.");
    await user.click(screen.getByRole("button", { name: "Tôi đã chuyển khoản" }));
    await waitFor(() => expect(calls.reports[0]?.body).toEqual({}));
  });

  it("an upload session that expired (409 UPLOAD_EXPIRED) asks to pick again; a new pick starts a new upload (Decision AF2)", async () => {
    storage.put.mockResolvedValue();
    let finalizes = 0;
    const { calls } = serve({
      finalize: () => {
        finalizes += 1;
        return finalizes === 1
          ? problem(409, "UPLOAD_EXPIRED")
          : Response.json({ storedObjectId: "o-ev", status: "ACTIVE", detectedMimeType: "image/jpeg", sizeBytes: 2000, width: 10, height: 10, publicUrl: null });
      },
    });
    const user = userEvent.setup();
    renderPay();
    await user.upload(await screen.findByLabelText(/Chọn ảnh chụp màn hình/), screenshot(2000));
    expect(await screen.findByRole("alert")).toHaveTextContent("Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.");

    await user.upload(screen.getByLabelText(/Chọn ảnh chụp màn hình/), screenshot(2000));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    // The alert clears when the new pick starts, before its upload intent is sent: wait for that request too.
    await waitFor(() => expect(calls.intents).toHaveLength(2));
    // The button is disabled while that upload runs (it was enabled before it started, so wait after the intent).
    await waitFor(() => expect(screen.getByRole("button", { name: "Tôi đã chuyển khoản" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Tôi đã chuyển khoản" }));
    await waitFor(() => expect(calls.reports[0]?.body).toEqual({ evidenceObjectId: "o-ev" }));
  });

  it("'Bỏ ảnh' forgets the screenshot", async () => {
    storage.put.mockResolvedValue();
    const { calls } = serve();
    const user = userEvent.setup();
    renderPay();
    await user.upload(await screen.findByLabelText(/Chọn ảnh chụp màn hình/), screenshot(2000));
    await user.click(await screen.findByRole("button", { name: "Bỏ ảnh IMG_0412.jpg" }));
    expect(screen.getByLabelText(/Chọn ảnh chụp màn hình/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tôi đã chuyển khoản" }));
    await waitFor(() => expect(calls.reports[0]?.body).toEqual({}));
  });

  it("a report the server could not take (503) is sent again with the same key", async () => {
    const { calls } = serve({ report: (n) => (n === 1 ? problem(503, "SERVICE_UNAVAILABLE") : Response.json(reportedPayment)) });
    const user = userEvent.setup();
    renderPay();
    await user.click(await screen.findByRole("button", { name: "Tôi đã chuyển khoản" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa báo được cho tiệm. Kiểm tra kết nối rồi bấm lại.");
    await user.click(screen.getByRole("button", { name: "Tôi đã chuyển khoản" }));
    expect(await screen.findByRole("heading", { name: "Tiệm đang kiểm tra khoản chuyển" })).toBeInTheDocument();
    expect(calls.reports[1]?.key).toBe(calls.reports[0]?.key);
  });

  it("a QR already closed (409): says so and offers a new one, with a warning not to pay twice", async () => {
    serve({ report: () => problem(409, "PAYMENT_TRANSACTION_INVALID_STATE") });
    const user = userEvent.setup();
    renderPay();
    await user.click(await screen.findByRole("button", { name: "Tôi đã chuyển khoản" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "Mã QR đã hết hạn" })).toBeInTheDocument();
    expect(screen.getByText(/Đã chuyển bằng mã cũ\?/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tạo mã QR mới" })).toBeInTheDocument();
  });

  it("a report past the deadline (409, now under review): only a call to the shop", async () => {
    const { setPayment } = serve({ report: () => problem(409, "PAYMENT_TRANSACTION_INVALID_STATE") });
    const user = userEvent.setup();
    renderPay();
    const report = await screen.findByRole("button", { name: "Tôi đã chuyển khoản" });
    setPayment(aPayment({ workflowState: "REVIEW_REQUIRED" }));
    await user.click(report);
    expect(await screen.findByRole("heading", { name: "Đã quá hạn trả trước" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tạo mã QR mới" })).not.toBeInTheDocument();
  });

  it("an image the server would not take (400) stops being blamed once it is removed or replaced (FE #135)", async () => {
    storage.put.mockResolvedValue();
    serve({ report: () => problem(400, "VALIDATION_FAILED") });
    const user = userEvent.setup();
    renderPay();
    const input = await screen.findByLabelText(/Chọn ảnh chụp màn hình/);
    await user.upload(input, screenshot(2000));
    await user.click(await screen.findByRole("button", { name: "Tôi đã chuyển khoản" }));
    const blamed = "Ảnh này chưa dùng được. Bỏ ảnh rồi bấm lại, hoặc chọn ảnh khác.";
    expect(await screen.findByRole("alert")).toHaveTextContent(blamed);

    await user.click(screen.getByRole("button", { name: "Bỏ ảnh IMG_0412.jpg" }));
    expect(screen.queryByText(blamed)).not.toBeInTheDocument();

    await user.upload(screen.getByLabelText(/Chọn ảnh chụp màn hình/), screenshot(2000));
    await user.click(await screen.findByRole("button", { name: "Tôi đã chuyển khoản" }));
    expect(await screen.findByText(blamed)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bỏ ảnh IMG_0412.jpg" }));
    await user.upload(screen.getByLabelText(/Chọn ảnh chụp màn hình/), screenshot(3000, "khac.png", "image/png"));
    expect(screen.queryByText(blamed)).not.toBeInTheDocument();
  });

  it.each([
    ["PENDING", "Tiệm sẽ xác nhận đơn và pha đúng giờ lấy."],
    ["CONFIRMED", "Đơn đã được xác nhận, tiệm sẽ pha đúng giờ lấy."],
    ["PREPARING", "Tiệm đang pha đơn của bạn."],
    ["READY", "Đơn đã sẵn sàng, mời bạn đến lấy."],
    ["COMPLETED", "Bạn đã nhận đơn."],
  ] as const)("received money on an order %s says what comes next (FE #135)", async (status, next) => {
    const { setPayment } = serve({ order: { ...qrOrder, status } });
    setPayment(
      aPayment({
        settlementStatus: "PAID",
        paidAmount: 110000,
        verifiedNetPaidAmount: 110000,
        outstandingAmount: 0,
        transactions: [{ ...reportedPayment.transactions[0]!, status: "SUCCEEDED", verifiedAt: "2026-12-02T05:09:00Z" }],
      }),
    );
    renderPay();
    expect(await screen.findByRole("heading", { name: "Tiệm đã nhận tiền" })).toBeInTheDocument();
    expect(screen.getByText(/^Đã nhận 110\.000/)).toHaveTextContent(new RegExp(`lúc 12:09\\. ${next.replace(".", "\\.")}$`));
  });

  it("once the shop has verified it: 'Tiệm đã nhận tiền' with the amount and time", async () => {
    const { setPayment } = serve();
    setPayment(
      aPayment({
        settlementStatus: "PAID",
        paidAmount: 110000,
        verifiedNetPaidAmount: 110000,
        outstandingAmount: 0,
        transactions: [{ ...reportedPayment.transactions[0]!, status: "SUCCEEDED", verifiedAt: "2026-12-02T05:09:00Z" }],
      }),
    );
    renderPay();
    expect(await screen.findByRole("heading", { name: "Tiệm đã nhận tiền" })).toBeInTheDocument();
    expect(screen.getByText(/^Đã nhận 110\.000\s₫ lúc 12:09\. Tiệm sẽ xác nhận đơn và pha đúng giờ lấy\.$/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Khoản chuyển" })).getByText("Trạng thái").nextElementSibling).toHaveTextContent("Đã nhận");
  });
});
