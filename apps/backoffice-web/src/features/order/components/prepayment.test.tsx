import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { OrderBoardItem } from "../api/orders";
import { aBranchPayment } from "../../payment/test/payment-review";
import { aBoardItem, anOrderDetail } from "../test/orders";

const cashier = (extra: string[] = []): Me => ({
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", "ORDER_CONFIRM", "ORDER_CANCEL", ...extra] }],
});

const qr = (eligible: boolean, reasons: string[] = [], settlementStatus: OrderBoardItem["payment"]["settlementStatus"] = "UNPAID") => ({
  method: "MANUAL_QR_TRANSFER" as const,
  settlementStatus,
  workflowState: "PENDING_VERIFICATION",
  eligibleForConfirmation: eligible,
  ineligibleReasons: reasons,
});

const rows: OrderBoardItem[] = [
  aBoardItem({ payment: qr(true, [], "PAID") }),
  aBoardItem({ orderId: "o-2", orderCode: "HY261204M9C1R", payment: qr(false, ["PREPAYMENT_NOT_SATISFIED"], "PARTIALLY_PAID"), allowedActions: ["CANCEL"] }),
  aBoardItem({ orderId: "o-3", orderCode: "HY261204P3D8X", payment: qr(false, ["PAYMENT_PENDING_VERIFICATION"]), allowedActions: ["CANCEL"] }),
];

/** 422 on confirm / start-preparing with the amounts (API 04 §3.2). */
const notSatisfied = () =>
  new Response(
    JSON.stringify({
      status: 422,
      code: "PREPAYMENT_NOT_SATISFIED",
      requiredPrepaymentAmount: 115000,
      verifiedNetPaidAmount: 100000,
      reasons: ["PREPAYMENT_NOT_SATISFIED"],
    }),
    { status: 422, headers: { "Content-Type": "application/problem+json" } },
  );

function server(extra: Record<string, (body: unknown, request: Request) => Response> = {}) {
  const queries: URLSearchParams[] = [];
  return {
    queries,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      "GET /branches/b-q1/orders": (_b: unknown, request: Request) => {
        queries.push(new URL(request.url).searchParams);
        return json({ items: rows, page: { number: 0, size: 50, totalItems: rows.length, totalPages: 1 } });
      },
      "GET /branches/b-q1/orders/o-1": () =>
        json(anOrderDetail({ payment: { ...anOrderDetail().payment, method: "MANUAL_QR_TRANSFER", paymentId: "pay-1" } })),
      ...extra,
    },
  };
}

describe("Prepayment on the Order Board (D3j screen 37, Decision C)", () => {
  it("shows whether each QR Order's prepayment lets it be confirmed, and why not", async () => {
    renderAdmin("/branches/b-q1/orders", server().handlers, cashier());
    const ok = await screen.findByRole("row", { name: /HY261204K7Q2M/ });
    expect(within(ok).getByText("Đủ trả trước")).toBeInTheDocument();
    const short = screen.getByRole("row", { name: /HY261204M9C1R/ });
    expect(within(short).getByText("Chưa đủ trả trước")).toBeInTheDocument();
    expect(within(short).getByText("Cần đủ trả trước để xác nhận.")).toBeInTheDocument();
    expect(within(short).queryByRole("button", { name: /Xác nhận đơn/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /HY261204P3D8X/ })).getByText("Chờ kiểm tra chuyển khoản")).toBeInTheDocument();
  });

  it("filters by payment: all, unpaid, partly paid, paid — always with the day (paymentState needs requestedDate)", async () => {
    const fake = server();
    const { user } = renderAdmin("/branches/b-q1/orders", fake.handlers, cashier());
    const chips = within(await screen.findByRole("group", { name: "Lọc theo thanh toán" }));
    expect(chips.getAllByRole("button").map((b) => b.textContent)).toEqual(["Tất cả", "Chưa trả", "Trả một phần", "Đã trả đủ"]);
    await user.click(chips.getByRole("button", { name: "Trả một phần" }));
    await screen.findByRole("row", { name: /HY261204M9C1R/ });
    const query = fake.queries.at(-1)!;
    expect(query.get("paymentState")).toBe("PARTIALLY_PAID");
    expect(query.get("requestedDate")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("a confirm refused for the prepayment (422 PREPAYMENT_NOT_SATISFIED) explains it with the amounts", async () => {
    const { user } = renderAdmin("/branches/b-q1/orders", server({ "POST /branches/b-q1/orders/o-1/confirm": notSatisfied }).handlers, cashier());
    const row = await screen.findByRole("row", { name: /HY261204K7Q2M/ });
    await user.click(within(row).getByRole("button", { name: "Xác nhận đơn HY261204K7Q2M" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Chưa xác nhận được đơn HY261204K7Q2M" });
    expect(dialog).toHaveTextContent("Tiền trả trước chưa đủ.");
    const amounts = within(dialog).getByRole("definition", { name: "Còn thiếu" });
    expect(amounts).toHaveTextContent("15.000");
    expect(within(dialog).getByRole("definition", { name: "Cần trả trước" })).toHaveTextContent("115.000");
    expect(within(dialog).getByRole("definition", { name: "Đã xác minh" })).toHaveTextContent("100.000");
    expect(within(dialog).getByRole("link", { name: "Mở đơn" })).toHaveAttribute("href", "/branches/b-q1/orders/o-1");
    await user.click(within(dialog).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("Prepayment on the Order detail", () => {
  it("links to the payment (PAYMENT_VIEW) and explains a refused confirm with 'Mở thanh toán'", async () => {
    const { user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      server({ "POST /branches/b-q1/orders/o-1/confirm": notSatisfied }).handlers,
      cashier(["PAYMENT_VIEW"]),
    );
    const actions = within(await screen.findByRole("region", { name: "Thao tác" }));
    expect(actions.getByRole("link", { name: "Mở thanh toán" })).toHaveAttribute("href", "/branches/b-q1/payments/pay-1");
    await user.click(actions.getByRole("button", { name: "Xác nhận đơn" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Chưa xác nhận được đơn HY261204K7Q2M" });
    expect(within(dialog).getByRole("link", { name: "Mở thanh toán" })).toHaveAttribute("href", "/branches/b-q1/payments/pay-1");
  });

  it("without PAYMENT_VIEW there is no link to the payment", async () => {
    renderAdmin("/branches/b-q1/orders/o-1", server().handlers, cashier());
    const actions = within(await screen.findByRole("region", { name: "Thao tác" }));
    expect(actions.queryByRole("link", { name: "Mở thanh toán" })).not.toBeInTheDocument();
  });

  describe("cancel of an Order the shop holds money for (G6, API 05 §3.4, D3k OrderCancelPaid)", () => {
    const paidOrder = (settlementStatus: "PAID" | "PARTIALLY_PAID" = "PAID") =>
      anOrderDetail({
        payment: { ...anOrderDetail().payment, method: "MANUAL_QR_TRANSFER", paymentId: "pay-1", settlementStatus, payableAmount: 115000, paidAmount: settlementStatus === "PAID" ? 115000 : 57500, refundedAmount: 0, outstandingAmount: 0 },
      });
    const payment = (verifiedNetPaidAmount: number, refundableAmount: number, settlementStatus: "PAID" | "PARTIALLY_PAID" = "PAID") =>
      aBranchPayment({ paymentId: "pay-1", orderCode: "HY261204K7Q2M", settlementStatus, paidAmount: verifiedNetPaidAmount, verifiedNetPaidAmount, refundableAmount, outstandingAmount: 0, labels: [] });

    function cancelling(order: ReturnType<typeof paidOrder>, paymentAnswer: (() => Response) | null, me = cashier(["PAYMENT_VIEW"])) {
      const bodies: unknown[] = [];
      const fake = server({
        "GET /branches/b-q1/orders/o-1": () => json(order),
        ...(paymentAnswer && { "GET /branches/b-q1/payments/pay-1": paymentAnswer }),
        "POST /branches/b-q1/orders/o-1/cancel": (body) => {
          bodies.push(body);
          return json({ ...order, status: "CANCELLED", allowedActions: [] });
        },
      });
      return { bodies, ...renderAdmin("/branches/b-q1/orders/o-1", fake.handlers, me) };
    }

    it("says the refund the server will create: the Payment's refundableAmount", async () => {
      const { user, bodies } = cancelling(paidOrder(), () => json(payment(115000, 115000)));
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      await waitFor(() =>
        expect(dialog.getByRole("note")).toHaveTextContent(
          /^Tiệm đã nhận 115\.000\s₫\. Huỷ đơn sẽ tạo yêu cầu hoàn 115\.000\s₫, chờ người có quyền duyệt\. Tiền chưa chuyển lại cho khách ngay\.$/,
        ),
      );
      await user.click(dialog.getByRole("button", { name: "Huỷ đơn và tạo hoàn tiền" }));
      expect(await screen.findByText(/^Đã huỷ đơn HY261204K7Q2M\. Hệ thống đã tạo yêu cầu hoàn 115\.000\s₫\.$/)).toBeInTheDocument();
      expect(bodies).toHaveLength(1);
    });

    it("with a part already asked back, only the rest is refunded (115.000 paid, 30.000 open → 85.000)", async () => {
      const { user } = cancelling(paidOrder(), () => json(payment(115000, 85000)));
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      await waitFor(() =>
        expect(dialog.getByRole("note")).toHaveTextContent(
          /^Tiệm đã nhận 115\.000\s₫\. Huỷ đơn sẽ tạo yêu cầu hoàn 85\.000\s₫ \(phần chưa có yêu cầu hoàn\), chờ người có quyền duyệt\./,
        ),
      );
      await user.click(dialog.getByRole("button", { name: "Huỷ đơn và tạo hoàn tiền" }));
      expect(await screen.findByText(/^Đã huỷ đơn HY261204K7Q2M\. Hệ thống đã tạo yêu cầu hoàn 85\.000\s₫\.$/)).toBeInTheDocument();
    });

    it("when open refunds already cover it all, no new refund is promised", async () => {
      const { user } = cancelling(paidOrder(), () => json(payment(115000, 0)));
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      await waitFor(() =>
        expect(dialog.getByRole("note")).toHaveTextContent(
          /^Tiệm đã nhận 115\.000\s₫ và đã có yêu cầu hoàn cho toàn bộ số tiền này\. Huỷ đơn không tạo thêm yêu cầu hoàn\.$/,
        ),
      );
      await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));
      expect(await screen.findByText("Đã huỷ đơn HY261204K7Q2M.")).toBeInTheDocument();
    });

    it("a deposit says it is the deposit", async () => {
      const { user } = cancelling(paidOrder("PARTIALLY_PAID"), () => json(payment(57500, 57500, "PARTIALLY_PAID")));
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      await waitFor(() => expect(dialog.getByRole("note")).toHaveTextContent(/^Tiệm đã nhận 57\.500\s₫ \(tiền cọc\)\. Huỷ đơn sẽ tạo yêu cầu hoàn 57\.500\s₫,/));
    });

    it("without PAYMENT_VIEW (or when the Payment cannot be read) it explains the refund without an amount", async () => {
      const { user } = cancelling(paidOrder(), null, cashier());
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      expect(dialog.getByRole("note")).toHaveTextContent(
        /^Đơn đã có tiền được xác minh\. Huỷ đơn sẽ tạo yêu cầu hoàn cho phần chưa có yêu cầu hoàn \(nếu còn\), chờ người có quyền duyệt\. Tiền chưa chuyển lại cho khách ngay\.$/,
      );
      expect(dialog.queryByText(/₫/)).not.toBeInTheDocument();
      await user.click(dialog.getByRole("button", { name: "Huỷ đơn và tạo hoàn tiền" }));
      expect(await screen.findByText("Đã huỷ đơn HY261204K7Q2M. Hệ thống tạo yêu cầu hoàn cho phần chưa có yêu cầu hoàn (nếu còn).")).toBeInTheDocument();
    });

    it("a read that fails after an earlier one does not show the older amount (#176 review)", async () => {
      let fail = false;
      const { user } = cancelling(paidOrder(), () =>
        fail
          ? new Response(JSON.stringify({ status: 503, code: "SERVICE_UNAVAILABLE" }), { status: 503, headers: { "Content-Type": "application/problem+json" } })
          : json(payment(115000, 115000)),
      );
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent(/115\.000/));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Giữ đơn" }));

      fail = true;
      await user.click(screen.getByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      await waitFor(() => expect(dialog.getByRole("note")).toHaveTextContent(/^Đơn đã có tiền được xác minh\./));
      expect(dialog.queryByText(/₫/)).not.toBeInTheDocument();
    });

    it("a Payment that fails to load gives no amount either", async () => {
      const { user } = cancelling(paidOrder(), () => new Response(JSON.stringify({ status: 503, code: "SERVICE_UNAVAILABLE" }), { status: 503, headers: { "Content-Type": "application/problem+json" } }));
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(await screen.findByRole("dialog"));
      expect(dialog.getByRole("note")).toHaveTextContent(/^Đơn đã có tiền được xác minh\./);
      await new Promise((r) => setTimeout(r, 50));
      expect(dialog.queryByText(/₫/)).not.toBeInTheDocument();
    });
  });

  it("an unpaid Order keeps the plain cancel", async () => {
    const { user } = renderAdmin("/branches/b-q1/orders/o-1", server().handlers, cashier());
    await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByText(/yêu cầu hoàn/)).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Huỷ đơn" })).toBeInTheDocument();
  });
});
