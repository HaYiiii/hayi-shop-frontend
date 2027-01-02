import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";
import type { ProductDetail } from "../../order/api/on-behalf";
import { aSimulation } from "../test/usages";

const viewer: Me = { ...owner, storePermissions: [...owner.storePermissions, "PROMOTION_VIEW"] };

const PUBLIC = "/api/public/v1/branches/b-td";
const traSua: ProductDetail = {
  productId: "p-ts",
  slug: "tra-sua",
  name: "Trà sữa",
  description: null,
  images: [],
  availability: "AVAILABLE",
  variants: [
    { variantId: "v-m", name: "M", price: 55_000, isDefault: true, availability: "AVAILABLE" },
    { variantId: "v-l", name: "L", price: 65_000, isDefault: false, availability: "AVAILABLE" },
  ],
  optionGroups: [],
  sellingSchedule: null,
};

type Handlers = Parameters<typeof renderAdmin>[1];

function open(handlers: Handlers = {}) {
  return renderAdmin(
    "/promotions/simulate",
    {
      "GET /branches": () => json({ items: [aBranch({ branchId: "b-td", name: "Thủ Đức · Võ Văn Ngân" })] }),
      [`GET ${PUBLIC}/menu`]: () =>
        json({
          branchId: "b-td",
          evaluatedAt: "2027-01-02T07:00:00Z",
          collections: [],
          categories: [
            {
              categoryId: "k-1",
              name: "Trà sữa",
              slug: "tra-sua",
              imageUrl: null,
              children: [],
              products: [{ productId: "p-ts", slug: "tra-sua", name: "Trà sữa", primaryImageUrl: null, fromPrice: 55_000, availability: "AVAILABLE", tags: [] }],
            },
          ],
        }),
      [`GET ${PUBLIC}/products/p-ts`]: () => json(traSua),
      "GET /customers": () => json({ items: [{ customerId: "c-1", displayName: "Chị My", phoneMasked: "097****302", phone: null }] }),
      "POST /promotions/simulate": () => json(aSimulation()),
      ...handlers,
    },
    viewer,
  );
}

type User = ReturnType<typeof renderAdmin>["user"];

async function fillBasket(user: User) {
  await user.selectOptions(await screen.findByRole("combobox", { name: "Chi nhánh" }), "b-td");
  await user.type(screen.getByLabelText("Ngày lấy"), "2027-01-04");
  await user.type(screen.getByLabelText("Giờ lấy"), "08:30");
  await user.type(screen.getByRole("searchbox", { name: "Tìm món" }), "trà");
  await user.click(await screen.findByRole("button", { name: /Trà sữa/ }));
  const picker = within(await screen.findByRole("group", { name: "Chọn Trà sữa" }));
  await user.click(picker.getByRole("radio", { name: /^L/ }));
  await user.type(picker.getByRole("spinbutton", { name: "Số lượng" }), "2", { initialSelectionStart: 0, initialSelectionEnd: 1 });
  await user.click(picker.getByRole("button", { name: "Thêm vào đơn" }));
}

describe("Simulate a basket (D3o screen 65, API 11 §1.1)", () => {
  it("is reached from the Promotions list", async () => {
    const { user, router } = renderAdmin("/promotions", { "GET /promotions": () => json({ items: [], page: { number: 0, size: 20, totalItems: 0, totalPages: 0 } }) }, viewer);
    await user.click(await screen.findByRole("link", { name: "Thử áp giỏ hàng" }));
    expect(router.state.location.pathname).toBe("/promotions/simulate");
  });

  it("prices the basket for a Customer and a coupon, and shows each line after the discounts", async () => {
    const { user, api } = open();
    expect(await screen.findByText("Nhập giỏ hàng rồi bấm “Tính thử”.")).toBeInTheDocument();
    await fillBasket(user);
    await user.type(screen.getByRole("textbox", { name: "Khách (tuỳ chọn)" }), "0971234302");
    await user.type(screen.getByRole("textbox", { name: "Mã coupon (tuỳ chọn)" }), "FIRST10");
    await user.click(screen.getByRole("button", { name: "Tính thử" }));

    const result = within(await screen.findByRole("region", { name: "Kết quả" }));
    expect(await result.findByRole("link", { name: "Giảm 10% đơn đầu" })).toHaveAttribute("href", "/promotions/pr-1");
    expect(result.getByText(/mã FIRST10 · cả đơn/)).toBeInTheDocument();
    expect(result.getByText(/tự động · theo danh mục/)).toBeInTheDocument();
    const [, first] = within(result.getByRole("table", { name: "Từng món sau giảm" })).getAllByRole("row");
    expect(first).toHaveTextContent(/^2 × Trà sữa · Size L/);
    expect(first).toHaveTextContent(/130\.000\s₫/);
    expect(first).toHaveTextContent(/−19\.500\s₫/);
    expect(first).toHaveTextContent(/99\.450\s₫/);
    expect(result.getByText("Tổng").nextSibling).toHaveTextContent(/148\.950\s₫/);

    const sent = api.calls.find((c) => c.route === "POST /promotions/simulate")?.body;
    expect(sent).toEqual({
      branchId: "b-td",
      lines: [{ productId: "p-ts", variantId: "v-l", optionItemIds: [], quantity: 2 }],
      fulfillment: { type: "PICKUP", requestedDate: "2027-01-04", slotStart: "08:30" },
      orderType: "INDIVIDUAL",
      couponCode: "FIRST10",
      customerId: "c-1",
    });
    expect(api.calls.find((c) => c.route === "GET /customers")).toBeDefined();
  });

  it("says why the coupon did not apply", async () => {
    const { user } = open({
      "POST /promotions/simulate": () =>
        json(aSimulation({ coupon: { code: "FIRST10", status: "NOT_APPLIED", reason: "COUPON_NOT_ELIGIBLE" }, appliedPromotions: [] })),
    });
    await fillBasket(user);
    await user.type(screen.getByRole("textbox", { name: "Mã coupon (tuỳ chọn)" }), "FIRST10");
    await user.click(screen.getByRole("button", { name: "Tính thử" }));
    expect(await screen.findByText("Mã FIRST10 chưa áp được: giỏ hàng hoặc khách này chưa đủ điều kiện của mã.")).toBeInTheDocument();
    expect(screen.getByText("Không có khuyến mãi nào áp được cho giỏ hàng này.")).toBeInTheDocument();
  });

  it("checks the basket before sending it", async () => {
    const { user, api } = open();
    await user.click(await screen.findByRole("button", { name: "Tính thử" }));
    expect(screen.getByText("Chọn chi nhánh.")).toBeInTheDocument();
    expect(screen.getByText("Chọn ngày và giờ lấy.")).toBeInTheDocument();
    expect(screen.getByText("Thêm ít nhất một món.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Chi nhánh" })).toHaveFocus();
    expect(api.calls.some((c) => c.route === "POST /promotions/simulate")).toBe(false);
  });

  it("says when nobody has the phone, and sends nothing", async () => {
    const { user, api } = open({ "GET /customers": () => json({ items: [] }) });
    await fillBasket(user);
    await user.type(screen.getByRole("textbox", { name: "Khách (tuỳ chọn)" }), "0909999999");
    await user.click(screen.getByRole("button", { name: "Tính thử" }));
    expect(await screen.findByText(/Không có khách nào với số này/)).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === "POST /promotions/simulate")).toBe(false);
  });

  it("explains a refusal by its code", async () => {
    const { user } = open({ "POST /promotions/simulate": () => problem(403, "BRANCH_SCOPE_DENIED") });
    await fillBasket(user);
    await user.click(screen.getByRole("button", { name: "Tính thử" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn không xem được khuyến mãi ở chi nhánh này.");
  });
});
