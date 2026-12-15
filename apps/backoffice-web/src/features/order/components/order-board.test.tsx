import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { OrderBoardItem } from "../api/orders";
import { aBoardItem, anOrderDetail } from "../test/orders";

const staff: Me = {
  userId: "u-s",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["STAFF"], permissions: ["BRANCH_VIEW", "ORDER_VIEW"] }],
};

const items: OrderBoardItem[] = [
  aBoardItem(),
  aBoardItem({ orderId: "o-2", orderCode: "HY261204AB12C", recipientName: "Anh Huy", status: "CONFIRMED", allowedActions: ["START_PREPARING", "CANCEL"] }),
  aBoardItem({
    orderId: "o-3",
    orderCode: "HY261204ZZ99Q",
    recipientName: "Chị My",
    status: "READY",
    slotStart: "14:00",
    slotEnd: "14:15",
    minutesToSlot: -6,
    isLate: true,
  }),
];

function server(rows: OrderBoardItem[] = items) {
  const queries: URLSearchParams[] = [];
  return {
    queries,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
      "GET /branches/b-q1/orders": (_body: unknown, request: Request) => {
        queries.push(new URL(request.url).searchParams);
        return json({ items: rows, page: { number: 0, size: 50, totalItems: rows.length, totalPages: 1 } });
      },
      "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail()),
    },
  };
}

describe("Order Board (D3i screens 8–9)", () => {
  it("lists today's Orders per slot with recipient, payment and status", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/orders", fake.handlers, staff);

    expect(await screen.findByRole("heading", { level: 1, name: "Bảng đơn" })).toBeInTheDocument();
    const slot = within(await screen.findByRole("region", { name: "Khung 14:30 – 14:45" }));
    expect(slot.getByText("Còn 12 phút")).toBeInTheDocument();
    const lan = within(slot.getByRole("row", { name: /HY261204K7Q2M/ }));
    expect(lan.getByText("090****218")).toBeInTheDocument();
    expect(lan.getByText("Trả tại quầy · chưa thu")).toBeInTheDocument();
    expect(lan.getByText("Chờ xác nhận")).toBeInTheDocument();
    const late = within(screen.getByRole("region", { name: "Khung 14:00 – 14:15" }));
    expect(late.getByText("Đã qua giờ hẹn")).toBeInTheDocument();
    expect(late.getByText("Sẵn sàng lấy · trễ")).toBeInTheDocument();

    const query = fake.queries.at(-1)!;
    expect(query.get("view")).toBe("SLOT");
    expect(query.get("requestedDate")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("keeps the view, status filter and search in the URL and sends them to the API", async () => {
    const fake = server();
    const { router, user } = renderAdmin("/branches/b-q1/orders", fake.handlers, staff);
    await screen.findByRole("region", { name: "Khung 14:30 – 14:45" });

    await user.click(screen.getByRole("tab", { name: "Theo trạng thái" }));
    expect(await screen.findByRole("region", { name: "Đã xác nhận" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Chờ xác nhận" })).getByRole("article", { name: "HY261204K7Q2M" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Chờ xác nhận" }));
    await user.type(screen.getByRole("searchbox", { name: "Tìm đơn" }), "0218");
    await waitFor(() => expect(router.state.location.search).toEqual({ view: "STATUS", status: "PENDING", q: "0218" }));
    const query = fake.queries.at(-1)!;
    expect([query.get("view"), query.get("status"), query.get("q")]).toEqual(["STATUS", "PENDING", "0218"]);
  });

  it("drops URL values that are not valid filters (?status=toString …) before they reach the API (FE #138)", async () => {
    const fake = server();
    const { router } = renderAdmin(
      "/branches/b-q1/orders?view=toString&status=toString&date=toString&slot=toString&pay=toString&q=%20&page=toString",
      fake.handlers,
      staff,
    );
    await screen.findByRole("region", { name: "Khung 14:30 – 14:45" });

    expect(Object.values(router.state.location.search).filter((v) => v !== undefined)).toEqual([]);
    const query = fake.queries.at(-1)!;
    expect(query.get("view")).toBe("SLOT");
    expect(query.get("requestedDate")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([query.get("status"), query.get("slot"), query.get("paymentState"), query.get("q"), query.get("page")]).toEqual([null, null, null, null, null]);
  });

  it("opens the board from the URL state and offers to clear filters when nothing matches", async () => {
    const fake = server([]);
    const { user, router } = renderAdmin("/branches/b-q1/orders?view=STATUS&status=READY&q=HY2612", fake.handlers, staff);

    expect(await screen.findByText("Không có đơn nào khớp bộ lọc.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Theo trạng thái" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Sẵn sàng lấy" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Bỏ lọc" }));
    expect(router.state.location.search).toEqual({ view: "STATUS" });
  });

  it("says when the board cannot load and retries", async () => {
    let fail = true;
    const { user } = renderAdmin(
      "/branches/b-q1/orders",
      { ...server().handlers, "GET /branches/b-q1/orders": () => (fail ? problem(503, "SERVICE_UNAVAILABLE") : json({ items, page: { number: 0, size: 50, totalItems: 3, totalPages: 1 } })) },
      staff,
    );
    expect(await screen.findByText("Chưa tải được bảng đơn. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("region", { name: "Khung 14:30 – 14:45" })).toBeInTheDocument();
  });
});

describe("Order detail (D3i screen 30)", () => {
  it("opens from the board and shows lines, masked phone, timeline and the server's actions", async () => {
    const { user } = renderAdmin("/branches/b-q1/orders", server().handlers, staff);
    await user.click(await screen.findByRole("link", { name: "HY261204K7Q2M" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Đơn HY261204K7Q2M" })).toBeInTheDocument();
    expect(screen.getByText("Matcha latte · L")).toBeInTheDocument();
    expect(screen.getByText("090****567")).toBeInTheDocument();
    expect(screen.getByText("Số đã che: cần quyền xem thông tin khách.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xác nhận đơn" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Huỷ đơn" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bắt đầu pha" })).not.toBeInTheDocument();
  });

  it("shows the full phone without the masking note when the server sends it", async () => {
    renderAdmin(
      "/branches/b-q1/orders/o-1",
      { ...server().handlers, "GET /branches/b-q1/orders/o-1": () => json(anOrderDetail({ recipient: { name: "Ngọc Hà", phone: "0901234567" } })) },
      staff,
    );
    expect(await screen.findByText("0901234567")).toBeInTheDocument();
    expect(screen.queryByText("Số đã che: cần quyền xem thông tin khách.")).not.toBeInTheDocument();
  });

  it("says when the Order is not at this Branch", async () => {
    renderAdmin("/branches/b-q1/orders/o-x", { ...server().handlers, "GET /branches/b-q1/orders/o-x": () => problem(404, "ORDER_NOT_FOUND") }, staff);
    expect(await screen.findByText("Không tìm thấy đơn này ở chi nhánh đang chọn.")).toBeInTheDocument();
  });
});
