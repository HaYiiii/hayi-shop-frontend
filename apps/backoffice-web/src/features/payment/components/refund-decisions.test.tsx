import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, noContent, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { anOrderDetail } from "../../order/test/orders";
import type { BranchPayment, BranchRefund } from "../api/payment-review";
import { FakeSource } from "../../../test/fake-source";
import { paymentChanged } from "../test/events";
import { aBranchPayment, aRefund, aTransaction } from "../test/payment-review";

const staff = (userId: string, permissions: string[]): Me => ({
  userId,
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["MANAGER"], permissions: ["BRANCH_VIEW", "PAYMENT_VIEW", ...permissions] }],
});
/** A manager who did not ask for the refund (`aRefund` is requested by u-a). */
const approver = staff("u-m", ["REFUND_REQUEST", "REFUND_APPROVE"]);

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
    ...over,
  });

type Handler = (body: unknown, request: Request) => Response;
const approveRoute = "POST /branches/b-q1/payments/p-1/refunds/r-1/approve";
const adjustRoute = "PATCH /branches/b-q1/payments/p-1/refunds/r-1";
const rejectRoute = "POST /branches/b-q1/payments/p-1/refunds/r-1/reject";
const paymentRoute = "GET /branches/b-q1/payments/p-1";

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T06:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("Refund actions (D3k screens 38/40, API 05 §3.4)", () => {
  it("offers approve, adjust and reject only on a REQUESTED refund, and only with REFUND_APPROVE", async () => {
    const refunds = [aRefund(), aRefund({ refundId: "r-0", refundCode: "HYRF3B8K1P", status: "COMPLETED", completedAt: "2026-12-15T05:35:00Z" })];
    open(approver, () => paid(refunds));
    const row = await refundRow();
    expect(row.getByRole("button", { name: "Duyệt…" })).toBeInTheDocument();
    expect(row.getByRole("button", { name: "Sửa số tiền…" })).toBeInTheDocument();
    expect(row.getByRole("button", { name: "Từ chối…" })).toBeInTheDocument();
    expect((await refundRow("HYRF3B8K1P")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers no reject on a system refund for a cancelled Order: adjust, then approve (Decision BK5)", async () => {
    const system = aRefund({ refundCode: "HYRF5D1W8Q", amount: 115000, reasonCode: "ORDER_CANCELLED", reasonText: null, requestedByUserId: null });
    open(approver, () => paid([system]));
    const row = await refundRow("HYRF5D1W8Q");
    expect(row.getByRole("button", { name: "Duyệt…" })).toBeInTheDocument();
    expect(row.getByRole("button", { name: "Sửa số tiền…" })).toBeInTheDocument();
    expect(row.queryByRole("button", { name: "Từ chối…" })).not.toBeInTheDocument();
  });

  it("shows no actions without REFUND_APPROVE", async () => {
    open(staff("u-c", ["REFUND_REQUEST"]), () => paid([aRefund()]));
    const table = await screen.findByRole("table", { name: "Các hoàn tiền" });
    expect(within(table).queryByRole("columnheader", { name: "Thao tác" })).not.toBeInTheDocument();
    expect(within(table).queryByRole("button")).not.toBeInTheDocument();
  });

  it("marks a refund its requester approved as self-approved (Decision G7)", async () => {
    const done = aRefund({ status: "COMPLETED", approvedByUserId: "u-a", completedAt: "2026-12-15T05:55:00Z" });
    open(approver, () => paid([done]));
    expect((await refundRow()).getByText("12:55 · tự duyệt")).toBeInTheDocument();
  });
});

describe("Approve (D3k screen 40, Decision G7, API 01 §7)", () => {
  it("asks for step-up, replays the approval with the same key and lists the refund as approved", async () => {
    let current = paid([aRefund()]);
    let steppedUp = false;
    const { api, user } = open(approver, () => current, {
      [approveRoute]: () => {
        if (!steppedUp) return problem(403, "STEP_UP_REQUIRED");
        current = paid([aRefund({ status: "APPROVED", approvedByUserId: "u-m", approvedAt: "2026-12-15T06:00:00Z" })]);
        return json({ refundId: "r-1", payment: current });
      },
      "POST /auth/step-up": () => {
        steppedUp = true;
        return noContent();
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ }));
    expect(dialog.getByText("Nhân viên · 12:40")).toBeInTheDocument();
    expect(dialog.queryByText(/Bạn là người tạo yêu cầu này/)).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Duyệt hoàn tiền" }));

    await user.type(await screen.findByLabelText("Mã từ ứng dụng xác thực"), "482913");
    await user.click(screen.getByRole("button", { name: "Xác thực và tiếp tục" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Đã duyệt hoàn 30.000 ₫ (HYRF7M2Q4K). Người xử lý chuyển tiền cho khách rồi bấm “Đã hoàn”.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect((await refundRow()).getByText("Đã duyệt · chờ hoàn")).toBeInTheDocument();
    const keys = api.calls.filter((c) => c.route === approveRoute).map((c) => c.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it("tells the requester they approve their own refund (Decision G7)", async () => {
    const { user } = open(staff("u-a", ["REFUND_REQUEST", "REFUND_APPROVE"]), () => paid([aRefund()]));
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ }));
    expect(dialog.getByText("Bạn · 12:40")).toBeInTheDocument();
    expect(
      dialog.getByText("Bạn là người tạo yêu cầu này. Bạn được tự duyệt vì có quyền duyệt hoàn tiền; nhật ký ghi “tự duyệt” để quản lý kiểm tra sau."),
    ).toBeInTheDocument();
  });

  it("keeps the dialog open when the step-up is cancelled", async () => {
    const { user } = open(approver, () => paid([aRefund()]), { [approveRoute]: () => problem(403, "STEP_UP_REQUIRED") });
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    const dialog = await screen.findByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ });
    await user.click(within(dialog).getByRole("button", { name: "Duyệt hoàn tiền" }));
    await user.click(await screen.findByRole("button", { name: "Hủy" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Cần xác thực lại để duyệt hoàn tiền. Bấm “Duyệt hoàn tiền” để thử lại.");
  });

  it("closes, reloads and explains when someone else already handled the refund (409)", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(approver, () => current, {
      [approveRoute]: () => {
        current = paid([aRefund({ status: "CANCELLED" })]);
        return problem(409, "REFUND_INVALID_TRANSITION");
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Duyệt hoàn tiền" }));

    const region = within(screen.getByRole("region", { name: "Hoàn tiền" }));
    expect(await region.findByRole("alert")).toHaveTextContent(
      "Hoàn tiền HYRF7M2Q4K vừa được người khác xử lý nên thao tác của bạn không áp dụng. Danh sách đã tải lại.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await (await refundRow()).findByText("Đã từ chối")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === paymentRoute).length).toBeGreaterThan(1);

    await user.click(region.getByRole("button", { name: "Đã hiểu" }));
    expect(region.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Adjust (D3k screen 40)", () => {
  it("needs a new amount and a reason, then saves them", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(approver, () => current, {
      [adjustRoute]: () => {
        current = paid([aRefund({ amount: 25000 })]);
        return json({ refundId: "r-1", payment: current });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Sửa số tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa số tiền hoàn HYRF7M2Q4K" }));
    const amount = dialog.getByLabelText("Số tiền hoàn mới");
    expect(amount).toHaveValue("30.000");
    await user.clear(amount);
    await user.click(dialog.getByRole("button", { name: "Lưu số tiền" }));
    expect(dialog.getByText("Nhập số tiền hoàn mới, lớn hơn 0.")).toBeInTheDocument();
    expect(dialog.getByText("Ghi lý do sửa số tiền.")).toBeInTheDocument();
    expect(amount).toHaveFocus();
    expect(api.calls.some((c) => c.route === adjustRoute)).toBe(false);

    await user.type(amount, "25000");
    await user.type(dialog.getByLabelText(/Lý do sửa/), "Khách lấy lại 1 topping");
    await user.click(dialog.getByRole("button", { name: /^Lưu số tiền 25\.000\s₫$/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã sửa số tiền hoàn HYRF7M2Q4K thành 25.000 ₫.");
    expect(api.bodyOf(adjustRoute)).toEqual({ amount: 25000, adjustReason: "Khách lấy lại 1 topping" });
  });

  it("explains a system refund for a cancelled Order (Decision G6)", async () => {
    const system = aRefund({ refundCode: "HYRF5D1W8Q", amount: 115000, reasonCode: "ORDER_CANCELLED", reasonText: null, requestedByUserId: null });
    const { user } = open(approver, () => paid([system]));
    await user.click((await refundRow("HYRF5D1W8Q")).getByRole("button", { name: "Sửa số tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa số tiền hoàn HYRF5D1W8Q" }));
    expect(
      dialog.getByText("Hệ thống tạo khi huỷ đơn, mặc định hoàn toàn bộ 115.000 ₫. Chỉ sửa được khi còn “Chờ duyệt”, ví dụ khi chính sách cho giữ lại một phần."),
    ).toBeInTheDocument();
  });

  it("marks the amount when it exceeds what is refundable (422)", async () => {
    const { user } = open(approver, () => paid([aRefund()]), { [adjustRoute]: () => problem(422, "REFUND_AMOUNT_EXCEEDS_REFUNDABLE") });
    await user.click((await refundRow()).getByRole("button", { name: "Sửa số tiền…" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText(/Lý do sửa/), "Sai số");
    await user.click(dialog.getByRole("button", { name: /^Lưu số tiền/ }));
    expect(await dialog.findByText("Vượt số còn hoàn được. Đã tải lại thanh toán, kiểm tra lại số tiền.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Số tiền hoàn mới")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("Reject (D3k screen 40)", () => {
  it("needs a reason, then rejects", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(approver, () => current, {
      [rejectRoute]: () => {
        current = paid([aRefund({ status: "CANCELLED" })]);
        return json({ refundId: "r-1", payment: current });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Từ chối…" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Từ chối hoàn 30\.000\s₫\?$/ }));
    await user.click(dialog.getByRole("button", { name: "Từ chối hoàn tiền" }));
    expect(dialog.getByText("Ghi lý do từ chối.")).toBeInTheDocument();
    expect(dialog.getByLabelText(/Lý do/)).toHaveFocus();

    await user.type(dialog.getByLabelText(/Lý do/), "Khách đổi ý, vẫn lấy nước");
    await user.click(dialog.getByRole("button", { name: "Từ chối hoàn tiền" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã từ chối hoàn 30.000 ₫ (HYRF7M2Q4K).");
    expect(api.bodyOf(rejectRoute)).toEqual({ reason: "Khách đổi ý, vẫn lấy nước" });
    expect((await refundRow()).getByText("Đã từ chối")).toBeInTheDocument();
  });
});

describe("An open dialog follows the live Payment (API 15 §4)", () => {
  beforeEach(() => vi.stubGlobal("EventSource", FakeSource));
  afterEach(() => vi.unstubAllGlobals());

  it("shows the new amount when someone adjusts the refund while the approve dialog is open", async () => {
    let current = paid([aRefund()]);
    const { user } = open(approver, () => current);
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    await screen.findByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ });

    act(() => FakeSource.last!.open());
    current = paid([aRefund({ amount: 80000 })]);
    act(() => FakeSource.last!.emit("payment.changed", "01JA", paymentChanged(current.version)));

    const dialog = within(await screen.findByRole("dialog", { name: /^Duyệt hoàn 80\.000\s₫\?$/ }));
    expect(dialog.getByText(/Vừa có người sửa số tiền từ 30\.000\s₫ thành 80\.000\s₫\. Kiểm tra lại trước khi duyệt\./)).toBeInTheDocument();
  });

  it("closes and explains when the refund is no longer waiting for approval", async () => {
    let current = paid([aRefund()]);
    const { user } = open(approver, () => current);
    await user.click((await refundRow()).getByRole("button", { name: "Từ chối…" }));
    await screen.findByRole("dialog");

    act(() => FakeSource.last!.open());
    current = paid([aRefund({ status: "CANCELLED" })]);
    act(() => FakeSource.last!.emit("payment.changed", "01JB", paymentChanged(current.version)));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const region = within(screen.getByRole("region", { name: "Hoàn tiền" }));
    expect(await region.findByRole("alert")).toHaveTextContent(
      "Hoàn tiền HYRF7M2Q4K vừa được người khác xử lý nên thao tác của bạn không áp dụng. Danh sách đã tải lại.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names each row's buttons with the refund they act on", async () => {
    open(approver, () => paid([aRefund(), aRefund({ refundId: "r-2", refundCode: "HYRF2T6N4M" })]));
    const approve = (await refundRow("HYRF2T6N4M")).getByRole("button", { name: "Duyệt…" });
    expect(approve).toHaveAccessibleDescription("HYRF2T6N4M");
  });
});

describe("Payment version on refund commands (BE #205, API README §8)", () => {
  it("sends If-Match with the Payment version the dialog showed", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(staff("u-m", ["REFUND_APPROVE"]), () => current, {
      [approveRoute]: () => {
        current = paid([aRefund({ status: "APPROVED", approvedByUserId: "u-m", approvedAt: "2026-12-15T06:00:00Z" })], { version: 4 });
        return json({ refundId: "r-1", payment: current });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Duyệt hoàn tiền" }));
    await screen.findByRole("status");
    expect(api.calls.find((c) => c.route === approveRoute)?.headers.get("If-Match")).toBe('"v3"');
  });

  it("keeps the dialog, reloads and asks to check again when the Payment changed meanwhile (412 VERSION_CONFLICT)", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(staff("u-m", ["REFUND_APPROVE"]), () => current, {
      [approveRoute]: () => {
        current = paid([aRefund({ amount: 80000 })], { version: 4 });
        return problem(412, "VERSION_CONFLICT");
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Duyệt…" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Duyệt hoàn tiền" }));

    const dialog = within(await screen.findByRole("dialog", { name: /^Duyệt hoàn 80\.000\s₫\?$/ }));
    expect(dialog.getByText("Thanh toán vừa thay đổi nên chưa duyệt. Đã tải lại, kiểm tra lại rồi bấm lần nữa.")).toBeInTheDocument();
    expect(dialog.getByText(/Vừa có người sửa số tiền từ 30\.000\s₫ thành 80\.000\s₫/)).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === paymentRoute).length).toBeGreaterThan(1);
  });
});

describe("Changing how the money goes back (Decision BK9)", () => {
  it("sends the method only when it changed, with the amount and the reason", async () => {
    let current = paid([aRefund()]);
    const { api, user } = open(approver, () => current, {
      [adjustRoute]: () => {
        current = paid([aRefund({ method: "CASH" })]);
        return json({ refundId: "r-1", payment: current });
      },
    });
    await user.click((await refundRow()).getByRole("button", { name: "Sửa số tiền…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa số tiền hoàn HYRF7M2Q4K" }));
    expect(dialog.getByRole("radio", { name: "Chuyển khoản lại" })).toBeChecked();
    await user.click(dialog.getByRole("radio", { name: "Tiền mặt tại quầy" }));
    await user.type(dialog.getByLabelText(/Lý do sửa/), "Khách nhận tiền mặt tại quầy");
    await user.click(dialog.getByRole("button", { name: /^Lưu số tiền 30\.000\s₫$/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã sửa hoàn tiền HYRF7M2Q4K: 30.000 ₫ · Tiền mặt tại quầy.");
    expect(api.bodyOf(adjustRoute)).toEqual({ amount: 30000, method: "CASH", adjustReason: "Khách nhận tiền mặt tại quầy" });
  });

  describe("when a colleague changes the method while the dialog is open", () => {
    beforeEach(() => vi.stubGlobal("EventSource", FakeSource));
    afterEach(() => vi.unstubAllGlobals());

    it("keeps their method when only the amount is saved, and says it changed", async () => {
      let current = paid([aRefund()]);
      const { api, user } = open(approver, () => current, {
        [adjustRoute]: () => json({ refundId: "r-1", payment: current }),
      });
      await user.click((await refundRow()).getByRole("button", { name: "Sửa số tiền…" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Sửa số tiền hoàn HYRF7M2Q4K" }));

      act(() => FakeSource.last!.open());
      current = paid([aRefund({ method: "CASH" })], { version: 4 });
      act(() => FakeSource.last!.emit("payment.changed", "01JB", paymentChanged(current.version)));

      expect(
        await dialog.findByText("Vừa có người sửa cách hoàn từ “Chuyển khoản lại” thành “Tiền mặt tại quầy”. Kiểm tra lại trước khi sửa."),
      ).toBeInTheDocument();
      expect(dialog.getByRole("radio", { name: "Tiền mặt tại quầy" })).toBeChecked();
      const amount = dialog.getByLabelText(/Số tiền hoàn mới/);
      await user.clear(amount);
      await user.type(amount, "25.000");
      await user.type(dialog.getByLabelText(/Lý do sửa/), "Giữ lại 1 ly");
      await user.click(dialog.getByRole("button", { name: /^Lưu số tiền 25\.000\s₫$/ }));

      await waitFor(() => expect(api.bodyOf(adjustRoute)).toEqual({ amount: 25000, adjustReason: "Giữ lại 1 ly" }));
    });

    it("warns before approving or rejecting too", async () => {
      let current = paid([aRefund()]);
      const { user } = open(approver, () => current);
      await user.click((await refundRow()).getByRole("button", { name: "Từ chối…" }));
      const dialog = within(await screen.findByRole("dialog"));

      act(() => FakeSource.last!.open());
      current = paid([aRefund({ method: "CASH" })], { version: 4 });
      act(() => FakeSource.last!.emit("payment.changed", "01JC", paymentChanged(current.version)));

      expect(await dialog.findByText(/Vừa có người sửa cách hoàn .* Kiểm tra lại trước khi từ chối\./)).toBeInTheDocument();
    });
  });
});
