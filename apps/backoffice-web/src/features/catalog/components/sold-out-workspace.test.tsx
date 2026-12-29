import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { FakeSource } from "../../payment/test/fake-source";
import type { SoldOutWorkspace } from "../api/sold-out";
import { aSoldOutWorkspace, emptyWorkspace } from "../test/sold-out";

const staff = (permissions: string[]): Me => ({
  userId: "u-lan",
  email: "lan@hayi.vn",
  displayName: "Barista Lan",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["BARISTA"], permissions: ["BRANCH_VIEW", ...permissions] }],
});
// G4: a Barista uses the workspace.
const barista = staff(["ORDER_VIEW", "ORDER_PREPARE", "SOLD_OUT_MANAGE"]);

function server(workspace: () => SoldOutWorkspace | Response = () => aSoldOutWorkspace()) {
  let reads = 0;
  return {
    reads: () => reads,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      "GET /branches/b-q1/sold-out": () => {
        reads += 1;
        const body = workspace();
        return body instanceof Response ? body : json(body);
      },
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T07:30:00Z")); // 14:30 in Asia/Ho_Chi_Minh
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Sold-out workspace (D3l screen 44, API 08 §3)", () => {
  it("lists what is off sale at the three levels, newest change first", async () => {
    renderAdmin("/branches/b-q1/sold-out", server().handlers, barista);

    expect(await screen.findByRole("heading", { level: 1, name: "Hết hàng" })).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    ["Sữa yến mạch", "Kem cheese", "Matcha latte đá · Size L", "Houjicha latte nóng"].forEach((name, i) =>
      expect(within(rows[i]!).getByText(name)).toBeInTheDocument(),
    );

    const oat = within(rows[0]!);
    expect(oat.getByText("Nhóm Loại sữa · 6 món dùng tuỳ chọn này · Lý do: hết hàng giao")).toBeInTheDocument();
    expect(oat.getByText("Tuỳ chọn")).toBeInTheDocument();
    expect(oat.getByText("Hết đến 17:00")).toBeInTheDocument();
    expect(oat.getByText("tự mở 17:00 hôm nay")).toBeInTheDocument();
    expect(oat.getByText("Barista Lan · 14:02")).toBeInTheDocument();

    const cheese = within(rows[1]!);
    expect(cheese.getByText("Kho báo thiếu")).toBeInTheDocument();
    expect(cheese.getByText("Hết hàng")).toBeInTheDocument();
    expect(cheese.getByText("khi mở tay")).toBeInTheDocument();

    const paused = within(rows[3]!);
    expect(paused.getByText("Tạm ngưng")).toBeInTheDocument();
    expect(paused.getByText("Nguyễn Hà · hôm qua 20:10")).toBeInTheDocument();

    expect(screen.getByText("14:02 Barista Lan vừa báo hết Sữa yến mạch")).toBeInTheDocument();
  });

  it("shows the Products off sale indirectly, with the cause", async () => {
    renderAdmin("/branches/b-q1/sold-out", server().handlers, barista);
    const section = await screen.findByRole("region", { name: "Món không bán được gián tiếp · 2" });
    expect(within(section).getByText("Oat matcha latte")).toBeInTheDocument();
    expect(within(section).getByText("Một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được")).toBeInTheDocument();
    expect(within(section).getByText("Mọi size đều hết hoặc tạm ngưng")).toBeInTheDocument();
  });

  it("filters by level in the URL; each chip shows its count", async () => {
    const { user, router } = renderAdmin("/branches/b-q1/sold-out", server().handlers, barista);
    const chips = within(await screen.findByRole("group", { name: "Lọc theo cấp" }));
    expect(await chips.findByRole("button", { name: "Tất cả · 4" })).toHaveAttribute("aria-pressed", "true");

    await user.click(chips.getByRole("button", { name: "Tuỳ chọn · 2" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ level: "OPTION_ITEM" }));
    expect(chips.getByRole("button", { name: "Tuỳ chọn · 2" })).toHaveAttribute("aria-pressed", "true");
    const table = screen.getByRole("table", { name: "Đang hết hoặc tạm ngưng" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).queryByText("Houjicha latte nóng")).not.toBeInTheDocument();
  });

  it("ignores a level that is not one (?level=toString)", async () => {
    renderAdmin("/branches/b-q1/sold-out?level=toString", server().handlers, barista);
    const chips = within(await screen.findByRole("group", { name: "Lọc theo cấp" }));
    expect(await chips.findByRole("button", { name: "Tất cả · 4" })).toHaveAttribute("aria-pressed", "true");
  });

  it("an empty filter says so and offers all levels", async () => {
    const { user } = renderAdmin("/branches/b-q1/sold-out?level=VARIANT", server(() => ({ ...aSoldOutWorkspace(), variants: [] })).handlers, barista);
    expect(await screen.findByText("Không có size nào đang hết")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xem tất cả cấp" }));
    expect(await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" })).toBeInTheDocument();
  });

  it("nothing off sale: 'Món nào cũng đang bán' (D3l screen 47)", async () => {
    renderAdmin("/branches/b-q1/sold-out", server(() => emptyWorkspace).handlers, barista);
    expect(await screen.findByRole("heading", { level: 2, name: "Món nào cũng đang bán" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Lọc theo cấp" })).not.toBeInTheDocument();
  });

  it("a failed load says so with a retry", async () => {
    let fail = true;
    const fake = server(() => (fail ? problem(500, "INTERNAL_ERROR") : aSoldOutWorkspace()));
    const { user } = renderAdmin("/branches/b-q1/sold-out", fake.handlers, barista);
    expect(await screen.findByText("Chưa tải được danh sách hết hàng. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" })).toBeInTheDocument();
  });

  it("needs SOLD_OUT_MANAGE: no menu entry and no screen without it", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/sold-out", fake.handlers, staff(["ORDER_VIEW"]));
    expect(await screen.findByText("Bạn không có quyền xem màn này ở phạm vi đang chọn.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Hết hàng" })).not.toBeInTheDocument();
    expect(fake.reads()).toBe(0);
  });
});

describe("Sold-out workspace stays live (API 15 §4, BE #215)", () => {
  beforeEach(() => vi.stubGlobal("EventSource", FakeSource));

  it("reloads on soldout.changed and says what was put back on sale", async () => {
    let current = aSoldOutWorkspace();
    const fake = server(() => current);
    renderAdmin("/branches/b-q1/sold-out", fake.handlers, barista);
    const table = await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" });
    act(() => FakeSource.last!.open());
    expect(await screen.findByText("Trực tiếp")).toBeInTheDocument();

    current = { ...current, optionItems: current.optionItems.filter((o) => o.name !== "Sữa yến mạch") };
    act(() =>
      FakeSource.last!.emit("soldout.changed", "01JA", {
        targetType: "OPTION_ITEM",
        targetId: "oi-oat",
        productId: null,
        state: "AVAILABLE",
        heldState: null,
        version: 3,
      }),
    );
    expect(await screen.findByText("14:30 Sữa yến mạch đã mở bán lại")).toBeInTheDocument();
    expect(within(table).queryByText("Sữa yến mạch")).not.toBeInTheDocument();
  });

  it("an order.changed does not reload the workspace", async () => {
    const fake = server();
    renderAdmin("/branches/b-q1/sold-out", fake.handlers, barista);
    await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" });
    act(() => FakeSource.last!.open());
    const before = fake.reads();
    act(() => FakeSource.last!.emit("order.changed", "01JB", { orderId: "o-1", status: "PREPARING", version: 2 }));
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.reads()).toBe(before);
  });
});
