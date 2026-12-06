import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { BranchOrderDetail, OrderBoardItem } from "../api/orders";
import { aBoardItem, anOrderDetail } from "../test/orders";

const permissions = ["BRANCH_VIEW", "ORDER_VIEW", "ORDER_CONFIRM", "ORDER_PREPARE", "ORDER_COMPLETE", "ORDER_CANCEL"];
const staff = (extra: string[] = []): Me => ({
  userId: "u-s",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["STAFF"], permissions: [...permissions, ...extra] }],
});

const UUID = /^[0-9a-f-]{36}$/;
const branches = () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] });
const page = (items: OrderBoardItem[]) => json({ items, page: { number: 0, size: 50, totalItems: items.length, totalPages: 1 } });

function detailServer(order: BranchOrderDetail, answers: Record<string, () => Response>) {
  let current = order;
  return {
    "GET /branches": branches,
    "GET /branches/b-q1/orders/o-1": () => json(current),
    ...Object.fromEntries(
      Object.entries(answers).map(([route, answer]) => [
        route,
        () => {
          const response = answer();
          if (response.ok) void response.clone().json().then((o: BranchOrderDetail) => (current = o));
          return response;
        },
      ]),
    ),
  };
}

describe("Order commands on the detail (D3i screen 30, API 04 §3.2)", () => {
  it("confirms with an Idempotency-Key and shows the Order's next commands", async () => {
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      detailServer(anOrderDetail(), {
        "POST /branches/b-q1/orders/o-1/confirm": () => json(anOrderDetail({ status: "CONFIRMED", allowedActions: ["START_PREPARING", "CANCEL"] })),
      }),
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Xác nhận đơn" }));

    expect(await screen.findByText("Đã xác nhận đơn HY261204K7Q2M.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bắt đầu pha" })).toBeInTheDocument();
    const call = api.calls.find((c) => c.route === "POST /branches/b-q1/orders/o-1/confirm")!;
    expect(call.headers.get("Idempotency-Key")).toMatch(UUID);
    expect(call.body).toEqual({ override: false });
  });

  it("reloads the Order when it changed elsewhere (ORDER_INVALID_TRANSITION)", async () => {
    let order = anOrderDetail();
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      {
        "GET /branches": branches,
        "GET /branches/b-q1/orders/o-1": () => json(order),
        "POST /branches/b-q1/orders/o-1/confirm": () => {
          order = anOrderDetail({ status: "CANCELLED", allowedActions: [] });
          return problem(409, "ORDER_INVALID_TRANSITION");
        },
      },
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Xác nhận đơn" }));

    expect(await screen.findByText(/Đơn vừa đổi trạng thái ở nơi khác/)).toBeInTheDocument();
    expect(await screen.findByText("Không còn thao tác nào cho đơn này.")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === "GET /branches/b-q1/orders/o-1")).toHaveLength(2);
  });

  it("cancels a pending Order with a reason from the list and an optional note", async () => {
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      detailServer(anOrderDetail(), {
        "POST /branches/b-q1/orders/o-1/cancel": () => json(anOrderDetail({ status: "CANCELLED", allowedActions: [] })),
      }),
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Hết nguyên liệu" }));
    await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));

    expect(await screen.findByText("Đã huỷ đơn HY261204K7Q2M.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/orders/o-1/cancel")).toEqual({ reasonCode: "OUT_OF_STOCK", override: false });
  });

  it("asks for a written reason before a privileged cancel of an Order being prepared", async () => {
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      detailServer(anOrderDetail({ status: "PREPARING", allowedActions: ["MARK_READY", "CANCEL"] }), {
        "POST /branches/b-q1/orders/o-1/cancel": () => json(anOrderDetail({ status: "CANCELLED", allowedActions: [] })),
      }),
      staff(["ORDER_CANCEL_PRIVILEGED"]),
    );
    await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("note")).toHaveTextContent("cần quyền huỷ đặc biệt");
    await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));
    expect(dialog.getByText("Ghi rõ lý do huỷ đơn này.")).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === "POST /branches/b-q1/orders/o-1/cancel")).toBe(false);

    await user.type(dialog.getByRole("textbox", { name: "Ghi rõ lý do (bắt buộc)" }), "Máy pha hỏng");
    await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));
    await waitFor(() =>
      expect(api.bodyOf("POST /branches/b-q1/orders/o-1/cancel")).toEqual({ reasonCode: "CUSTOMER_REQUEST", reason: "Máy pha hỏng", override: false }),
    );
  });

  it("offers the checklist override with a reason when marking ready is refused and the user may override", async () => {
    let calls = 0;
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      detailServer(anOrderDetail({ status: "PREPARING", allowedActions: ["MARK_READY"] }), {
        "POST /branches/b-q1/orders/o-1/mark-ready": () =>
          ++calls === 1 ? problem(422, "CHECKLIST_INCOMPLETE") : json(anOrderDetail({ status: "READY", allowedActions: ["COMPLETE"] })),
      }),
      staff(["ORDER_READY_OVERRIDE"]),
    );
    await user.click(await screen.findByRole("button", { name: "Báo sẵn sàng" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Báo sẵn sàng khi checklist chưa xong?" }));
    await user.type(dialog.getByRole("textbox", { name: "Lý do (bắt buộc)" }), "Khách đang chờ");
    await user.click(dialog.getByRole("button", { name: "Báo sẵn sàng" }));

    expect(await screen.findByText("Đã báo sẵn sàng đơn HY261204K7Q2M.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/orders/o-1/mark-ready")).toEqual({ reason: "Khách đang chờ", override: true });
  });

  it("points to the barista screen when the checklist is unfinished and the user may not override", async () => {
    const { user } = renderAdmin(
      "/branches/b-q1/orders/o-1",
      detailServer(anOrderDetail({ status: "PREPARING", allowedActions: ["MARK_READY"] }), {
        "POST /branches/b-q1/orders/o-1/mark-ready": () => problem(422, "CHECKLIST_INCOMPLETE"),
      }),
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Báo sẵn sàng" }));
    expect(await screen.findByText(/Checklist pha chế chưa xong. Đánh dấu các ly xong ở Màn pha chế/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Commands on the board (D3i screens 8, 31)", () => {
  const rows = [
    aBoardItem(),
    aBoardItem({ orderId: "o-2", orderCode: "HY261204AB12C", recipientName: "Anh Huy" }),
    aBoardItem({ orderId: "o-3", orderCode: "HY261204ZZ99Q", status: "CONFIRMED", allowedActions: ["START_PREPARING", "CANCEL"] }),
  ];

  it("runs a row's command and says so", async () => {
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": branches,
        "GET /branches/b-q1/orders": () => page(rows),
        "POST /branches/b-q1/orders/o-3/start-preparing": () => json(anOrderDetail({ orderId: "o-3", status: "PREPARING" })),
      },
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Bắt đầu pha HY261204ZZ99Q" }));
    expect(await screen.findByText("Đã bắt đầu pha đơn HY261204ZZ99Q.")).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === "POST /branches/b-q1/orders/o-3/start-preparing")!.headers.get("Idempotency-Key")).toMatch(UUID);
  });

  it("confirms the selected Orders in bulk with one key and lists those that failed", async () => {
    const { api, user } = renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": branches,
        "GET /branches/b-q1/orders": () => page(rows),
        "POST /branches/b-q1/orders/bulk/confirm": () =>
          json({
            results: [
              { orderId: "o-1", status: "SUCCEEDED", code: null },
              { orderId: "o-2", status: "FAILED", code: "ORDER_INVALID_TRANSITION" },
            ],
          }),
      },
      staff(),
    );
    await user.click(await screen.findByRole("checkbox", { name: "Chọn mọi đơn khung 14:30 – 14:45" }));
    const bar = within(screen.getByRole("toolbar", { name: "Thao tác hàng loạt" }));
    expect(bar.getByText("Đã chọn 3 đơn")).toBeInTheDocument();
    await user.click(bar.getByRole("button", { name: "Xác nhận 2 đơn" }));

    const result = await screen.findByText("Đã xác nhận 1/2 đơn. 1 đơn chưa làm được:");
    const box = within(result.closest("[role=status]") as HTMLElement);
    expect(box.getByText(/đơn vừa đổi trạng thái ở nơi khác/)).toHaveTextContent("HY261204AB12C");
    expect(box.getByRole("link", { name: "Mở đơn" })).toHaveAttribute("href", "/branches/b-q1/orders/o-2");
    const call = api.calls.find((c) => c.route === "POST /branches/b-q1/orders/bulk/confirm")!;
    expect(call.body).toEqual({ orderIds: ["o-1", "o-2"], override: false });
    expect(call.headers.get("Idempotency-Key")).toMatch(UUID);
    expect(screen.queryByRole("toolbar", { name: "Thao tác hàng loạt" })).not.toBeInTheDocument();
  });

  it("says why a whole bulk request was refused", async () => {
    const { user } = renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": branches,
        "GET /branches/b-q1/orders": () => page(rows),
        "POST /branches/b-q1/orders/bulk/confirm": () => problem(403, "PERMISSION_DENIED"),
      },
      staff(),
    );
    await user.click(await screen.findByRole("checkbox", { name: "Chọn HY261204K7Q2M" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận 1 đơn" }));
    expect(
      await screen.findByText("Chưa thực hiện được thao tác hàng loạt: bạn không có quyền làm thao tác này ở trạng thái hiện tại."),
    ).toBeInTheDocument();
  });

  it("filters by slot and by payment through the URL", async () => {
    const queries: URLSearchParams[] = [];
    const { router, user } = renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": branches,
        "GET /branches/b-q1/orders": (_b: unknown, request: Request) => {
          queries.push(new URL(request.url).searchParams);
          return page(rows);
        },
      },
      staff(),
    );
    await user.click(await screen.findByRole("button", { name: "Chỉ xem khung này" }));
    await user.click(screen.getByRole("button", { name: "Chưa thanh toán" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ slot: "14:30", pay: "UNPAID" }));
    expect([queries.at(-1)!.get("slotStart"), queries.at(-1)!.get("paymentState")]).toEqual(["14:30", "UNPAID"]);

    await user.click(screen.getByRole("button", { name: "Bỏ lọc khung 14:30" }));
    expect(router.state.location.search).toEqual({ pay: "UNPAID" });
  });
});
