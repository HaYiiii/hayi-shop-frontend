import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, noContent, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { PreparationItem } from "../api/preparation";
import { anOrderDetail } from "../test/orders";

const barista = (extra: string[] = []): Me => ({
  userId: "u-b",
  email: "anh@hayi.vn",
  displayName: "Ngọc Anh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["BARISTA"], permissions: ["BRANCH_VIEW", "ORDER_PREPARE", ...extra] }],
});

const preparing: PreparationItem = {
  orderId: "o-1",
  orderCode: "HY261204K7Q2M",
  status: "PREPARING",
  slotStart: "14:30",
  minutesToSlot: 12,
  isLate: false,
  lines: [
    {
      orderItemId: "i-1",
      productName: "Matcha latte đá",
      variantName: "M",
      options: ["Ít đá"],
      note: "ghi tên lên ly",
      quantity: 2,
      participantName: null,
      units: [
        { unitIndex: 1, status: "DONE" },
        { unitIndex: 2, status: "NOT_STARTED" },
      ],
    },
  ],
};
const confirmed: PreparationItem = {
  ...preparing,
  orderId: "o-2",
  orderCode: "HY261204AB12C",
  status: "CONFIRMED",
  slotStart: "14:00",
  minutesToSlot: -3,
  isLate: true,
  lines: [{ ...preparing.lines[0]!, orderItemId: "i-2", units: [{ unitIndex: 1, status: "NOT_STARTED" }, { unitIndex: 2, status: "NOT_STARTED" }] }],
};

const PATH = "/branches/b-q1/preparation";
const base = (items: PreparationItem[]) => ({
  "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
  "GET /branches/b-q1/preparation-queue": () => json({ items }),
});
const ticket = (code: string) => within(screen.getByRole("article", { name: code }));

describe("Barista screen (D3b screen 10, API 04 §3.4)", () => {
  it("lists today's queue, late first, without prices or customer data", async () => {
    renderAdmin(PATH, base([preparing, confirmed]), barista());

    const cards = await screen.findAllByRole("article");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["HY261204AB12C", "HY261204K7Q2M"]);
    expect(ticket("HY261204AB12C").getByText("Trễ 3 phút")).toBeInTheDocument();
    expect(ticket("HY261204AB12C").getByRole("button", { name: "Bắt đầu pha" })).toBeInTheDocument();
    expect(ticket("HY261204K7Q2M").getByText("Size M · Ít đá")).toBeInTheDocument();
    expect(ticket("HY261204K7Q2M").getByText("Ghi chú: ghi tên lên ly")).toBeInTheDocument();
    expect(screen.queryByText(/₫/)).not.toBeInTheDocument();
  });

  it("asks for today's CONFIRMED and PREPARING Orders", async () => {
    let query: URLSearchParams | undefined;
    renderAdmin(
      PATH,
      {
        ...base([]),
        "GET /branches/b-q1/preparation-queue": (_b: unknown, request: Request) => {
          query = new URL(request.url).searchParams;
          return json({ items: [] });
        },
      },
      barista(),
    );
    await screen.findByRole("heading", { name: "Chưa có đơn cần pha" });
    expect(query?.get("status")).toBe("CONFIRMED,PREPARING");
    expect(query?.get("requestedDate")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("marks a cup done at once and keeps it when the server agrees", async () => {
    let state = preparing;
    const { api, user } = renderAdmin(
      PATH,
      {
        ...base([preparing]),
        "GET /branches/b-q1/preparation-queue": () => json({ items: [state] }),
        "POST /branches/b-q1/orders/o-1/checklist/items/i-1/units/2/done": () => {
          state = { ...preparing, lines: [{ ...preparing.lines[0]!, units: preparing.lines[0]!.units.map((u) => ({ ...u, status: "DONE" as const })) }] };
          return noContent();
        },
      },
      barista(),
    );
    const cup = await screen.findByRole("checkbox", { name: "Ly 2 Matcha latte đá" });
    expect(cup).toHaveAttribute("aria-checked", "false");
    await user.click(cup);
    expect(cup).toHaveAttribute("aria-checked", "true");
    expect(api.calls.some((c) => c.route === "POST /branches/b-q1/orders/o-1/checklist/items/i-1/units/2/done")).toBe(true);
    expect(ticket("HY261204K7Q2M").getByRole("button", { name: "Đã sẵn sàng" })).toBeInTheDocument();
  });

  it("puts the cup back and says so when the server refuses", async () => {
    const { user } = renderAdmin(
      PATH,
      { ...base([preparing]), "POST /branches/b-q1/orders/o-1/checklist/items/i-1/units/1/undo": () => problem(503, "SERVICE_UNAVAILABLE") },
      barista(),
    );
    const cup = await screen.findByRole("checkbox", { name: "Ly 1 Matcha latte đá" });
    await user.click(cup);
    expect(await screen.findByText(/Chưa lưu được ly vừa đánh dấu của đơn HY261204K7Q2M/)).toBeInTheDocument();
    await waitFor(() => expect(cup).toHaveAttribute("aria-checked", "true"));
  });

  it("keeps mark ready unavailable until every cup is done, unless the user may override", async () => {
    renderAdmin(PATH, base([preparing]), barista());
    const ready = await screen.findByRole("button", { name: "Đã sẵn sàng · 1/2" });
    expect(ready).toHaveAttribute("aria-disabled", "true");
  });

  it("marks ready with a reason through the override when the user holds the permission", async () => {
    const { api, user } = renderAdmin(
      PATH,
      {
        ...base([preparing]),
        "POST /branches/b-q1/orders/o-1/mark-ready": () => json(anOrderDetail({ status: "READY", allowedActions: ["COMPLETE"] })),
      },
      barista(["ORDER_READY_OVERRIDE"]),
    );
    await user.click(await screen.findByRole("button", { name: "Đã sẵn sàng · 1/2" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: "Lý do (bắt buộc)" }), "Khách đang chờ");
    await user.click(dialog.getByRole("button", { name: "Báo sẵn sàng" }));

    expect(await screen.findByText("Đơn HY261204K7Q2M đã sẵn sàng.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/orders/o-1/mark-ready")).toEqual({ reason: "Khách đang chờ", override: true });
  });

  it("starts preparing a confirmed Order from its card", async () => {
    const { api, user } = renderAdmin(
      PATH,
      { ...base([confirmed]), "POST /branches/b-q1/orders/o-2/start-preparing": () => json(anOrderDetail({ orderId: "o-2", status: "PREPARING" })) },
      barista(),
    );
    await user.click(await screen.findByRole("button", { name: "Bắt đầu pha" }));
    expect(await screen.findByText("Bắt đầu pha đơn HY261204AB12C.")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === "GET /branches/b-q1/preparation-queue").length).toBeGreaterThan(1);
  });

  it("filters by slot and says when nothing is waiting", async () => {
    const { user } = renderAdmin(PATH, base([preparing, confirmed]), barista());
    await user.click(await screen.findByRole("button", { name: "14:30" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Cần làm · 2 đơn" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("shows the empty state", async () => {
    renderAdmin(PATH, base([]), barista());
    expect(await screen.findByRole("heading", { name: "Chưa có đơn cần pha" })).toBeInTheDocument();
  });
});
