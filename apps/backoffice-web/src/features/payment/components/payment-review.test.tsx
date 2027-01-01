import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { anOrderDetail } from "../../order/test/orders";
import type { BranchPayment, PaymentReviewItem } from "../api/payment-review";
import { aBranchPayment, anOpenRefund, aReviewItem, aTransaction } from "../test/payment-review";

const cashier = (permissions: string[]): Me => ({
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", ...permissions] }],
});
const viewer = cashier(["PAYMENT_VIEW", "ORDER_VIEW"]);

const rows: PaymentReviewItem[] = [
  aReviewItem(),
  aReviewItem({
    paymentId: "p-2",
    orderCode: "HY261215M9C1R",
    labels: ["PENDING_VERIFICATION", "PARTIALLY_PAID", "UNDERPAYMENT"],
    requiredPrepaymentAmount: 90000,
    verifiedNetPaidAmount: 60000,
    reportedTransactions: [
      { transactionId: "t-a", transactionCode: "HYPAY1AAAA", amount: 60000, reportedAt: "2026-12-15T05:01:00Z", hasEvidence: false, evidenceUsedElsewhere: false },
      { transactionId: "t-b", transactionCode: "HYPAY8ZK5N", amount: 30000, reportedAt: "2026-12-15T05:14:00Z", hasEvidence: true, evidenceUsedElsewhere: true },
    ],
    paymentDueAt: "2026-12-15T05:40:00Z",
    slotStart: "16:00",
  }),
  aReviewItem({ paymentId: "p-3", orderCode: "HY261215B2L6V", labels: ["REVIEW_REQUIRED"], reportedTransactions: [], paymentDueAt: "2026-12-15T04:55:00Z", slotStart: "14:30" }),
];

function server({ queue = rows, payment = aBranchPayment() }: { queue?: PaymentReviewItem[]; payment?: BranchPayment | Response } = {}) {
  const queries: URLSearchParams[] = [];
  let links = 0;
  return {
    queries,
    links: () => links,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      "GET /branches/b-q1/payment-review-queue": (_b: unknown, request: Request) => {
        const query = new URL(request.url).searchParams;
        queries.push(query);
        const label = query.get("label");
        const items = label ? queue.filter((i) => i.labels.includes(label as never)) : queue;
        return json({ items, page: { number: 0, size: 50, totalItems: items.length, totalPages: 1 } });
      },
      "GET /branches/b-q1/payments/p-1": () => (payment instanceof Response ? payment : json(payment)),
      "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail({ fulfillment: { ...anOrderDetail().fulfillment, slotStart: "15:00", slotEnd: "15:30" } })),
      "GET /branches/b-q1/payments/p-1/transactions/t-1/evidence": () => {
        links += 1;
        return json({ url: `https://storage.test/ev-${links}.png?sig=1`, expiresAt: new Date(Date.now() + 300_000).toISOString() });
      },
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T05:18:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("Payment Review queue (D3j screen 33, API 05 §3.1)", () => {
  it("lists the Branch's payments to review with labels, the latest report, amounts and the due time", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/payments", fake.handlers, viewer);

    expect(await screen.findByRole("heading", { level: 1, name: "Duyệt thanh toán" })).toBeInTheDocument();
    const first = within(await screen.findByRole("row", { name: /HY261215K7Q2M/ }));
    expect(first.getByText("Chờ kiểm tra")).toBeInTheDocument();
    expect(first.getByText("Sắp hết hạn")).toBeInTheDocument();
    expect(first.getByText("HYPAY7K2M9")).toBeInTheDocument();
    expect(first.getByText("12:06 · có ảnh")).toBeInTheDocument();
    expect(first.getByText("12:20")).toBeInTheDocument();
    expect(first.getByText("· còn 2 phút")).toBeInTheDocument();
    expect(first.getByText("15:00")).toBeInTheDocument();
    expect(first.getByRole("link", { name: "HY261215K7Q2M" })).toHaveAttribute("href", "/branches/b-q1/payments/p-1");

    const second = within(screen.getByRole("row", { name: /HY261215M9C1R/ }));
    expect(second.getByText("12:14 · có ảnh · lần 2")).toBeInTheDocument();
    expect(second.getByText("Ảnh này cũng gắn với đơn khác")).toBeInTheDocument();
    expect(second.getByText(/^60\.000\s₫$/)).toBeInTheDocument();

    const third = within(screen.getByRole("row", { name: /HY261215B2L6V/ }));
    expect(third.getByText("Chưa báo chuyển")).toBeInTheDocument();
    expect(third.getByText("· quá 23 phút")).toBeInTheDocument();
    expect(fake.queries.at(-1)?.get("label")).toBeNull();
  });

  it("filters by label in the URL; the pressed chip shows the count", async () => {
    const fake = server();
    const { user, router } = renderAdmin("/branches/b-q1/payments", fake.handlers, viewer);
    const chips = within(await screen.findByRole("group", { name: "Lọc theo nhãn" }));
    expect(await chips.findByRole("button", { name: "Tất cả 3" })).toHaveAttribute("aria-pressed", "true");

    await user.click(chips.getByRole("button", { name: "Cần xem lại" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ label: "REVIEW_REQUIRED" }));
    expect(await chips.findByRole("button", { name: "Cần xem lại 1" })).toHaveAttribute("aria-pressed", "true");
    expect(fake.queries.at(-1)?.get("label")).toBe("REVIEW_REQUIRED");
    await waitFor(() => expect(screen.queryByRole("row", { name: /HY261215K7Q2M/ })).not.toBeInTheDocument());
  });

  it("filters by the refund labels (D3k screen 43, BK3); a cancelled Order with an open refund is in the queue", async () => {
    const cancelled = aReviewItem({
      paymentId: "p-9",
      orderCode: "HY261215C4N8Q",
      labels: ["REFUND_REQUESTED"],
      verifiedNetPaidAmount: 115000,
      reportedTransactions: [],
      paymentDueAt: null,
      orderStatus: "CANCELLED",
    });
    const approval = aReviewItem({ paymentId: "p-8", orderCode: "HY261215T4W7E", labels: ["REFUND_APPROVAL_REQUIRED"], reportedTransactions: [], paymentDueAt: null });
    const fake = server({ queue: [...rows, cancelled, approval] });
    const { user, router } = renderAdmin("/branches/b-q1/payments", fake.handlers, viewer);

    const row = within(await screen.findByRole("row", { name: /HY261215C4N8Q/ }));
    expect(row.getByText("Hoàn do huỷ đơn")).toBeInTheDocument();
    expect(row.getByText("Đơn đã huỷ")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /HY261215K7Q2M/ })).queryByText("Đơn đã huỷ")).not.toBeInTheDocument();

    const chips = within(screen.getByRole("group", { name: "Lọc theo nhãn" }));
    await user.click(chips.getByRole("button", { name: "Chờ duyệt hoàn" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ label: "REFUND_APPROVAL_REQUIRED" }));
    expect(fake.queries.at(-1)?.get("label")).toBe("REFUND_APPROVAL_REQUIRED");
    expect(await chips.findByRole("button", { name: "Chờ duyệt hoàn 1" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.queryByRole("row", { name: /HY261215C4N8Q/ })).not.toBeInTheDocument());
    expect(screen.getByRole("row", { name: /HY261215T4W7E/ })).toBeInTheDocument();
  });

  it("a transfer still reported on a cancelled Order has its label and filter (Decision BR2, FE #215)", async () => {
    const late = aReviewItem({ paymentId: "p-7", orderCode: "HY261215L8T3V", labels: ["CANCELLED_TRANSFER_PENDING"], paymentDueAt: null, orderStatus: "CANCELLED" });
    const fake = server({ queue: [...rows, late] });
    const { user, router } = renderAdmin("/branches/b-q1/payments", fake.handlers, viewer);

    const row = within(await screen.findByRole("row", { name: /HY261215L8T3V/ }));
    expect(row.getByText("Chuyển khoản chờ xác minh (đơn đã huỷ)")).toBeInTheDocument();
    expect(row.getByText("Đơn đã huỷ")).toBeInTheDocument();

    const chips = within(screen.getByRole("group", { name: "Lọc theo nhãn" }));
    await user.click(chips.getByRole("button", { name: "Chuyển khoản chờ xác minh (đơn đã huỷ)" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ label: "CANCELLED_TRANSFER_PENDING" }));
    expect(fake.queries.at(-1)?.get("label")).toBe("CANCELLED_TRANSFER_PENDING");
    await waitFor(() => expect(screen.queryByRole("row", { name: /HY261215K7Q2M/ })).not.toBeInTheDocument());
    expect(screen.getByRole("row", { name: /HY261215L8T3V/ })).toBeInTheDocument();
  });

  it("shows the oldest open refund in a 'Hoàn tiền' column (D3k screen 43, BE #231)", async () => {
    const cancelled = aReviewItem({
      paymentId: "p-9",
      orderCode: "HY261215C4N8Q",
      labels: ["REFUND_REQUESTED"],
      reportedTransactions: [],
      paymentDueAt: null,
      orderStatus: "CANCELLED",
      openRefund: anOpenRefund({ amount: 115000, createdBy: { type: "SYSTEM", displayName: null }, createdAt: "2026-12-15T05:30:00Z", openRefundCount: 2 }),
    });
    renderAdmin("/branches/b-q1/payments", server({ queue: [...rows, cancelled] }).handlers, viewer);

    expect(await screen.findByRole("columnheader", { name: "Hoàn tiền" })).toBeInTheDocument();
    const row = within(await screen.findByRole("row", { name: /HY261215C4N8Q/ }));
    expect(row.getByText(/115\.000\s₫ · hệ thống/)).toBeInTheDocument();
    expect(row.getByText("Huỷ đơn 12:30 · kiểm tra số tiền")).toBeInTheDocument();
    expect(row.getByText("+1")).toBeInTheDocument();
    expect(row.getByText("hoàn tiền khác đang mở")).toBeInTheDocument();
    const none = within(screen.getByRole("row", { name: /HY261215K7Q2M/ }));
    expect(none.getByText("Không có hoàn tiền")).toBeInTheDocument();
  });

  it("an empty refund filter talks about refunds", async () => {
    renderAdmin("/branches/b-q1/payments?label=REFUND_PROCESSING", server({ queue: [] }).handlers, viewer);
    expect(await screen.findByText("Không còn khoản nào đang hoàn tiền")).toBeInTheDocument();
    expect(screen.getByText("Hoàn tiền mới sẽ hiện ở đây ngay.")).toBeInTheDocument();
  });

  it("an empty filter says so and offers all labels", async () => {
    const fake = server({ queue: [] });
    const { user, router } = renderAdmin("/branches/b-q1/payments?label=PENDING_VERIFICATION", fake.handlers, viewer);
    expect(await screen.findByText("Không còn khoản nào chờ kiểm tra")).toBeInTheDocument();
    expect(screen.getByText("Khoản mới khách báo chuyển sẽ hiện ở đây ngay.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xem tất cả nhãn" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("a failed load says so with a retry", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/payments", { ...fake.handlers, "GET /branches/b-q1/payment-review-queue": () => problem(503, "SERVICE_UNAVAILABLE") }, viewer);
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa tải được hàng đợi thanh toán. Kiểm tra mạng rồi thử lại.");
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it.each(["PERMISSION_DENIED", "BRANCH_SCOPE_DENIED"])("a refusal by the API (403 %s) says it is about permission", async (code) => {
    const fake = server();
    renderAdmin("/branches/b-q1/payments", { ...fake.handlers, "GET /branches/b-q1/payment-review-queue": () => problem(403, code) }, viewer);
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn không có quyền xem thanh toán ở chi nhánh này.");
  });

  it("ignores a label that is not one (?label=toString)", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/payments?label=toString", fake.handlers, viewer);
    expect(await screen.findByRole("button", { name: "Tất cả 3" })).toHaveAttribute("aria-pressed", "true");
    expect(fake.queries.at(-1)?.get("label")).toBeNull();
  });

  it("needs PAYMENT_VIEW: no menu entry and no screen without it", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/payments", fake.handlers, cashier(["ORDER_VIEW", "PAYMENT_VERIFY"]));
    expect(await screen.findByText("Bạn không có quyền xem màn này ở phạm vi đang chọn.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Duyệt thanh toán" })).not.toBeInTheDocument();
    expect(fake.queries).toHaveLength(0);
  });

  it("the menu shows 'Duyệt thanh toán' with PAYMENT_VIEW", async () => {
    renderAdmin("/branches/b-q1/payments", server().handlers, viewer);
    expect(await screen.findByRole("link", { name: "Duyệt thanh toán" })).toHaveAttribute("href", "/branches/b-q1/payments");
  });
});

describe("Payment detail and evidence (D3j screen 34, API 05 §3.2)", () => {
  it("shows the transactions, the amounts and the customer's screenshot from a short-lived link", async () => {
    const fake = server();
    const { user } = renderAdmin("/branches/b-q1/payments/p-1", fake.handlers, viewer);

    expect(await screen.findByRole("heading", { level: 1, name: "Thanh toán đơn HY261215K7Q2M" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Duyệt thanh toán" })).toHaveAttribute("href", "/branches/b-q1/payments");
    expect(screen.getByRole("link", { name: "Mở chi tiết đơn" })).toHaveAttribute("href", "/branches/b-q1/orders/o-1");

    const txs = within(screen.getByRole("region", { name: "Giao dịch" }));
    const reported = within(txs.getByRole("row", { name: /HYPAY7K2M9/ }));
    expect(reported.getByText("Khách báo đã chuyển")).toBeInTheDocument();
    expect(reported.getByText("12:06")).toBeInTheDocument();
    expect(txs.getByRole("row", { name: /HYPAY7K2M9/ })).toHaveAttribute("aria-selected", "true");
    expect(within(txs.getByRole("row", { name: /HYPAY3B8R1/ })).getByText("Hết hạn")).toBeInTheDocument();

    const facts = within(screen.getByRole("complementary", { name: "Số tiền" }));
    expect(facts.getByText("Yêu cầu trả trước").nextElementSibling).toHaveTextContent("Toàn bộ");
    expect(facts.getByText("Cần trả trước").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
    expect(facts.getByText("Đã xác minh").nextElementSibling).toHaveTextContent(/^0\s₫$/);
    expect(facts.getByText("Còn thiếu").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
    expect(facts.getByText("Hạn thanh toán").nextElementSibling).toHaveTextContent("12:20 · còn 2 phút");
    expect(await facts.findByText("Giờ lấy")).toBeInTheDocument();
    expect(facts.getByText("Giờ lấy").nextElementSibling).toHaveTextContent("15:00 – 15:30");

    const evidence = within(screen.getByRole("region", { name: "Ảnh chuyển khoản của khách" }));
    const img = await evidence.findByRole("img", { name: "Ảnh chuyển khoản khách gửi cho HYPAY7K2M9" });
    expect(img).toHaveAttribute("src", "https://storage.test/ev-1.png?sig=1");
    expect(evidence.getByText("Liên kết xem ảnh hết hạn sau 5 phút")).toBeInTheDocument();
    expect(evidence.getByRole("link", { name: /Mở tab mới/ })).toHaveAttribute("href", "https://storage.test/ev-1.png?sig=1");

    await user.click(evidence.getByRole("button", { name: "Phóng to" }));
    expect(evidence.getByRole("button", { name: "Phóng to" })).toHaveAttribute("aria-pressed", "true");
    await user.click(evidence.getByRole("button", { name: "Xoay" }));
    expect(img.style.transform).toContain("rotate(90deg)");

    // An expired transaction has no screenshot; nothing is fetched for it.
    await user.click(txs.getByRole("button", { name: "HYPAY3B8R1" }));
    expect(txs.getByRole("row", { name: /HYPAY3B8R1/ })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Giao dịch này không có ảnh.")).toBeInTheDocument();
    expect(fake.links()).toBe(1);
  });

  it("with nothing reported, the newest transaction is picked (the API lists them oldest first)", async () => {
    const payment = aBranchPayment({
      labels: ["REVIEW_REQUIRED"],
      transactions: [
        aTransaction({ transactionId: "t-old", transactionCode: "HYPAYOLD01", status: "EXPIRED", customerReportedAt: null, hasEvidence: false }),
        aTransaction({ transactionId: "t-new", transactionCode: "HYPAYNEW02", status: "FAILED", hasEvidence: false }),
      ],
    });
    renderAdmin("/branches/b-q1/payments/p-1", server({ payment }).handlers, viewer);
    const txs = within(await screen.findByRole("region", { name: "Giao dịch" }));
    expect(txs.getByRole("row", { name: /HYPAYNEW02/ })).toHaveAttribute("aria-selected", "true");
    expect(txs.getByRole("row", { name: /HYPAYOLD01/ })).not.toHaveAttribute("aria-selected");
  });

  it("a screenshot no longer usable (404 PAYMENT_EVIDENCE_NOT_FOUND) says so", async () => {
    const fake = server();
    renderAdmin(
      "/branches/b-q1/payments/p-1",
      { ...fake.handlers, "GET /branches/b-q1/payments/p-1/transactions/t-1/evidence": () => problem(404, "PAYMENT_EVIDENCE_NOT_FOUND") },
      viewer,
    );
    const evidence = within(await screen.findByRole("region", { name: "Ảnh chuyển khoản của khách" }));
    expect(await evidence.findByText("Ảnh không còn xem được (đã xoá hoặc bị chặn).")).toBeInTheDocument();
  });

  it("a payment of another Branch (404 PAYMENT_NOT_FOUND) is not found", async () => {
    renderAdmin("/branches/b-q1/payments/p-1", server({ payment: problem(404, "PAYMENT_NOT_FOUND") }).handlers, viewer);
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy thanh toán này ở chi nhánh đang chọn.");
  });

  it("without ORDER_VIEW: no pickup time and no link to the Order", async () => {
    renderAdmin("/branches/b-q1/payments/p-1", server().handlers, cashier(["PAYMENT_VIEW"]));
    expect(await screen.findByRole("heading", { level: 1, name: "Thanh toán đơn HY261215K7Q2M" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Mở chi tiết đơn" })).not.toBeInTheDocument();
    expect(screen.queryByText("Giờ lấy")).not.toBeInTheDocument();
  });
});
