import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { anOrderDetail } from "../../order/test/orders";
import type { BranchPayment } from "../api/payment-review";
import { aBranchPayment, aRefund, aTransaction } from "../test/payment-review";

const cashier = (permissions: string[]): Me => ({
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", ...permissions] }],
});
const verifier = cashier(["PAYMENT_VIEW", "PAYMENT_VERIFY", "PAYMENT_HOLD", "ORDER_VIEW", "ORDER_CONFIRM"]);

const verified = (amount: number, over: Partial<BranchPayment> = {}): BranchPayment =>
  aBranchPayment({
    paidAmount: amount,
    verifiedNetPaidAmount: amount,
    outstandingAmount: 115000 - amount,
    settlementStatus: amount >= 115000 ? "PAID" : "PARTIALLY_PAID",
    labels: amount >= 115000 ? [] : ["PARTIALLY_PAID", "UNDERPAYMENT"],
    transactions: [
      aTransaction({ transactionId: "t-0", transactionCode: "HYPAY3B8R1", status: "EXPIRED", customerReportedAt: null, hasEvidence: false }),
      aTransaction({ status: "SUCCEEDED", receivedAmount: amount, providerReference: "FT25284123456", verifiedAt: "2026-12-15T05:19:00Z" }),
    ],
    ...over,
  });

type Handler = (body: unknown, request: Request) => Response;

function server(actions: Record<string, Handler> = {}, payment: BranchPayment = aBranchPayment()) {
  return {
    "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
    "GET /branches/b-q1/payments/p-1": () => json(payment),
    "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail()),
    "GET /branches/b-q1/payments/p-1/transactions/t-1/evidence": () =>
      json({ url: "https://storage.test/ev.png", expiresAt: new Date(Date.now() + 300_000).toISOString() }),
    ...actions,
  };
}

const open = (me: Me = verifier, actions: Record<string, Handler> = {}, payment?: BranchPayment) =>
  renderAdmin("/branches/b-q1/payments/p-1", server(actions, payment), me);

const verifyRoute = "POST /branches/b-q1/payments/p-1/transactions/t-1/verify";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T05:18:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("Verify a transfer (D3j screen 34, API 05 §3.2)", () => {
  it("records the received amount and bank reference with an Idempotency-Key, then offers to confirm the Order", async () => {
    const { api, user } = open(verifier, {
      [verifyRoute]: () => json({ payment: verified(115000), orderEligibleForConfirmation: true }),
      "POST /branches/b-q1/orders/o-1/confirm": () => json(anOrderDetail({ status: "CONFIRMED" })),
    });
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    expect(form.getByLabelText("Số tiền thực nhận")).toHaveValue("115.000");
    await user.type(form.getByLabelText("Mã giao dịch ngân hàng"), " FT25284123456 ");
    await user.type(form.getByLabelText(/Ghi chú/), "Khớp sao kê");
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));

    const result = await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });
    expect(result).toHaveTextContent("Đã ghi nhận 115.000 ₫ · FT25284123456");
    expect(result).toHaveTextContent("Đơn đủ điều kiện xác nhận.");
    expect(api.bodyOf(verifyRoute)).toEqual({ receivedAmount: 115000, providerReference: "FT25284123456", note: "Khớp sao kê" });
    expect(api.calls.findLast((c) => c.route === verifyRoute)?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);

    await user.click(within(result).getByRole("button", { name: "Xác nhận đơn" }));
    expect(await screen.findByText("Đã xác nhận đơn HY261215K7Q2M.")).toBeInTheDocument();
  });

  it("less than required: says what is missing and offers to collect it at the counter", async () => {
    const { user } = open(verifier, { [verifyRoute]: () => json({ payment: verified(100000), orderEligibleForConfirmation: false }) });
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    await user.clear(form.getByLabelText("Số tiền thực nhận"));
    await user.type(form.getByLabelText("Số tiền thực nhận"), "100000");
    await user.type(form.getByLabelText("Mã giao dịch ngân hàng"), "FT1");
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));

    const result = await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });
    expect(result).toHaveTextContent("Đã ghi nhận 100.000 ₫ · thiếu 15.000 ₫");
    expect(result).toHaveTextContent("Trả trước chưa đủ nên chưa xác nhận đơn được.");
    expect(within(result).queryByRole("button", { name: "Xác nhận đơn" })).not.toBeInTheDocument();
    await user.click(within(result).getByRole("button", { name: "Thu phần thiếu tại quầy…" }));
    expect(within(await screen.findByRole("dialog", { name: "Thu tiền tại quầy" })).getByLabelText("Số tiền thu")).toHaveValue("15.000");
  });

  it("a bank reference used before (409 PAYMENT_REFERENCE_DUPLICATE) is shown under its field", async () => {
    const { user } = open(verifier, { [verifyRoute]: () => problem(409, "PAYMENT_REFERENCE_DUPLICATE") });
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    await user.type(form.getByLabelText("Mã giao dịch ngân hàng"), "FT25284123456");
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));
    expect(await form.findByText("Mã giao dịch này đã dùng cho một lần xác nhận khác. Kiểm tra lại giao dịch.")).toBeInTheDocument();
    expect(form.getByLabelText("Mã giao dịch ngân hàng")).toHaveAttribute("aria-invalid", "true");
  });

  it("checks the amount and reference before sending", async () => {
    const { api, user } = open();
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    await user.clear(form.getByLabelText("Số tiền thực nhận"));
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));
    expect(form.getByText("Nhập số tiền thực nhận, lớn hơn 0.")).toBeInTheDocument();
    expect(form.getByText("Nhập mã giao dịch ngân hàng.")).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === verifyRoute)).toBe(false);
  });
});

describe("Reject, collect, hold (D3j screen 35, API 05 §3.2–§3.3)", () => {
  it("'Không thấy tiền' needs a reason and marks the transfer failed", async () => {
    const route = "POST /branches/b-q1/payments/p-1/transactions/t-1/reject";
    const failed = aBranchPayment({
      transactions: [aTransaction({ status: "FAILED", failureReason: "Không có trong sao kê" })],
      labels: ["REVIEW_REQUIRED"],
    });
    const { api, user } = open(verifier, { [route]: () => json({ payment: failed, orderEligibleForConfirmation: false }) });
    await user.click(await screen.findByRole("button", { name: "Không thấy tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Không thấy khoản chuyển HYPAY7K2M9?" }));
    await user.click(dialog.getByRole("button", { name: "Đánh dấu không thấy tiền" }));
    expect(dialog.getByText("Ghi lý do không thấy tiền.")).toBeInTheDocument();

    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "Không có trong sao kê");
    await user.click(dialog.getByRole("button", { name: "Đánh dấu không thấy tiền" }));
    expect(await screen.findByText("Đã đánh dấu không thấy tiền cho HYPAY7K2M9. Khách có thể tạo mã QR mới.")).toBeInTheDocument();
    expect(api.bodyOf(route)).toEqual({ reason: "Không có trong sao kê" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a transfer already handled elsewhere (409 PAYMENT_TRANSACTION_INVALID_STATE) says so in the dialog", async () => {
    const { user } = open(verifier, {
      "POST /branches/b-q1/payments/p-1/transactions/t-1/reject": () => problem(409, "PAYMENT_TRANSACTION_INVALID_STATE"),
    });
    await user.click(await screen.findByRole("button", { name: "Không thấy tiền…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "x");
    await user.click(dialog.getByRole("button", { name: "Đánh dấu không thấy tiền" }));
    expect(await dialog.findByText(/Thanh toán vừa đổi ở nơi khác/)).toBeInTheDocument();
  });

  it("collects at the counter; a transfer outside the app's QR needs its bank reference", async () => {
    const route = "POST /branches/b-q1/payments/p-1/collect";
    const { api, user } = open(verifier, { [route]: () => json({ payment: verified(115000), orderEligibleForConfirmation: true }) });
    await user.click(await screen.findByRole("button", { name: "Thu tại quầy…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Thu tiền tại quầy" }));
    expect(dialog.getByRole("radio", { name: "Tiền mặt hoặc thẻ tại quầy" })).toBeChecked();
    expect(dialog.getByLabelText("Số tiền thu")).toHaveValue("115.000");

    await user.click(dialog.getByRole("radio", { name: "Chuyển khoản ngoài mã QR của app" }));
    // formatVnd puts a no-break space before ₫.
    const submit = /^Ghi nhận đã thu 115\.000\s₫$/;
    await user.click(dialog.getByRole("button", { name: submit }));
    expect(dialog.getByText("Nhập mã giao dịch ngân hàng.")).toBeInTheDocument();
    await user.type(dialog.getByLabelText(/Mã giao dịch/), "FT9");
    await user.click(dialog.getByRole("button", { name: submit }));

    expect(await screen.findByRole("status", { name: "Kết quả xác nhận tiền" })).toHaveTextContent("Đã ghi nhận 115.000 ₫ · FT9");
    expect(api.bodyOf(route)).toEqual({ method: "MANUAL_QR_TRANSFER", amount: 115000, providerReference: "FT9", note: null });
    expect(api.calls.findLast((c) => c.route === route)?.headers.get("Idempotency-Key")).toBeTruthy();

    // A collect belongs to the Payment, not to the picked transfer: picking another row keeps the result.
    await user.click(screen.getByRole("button", { name: "HYPAY3B8R1" }));
    expect(screen.getByRole("status", { name: "Kết quả xác nhận tiền" })).toHaveTextContent("Đã ghi nhận 115.000 ₫ · FT9");
  });

  it("a retry after a lost answer sends the same Idempotency-Key, so a collect is never recorded twice (Decision BI)", async () => {
    const route = "POST /branches/b-q1/payments/p-1/collect";
    let lost = true;
    const { api, user } = open(verifier, {
      [route]: () => {
        if (lost) {
          lost = false;
          throw new TypeError("Failed to fetch");
        }
        return json({ payment: verified(115000), orderEligibleForConfirmation: true });
      },
    });
    await user.click(await screen.findByRole("button", { name: "Thu tại quầy…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Thu tiền tại quầy" }));
    const submit = /^Ghi nhận đã thu 115\.000\s₫$/;
    await user.click(dialog.getByRole("button", { name: submit }));
    expect(await dialog.findByText("Chưa gửi được. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: submit }));
    await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });

    const keys = api.calls.filter((c) => c.route === route).map((c) => c.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it("a different body gets a new Idempotency-Key", async () => {
    const route = "POST /branches/b-q1/payments/p-1/collect";
    let lost = true;
    const { api, user } = open(verifier, {
      [route]: () => {
        if (lost) {
          lost = false;
          throw new TypeError("Failed to fetch");
        }
        return json({ payment: verified(115000), orderEligibleForConfirmation: true });
      },
    });
    await user.click(await screen.findByRole("button", { name: "Thu tại quầy…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Thu tiền tại quầy" }));
    await user.click(dialog.getByRole("button", { name: /^Ghi nhận đã thu/ }));
    await dialog.findByText("Chưa gửi được. Kiểm tra mạng rồi thử lại.");
    await user.clear(dialog.getByLabelText("Số tiền thu"));
    await user.type(dialog.getByLabelText("Số tiền thu"), "100000");
    await user.click(dialog.getByRole("button", { name: /^Ghi nhận đã thu/ }));
    await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });

    const keys = api.calls.filter((c) => c.route === route).map((c) => c.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("holds until a time with a reason, then shows the hold with 'Bỏ giữ'", async () => {
    const route = "POST /branches/b-q1/payments/p-1/holds";
    const held = aBranchPayment({
      labels: ["STAFF_HOLD"],
      holds: [{ holdId: "h-1", reason: "Chờ kế toán", holdUntil: "2026-12-15T06:30:00Z", heldByUserId: "u-c", createdAt: "2026-12-15T05:18:00Z" }],
    });
    const { api, user } = open(verifier, {
      [route]: () => json({ payment: held }, 201),
      "POST /branches/b-q1/payments/p-1/holds/h-1/release": () => json({ payment: aBranchPayment() }),
    });
    await user.click(await screen.findByRole("button", { name: "Giữ chờ thêm…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Giữ chờ thêm" }));
    expect(dialog.getByLabelText("Giữ đến")).toHaveValue("2026-12-15T12:48");
    await user.clear(dialog.getByLabelText("Giữ đến"));
    await user.type(dialog.getByLabelText("Giữ đến"), "2026-12-15T13:30");
    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "Chờ kế toán");
    await user.click(dialog.getByRole("button", { name: "Giữ đơn" }));

    expect(api.bodyOf(route)).toEqual({ reason: "Chờ kế toán", holdUntil: "2026-12-15T06:30:00.000Z" });
    const banner = await screen.findByRole("status", { name: "Đang giữ" });
    expect(banner).toHaveTextContent("Đang giữ đến 13:30: “Chờ kế toán”. Đơn không bị tự huỷ trong lúc giữ.");
    await user.click(within(banner).getByRole("button", { name: "Bỏ giữ" }));
    expect(await screen.findByText("Đã bỏ giữ. Đơn lại có thể bị tự huỷ khi quá hạn.")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Đang giữ" })).not.toBeInTheDocument();
  });

  it("a hold time already past (400 MUST_BE_FUTURE) is shown under 'Giữ đến'", async () => {
    const invalid = new Response(
      JSON.stringify({ status: 400, code: "VALIDATION_FAILED", errors: [{ field: "holdUntil", code: "MUST_BE_FUTURE" }] }),
      { status: 400, headers: { "Content-Type": "application/problem+json" } },
    );
    const { user } = open(verifier, { "POST /branches/b-q1/payments/p-1/holds": () => invalid });
    await user.click(await screen.findByRole("button", { name: "Giữ chờ thêm…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "x");
    await user.click(dialog.getByRole("button", { name: "Giữ đơn" }));
    expect(await dialog.findByText("Chọn một thời điểm sau bây giờ.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Giữ đến")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("a transfer reported on a cancelled Order (Decision BR2–BR5, FE #215)", () => {
  // BR1: the Order was cancelled with the customer's transfer still reported; the Payment is CANCELLED.
  const cancelled = (over: Partial<BranchPayment> = {}): BranchPayment =>
    aBranchPayment({ settlementStatus: "CANCELLED", workflowState: "NONE", paymentDueAt: null, labels: ["CANCELLED_TRANSFER_PENDING"], ...over });
  const lateVerified = cancelled({
    paidAmount: 115000,
    verifiedNetPaidAmount: 115000,
    refundableAmount: 115000,
    labels: ["REFUND_REQUESTED"],
    transactions: [
      aTransaction({ transactionId: "t-0", transactionCode: "HYPAY3B8R1", status: "EXPIRED", customerReportedAt: null, hasEvidence: false }),
      aTransaction({ status: "SUCCEEDED", receivedAmount: 115000, providerReference: "FT25284123456", verifiedAt: "2026-12-15T05:19:00Z" }),
    ],
    refunds: [aRefund({ refundId: "r-9", refundCode: "HYRF9C4N2T", amount: 115000, reasonCode: "ORDER_CANCELLED", reasonText: null, requestedByUserId: null, createdAt: "2026-12-15T05:19:00Z" })],
  });

  it("shows the label and keeps Verify and 'Không thấy tiền' for the reported transfer; no collect, no hold", async () => {
    const { user } = open(verifier, {}, cancelled());
    expect(await screen.findByText("Chuyển khoản chờ xác minh (đơn đã huỷ)")).toBeInTheDocument();
    expect(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Không thấy tiền…" })).toBeInTheDocument();
    for (const name of ["Thu tại quầy…", "Giữ chờ thêm…"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

    // Only a CUSTOMER_REPORTED transfer can be verified once the Order is cancelled (BR3).
    await user.click(screen.getByRole("button", { name: "HYPAY3B8R1" }));
    expect(screen.queryByRole("form", { name: /Xác nhận tiền/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Không thấy tiền…" })).not.toBeInTheDocument();
  });

  it("a late verify never suggests confirming the Order and shows the system refund", async () => {
    const { user } = open(verifier, { [verifyRoute]: () => json({ payment: lateVerified, orderEligibleForConfirmation: false }) }, cancelled());
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    await user.type(form.getByLabelText("Mã giao dịch ngân hàng"), "FT25284123456");
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));

    const result = await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });
    expect(result).toHaveTextContent("Đã ghi nhận 115.000 ₫ · FT25284123456");
    expect(result).toHaveTextContent("Đơn đã huỷ nên không xác nhận đơn. Hệ thống đã tạo yêu cầu hoàn 115.000 ₫, xem ở mục Hoàn tiền.");
    expect(result).not.toHaveTextContent("thiếu");
    for (const name of ["Xác nhận đơn", "Thu phần thiếu tại quầy…"]) expect(within(result).queryByRole("button", { name })).not.toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Các hoàn tiền" })).getByText("HYRF9C4N2T")).toBeInTheDocument();
  });

  it("'Không thấy tiền' works on a cancelled Order too", async () => {
    const route = "POST /branches/b-q1/payments/p-1/transactions/t-1/reject";
    const rejected = cancelled({ labels: [], transactions: [aTransaction({ status: "FAILED", failureReason: "Không có trong sao kê" })] });
    const { api, user } = open(verifier, { [route]: () => json({ payment: rejected, orderEligibleForConfirmation: false }) }, cancelled());
    await user.click(await screen.findByRole("button", { name: "Không thấy tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Không thấy khoản chuyển HYPAY7K2M9?" }));
    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "Không có trong sao kê");
    await user.click(dialog.getByRole("button", { name: "Đánh dấu không thấy tiền" }));
    expect(await screen.findByText(/Đã đánh dấu không thấy tiền cho HYPAY7K2M9\./)).toBeInTheDocument();
    expect(api.bodyOf(route)).toEqual({ reason: "Không có trong sao kê" });
  });

  it("a cancelled Payment with no reported transfer left offers no transfer action", async () => {
    open(verifier, {}, cancelled({ labels: [], transactions: [aTransaction({ status: "EXPIRED" })] }));
    expect(await screen.findByRole("heading", { level: 1, name: /Thanh toán đơn/ })).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: /Xác nhận tiền/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Không thấy tiền…" })).not.toBeInTheDocument();
  });
});

describe("buttons follow permissions (UX only; the API decides)", () => {
  it("PAYMENT_VIEW alone: nothing to act with", async () => {
    open(cashier(["PAYMENT_VIEW", "ORDER_VIEW"]));
    expect(await screen.findByRole("heading", { level: 1, name: /Thanh toán đơn/ })).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: /Xác nhận tiền/ })).not.toBeInTheDocument();
    for (const name of ["Không thấy tiền…", "Thu tại quầy…", "Giữ chờ thêm…"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });

  it("PAYMENT_VERIFY without PAYMENT_HOLD: no hold; without ORDER_CONFIRM: no confirm after verifying", async () => {
    const { user } = open(cashier(["PAYMENT_VIEW", "PAYMENT_VERIFY"]), {
      [verifyRoute]: () => json({ payment: verified(115000), orderEligibleForConfirmation: true }),
    });
    const form = within(await screen.findByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" }));
    expect(screen.queryByRole("button", { name: "Giữ chờ thêm…" })).not.toBeInTheDocument();
    await user.type(form.getByLabelText("Mã giao dịch ngân hàng"), "FT1");
    await user.click(form.getByRole("button", { name: "Xác nhận đã nhận tiền" }));
    const result = await screen.findByRole("status", { name: "Kết quả xác nhận tiền" });
    expect(result).toHaveTextContent("Đơn đủ điều kiện xác nhận. Người có quyền xác nhận đơn sẽ xác nhận ở Bảng đơn.");
    await waitFor(() => expect(within(result).queryByRole("button", { name: "Xác nhận đơn" })).not.toBeInTheDocument());
  });
});
