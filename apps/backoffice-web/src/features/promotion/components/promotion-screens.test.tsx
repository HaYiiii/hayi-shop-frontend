import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";
import { aTree } from "../../catalog/test/categories";
import { aPage, aProductSummary } from "../../catalog/test/products";
import type { Promotion } from "../api/promotions";
import { aPromotion, promotionResponse } from "../test/promotions";

const marketer: Me = { ...owner, storePermissions: [...owner.storePermissions, "CATALOG_VIEW", "PROMOTION_VIEW", "PROMOTION_MANAGE"] };
const viewer: Me = { ...owner, storePermissions: ["PROMOTION_VIEW"] };

function pageOf(items: Promotion[], { number = 0, totalItems = items.length, totalPages = items.length ? 1 : 0 } = {}) {
  return json({ items, page: { number, size: 20, totalItems, totalPages } });
}

const branches = () => json({ items: [aBranch(), aBranch({ branchId: "b-q3", branchCode: "Q3-VVT", name: "Quận 3 · Võ Văn Tần" })] });

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(path: string, handlers: Parameters<typeof renderAdmin>[1] = {}, me: Me = marketer) {
  const queries: URLSearchParams[] = [];
  const list = handlers["GET /promotions"] ?? (() => pageOf([aPromotion()]));
  const app = renderAdmin(
    path,
    {
      "GET /branches": branches,
      ...handlers,
      "GET /promotions": (body, request) => {
        queries.push(new URL(request.url).searchParams);
        return list(body, request);
      },
    },
    me,
  );
  return { ...app, queries };
}

describe("Promotion list (D3o screen 60)", () => {
  it("shows each Promotion with server values, reached from the Bán hàng menu", async () => {
    open("/promotions", {
      "GET /promotions": () =>
        pageOf([
          aPromotion({ usage: { usedCount: 128, lockedByUsage: true } }),
          aPromotion({
            promotionId: "pr-2",
            code: "Q3BDAY",
            name: "Sinh nhật chi nhánh Quận 3",
            activationType: "AUTOMATIC",
            status: "DRAFT",
            startsAt: null,
            endsAt: null,
            benefit: { type: "FIXED_AMOUNT", value: 20000 },
            eligibility: { branchIds: ["b-q3"], firstOrderOnly: false },
            limits: {},
          }),
        ]),
    });

    const table = await screen.findByRole("table", { name: "Khuyến mãi, mới nhất trước" });
    const [, first, second] = within(table).getAllByRole("row");
    expect(first).toHaveTextContent("Giảm 10% đơn đầu");
    expect(first).toHaveTextContent("FIRST10");
    expect(first).toHaveTextContent("Mã coupon");
    expect(first).toHaveTextContent(/10%, tối đa 30\.000\s₫/);
    expect(first).toHaveTextContent("15/12 – 31/01");
    expect(first).toHaveTextContent("128 / 1.000");
    expect(first).toHaveTextContent("Đang chạy");
    expect(second).toHaveTextContent("Tự động");
    expect(second).toHaveTextContent(/20\.000\s₫/);
    expect(second).toHaveTextContent("Cả đơn · 1 chi nhánh");
    expect(second).toHaveTextContent("Chưa đặt");
    expect(second).toHaveTextContent("Nháp");
    expect(within(first!).getByRole("link", { name: "Giảm 10% đơn đầu" })).toHaveAttribute("href", "/promotions/pr-1");
    expect(screen.getByRole("link", { name: "Khuyến mãi" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Tạo khuyến mãi" })).toHaveAttribute("href", "/promotions/new");
  });

  it("filters by status, activation, Branch and moment, through the query and the URL", async () => {
    const { router, queries, user } = open("/promotions?page=1", {
      "GET /promotions": () => pageOf([aPromotion()], { number: 1, totalItems: 21, totalPages: 2 }),
    });
    await screen.findByRole("table");

    await user.click(screen.getByRole("button", { name: "Tạm dừng" }));
    await user.selectOptions(screen.getByLabelText("Cách áp"), "Mã coupon");
    await user.selectOptions(screen.getByLabelText("Chi nhánh"), "Quận 3 · Võ Văn Tần");
    fireEvent.change(screen.getByLabelText("Đang chạy lúc"), { target: { value: "2026-12-20T08:00" } });

    await waitFor(() =>
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        status: "PAUSED",
        activationType: "COUPON",
        branchId: "b-q3",
        activeAt: "2026-12-20T01:00:00.000Z",
        page: "0",
        size: "20",
      }),
    );
    expect(router.state.location.search).toEqual({
      status: "PAUSED",
      activationType: "COUPON",
      branchId: "b-q3",
      activeAt: "2026-12-20T01:00:00.000Z",
    });
    expect(screen.getByRole("button", { name: "Tạm dừng" })).toHaveAttribute("aria-pressed", "true");
  });

  it("pages through the list", async () => {
    const { queries, user } = open("/promotions", {
      "GET /promotions": (_body, request) => {
        const number = Number(new URL(request.url).searchParams.get("page"));
        return pageOf([aPromotion()], { number, totalItems: 21, totalPages: 2 });
      },
    });
    expect(await screen.findByText("1–1 trong 21 khuyến mãi")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(await screen.findByText("21–21 trong 21 khuyến mãi")).toBeInTheDocument();
    expect(queries.at(-1)?.get("page")).toBe("1");
    expect(screen.getByRole("button", { name: "Trang sau" })).toBeDisabled();
  });

  it("invites to create the first one, and offers no creation to a viewer", async () => {
    open("/promotions", { "GET /promotions": () => pageOf([]) });
    expect(await screen.findByRole("heading", { name: "Chưa có khuyến mãi nào" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Tạo khuyến mãi" })).toHaveLength(2);
  });

  it("hides creation from a user who may only look", async () => {
    open("/promotions", {}, viewer);
    await screen.findByRole("table");
    expect(screen.queryByRole("link", { name: "Tạo khuyến mãi" })).not.toBeInTheDocument();
  });

  it("says when the list could not be loaded, and tries again", async () => {
    let fail = true;
    const { user } = open("/promotions", { "GET /promotions": () => (fail ? problem(500, "INTERNAL") : pageOf([aPromotion()])) });
    expect(await screen.findByText("Chưa tải được danh sách khuyến mãi. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("Promotion editor (D3o screen 61)", () => {
  it("creates a DRAFT and opens it", async () => {
    let created: Promotion | undefined;
    const { api, router, user } = open("/promotions/new", {
      "POST /promotions": (body) => promotionResponse((created = aPromotion({ ...(body as Partial<Promotion>), promotionId: "pr-9", status: "DRAFT" })), 201),
      "GET /promotions/pr-9": () => promotionResponse(created!),
    });

    await user.type(await screen.findByLabelText("Tên hiển thị cho khách"), "Giảm 10% đơn đầu");
    await user.type(screen.getByLabelText("Mã nội bộ"), "FIRST10");
    await user.click(screen.getByRole("radio", { name: /Mã coupon/ }));
    await user.type(screen.getByLabelText("Mức giảm (%)"), "10");
    await user.type(screen.getByLabelText("Giảm tối đa (₫, tuỳ chọn)"), "30.000");
    fireEvent.change(screen.getByLabelText("Kết thúc (tuỳ chọn)"), { target: { value: "2027-01-31T23:59" } });
    await user.type(screen.getByLabelText("Đơn tối thiểu (₫, tuỳ chọn)"), "50000");
    await user.click(screen.getByRole("checkbox", { name: "Chỉ đơn đầu tiên của khách" }));
    await user.type(screen.getByLabelText("Mỗi khách (tuỳ chọn)"), "1");

    // The summary follows what is typed.
    const summary = screen.getByRole("complementary", { name: "Khách sẽ được" });
    expect(summary).toHaveTextContent(/Giảm 10%, tối đa 30\.000\s₫/);
    expect(summary).toHaveTextContent("Khi khách nhập mã coupon");

    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/promotions/pr-9"));
    expect(await screen.findByRole("heading", { level: 1, name: "Giảm 10% đơn đầu" })).toBeInTheDocument();
    const call = api.calls.find((c) => c.route === "POST /promotions");
    expect(call?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.bodyOf("POST /promotions")).toEqual({
      code: "FIRST10",
      name: "Giảm 10% đơn đầu",
      description: null,
      activationType: "COUPON",
      priority: 0,
      startsAt: null,
      endsAt: "2027-01-31T16:59:00.000Z",
      benefit: { type: "PERCENTAGE", value: 1000, maxDiscountAmount: 30000 },
      scope: { type: "ORDER", targets: [] },
      stacking: { mode: "EXCLUSIVE", group: "ORDER_DISCOUNT", compatibleGroups: [] },
      eligibility: { branchIds: [], weekdays: [], timeWindows: [], minEligibleSubtotal: 50000, firstOrderOnly: true },
      limits: { total: null, perCustomer: 1, daily: null, perBranch: null },
      cancellationUsagePolicy: "RESTORE_USAGE",
      riskPolicy: "NONE",
    });
  });

  it("checks the fields before sending and puts the keyboard on the first one to fix", async () => {
    const { api, user } = open("/promotions/new");
    await user.type(await screen.findByLabelText("Tên hiển thị cho khách"), "Giảm");
    await user.type(screen.getByLabelText("Mức giảm (%)"), "120");
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));

    expect(await screen.findByText("Khuyến mãi chưa lưu được: kiểm tra 2 ô được đánh dấu bên dưới.")).toBeInTheDocument();
    expect(screen.getByLabelText("Mã nội bộ")).toHaveFocus();
    expect(screen.getByLabelText("Mã nội bộ")).toHaveAccessibleDescription("Nhập mã nội bộ, ví dụ FIRST10.");
    expect(screen.getByLabelText("Mức giảm (%)")).toHaveAccessibleDescription("Mức giảm từ 0,01% đến 100%.");
    expect(api.calls.some((c) => c.route === "POST /promotions")).toBe(false);

    // A fixed field loses its message at once.
    await user.type(screen.getByLabelText("Mã nội bộ"), "G");
    expect(screen.queryByText("Nhập mã nội bộ, ví dụ FIRST10.")).not.toBeInTheDocument();
    expect(screen.getByText("Khuyến mãi chưa lưu được: kiểm tra 1 ô được đánh dấu bên dưới.")).toBeInTheDocument();
  });

  it("shows a taken code and `422 PROMOTION_INVALID_CONFIG` errors[] on their fields", async () => {
    let answer = () =>
      new Response(JSON.stringify({ status: 409, code: "PROMOTION_CODE_TAKEN", title: "" }), {
        status: 409,
        headers: { "Content-Type": "application/problem+json" },
      });
    const { user } = open("/promotions/new", { "POST /promotions": () => answer() });
    await user.type(await screen.findByLabelText("Tên hiển thị cho khách"), "Giảm 10%");
    await user.type(screen.getByLabelText("Mã nội bộ"), "FIRST10");
    await user.type(screen.getByLabelText("Mức giảm (%)"), "10");
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(await screen.findByText("Mã này đã dùng cho khuyến mãi khác.")).toBeInTheDocument();
    expect(screen.getByLabelText("Mã nội bộ")).toHaveFocus();

    answer = () =>
      new Response(
        JSON.stringify({
          status: 422,
          code: "PROMOTION_INVALID_CONFIG",
          title: "",
          errors: [{ field: "eligibility.timeWindows[0].end", code: "MUST_BE_AFTER_START" }],
        }),
        { status: 422, headers: { "Content-Type": "application/problem+json" } },
      );
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(await screen.findByText("Giờ kết thúc phải sau giờ bắt đầu.")).toBeInTheDocument();
    expect(screen.getByText("Khuyến mãi chưa lưu được: kiểm tra 1 ô được đánh dấu bên dưới.")).toBeInTheDocument();
  });

  it("edits with If-Match and a merge patch of every rule", async () => {
    let stored = aPromotion({ status: "DRAFT" });
    const { api, router, user } = open("/promotions/pr-1/edit", {
      "GET /promotions/pr-1": () => promotionResponse(stored),
      "PATCH /promotions/pr-1": () => promotionResponse((stored = aPromotion({ status: "DRAFT", name: "Giảm 12% đơn đầu", version: 3 }))),
    });

    const value = await screen.findByLabelText("Mức giảm (%)");
    expect(value).toHaveValue("10");
    expect(screen.getByLabelText("Mã nội bộ")).toHaveValue("FIRST10");
    expect(screen.getByRole("checkbox", { name: "Giảm theo món" })).toBeChecked();
    await user.clear(value);
    await user.type(value, "12");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/promotions/pr-1"));
    const call = api.calls.find((c) => c.route === "PATCH /promotions/pr-1");
    expect(call?.headers.get("If-Match")).toBe('"v2"');
    expect(call?.headers.get("Content-Type")).toBe("application/merge-patch+json");
    expect(api.bodyOf("PATCH /promotions/pr-1")).toMatchObject({ benefit: { type: "PERCENTAGE", value: 1200, maxDiscountAmount: 30000 } });
    expect(api.bodyOf("PATCH /promotions/pr-1")).not.toHaveProperty("priority");
  });

  it("once used, leaves only the name, the description and the end editable", async () => {
    const used = aPromotion({ status: "PAUSED", usage: { usedCount: 128, lockedByUsage: true } });
    const { api, user } = open("/promotions/pr-1/edit", {
      "GET /promotions/pr-1": () => promotionResponse(used),
      "PATCH /promotions/pr-1": () => promotionResponse({ ...used, version: 3 }),
    });

    expect(await screen.findByText(/Khuyến mãi đã có 128 lượt dùng, nên chỉ sửa được tên, mô tả và kéo dài ngày kết thúc/)).toBeInTheDocument();
    expect(screen.getByLabelText("Mức giảm (%)")).toBeDisabled();
    expect(screen.getByLabelText("Mã nội bộ")).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Tự động/ })).toBeDisabled();
    expect(screen.getByLabelText("Tổng (tuỳ chọn)")).toBeDisabled();
    expect(screen.getByLabelText("Tên hiển thị cho khách")).toBeEnabled();
    expect(screen.getByLabelText("Kết thúc (tuỳ chọn)")).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Kết thúc (tuỳ chọn)"), { target: { value: "2027-02-28T23:59" } });
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(api.bodyOf("PATCH /promotions/pr-1")).toEqual({
        name: "Giảm 10% đơn đầu",
        description: null,
        endsAt: "2027-02-28T16:59:00.000Z",
      }),
    );
  });

  it("leaves the end locked on a used Promotion that has none", async () => {
    open("/promotions/pr-1/edit", {
      "GET /promotions/pr-1": () => promotionResponse(aPromotion({ status: "PAUSED", endsAt: null, usage: { usedCount: 3, lockedByUsage: true } })),
    });
    const end = await screen.findByLabelText("Kết thúc (tuỳ chọn)");
    expect(end).toBeDisabled();
    expect(end).toHaveAccessibleDescription("Không có ngày kết thúc: chạy tới khi tạm dừng hoặc lưu trữ.");
  });

  it("reloads into the locked state when it was used meanwhile (`409 PROMOTION_LOCKED_BY_USAGE`)", async () => {
    let stored = aPromotion({ status: "PAUSED" });
    const { user } = open("/promotions/pr-1/edit", {
      "GET /promotions/pr-1": () => promotionResponse(stored),
      "PATCH /promotions/pr-1": () => problem(409, "PROMOTION_LOCKED_BY_USAGE"),
    });
    await screen.findByLabelText("Mức giảm (%)");
    stored = aPromotion({ status: "PAUSED", usage: { usedCount: 1, lockedByUsage: true }, version: 4 });
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await screen.findByText("Khuyến mãi vừa có lượt dùng nên chỉ còn sửa được tên, mô tả và kéo dài ngày kết thúc.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Mức giảm (%)")).toBeDisabled());
  });

  it("asks to load the new version when someone else changed it (412)", async () => {
    let stored = aPromotion({ status: "DRAFT" });
    const { user } = open("/promotions/pr-1/edit", {
      "GET /promotions/pr-1": () => promotionResponse(stored),
      "PATCH /promotions/pr-1": () => problem(412, "VERSION_CONFLICT"),
    });
    await screen.findByLabelText("Mức giảm (%)");
    stored = aPromotion({ status: "DRAFT", name: "Giảm 10% đơn đầu (mới)", version: 5 });
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await screen.findByText("Khuyến mãi vừa được sửa ở nơi khác. Tải bản mới rồi sửa lại.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tải bản mới" }));
    await waitFor(() => expect(screen.getByLabelText("Tên hiển thị cho khách")).toHaveValue("Giảm 10% đơn đầu (mới)"));
    expect(screen.queryByText("Khuyến mãi vừa được sửa ở nơi khác. Tải bản mới rồi sửa lại.")).not.toBeInTheDocument();
  });

  it("does not open an ACTIVE Promotion for editing", async () => {
    open("/promotions/pr-1/edit", { "GET /promotions/pr-1": () => promotionResponse(aPromotion()) });
    expect(await screen.findByText("Khuyến mãi đang chạy nên không sửa được. Tạm dừng nó trước rồi sửa.")).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});

describe("Promotion scope (D3o screens 61–62, Decision BU)", () => {
  const catalog = {
    "GET /products": () =>
      json(aPage([aProductSummary(), aProductSummary({ productId: "p-jelly", productCode: "JELLY", name: "Thạch trà" })], { totalPages: 1 })),
    "GET /categories": () => json(aTree()),
  };
  const byProduct = aPromotion({
    status: "DRAFT",
    benefit: { type: "FIXED_AMOUNT", value: 5000, maxDiscountAmount: null },
    scope: {
      type: "CATEGORY",
      targets: [
        { type: "CATEGORY", id: "c-tea", excluded: false },
        { type: "PRODUCT", id: "p-jelly", excluded: true },
      ],
    },
  });

  it("picks Products and exclusions, explains the rules, and sends the targets", async () => {
    let created: Promotion | undefined;
    const { api, user } = open("/promotions/new", {
      ...catalog,
      "POST /promotions": (body) => promotionResponse((created = aPromotion({ ...(body as Partial<Promotion>), promotionId: "pr-9", status: "DRAFT" })), 201),
      "GET /promotions/pr-9": () => promotionResponse(created!),
    });
    await user.type(await screen.findByLabelText("Tên hiển thị cho khách"), "Giảm 5.000 ₫ mỗi ly");
    await user.type(screen.getByLabelText("Mã nội bộ"), "LATTE5K");
    await user.click(screen.getByRole("radio", { name: /Giảm số tiền/ }));
    await user.type(screen.getByLabelText("Số tiền giảm (₫)"), "5000");

    // VARIANT and COLLECTION come with S19.
    const scope = screen.getByRole("group", { name: "Phạm vi" });
    expect(within(scope).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["ORDER", "PRODUCT", "CATEGORY"]);
    expect(screen.queryByLabelText("Tổng giảm tối đa mỗi đơn (₫, tuỳ chọn)")).not.toBeInTheDocument();

    await user.click(within(scope).getByRole("radio", { name: /Món chọn/ }));
    expect(screen.getByText("Số tiền này trừ trên từng phần món được giảm, không quá giá của phần đó.")).toBeInTheDocument();
    expect(screen.getByLabelText("Tổng giảm tối đa mỗi đơn (₫, tuỳ chọn)")).toBeInTheDocument();
    expect(screen.getByLabelText("Đơn tối thiểu (₫, tuỳ chọn)")).toHaveAccessibleDescription(
      "Chỉ tính tiền các món được giảm, trước giảm, không gồm phí giao",
    );
    expect(screen.getByText(/Chỉ chọn phần trừ ra thì mọi món còn lại đều được giảm/)).toBeInTheDocument();

    await user.selectOptions(await screen.findByLabelText("Thêm món"), "Matcha Latte");
    await user.click(screen.getAllByRole("button", { name: "Thêm" })[0]!);
    await user.selectOptions(screen.getByLabelText("Thêm món hoặc danh mục trừ ra"), "Trà / Trà đào");
    await user.click(screen.getAllByRole("button", { name: "Thêm" })[1]!);
    const summary = screen.getByRole("complementary", { name: "Khách sẽ được" });
    expect(summary).toHaveTextContent("Món: Matcha Latte · trừ danh mục Trà / Trà đào");
    expect(summary).toHaveTextContent(/Giảm 5\.000\s₫ mỗi phần/);
    // A picked one is not offered twice.
    expect(within(screen.getByLabelText("Thêm món")).queryByRole("option", { name: "Matcha Latte" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await waitFor(() => expect(api.bodyOf("POST /promotions")).toBeDefined());
    expect(api.bodyOf("POST /promotions")).toMatchObject({
      benefit: { type: "FIXED_AMOUNT", value: 5000, maxDiscountAmount: null },
      scope: {
        type: "PRODUCT",
        targets: [
          { type: "PRODUCT", id: "p-latte", excluded: false },
          { type: "CATEGORY", id: "c-tea-peach", excluded: true },
        ],
      },
    });
  });

  it("asks for a target, then shows `422` scope errors on the pickers", async () => {
    let answer = () => json({}, 500);
    const { user } = open("/promotions/new", { ...catalog, "POST /promotions": () => answer() });
    await user.type(await screen.findByLabelText("Tên hiển thị cho khách"), "Giảm trà");
    await user.type(screen.getByLabelText("Mã nội bộ"), "TEA10");
    await user.type(screen.getByLabelText("Mức giảm (%)"), "10");
    await user.click(screen.getByRole("radio", { name: /Danh mục chọn/ }));
    expect(screen.getByText("Chọn danh mục cha là gồm cả các danh mục con của nó.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));

    const picker = await screen.findByLabelText("Thêm danh mục");
    expect(picker).toHaveFocus();
    expect(picker).toHaveAccessibleDescription("Chọn ít nhất một danh mục được giảm, hoặc một món / danh mục trừ ra.");

    // Picking one clears the message at once.
    await user.selectOptions(picker, "Trà");
    await user.click(screen.getAllByRole("button", { name: "Thêm" })[0]!);
    expect(screen.queryByText(/Chọn ít nhất một danh mục được giảm/)).not.toBeInTheDocument();

    answer = () =>
      new Response(
        JSON.stringify({ status: 422, code: "PROMOTION_INVALID_CONFIG", title: "", errors: [{ field: "scope.targets", code: "DUPLICATE" }] }),
        { status: 422, headers: { "Content-Type": "application/problem+json" } },
      );
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(await screen.findByText("Một món hoặc danh mục được chọn hai lần. Bỏ bớt một dòng.")).toBeInTheDocument();
    expect(screen.getByLabelText("Thêm danh mục")).toHaveFocus();
  });

  it("edits the targets of a saved Promotion, and removes one", async () => {
    const { api, user } = open("/promotions/pr-1/edit", {
      ...catalog,
      "GET /promotions/pr-1": () => promotionResponse(byProduct),
      "PATCH /promotions/pr-1": () => promotionResponse({ ...byProduct, version: 3 }),
    });
    expect(await screen.findByRole("radio", { name: /Danh mục chọn/ })).toBeChecked();
    const included = screen.getByRole("group", { name: "Danh mục được giảm" });
    expect(await within(included).findByText("Trà")).toBeInTheDocument();
    const excluded = screen.getByRole("group", { name: "Trừ ra (tuỳ chọn)" });
    expect(within(excluded).getByText("Thạch trà")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Bỏ Thạch trà khỏi danh sách trừ ra" }));
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(api.bodyOf("PATCH /promotions/pr-1")).toMatchObject({ scope: { type: "CATEGORY", targets: [{ type: "CATEGORY", id: "c-tea", excluded: false }] } }),
    );
  });

  it("keeps the scope read-only once used", async () => {
    open("/promotions/pr-1/edit", {
      ...catalog,
      "GET /promotions/pr-1": () => promotionResponse({ ...byProduct, status: "PAUSED", usage: { usedCount: 4, lockedByUsage: true } }),
    });
    expect(await screen.findByRole("radio", { name: /Danh mục chọn/ })).toBeDisabled();
    expect(await screen.findByText("Thạch trà")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Bỏ / })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Thêm danh mục")).not.toBeInTheDocument();
  });

  it("says that every time rule goes by the order time (BU1)", async () => {
    open("/promotions/new");
    expect(await screen.findByLabelText("Khung giờ đặt đơn từ (tuỳ chọn)")).toBeInTheDocument();
    expect(screen.getByText("Bắt đầu, kết thúc, ngày trong tuần và khung giờ đều tính theo lúc khách đặt đơn, không theo giờ lấy món.")).toBeInTheDocument();
  });

  it("does not call targets deleted when the catalog did not load", async () => {
    open("/promotions/pr-1", {
      "GET /products": () => problem(500, "INTERNAL_ERROR"),
      "GET /categories": () => problem(500, "INTERNAL_ERROR"),
      "GET /promotions/pr-1": () => promotionResponse(byProduct),
    });
    const rules = await screen.findByRole("region", { name: "Quy tắc" });
    await waitFor(() => expect(rules).toHaveTextContent("Danh mục: Chưa tải được tên (gồm danh mục con) · trừ Chưa tải được tên"));
    expect(rules).not.toHaveTextContent(/lưu trữ hoặc xoá|không còn/);
  });

  it("offers as an exclusion a Product left from the other scope, and sends it once", async () => {
    const { api, user } = open("/promotions/pr-1/edit", {
      ...catalog,
      "GET /promotions/pr-1": () =>
        promotionResponse(aPromotion({ status: "DRAFT", scope: { type: "PRODUCT", targets: [{ type: "PRODUCT", id: "p-latte", excluded: false }] } })),
      "PATCH /promotions/pr-1": (body) => promotionResponse(aPromotion({ ...(body as Partial<Promotion>), status: "DRAFT", version: 3 })),
    });
    await user.click(await screen.findByRole("radio", { name: /Danh mục chọn/ }));
    await user.selectOptions(await screen.findByLabelText("Thêm danh mục"), "Trà");
    await user.click(screen.getAllByRole("button", { name: "Thêm" })[0]!);
    await user.selectOptions(screen.getByLabelText("Thêm món hoặc danh mục trừ ra"), "Matcha Latte");
    await user.click(screen.getAllByRole("button", { name: "Thêm" })[1]!);
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(api.bodyOf("PATCH /promotions/pr-1")).toMatchObject({
        scope: {
          type: "CATEGORY",
          targets: [
            { type: "CATEGORY", id: "c-tea", excluded: false },
            { type: "PRODUCT", id: "p-latte", excluded: true },
          ],
        },
      }),
    );
  });

  it("names the targets and exclusions on the detail page", async () => {
    open("/promotions/pr-1", { ...catalog, "GET /promotions/pr-1": () => promotionResponse(byProduct) });
    const rules = await screen.findByRole("region", { name: "Quy tắc" });
    await waitFor(() => expect(rules).toHaveTextContent("Áp choDanh mục: Trà (gồm danh mục con) · trừ Thạch trà"));
    expect(rules).toHaveTextContent("Thời gian đặt đơn");
    expect(rules).toHaveTextContent(/Giảm 5\.000\s₫ mỗi phần/);
  });
});

describe("Promotion detail and lifecycle (D3o screen 62)", () => {
  it("shows the rules and the usage", async () => {
    open("/promotions/pr-1", {
      "GET /promotions/pr-1": () =>
        promotionResponse(
          aPromotion({
            usage: { usedCount: 128, lockedByUsage: true },
            eligibility: { branchIds: ["b-q3"], weekdays: [1, 2, 3, 4, 5], timeWindows: [], minEligibleSubtotal: 50000, firstOrderOnly: true },
          }),
        ),
    });
    const rules = await screen.findByRole("region", { name: "Quy tắc" });
    expect(rules).toHaveTextContent(/Ưu đãiGiảm 10%, tối đa 30\.000\s₫/);
    expect(rules).toHaveTextContent("15/12/2026 00:00 – 31/01/2027 23:59 · T2–T6");
    expect(rules).toHaveTextContent(/Đơn đầu tiên của khách, từ 50\.000\s₫, Quận 3 · Võ Văn Tần/);
    expect(rules).toHaveTextContent("Chỉ với nhóm Giảm theo món");
    expect(screen.getByRole("region", { name: "Lượt dùng" })).toHaveTextContent("128 / 1.000");
    // ACTIVE: paused first, then edited (API 11 §1).
    expect(screen.queryByRole("link", { name: "Sửa" })).not.toBeInTheDocument();
  });

  it("schedules a DRAFT with If-Match", async () => {
    const { api, user } = open("/promotions/pr-1", {
      "GET /promotions/pr-1": () => promotionResponse(aPromotion({ status: "DRAFT" })),
      "POST /promotions/pr-1/schedule": () => promotionResponse(aPromotion({ status: "SCHEDULED", version: 3 })),
    });
    await user.click(await screen.findByRole("button", { name: "Lên lịch chạy" }));
    expect(await screen.findByText("Đã lên lịch. Khuyến mãi tự chạy khi tới giờ bắt đầu.")).toBeInTheDocument();
    expect(screen.getByText("Đã lên lịch", { selector: "span" })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === "POST /promotions/pr-1/schedule")?.headers.get("If-Match")).toBe('"v2"');
    expect(screen.getByRole("link", { name: "Sửa" })).toHaveAttribute("href", "/promotions/pr-1/edit");
  });

  it("pauses after a confirmation, then resumes", async () => {
    const { user } = open("/promotions/pr-1", {
      "GET /promotions/pr-1": () => promotionResponse(aPromotion()),
      "POST /promotions/pr-1/pause": () => promotionResponse(aPromotion({ status: "PAUSED", version: 3 })),
      "POST /promotions/pr-1/resume": () => promotionResponse(aPromotion({ status: "ACTIVE", version: 4 })),
    });
    await user.click(await screen.findByRole("button", { name: "Tạm dừng…" }));
    const dialog = await screen.findByRole("dialog", { name: "Tạm dừng “Giảm 10% đơn đầu”?" });
    await user.click(within(dialog).getByRole("button", { name: "Tạm dừng" }));
    expect(await screen.findByText("Đã tạm dừng. Giỏ hàng mới không còn được giảm.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Chạy tiếp" }));
    expect(await screen.findByText("Khuyến mãi chạy lại.")).toBeInTheDocument();
  });

  it("reloads the state when it moved elsewhere (`409 PROMOTION_INVALID_TRANSITION`)", async () => {
    let stored = aPromotion();
    const { user } = open("/promotions/pr-1", {
      "GET /promotions/pr-1": () => promotionResponse(stored),
      "POST /promotions/pr-1/archive": () => problem(409, "PROMOTION_INVALID_TRANSITION"),
    });
    await user.click(await screen.findByRole("button", { name: "Lưu trữ…" }));
    stored = aPromotion({ status: "ARCHIVED", version: 7 });
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Lưu trữ" }));

    expect(await screen.findByText("Khuyến mãi vừa đổi ở nơi khác nên không lưu trữ được. Đã tải lại trạng thái mới.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Lưu trữ…" })).not.toBeInTheDocument());
  });

  it("offers no change of state to a viewer", async () => {
    open("/promotions/pr-1", { "GET /promotions/pr-1": () => promotionResponse(aPromotion({ status: "DRAFT" })) }, viewer);
    await screen.findByRole("region", { name: "Quy tắc" });
    expect(screen.queryByRole("button", { name: "Lên lịch chạy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lưu trữ…" })).not.toBeInTheDocument();
  });
});
