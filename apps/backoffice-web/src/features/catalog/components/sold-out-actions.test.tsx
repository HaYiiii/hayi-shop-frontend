import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { SoldOutActionResult } from "../api/sold-out";
import { aListing, aListingRow } from "../test/listings";
import { aGroup } from "../test/option-groups";
import { aSoldOutResult, aSoldOutWorkspace } from "../test/sold-out";

// G4: a Barista uses the workspace; every role has CATALOG_VIEW for the search (API 01 §7.1).
const barista: Me = {
  userId: "u-lan",
  email: "lan@hayi.vn",
  displayName: "Barista Lan",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["BARISTA"], permissions: ["BRANCH_VIEW", "CATALOG_VIEW", "ORDER_VIEW", "SOLD_OUT_MANAGE"] }],
};

const milk = aGroup({
  optionGroupId: "g-milk",
  name: "Loại sữa",
  items: [{ optionItemId: "oi-oat", code: "OAT", name: "Sữa yến mạch", defaultExtraPrice: 0, isDefaultSelected: false, status: "ACTIVE", sortOrder: 1 }],
});

function server(answer: () => SoldOutActionResult | Response = () => aSoldOutResult()) {
  let reads = 0;
  return {
    reads: () => reads,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1" })] }),
      "GET /branches/b-q1/sold-out": () => {
        reads += 1;
        return json(aSoldOutWorkspace());
      },
      "GET /branches/b-q1/listings": () =>
        json({ items: [aListingRow({ productId: "p-latte", name: "Matcha latte nóng", listing: aListing() })], page: { page: 0, size: 20, totalElements: 1, totalPages: 1 } }),
      "GET /option-groups": () => json({ items: [milk] }),
      "POST /branches/b-q1/sold-out/actions": () => {
        const body = answer();
        return body instanceof Response ? body : json(body);
      },
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T07:30:00Z")); // 14:30 in Asia/Ho_Chi_Minh
});
afterEach(() => vi.useRealTimers());

async function openMark(user: ReturnType<typeof renderAdmin>["user"]) {
  await screen.findByRole("table", { name: "Đang hết hoặc tạm ngưng" });
  await user.click(screen.getByRole("button", { name: "Báo hết…" }));
  return screen.findByRole("dialog", { name: "Báo hết" });
}

const row = (name: string) => screen.getAllByRole("row").find((r) => within(r).queryByText(name))!;

describe("Báo hết… (D3l screen 45, API 08 §3)", () => {
  it("a size until a time today", async () => {
    const s = server(() => aSoldOutResult({ target: { type: "VARIANT", id: "v-l", productId: "p-latte" }, soldOutUntil: "2026-12-15T10:00:00Z" }));
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox", { name: "Món hoặc tuỳ chọn" }), "matcha");
    await user.click(await within(sheet).findByRole("option", { name: /Matcha latte nóng/ }));
    await user.click(within(sheet).getByRole("radio", { name: /Chỉ size/ }));
    await user.click(within(sheet).getByRole("button", { name: "L" }));
    await user.click(within(sheet).getByRole("radio", { name: /Hết đến$/ }));
    await user.type(within(sheet).getByLabelText("Giờ mở lại"), "17:00");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết size L" }));

    expect(await screen.findByText("Đã báo hết Matcha latte nóng · Size L đến 17:00 hôm nay.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({
      action: "SOLD_OUT_UNTIL",
      target: { type: "VARIANT", id: "v-l", productId: "p-latte" },
      until: "2026-12-15T10:00:00.000Z",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(s.reads()).toBe(2));
  });

  it("an option item until reopened by hand, with the Products it takes off the menu", async () => {
    const s = server(() =>
      aSoldOutResult({
        affectedProducts: [{ productId: "p-oat", name: "Oat matcha latte", cause: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" }],
      }),
    );
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox"), "yen mach");
    await user.click(await within(sheet).findByRole("option", { name: /Sữa yến mạch/ }));
    expect(within(sheet).getByRole("radio", { name: "Hết đến khi mở lại" })).toBeChecked();
    await user.type(within(sheet).getByLabelText("Lý do (khách không thấy)"), "hết hàng giao");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết Sữa yến mạch" }));

    expect(await screen.findByText("Đã báo hết Sữa yến mạch.")).toBeInTheDocument();
    expect(screen.getByText("1 món không bán được nữa vì tuỳ chọn này:")).toBeInTheDocument();
    expect(screen.getByText("Oat matcha latte: một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({
      action: "SOLD_OUT_NOW",
      target: { type: "OPTION_ITEM", id: "oi-oat" },
      reason: "hết hàng giao",
    });
  });

  it("a whole Product paused", async () => {
    const s = server(() => aSoldOutResult({ target: { type: "PRODUCT", id: "p-latte" }, state: "PAUSED" }));
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox"), "latte");
    await user.click(await within(sheet).findByRole("option", { name: /Matcha latte nóng/ }));
    await user.click(within(sheet).getByRole("radio", { name: "Tạm ngưng (không phải do hết)" }));
    await user.click(within(sheet).getByRole("button", { name: "Tạm ngưng Matcha latte nóng" }));

    expect(await screen.findByText("Đã tạm ngưng Matcha latte nóng.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({ action: "PAUSE", target: { type: "PRODUCT", id: "p-latte" } });
  });

  it("a reopen time not after now is refused at the field, before sending", async () => {
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", server().handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox"), "yen");
    await user.click(await within(sheet).findByRole("option", { name: /Sữa yến mạch/ }));
    await user.click(within(sheet).getByRole("radio", { name: /Hết đến$/ }));
    await user.type(within(sheet).getByLabelText("Giờ mở lại"), "13:30");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết Sữa yến mạch" }));

    expect(within(sheet).getByText("Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Giờ mở lại")).toHaveAttribute("aria-invalid", "true");
    expect(api.calls.some((c) => c.route === "POST /branches/b-q1/sold-out/actions")).toBe(false);
  });

  it("422 SOLD_OUT_UNTIL_IN_PAST is shown at the time field", async () => {
    const { user } = renderAdmin("/branches/b-q1/sold-out", server(() => problem(422, "SOLD_OUT_UNTIL_IN_PAST")).handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox"), "yen");
    await user.click(await within(sheet).findByRole("option", { name: /Sữa yến mạch/ }));
    await user.click(within(sheet).getByRole("radio", { name: /Hết đến$/ }));
    await user.type(within(sheet).getByLabelText("Giờ mở lại"), "14:45");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết Sữa yến mạch" }));

    expect(await within(sheet).findByText("Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.")).toBeInTheDocument();
    expect(within(sheet).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a corrected time clears the 422 SOLD_OUT_UNTIL_IN_PAST message (#185 review)", async () => {
    let answer: () => SoldOutActionResult | Response = () => problem(422, "SOLD_OUT_UNTIL_IN_PAST");
    const { user } = renderAdmin("/branches/b-q1/sold-out", server(() => answer()).handlers, barista);
    const sheet = await openMark(user);

    await user.type(within(sheet).getByRole("combobox"), "yen");
    await user.click(await within(sheet).findByRole("option", { name: /Sữa yến mạch/ }));
    await user.click(within(sheet).getByRole("radio", { name: /Hết đến$/ }));
    await user.type(within(sheet).getByLabelText("Giờ mở lại"), "14:45");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết Sữa yến mạch" }));
    expect(await within(sheet).findByText(/Giờ mở lại phải sau bây giờ/)).toBeInTheDocument();

    answer = () => aSoldOutResult();
    await user.clear(within(sheet).getByLabelText("Giờ mở lại"));
    await user.type(within(sheet).getByLabelText("Giờ mở lại"), "16:00");
    expect(within(sheet).queryByText(/Giờ mở lại phải sau bây giờ/)).not.toBeInTheDocument();
  });

  it("nothing matches: says so", async () => {
    const s = server();
    const { user } = renderAdmin("/branches/b-q1/sold-out", { ...s.handlers, "GET /branches/b-q1/listings": () => json({ items: [], page: { page: 0, size: 20, totalElements: 0, totalPages: 0 } }) }, barista);
    const sheet = await openMark(user);
    await user.type(within(sheet).getByRole("combobox"), "xyz");
    expect(await within(sheet).findByText("Không tìm thấy món hay tuỳ chọn nào khớp “xyz”.")).toBeInTheDocument();
  });
});

describe("row actions (D3l screens 44, 46)", () => {
  it("Gia hạn… moves the reopen time of a timed stop", async () => {
    const s = server(() => aSoldOutResult({ soldOutUntil: "2026-12-15T12:00:00Z" }));
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");

    await user.click(within(row("Sữa yến mạch")).getByRole("button", { name: "Gia hạn Sữa yến mạch" }));
    const dialog = await screen.findByRole("dialog", { name: "Gia hạn · Sữa yến mạch" });
    expect(within(dialog).getByText(/Ảnh hưởng 6 món/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "+2 giờ" }));
    expect(within(dialog).getByRole("button", { name: "+2 giờ" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(dialog).getByRole("button", { name: "Gia hạn đến 19:00" }));

    expect(await screen.findByText("Đã gia hạn Sữa yến mạch đến 19:00 hôm nay.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({
      action: "EXTEND",
      target: { type: "OPTION_ITEM", id: "oi-oat" },
      until: "2026-12-15T12:00:00.000Z",
    });
  });

  it("Đổi kiểu… on a stop ending after tomorrow keeps its day in the select (#185 review)", async () => {
    const s = server();
    const later = aSoldOutWorkspace({
      optionItems: [aSoldOutWorkspace().optionItems[1]!].map((o) => ({ ...o, soldOutUntil: "2026-12-18T02:00:00Z" })),
    });
    const { user } = renderAdmin("/branches/b-q1/sold-out", { ...s.handlers, "GET /branches/b-q1/sold-out": () => json(later) }, barista);
    await screen.findByRole("table");

    await user.click(within(row("Sữa yến mạch")).getByRole("button", { name: "Gia hạn Sữa yến mạch" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Đổi kiểu…" }));
    const sheet = await screen.findByRole("dialog", { name: "Đổi · Sữa yến mạch" });

    expect(within(sheet).getByLabelText("Ngày mở lại")).toHaveDisplayValue("18/12");
    expect(within(sheet).getByLabelText("Giờ mở lại")).toHaveValue("09:00");
  });

  it("a dialog opened after a failed Mở bán drops that error (#185 review)", async () => {
    const s = server(() => problem(409, "CONCURRENT_MODIFICATION"));
    const { user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");

    await user.click(within(row("Houjicha latte nóng")).getByRole("button", { name: "Mở bán Houjicha latte nóng" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Báo hết…" }));

    expect(screen.queryByText(/Mục này vừa được người khác đổi/)).not.toBeInTheDocument();
  });

  it("Mở bán puts a Product back on sale at once", async () => {
    const s = server(() => aSoldOutResult({ target: { type: "PRODUCT", id: "p-hou" }, state: "AVAILABLE" }));
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");

    await user.click(within(row("Houjicha latte nóng")).getByRole("button", { name: "Mở bán Houjicha latte nóng" }));

    expect(await screen.findByText("Đã mở bán lại Houjicha latte nóng.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({ action: "REOPEN_NOW", target: { type: "PRODUCT", id: "p-hou" } });
  });

  it("Đổi… a size: the form starts from its state; pausing keeps its Product", async () => {
    const s = server(() => aSoldOutResult({ target: { type: "VARIANT", id: "v-l", productId: "p-mat" }, state: "PAUSED" }));
    const { api, user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");

    await user.click(within(row("Matcha latte đá · Size L")).getByRole("button", { name: "Đổi Matcha latte đá · Size L" }));
    const sheet = await screen.findByRole("dialog", { name: "Đổi · Matcha latte đá · Size L" });
    expect(within(sheet).queryByRole("combobox", { name: "Món hoặc tuỳ chọn" })).not.toBeInTheDocument();
    expect(within(sheet).getByRole("radio", { name: "Hết đến khi mở lại" })).toBeChecked();
    await user.click(within(sheet).getByRole("radio", { name: "Tạm ngưng (không phải do hết)" }));
    await user.click(within(sheet).getByRole("button", { name: "Tạm ngưng size L" }));

    expect(await screen.findByText("Đã tạm ngưng Matcha latte đá · Size L.")).toBeInTheDocument();
    expect(api.bodyOf("POST /branches/b-q1/sold-out/actions")).toEqual({ action: "PAUSE", target: { type: "VARIANT", id: "v-l", productId: "p-mat" } });
  });
});

describe("errors by Problem code (D3l screen 46)", () => {
  it("409 CONCURRENT_MODIFICATION: says so and reloads the list", async () => {
    const s = server(() => problem(409, "CONCURRENT_MODIFICATION"));
    const { user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");

    await user.click(within(row("Houjicha latte nóng")).getByRole("button", { name: "Mở bán Houjicha latte nóng" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Mục này vừa được người khác đổi. Đã tải lại trạng thái mới, bạn xem rồi thử lại.");
    await waitFor(() => expect(s.reads()).toBe(2));
  });

  it("409 BRANCH_INVALID_TRANSITION: the Branch is closed", async () => {
    const { user } = renderAdmin("/branches/b-q1/sold-out", server(() => problem(409, "BRANCH_INVALID_TRANSITION")).handlers, barista);
    await screen.findByRole("table");
    await user.click(within(row("Kem cheese")).getByRole("button", { name: "Đổi Kem cheese" }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Báo hết Kem cheese" }));

    expect(await within(sheet).findByRole("alert")).toHaveTextContent("Chi nhánh đang đóng nên chưa đổi được hết hàng.");
  });

  it("422 SOLD_OUT_TARGET_INVALID on an extension: someone reopened it", async () => {
    const s = server(() => problem(422, "SOLD_OUT_TARGET_INVALID"));
    const { user } = renderAdmin("/branches/b-q1/sold-out", s.handlers, barista);
    await screen.findByRole("table");
    await user.click(within(row("Sữa yến mạch")).getByRole("button", { name: "Gia hạn Sữa yến mạch" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Gia hạn đến/ }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Mục này không còn bán ở chi nhánh (đã gỡ bán hoặc lưu trữ). Đã tải lại danh sách.");
    await waitFor(() => expect(s.reads()).toBe(2));
  });
});
