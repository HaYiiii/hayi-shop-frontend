import type * as ApiClient from "@hayi/api-client";
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { anOrderDetail } from "../../order/test/orders";
import type { BranchPayment, BranchRefund } from "../api/payment-review";
import { aBranchPayment, aRefund, aTransaction } from "../test/payment-review";
import { FakeSource } from "../../../test/fake-source";
import { paymentChanged } from "../test/events";

const storage = vi.hoisted(() => ({
  put: vi.fn<(target: unknown, body: Blob, options: { onProgress?: (f: number) => void; signal?: AbortSignal }) => Promise<void>>(),
}));
vi.mock("@hayi/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  putToStorage: storage.put,
}));

const staff = (userId: string, permissions: string[]): Me => ({
  userId,
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "PAYMENT_VIEW", ...permissions] }],
});
const cashier = staff("u-c", ["REFUND_REQUEST", "REFUND_PROCESS"]);

const approved = (over: Partial<BranchRefund> = {}) =>
  aRefund({ status: "APPROVED", approvedByUserId: "u-m", approvedAt: "2026-12-15T05:50:00Z", ...over });
const processing = (over: Partial<BranchRefund> = {}) => approved({ status: "PROCESSING", ...over });

const paid = (refunds: BranchRefund[], over: Partial<BranchPayment> = {}): BranchPayment =>
  aBranchPayment({
    paidAmount: 115000,
    verifiedNetPaidAmount: 115000,
    outstandingAmount: 0,
    settlementStatus: "PAID",
    workflowState: "NONE",
    labels: [],
    transactions: [aTransaction({ status: "SUCCEEDED", receivedAmount: 115000, providerReference: "FT1", verifiedAt: "2026-12-15T05:09:00Z" })],
    refunds,
    refundableAmount: 85000,
    ...over,
  });

type Handler = (body: unknown, request: Request) => Response | Promise<Response>;
const startRoute = "POST /branches/b-q1/payments/p-1/refunds/r-1/start-processing";
const completeRoute = "POST /branches/b-q1/payments/p-1/refunds/r-1/complete";
const failRoute = "POST /branches/b-q1/payments/p-1/refunds/r-1/fail";
const paymentRoute = "GET /branches/b-q1/payments/p-1";
const evidenceRoute = "GET /branches/b-q1/payments/p-1/refunds/r-1/evidence";

const intent = (storedObjectId: string) => ({
  storedObjectId,
  upload: { method: "PUT", url: "https://storage.test/put?sig=1", headers: { "Content-Type": "image/png" }, expiresAt: "2026-12-15T06:10:00Z" },
  constraints: { maxSizeBytes: 5242880, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
});
const finalized = (storedObjectId: string) =>
  json({ storedObjectId, status: "ACTIVE", detectedMimeType: "image/png", sizeBytes: 3, width: 10, height: 10, publicUrl: null });

function open(me: Me, payment: () => BranchPayment, actions: Record<string, Handler> = {}) {
  return renderAdmin(
    "/branches/b-q1/payments/p-1",
    {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      [paymentRoute]: () => json(payment()),
      "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail()),
      ...actions,
    },
    me,
  );
}

const refundRow = async (code = "HYRF7M2Q4K") => within(await screen.findByRole("row", { name: new RegExp(code) }));
const screenshot = () => new File(["png"], "sao-ke.png", { type: "image/png" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T06:00:00Z"));
  storage.put.mockReset();
  storage.put.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

describe("Refund processing (D3k screen 40, API 05 §3.4, BK7)", () => {
  it("offers Bắt đầu hoàn on an APPROVED refund and Đã hoàn / Không hoàn được on a PROCESSING one, only with REFUND_PROCESS", async () => {
    open(cashier, () => paid([approved(), processing({ refundId: "r-2", refundCode: "HYRF9K2M4P" })]));
    const first = await refundRow();
    expect(first.getByRole("button", { name: "Bắt đầu hoàn" })).toHaveAccessibleDescription("HYRF7M2Q4K");
    expect(first.getByText("Đã duyệt · chờ hoàn")).toBeInTheDocument();
    const second = await refundRow("HYRF9K2M4P");
    expect(second.getByRole("button", { name: "Đã hoàn…" })).toBeInTheDocument();
    expect(second.getByRole("button", { name: "Không hoàn được…" })).toBeInTheDocument();
    expect(screen.getByText("“Bắt đầu hoàn” báo cho đồng nghiệp biết bạn đang chuyển tiền, để không ai chuyển trùng.")).toBeInTheDocument();
  });

  it("shows no processing actions without REFUND_PROCESS", async () => {
    open(staff("u-v", ["REFUND_REQUEST"]), () => paid([approved(), processing({ refundId: "r-2", refundCode: "HYRF9K2M4P" })]));
    const table = await screen.findByRole("table", { name: "Các hoàn tiền" });
    expect(within(table).queryByRole("button")).not.toBeInTheDocument();
  });

  it("starts processing with an Idempotency-Key and says who should pay back", async () => {
    let refund = approved();
    const { api, user } = open(cashier, () => paid([refund]), {
      [startRoute]: () => {
        refund = processing();
        return json({ refundId: "r-1", payment: paid([refund]) });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Bắt đầu hoàn" }));
    expect(await screen.findByText("Đang hoàn 30.000 ₫ (HYRF7M2Q4K). Chuyển tiền cho khách rồi bấm “Đã hoàn…”.", { normalizer: (t) => t.replace(/\s+/g, " ") })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === startRoute)?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect((await refundRow()).getByRole("button", { name: "Đã hoàn…" })).toBeInTheDocument();
  });

  it("completes with the bank reference and uploaded evidence; the Payment shows the refunded amount and settlement (BK6)", async () => {
    let payment = paid([processing()]);
    const { api, user } = open(cashier, () => payment, {
      "POST /uploads": () => json(intent("o-ev"), 201),
      "POST /uploads/o-ev/finalize": () => finalized("o-ev"),
      [completeRoute]: () => {
        payment = paid([processing({ status: "COMPLETED", providerReference: "FT25291987654", completedAt: "2026-12-15T06:00:00Z" })], {
          refundedAmount: 30000,
          settlementStatus: "PARTIALLY_REFUNDED",
          refundableAmount: 85000,
        });
        return json({ refundId: "r-1", payment });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Đã hoàn…" }));
    const dialog = await screen.findByRole("dialog", { name: /Xác nhận đã hoàn 30\.000\s₫/ });
    expect(dialog).toHaveTextContent("Chỉ bấm khi tiền đã chuyển cho khách.");

    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    expect(await within(dialog).findByText(/sao-ke\.png/)).toBeInTheDocument();
    expect(api.bodyOf("POST /uploads")).toMatchObject({ purpose: "REFUND_EVIDENCE", fileName: "sao-ke.png", contentType: "image/png", sizeBytes: 3 });

    await user.type(within(dialog).getByLabelText("Mã giao dịch ngân hàng"), "FT25291987654");
    await user.click(within(dialog).getByRole("button", { name: "Xác nhận đã hoàn" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.bodyOf(completeRoute)).toEqual({ providerReference: "FT25291987654", evidenceObjectId: "o-ev" });
    expect(api.calls.find((c) => c.route === completeRoute)?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText(/^Đã hoàn 30\.000\s₫ \(HYRF7M2Q4K\) · mã ngân hàng FT25291987654\. Khách thấy “Đã hoàn tiền”\.$/)).toBeInTheDocument();
    expect(screen.getByText("Đã hoàn một phần")).toBeInTheDocument();
    expect((await refundRow()).getByText("Đã hoàn")).toBeInTheDocument();
  });

  it("checks the reference and the evidence before sending, and waits for the upload", async () => {
    let finish!: () => void;
    storage.put.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { api, user } = open(cashier, () => paid([processing()]), {
      "POST /uploads": () => json(intent("o-ev"), 201),
      "POST /uploads/o-ev/finalize": () => finalized("o-ev"),
    });
    await user.click((await refundRow()).getByRole("button", { name: "Đã hoàn…" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Xác nhận đã hoàn" }));
    expect(within(dialog).getByLabelText("Mã giao dịch ngân hàng")).toHaveAccessibleDescription("Nhập mã giao dịch ngân hàng của lần chuyển trả.");
    expect(within(dialog).getByLabelText("Mã giao dịch ngân hàng")).toHaveFocus();
    expect(within(dialog).getByText("Chọn ảnh hoặc PDF chứng từ hoàn tiền.")).toBeInTheDocument();

    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    expect(await within(dialog).findByRole("progressbar", { name: "Đang tải chứng từ" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Đợi tải xong chứng từ…" })).toHaveAttribute("aria-disabled", "true");
    finish();
    expect(await within(dialog).findByRole("button", { name: "Xác nhận đã hoàn" })).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === completeRoute)).toBe(false);
  });

  it("asks for the file again when the upload session expired (409 UPLOAD_EXPIRED), keeping the reference", async () => {
    let finalizes = 0;
    const { api, user } = open(cashier, () => paid([processing()]), {
      "POST /uploads": () => json(intent(`o-ev-${api.calls.filter((c) => c.route === "POST /uploads").length}`), 201),
      "POST /uploads/o-ev-1/finalize": () => {
        finalizes += 1;
        return problem(409, "UPLOAD_EXPIRED");
      },
      "POST /uploads/o-ev-2/finalize": () => finalized("o-ev-2"),
    });
    await user.click((await refundRow()).getByRole("button", { name: "Đã hoàn…" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Mã giao dịch ngân hàng"), "FT1");
    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    expect(await within(dialog).findByText("Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.")).toBeInTheDocument();
    expect(finalizes).toBe(1);

    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    expect(await within(dialog).findByText(/sao-ke\.png/)).toBeInTheDocument();
    expect(within(dialog).queryByText("Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.")).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Mã giao dịch ngân hàng")).toHaveValue("FT1");
  });

  it("drops evidence the server will not use (400 NOT_USABLE) and asks for another file", async () => {
    const { api, user } = open(cashier, () => paid([processing()]), {
      "POST /uploads": () => json(intent("o-ev"), 201),
      "POST /uploads/o-ev/finalize": () => finalized("o-ev"),
      [completeRoute]: () =>
        new Response(JSON.stringify({ status: 400, code: "VALIDATION_FAILED", errors: [{ field: "evidenceObjectId", code: "NOT_USABLE" }] }), {
          status: 400,
          headers: { "Content-Type": "application/problem+json" },
        }),
    });
    await user.click((await refundRow()).getByRole("button", { name: "Đã hoàn…" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Mã giao dịch ngân hàng"), "FT1");
    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    await within(dialog).findByText(/sao-ke\.png/);
    await user.click(within(dialog).getByRole("button", { name: "Xác nhận đã hoàn" }));
    expect(await within(dialog).findByText("Chứng từ này không dùng được nữa. Chọn tệp khác.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/sao-ke\.png/)).not.toBeInTheDocument();

    // A next file refused before upload must not bring the refused one back.
    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), new File([new Uint8Array(5 * 1024 * 1024 + 1)], "scan.png", { type: "image/png" }));
    expect(await within(dialog).findByText(/“scan\.png” không dùng được/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/sao-ke\.png/)).not.toBeInTheDocument();
    const completes = api.calls.filter((c) => c.route === completeRoute).length;
    await user.click(within(dialog).getByRole("button", { name: "Xác nhận đã hoàn" }));
    expect(api.calls.filter((c) => c.route === completeRoute)).toHaveLength(completes);
  });

  it("marks a refund failed with a reason, and offers a new refund for the amount", async () => {
    let payment = paid([processing()], { refundableAmount: 85000 });
    const { api, user } = open(cashier, () => payment, {
      [failRoute]: () => {
        payment = paid([processing({ status: "FAILED" })], { refundableAmount: 115000 });
        return json({ refundId: "r-1", payment });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Không hoàn được…" }));
    const dialog = await screen.findByRole("dialog", { name: /Không hoàn được 30\.000\s₫\?/ });
    await user.click(within(dialog).getByRole("button", { name: "Đánh dấu không hoàn được" }));
    expect(within(dialog).getByLabelText("Lý do (bắt buộc)")).toHaveAccessibleDescription("Ghi lý do không hoàn được.");

    await user.type(within(dialog).getByLabelText("Lý do (bắt buộc)"), "Số tài khoản khách cung cấp không đúng");
    await user.click(within(dialog).getByRole("button", { name: "Đánh dấu không hoàn được" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.bodyOf(failRoute)).toEqual({ reason: "Số tài khoản khách cung cấp không đúng" });
    expect(
      screen.getByText("Không hoàn được HYRF7M2Q4K: “Số tài khoản khách cung cấp không đúng”. Số tiền này lại có thể hoàn bằng yêu cầu mới."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tạo hoàn tiền mới…" }));
    expect(await screen.findByRole("dialog", { name: /Tạo hoàn tiền cho đơn/ })).toBeInTheDocument();
  });

  it("closes the dialog when someone else moved the refund on (409 REFUND_INVALID_TRANSITION)", async () => {
    const { user } = open(cashier, () => paid([processing()]), {
      [failRoute]: () => problem(409, "REFUND_INVALID_TRANSITION"),
    });
    await user.click((await refundRow()).getByRole("button", { name: "Không hoàn được…" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Lý do (bắt buộc)"), "Sai số tài khoản");
    await user.click(within(dialog).getByRole("button", { name: "Đánh dấu không hoàn được" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(screen.getByRole("region", { name: "Hoàn tiền" })).getByRole("alert")).toHaveTextContent(/Hoàn tiền HYRF7M2Q4K vừa được người khác xử lý/);
  });

  it("shows Đã hoàn tiền in the header once everything went back (BK6)", async () => {
    open(cashier, () => paid([processing({ status: "COMPLETED", amount: 115000, completedAt: "2026-12-15T05:58:00Z" })], { settlementStatus: "REFUNDED", refundedAmount: 115000, refundableAmount: 0 }));
    expect(await screen.findByText("Đã hoàn tiền")).toBeInTheDocument();
  });
});

describe("Refund processing with the Payment version (BE #205)", () => {
  it("sends If-Match on start and on complete", async () => {
    let payment = paid([approved()]);
    const { api, user } = open(cashier, () => payment, {
      [startRoute]: () => {
        payment = paid([processing({ processingStartedAt: "2026-12-15T06:00:00Z" })], { version: 4 });
        return json({ refundId: "r-1", payment });
      },
      "POST /uploads": () => json(intent("o-ev"), 201),
      "POST /uploads/o-ev/finalize": () => finalized("o-ev"),
      [completeRoute]: () => {
        payment = paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T06:00:00Z", hasEvidence: true })], { version: 5 });
        return json({ refundId: "r-1", payment });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Bắt đầu hoàn" }));
    await user.click(await (await refundRow()).findByRole("button", { name: "Đã hoàn…" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Mã giao dịch ngân hàng"), "FT1");
    await user.upload(within(dialog).getByLabelText(/Chọn tệp/), screenshot());
    await within(dialog).findByText(/sao-ke\.png/);
    await user.click(within(dialog).getByRole("button", { name: "Xác nhận đã hoàn" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(api.calls.find((c) => c.route === startRoute)?.headers.get("If-Match")).toBe('"v3"');
    expect(api.calls.find((c) => c.route === completeRoute)?.headers.get("If-Match")).toBe('"v4"');
  });

  it("reloads and says so when the Payment changed before Bắt đầu hoàn (412 VERSION_CONFLICT)", async () => {
    const { api, user } = open(cashier, () => paid([approved()]), {
      [startRoute]: () => problem(412, "VERSION_CONFLICT"),
    });
    await user.click((await refundRow()).getByRole("button", { name: "Bắt đầu hoàn" }));
    expect(await screen.findByText("Thanh toán vừa thay đổi nên chưa bắt đầu hoàn. Đã tải lại, kiểm tra lại rồi bấm lần nữa.")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === paymentRoute).length).toBeGreaterThan(1);
  });
});

describe("What the row tells after processing (BE #203)", () => {
  it("shows when processing started and why a refund failed", async () => {
    open(cashier, () =>
      paid([
        processing({ processingStartedAt: "2026-12-15T05:55:00Z" }),
        processing({ refundId: "r-2", refundCode: "HYRF9K2M4P", status: "FAILED", failReason: "Sai số tài khoản" }),
      ]),
    );
    expect((await refundRow()).getByText("12:55 bắt đầu")).toBeInTheDocument();
    expect((await refundRow("HYRF9K2M4P")).getByText("“Sai số tài khoản”")).toBeInTheDocument();
  });

  it("opens a completed refund's evidence through a short-lived link, asked for only on click", async () => {
    const { api, user } = open(cashier, () => paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: true })]), {
      [evidenceRoute]: () => json({ url: "https://storage.test/refund/r-1.png?sig=1", expiresAt: "2026-12-15T06:05:00Z" }),
    });
    const row = await refundRow();
    expect(api.calls.some((c) => c.route === evidenceRoute)).toBe(false);
    await user.click(row.getByRole("button", { name: "Xem chứng từ" }));
    const link = await row.findByRole("link", { name: /Mở chứng từ/ });
    expect(link).toHaveAttribute("href", "https://storage.test/refund/r-1.png?sig=1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveFocus();
  });

  it("does not take focus from where it went while the link loaded (#168 review)", async () => {
    let answer: (r: Response) => void = () => {};
    const { user } = open(cashier, () => paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: true })]), {
      [evidenceRoute]: () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    const row = await refundRow();
    await user.click(row.getByRole("button", { name: "Xem chứng từ" }));
    const elsewhere = screen.getAllByRole("button").find((b) => b.textContent !== "Xem chứng từ" && !b.hasAttribute("disabled"))!;
    elsewhere.focus();
    answer(json({ url: "https://storage.test/refund/r-1.png?sig=1", expiresAt: "2026-12-15T06:05:00Z" }));
    expect(await row.findByRole("link", { name: /Mở chứng từ/ })).not.toHaveFocus();
    expect(elsewhere).toHaveFocus();
  });

  it("offers no evidence link when the refund has none, and explains a missing one (404)", async () => {
    const { user } = open(cashier, () =>
      paid([
        processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: false }),
        processing({ refundId: "r-2", refundCode: "HYRF9K2M4P", status: "COMPLETED", completedAt: "2026-12-15T05:59:00Z", hasEvidence: true }),
      ]),
      { "GET /branches/b-q1/payments/p-1/refunds/r-2/evidence": () => problem(404, "PAYMENT_EVIDENCE_NOT_FOUND") },
    );
    expect((await refundRow()).queryByRole("button", { name: "Xem chứng từ" })).not.toBeInTheDocument();
    const second = await refundRow("HYRF9K2M4P");
    await user.click(second.getByRole("button", { name: "Xem chứng từ" }));
    expect(await second.findByText("Không còn chứng từ cho hoàn tiền này.")).toBeInTheDocument();
  });
});

describe("A shown refund evidence link and the Branch stream", () => {
  beforeEach(() => vi.stubGlobal("EventSource", FakeSource));
  afterEach(() => vi.unstubAllGlobals());

  it("is not asked for again on every Branch event: it renews on its own clock", async () => {
    let current = paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: true })]);
    const { api, user } = open(cashier, () => current, {
      [evidenceRoute]: () => json({ url: "https://storage.test/refund/r-1.png?sig=1", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }),
    });
    const row = await refundRow();
    await user.click(row.getByRole("button", { name: "Xem chứng từ" }));
    await row.findByRole("link", { name: /Mở chứng từ/ });

    act(() => FakeSource.last!.open());
    current = paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: true })], { version: 4 });
    act(() => FakeSource.last!.emit("payment.changed", "01JD", paymentChanged(current.version)));

    await waitFor(() => expect(api.calls.filter((c) => c.route === paymentRoute).length).toBeGreaterThan(1));
    expect(api.calls.filter((c) => c.route === evidenceRoute)).toHaveLength(1);
  });
});

describe("Refund evidence link failures", () => {
  it("offers Thử lại after a network or server error, then moves focus to the link", async () => {
    let fail = true;
    const { user } = open(cashier, () => paid([processing({ status: "COMPLETED", completedAt: "2026-12-15T05:58:00Z", hasEvidence: true })]), {
      [evidenceRoute]: () =>
        fail ? problem(503, "SERVICE_UNAVAILABLE") : json({ url: "https://storage.test/refund/r-1.png?sig=2", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }),
    });
    const row = await refundRow();
    await user.click(row.getByRole("button", { name: "Xem chứng từ" }));
    expect(await row.findByText("Chưa mở được chứng từ.")).toBeInTheDocument();

    fail = false;
    await user.click(row.getByRole("button", { name: "Thử lại" }));
    const link = await row.findByRole("link", { name: /Mở chứng từ/ });
    expect(link).toHaveAttribute("href", "https://storage.test/refund/r-1.png?sig=2");
    expect(link).toHaveFocus();
  });
});
