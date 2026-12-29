import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { anOrderDetail } from "../../order/test/orders";
import type { BranchPayment } from "../api/payment-review";
import { FakeSource } from "../../../test/fake-source";
import { aBranchPayment, aRefund, aTransaction } from "../test/payment-review";

const staffWith = (permissions: string[]): Me => ({
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "PAYMENT_VIEW", ...permissions] }],
});
const requester = staffWith(["REFUND_REQUEST"]);

/** A Payment fully paid by QR (115.000 ₫ verified). */
const paid = (over: Partial<BranchPayment> = {}): BranchPayment =>
  aBranchPayment({
    paidAmount: 115000,
    verifiedNetPaidAmount: 115000,
    refundableAmount: 115000,
    outstandingAmount: 0,
    settlementStatus: "PAID",
    workflowState: "NONE",
    labels: [],
    transactions: [aTransaction({ status: "SUCCEEDED", receivedAmount: 115000, providerReference: "FT1", verifiedAt: "2026-12-15T05:09:00Z" })],
    ...over,
  });

type Handler = (body: unknown, request: Request) => Response;
const refundRoute = "POST /branches/b-q1/payments/p-1/refunds";

function open(me: Me, payment: BranchPayment | (() => BranchPayment), actions: Record<string, Handler> = {}) {
  return renderAdmin(
    "/branches/b-q1/payments/p-1",
    {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      "GET /branches/b-q1/payments/p-1": () => json(typeof payment === "function" ? payment() : payment),
      "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail()),
      ...actions,
    },
    me,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T06:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("Refund list (D3k screen 38, API 05 §3.4)", () => {
  it("lists every refund, oldest first, with code, amount, method, reason, status and who asked", async () => {
    open(
      requester,
      paid({
        refundedAmount: 20000,
        refundableAmount: 65000,
        settlementStatus: "PARTIALLY_REFUNDED",
        refunds: [
          aRefund({ refundId: "r-0", refundCode: "HYRF3B8K1P", amount: 20000, status: "COMPLETED", method: "CASH", reasonCode: "STORE_ISSUE", reasonText: null, createdAt: "2026-12-15T05:20:00Z", completedAt: "2026-12-15T05:35:00Z" }),
          aRefund(),
          aRefund({ refundId: "r-2", refundCode: "HYRF5D1W8Q", amount: 115000, reasonCode: "ORDER_CANCELLED", reasonText: null, requestedByUserId: null, createdAt: "2026-12-15T05:50:00Z" }),
        ],
      }),
    );
    const table = await screen.findByRole("table", { name: "Các hoàn tiền" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([
      "HYRF3B8K1P12:20 · Nhân viên",
      "HYRF7M2Q4K12:40 · Nhân viên",
      "HYRF5D1W8Q12:50 · Hệ thống",
    ]);
    expect(within(rows[0]!).getByText("Đã hoàn")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Tiền mặt tại quầy")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Sự cố tại tiệm")).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/^30\.000\s₫$/)).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Chờ duyệt")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Hết nguyên liệu · “Hết topping trân châu”")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Huỷ đơn")).toBeInTheDocument();
    // The summary shows the server's refunded amount.
    const facts = screen.getByRole("complementary", { name: "Số tiền" });
    expect(within(facts).getByText("Đã hoàn").nextElementSibling).toHaveTextContent(/^20\.000\s₫$/);
    expect(within(facts).getByText("Còn hoàn được").nextElementSibling).toHaveTextContent(/^65\.000\s₫$/);
  });

  it("says there is none yet", async () => {
    open(requester, paid());
    expect(await screen.findByText("Chưa có hoàn tiền nào. Hoàn một phần được, kể cả khi đơn không huỷ.")).toBeInTheDocument();
  });

  it("hides “Tạo hoàn tiền…” without REFUND_REQUEST (UX only; the server enforces)", async () => {
    open(staffWith([]), paid());
    await screen.findByRole("region", { name: "Hoàn tiền" });
    expect(screen.queryByRole("button", { name: "Tạo hoàn tiền…" })).not.toBeInTheDocument();
  });

  it("offers no refund when nothing is left to refund (refundableAmount 0, BE #200)", async () => {
    open(requester, paid({ refundableAmount: 0 }));
    await screen.findByRole("region", { name: "Hoàn tiền" });
    expect(screen.queryByRole("button", { name: "Tạo hoàn tiền…" })).not.toBeInTheDocument();
  });
});

describe("Create a refund (D3k screen 39)", () => {
  it("sends amount, method, reason and text with an Idempotency-Key, then lists it as REQUESTED", async () => {
    let payment = paid();
    const { api, user } = open(requester, () => payment, {
      [refundRoute]: () => {
        payment = paid({ refunds: [aRefund({ refundCode: "HYRF9Z2X7C", amount: 30000, reasonCode: "CUSTOMER_REQUEST", reasonText: "Khách đổi ý" })] });
        return json({ refundId: "r-1", payment }, 201);
      },
    });
    await user.click(await screen.findByRole("button", { name: "Tạo hoàn tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Tạo hoàn tiền cho đơn HY261215K7Q2M" }));
    // ORDER_CANCELLED is the system's only (Decision BK1): never offered.
    expect(dialog.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual([
      "MANUAL_BANK_TRANSFER",
      "CASH",
      "CUSTOMER_REQUEST",
      "OUT_OF_STOCK",
      "STORE_ISSUE",
      "OVERPAYMENT",
      "OTHER",
    ]);
    expect(dialog.getByRole("radio", { name: "Chuyển khoản lại" })).toBeChecked();
    // The amount starts at what the server says is left (BE #200); the client never computes it.
    expect(dialog.getByLabelText("Số tiền hoàn")).toHaveValue("115.000");
    expect(dialog.getByLabelText("Số tiền hoàn")).toHaveAccessibleDescription(/^Còn hoàn được 115\.000\s₫\.$/);
    await user.clear(dialog.getByLabelText("Số tiền hoàn"));
    await user.type(dialog.getByLabelText("Số tiền hoàn"), "30000");
    await user.click(dialog.getByRole("radio", { name: "Khách yêu cầu" }));
    await user.type(dialog.getByLabelText(/Ghi rõ/), "Khách đổi ý");
    await user.click(dialog.getByRole("button", { name: /^Tạo yêu cầu hoàn 30\.000\s₫$/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã tạo yêu cầu hoàn 30.000 ₫ (HYRF9Z2X7C). Chờ người có quyền duyệt.");
    expect(api.bodyOf(refundRoute)).toEqual({ amount: 30000, method: "MANUAL_BANK_TRANSFER", reasonCode: "CUSTOMER_REQUEST", reasonText: "Khách đổi ý" });
    expect(api.calls.findLast((c) => c.route === refundRoute)?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    const row = within(screen.getByRole("table", { name: "Các hoàn tiền" })).getByRole("row", { name: /HYRF9Z2X7C/ });
    expect(within(row).getByText("Chờ duyệt")).toBeInTheDocument();
  });

  it("checks the fields before sending: amount, reason, and a text for “Khác”", async () => {
    const { api, user } = open(requester, paid());
    await user.click(await screen.findByRole("button", { name: "Tạo hoàn tiền…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("Số tiền hoàn"));
    await user.click(dialog.getByRole("button", { name: "Tạo yêu cầu hoàn" }));
    expect(dialog.getByText("Nhập số tiền hoàn, lớn hơn 0.")).toBeInTheDocument();
    expect(dialog.getByText("Chọn lý do hoàn tiền.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Số tiền hoàn")).toHaveFocus();
    await user.type(dialog.getByLabelText("Số tiền hoàn"), "10000");
    await user.click(dialog.getByRole("radio", { name: "Khác" }));
    await user.click(dialog.getByRole("button", { name: /^Tạo yêu cầu hoàn/ }));
    expect(dialog.getByText("Ghi rõ lý do khi chọn “Khác”.")).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === refundRoute)).toBe(false);
  });

  it("shows 422 REFUND_AMOUNT_EXCEEDS_REFUNDABLE on the amount with the server's limit, and reloads the Payment", async () => {
    const { api, user } = open(requester, paid(), {
      [refundRoute]: () =>
        new Response(JSON.stringify({ status: 422, code: "REFUND_AMOUNT_EXCEEDS_REFUNDABLE", refundableAmount: 65000, requestedAmount: 115000 }), {
          status: 422,
          headers: { "Content-Type": "application/problem+json" },
        }),
    });
    await user.click(await screen.findByRole("button", { name: "Tạo hoàn tiền…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Khách chuyển dư" }));
    const loads = api.calls.filter((c) => c.route === "GET /branches/b-q1/payments/p-1").length;
    await user.click(dialog.getByRole("button", { name: /^Tạo yêu cầu hoàn/ }));
    const amount = dialog.getByLabelText("Số tiền hoàn");
    expect(await dialog.findByText(/^Vượt số còn hoàn được: tối đa 65\.000\s₫\. Đã tải lại thanh toán\.$/)).toBeInTheDocument();
    expect(amount).toHaveAttribute("aria-invalid", "true");
    await vi.waitFor(() => expect(api.calls.filter((c) => c.route === "GET /branches/b-q1/payments/p-1").length).toBeGreaterThan(loads));
  });

  it("a retry after a lost answer sends the same Idempotency-Key, so no second refund opens", async () => {
    let lost = true;
    const { api, user } = open(requester, paid(), {
      [refundRoute]: () => {
        if (lost) {
          lost = false;
          throw new TypeError("Failed to fetch");
        }
        return json({ refundId: "r-1", payment: paid({ refunds: [aRefund()] }) }, 201);
      },
    });
    await user.click(await screen.findByRole("button", { name: "Tạo hoàn tiền…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("Số tiền hoàn"));
    await user.type(dialog.getByLabelText("Số tiền hoàn"), "30000");
    await user.click(dialog.getByRole("radio", { name: "Hết nguyên liệu" }));
    const submit = dialog.getByRole("button", { name: /^Tạo yêu cầu hoàn/ });
    await user.click(submit);
    expect(await dialog.findByText("Chưa gửi được. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    await user.click(submit);
    await screen.findByRole("status");

    const keys = api.calls.filter((c) => c.route === refundRoute).map((c) => c.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});

describe("Refund list stays live (API 15 §4, BE #184)", () => {
  beforeEach(() => vi.stubGlobal("EventSource", FakeSource));
  afterEach(() => vi.unstubAllGlobals());

  it("reloads the refunds on payment.changed even when the Payment version did not move", async () => {
    let current = paid();
    open(requester, () => current);
    expect(await screen.findByText("Chưa có hoàn tiền nào. Hoàn một phần được, kể cả khi đơn không huỷ.")).toBeInTheDocument();

    act(() => FakeSource.last!.open());
    current = paid({ refunds: [aRefund({ refundCode: "HYRF2T6N4M" })] });
    act(() =>
      FakeSource.last!.emit("payment.changed", "01J9", {
        orderId: "o-1",
        paymentId: "p-1",
        settlementStatus: "PAID",
        workflowState: "NONE",
        version: current.version,
        change: "REFUND_REQUEST",
      }),
    );
    const table = await screen.findByRole("table", { name: "Các hoàn tiền" });
    expect(within(table).getByText("HYRF2T6N4M")).toBeInTheDocument();
  });
});
