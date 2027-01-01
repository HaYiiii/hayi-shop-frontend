import { describe, expect, it } from "vitest";
import { anOpenRefund, aReviewItem } from "./test/payment-review";
import { dueText, labelChips, openRefundText, outstandingDeposit, reportedText, reviewLabel, transactionStatus } from "./payment-review";

const now = new Date("2026-12-15T05:18:00Z"); // 12:18 in Asia/Ho_Chi_Minh

describe("Payment Review labels (D3j screen 33, API 05 §3.1, Decision BH)", () => {
  it("names and colours every label as in D3j", () => {
    expect(reviewLabel("PENDING_VERIFICATION")).toEqual({ label: "Chờ kiểm tra", tone: "warning" });
    expect(reviewLabel("PAYMENT_EXPIRING")).toEqual({ label: "Sắp hết hạn", tone: "danger" });
    expect(reviewLabel("REVIEW_REQUIRED")).toEqual({ label: "Cần xem lại", tone: "danger" });
    expect(reviewLabel("PARTIALLY_PAID")).toEqual({ label: "Trả trước chưa đủ", tone: "neutral" });
    expect(reviewLabel("UNDERPAYMENT")).toEqual({ label: "Chuyển thiếu", tone: "neutral" });
    expect(reviewLabel("OVERPAYMENT")).toEqual({ label: "Chuyển dư", tone: "neutral" });
    expect(reviewLabel("STAFF_HOLD")).toEqual({ label: "Đang giữ", tone: "info" });
    expect(reviewLabel("CANCELLED_TRANSFER_PENDING")).toEqual({ label: "Chuyển khoản chờ xác minh (đơn đã huỷ)", tone: "warning" });
    expect(reviewLabel("REFUND_REQUESTED")).toEqual({ label: "Hoàn do huỷ đơn", tone: "warning" });
    expect(reviewLabel("REFUND_APPROVAL_REQUIRED")).toEqual({ label: "Chờ duyệt hoàn", tone: "warning" });
    expect(reviewLabel("REFUND_PROCESSING")).toEqual({ label: "Đang hoàn tiền", tone: "info" });
  });

  it("offers the filter chips in the design's order, 'Tất cả' first", () => {
    expect(labelChips.map((c) => c.label)).toEqual([
      "Tất cả",
      "Chờ kiểm tra",
      "Sắp hết hạn",
      "Cần xem lại",
      "Trả trước chưa đủ",
      "Chuyển thiếu",
      "Chuyển dư",
      "Đang giữ",
      "Chuyển khoản chờ xác minh (đơn đã huỷ)",
      "Hoàn do huỷ đơn",
      "Chờ duyệt hoàn",
      "Đang hoàn tiền",
    ]);
  });
});

describe("dueText", () => {
  it("says how long is left or how late it is, in Branch time", () => {
    expect(dueText("2026-12-15T05:20:00Z", now, false)).toEqual({ time: "12:20", note: "còn 2 phút", late: false });
    expect(dueText("2026-12-15T04:55:00Z", now, false)).toEqual({ time: "11:55", note: "quá 23 phút", late: true });
    expect(dueText("2026-12-15T05:18:20Z", now, false)).toEqual({ time: "12:18", note: "còn dưới 1 phút", late: false });
  });

  it("a held Payment says so instead of a countdown; no due date has nothing", () => {
    expect(dueText("2026-12-15T04:50:00Z", now, true)).toEqual({ time: "11:50", note: "đang giữ", late: false });
    expect(dueText(null, now, false)).toBeNull();
  });
});

describe("openRefundText (D3k screen 43, BE #231)", () => {
  it("a system refund from a paid cancel: amount, 'hệ thống', check the amount", () => {
    const refund = anOpenRefund({ amount: 115000, createdBy: { type: "SYSTEM", displayName: null }, createdAt: "2026-12-15T05:30:00Z" });
    expect(openRefundText(refund, now)).toEqual({ amount: 115000, who: "hệ thống", meta: "Huỷ đơn 12:30 · kiểm tra số tiền", more: 0 });
  });

  it("a Staff refund waiting for approval: who asked, when", () => {
    expect(openRefundText(anOpenRefund(), now)).toEqual({ amount: 30000, who: "Lê An", meta: "Tạo 12:40", more: 0 });
    const nameless = anOpenRefund({ createdBy: { type: "STAFF", displayName: null } });
    expect(openRefundText(nameless, now).who).toBe("nhân viên");
  });

  it("an approved or processing refund: the method, who approved and when", () => {
    const approved = anOpenRefund({ status: "PROCESSING", approvedBy: { displayName: "Lê An" }, approvedAt: "2026-12-15T05:50:00Z" });
    expect(openRefundText(approved, now)).toEqual({ amount: 30000, who: "chuyển khoản lại", meta: "Đã duyệt 12:50 · Lê An", more: 0 });
    const gone = anOpenRefund({ status: "APPROVED", method: "CASH", approvedBy: { displayName: null }, approvedAt: "2026-12-15T05:50:00Z" });
    expect(openRefundText(gone, now)).toMatchObject({ who: "tiền mặt tại quầy", meta: "Đã duyệt 12:50" });
  });

  it("counts the other open refunds of the Payment ('+n')", () => {
    expect(openRefundText(anOpenRefund({ openRefundCount: 3 }), now).more).toBe(2);
  });

  it("a refund from another day carries its day (#180 review)", () => {
    expect(openRefundText(anOpenRefund({ createdAt: "2026-12-14T05:40:00Z" }), now).meta).toBe("Tạo 14/12 12:40");
    const system = anOpenRefund({ createdBy: { type: "SYSTEM", displayName: null }, createdAt: "2026-12-13T05:30:00Z" });
    expect(openRefundText(system, now).meta).toBe("Huỷ đơn 13/12 12:30 · kiểm tra số tiền");
    const approved = anOpenRefund({ status: "APPROVED", approvedBy: { displayName: "Lê An" }, approvedAt: "2026-12-14T05:50:00Z" });
    expect(openRefundText(approved, now).meta).toBe("Đã duyệt 14/12 12:50 · Lê An");
  });
});

describe("reportedText", () => {
  it("the latest report: code, amount, time, evidence, which report", () => {
    const item = aReviewItem({
      reportedTransactions: [
        { transactionId: "t-1", transactionCode: "HYPAY1AAAA", amount: 60000, reportedAt: "2026-12-15T05:01:00Z", hasEvidence: false, evidenceUsedElsewhere: false },
        { transactionId: "t-2", transactionCode: "HYPAY8ZK5N", amount: 30000, reportedAt: "2026-12-15T05:14:00Z", hasEvidence: true, evidenceUsedElsewhere: true },
      ],
    });
    expect(reportedText(item)).toEqual({ code: "HYPAY8ZK5N", amount: 30000, meta: "12:14 · có ảnh · lần 2", warning: "Ảnh này cũng gắn với đơn khác" });
    expect(reportedText(aReviewItem({ reportedTransactions: [] }))).toBeNull();
  });
});

describe("outstandingDeposit / transactionStatus", () => {
  it("what is still missing of the prepayment, never negative", () => {
    expect(outstandingDeposit({ requiredPrepaymentAmount: 115000, verifiedNetPaidAmount: 100000 })).toBe(15000);
    expect(outstandingDeposit({ requiredPrepaymentAmount: 115000, verifiedNetPaidAmount: 120000 })).toBe(0);
  });

  it("names transaction states for Staff", () => {
    expect(transactionStatus("CUSTOMER_REPORTED")).toEqual({ label: "Khách báo đã chuyển", tone: "info" });
    expect(transactionStatus("SUCCEEDED")).toEqual({ label: "Đã xác minh", tone: "success" });
    expect(transactionStatus("FAILED")).toEqual({ label: "Không thấy tiền", tone: "danger" });
    expect(transactionStatus("EXPIRED")).toEqual({ label: "Hết hạn", tone: "neutral" });
  });
});
