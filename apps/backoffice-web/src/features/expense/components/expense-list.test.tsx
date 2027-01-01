import type { BackofficeComponents } from "@hayi/api-client";
import { todayInBranch } from "@hayi/domain-utils";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";

type Expense = BackofficeComponents["schemas"]["Expense"];

const bookkeeper: Me = { ...owner, storePermissions: [...owner.storePermissions, "EXPENSE_VIEW", "EXPENSE_MANAGE"] };

function anExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    expenseId: "e-1",
    paidOn: "2026-12-30",
    category: "INGREDIENT",
    amount: 1_280_000,
    branchId: "b-q1",
    vendorName: "Đại lý sữa Minh Phát",
    note: "Sữa tươi 40 hộp",
    receiptObjectId: null,
    source: "MANUAL",
    status: "ACTIVE",
    voidReason: null,
    voidedAt: null,
    createdAt: "2026-12-30T03:00:00Z",
    updatedAt: "2026-12-30T03:00:00Z",
    version: 0,
    ...overrides,
  };
}

function pageOf(items: Expense[], { number = 0, totalItems = items.length, totalPages = items.length ? 1 : 0 } = {}) {
  return json({ items, page: { number, size: 20, totalItems, totalPages } });
}

const branches = () => json({ items: [aBranch()] });

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(handlers: Parameters<typeof renderAdmin>[1] = {}, me: Me = bookkeeper, path = "/expenses") {
  const queries: URLSearchParams[] = [];
  const list = handlers["GET /expenses"] ?? (() => pageOf([anExpense()]));
  const app = renderAdmin(
    path,
    {
      "GET /branches": branches,
      ...handlers,
      "GET /expenses": (body, request) => {
        queries.push(new URL(request.url).searchParams);
        return list(body, request);
      },
    },
    me,
  );
  return { ...app, queries };
}

describe("Sổ chi list (D3n screen 51)", () => {
  it("shows each entry with server values, naming the Branch or the whole shop, and marks a voided one", async () => {
    open({
      "GET /expenses": () =>
        pageOf([
          anExpense(),
          anExpense({ expenseId: "e-2", branchId: null, category: "SUPPLIES", amount: 450_000, vendorName: null, note: null }),
          anExpense({ expenseId: "e-3", status: "VOIDED", vendorName: "Chợ Bà Chiểu", voidReason: "Nhập trùng" }),
        ]),
    });

    const table = await screen.findByRole("table", { name: "Khoản chi, mới nhất trước" });
    const [, first, second, third] = within(table).getAllByRole("row");
    expect(first).toHaveTextContent("30/12/2026");
    expect(first).toHaveTextContent("Nguyên liệu");
    expect(first).toHaveTextContent("Đại lý sữa Minh Phát");
    expect(first).toHaveTextContent("Quận 1 · Lê Lợi");
    expect(first).toHaveTextContent(/1\.280\.000\s₫/);
    expect(second).toHaveTextContent("Toàn quán");
    expect(second).toHaveTextContent("Vật dụng");
    expect(third).toHaveTextContent("Đã huỷ");
    expect(screen.getByText("1–3 trong 3 khoản")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sổ chi" })).toHaveAttribute("aria-current", "page");
  });

  it("filters through the query and the URL, going back to the first page", async () => {
    const { router, queries, user } = open(
      { "GET /expenses": () => pageOf([anExpense()], { number: 1, totalItems: 21, totalPages: 2 }) },
      bookkeeper,
      "/expenses?page=1",
    );
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Từ ngày"), { target: { value: "2026-12-01" } });
    await user.selectOptions(screen.getByLabelText("Loại"), "Vật dụng");
    await user.selectOptions(screen.getByLabelText("Chi nhánh"), "Quận 1 · Lê Lợi");
    await user.selectOptions(screen.getByLabelText("Trạng thái"), "Đã huỷ");

    await waitFor(() =>
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        from: "2026-12-01",
        category: "SUPPLIES",
        branchId: "b-q1",
        status: "VOIDED",
        page: "0",
        size: "20",
      }),
    );
    expect(router.state.location.search).toEqual({ from: "2026-12-01", category: "SUPPLIES", branchId: "b-q1", status: "VOIDED" });

    await user.click(screen.getByRole("button", { name: "Xoá bộ lọc" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("leaves a date being typed alone and filters only once the year is complete", async () => {
    const { router, user } = open();
    await screen.findByRole("table");
    const from = screen.getByLabelText("Từ ngày");

    // What a date field reports while the year is typed digit by digit.
    fireEvent.change(from, { target: { value: "0002-12-15" } });
    expect(from).toHaveValue("0002-12-15");
    expect(router.state.location.search).toEqual({});

    fireEvent.change(from, { target: { value: "2026-12-15" } });
    await waitFor(() => expect(router.state.location.search).toEqual({ from: "2026-12-15" }));
    await user.click(screen.getByRole("button", { name: "Xoá bộ lọc" }));
    await waitFor(() => expect(from).toHaveValue(""));
  });

  it("pages through the list", async () => {
    const { queries, user } = open({
      "GET /expenses": (_body, request) => {
        const number = Number(new URL(request.url).searchParams.get("page"));
        return pageOf([anExpense()], { number, totalItems: 21, totalPages: 2 });
      },
    });

    expect(await screen.findByText("1–1 trong 21 khoản")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trang trước" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Trang sau" }));

    expect(await screen.findByText("21–21 trong 21 khoản")).toBeInTheDocument();
    expect(queries.at(-1)?.get("page")).toBe("1");
    expect(screen.getByRole("button", { name: "Trang sau" })).toBeDisabled();
  });

  it("tells an empty ledger from a filter with no result", async () => {
    const { user } = open({ "GET /expenses": () => pageOf([]) });

    expect(await screen.findByText("Sổ chi còn trống")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Loại"), "Khác");
    expect(await screen.findByText("Không có khoản chi khớp bộ lọc")).toBeInTheDocument();
  });

  it("offers a retry when the list fails to load", async () => {
    let fail = true;
    const { user } = open({ "GET /expenses": () => (fail ? problem(500, "INTERNAL_ERROR") : pageOf([anExpense()])) });

    expect(await screen.findByText("Chưa tải được Sổ chi. Kiểm tra mạng rồi thử lại.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("Sổ chi states the review asked for", () => {
  it("offers to record the first entry from the empty ledger", async () => {
    const { user } = open({ "GET /expenses": () => pageOf([]) });

    const empty = (await screen.findByText("Sổ chi còn trống")).closest("[role=status]") as HTMLElement;
    await user.click(within(empty).getByRole("button", { name: "Thêm khoản chi" }));
    expect(await screen.findByRole("dialog", { name: "Thêm khoản chi" })).toBeInTheDocument();
  });

  it("names a refusal as a missing permission, not a network problem", async () => {
    open({ "GET /expenses": () => problem(403, "PERMISSION_DENIED") });

    expect(await screen.findByText("Bạn không có quyền xem Sổ chi.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thử lại" })).not.toBeInTheDocument();
  });

  it("says when the Branches could not be loaded for the form", async () => {
    const { user } = open({ "GET /branches": () => problem(500, "INTERNAL_ERROR") });

    await user.click(await screen.findByRole("button", { name: "Thêm khoản chi" }));
    expect(await screen.findByText("Chưa tải được danh sách chi nhánh, chỉ ghi được chi chung.")).toBeInTheDocument();
  });
});

describe("Sổ chi permissions (Decision BP2)", () => {
  const branchAdmin: Me = {
    ...owner,
    storeRoles: [],
    storePermissions: [],
    branches: [{ branchId: "b-q1", roles: ["ADMIN"], permissions: ["EXPENSE_VIEW", "EXPENSE_MANAGE", "STAFF_VIEW"] }],
  };

  it("hides the menu entry and guards the route for permissions held only at a Branch", async () => {
    const { queries } = open({}, branchAdmin);

    expect(await screen.findByText("Bạn không có quyền xem Sổ chi")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sổ chi" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Về trang chính" })).toHaveAttribute("href", "/");
    expect(queries).toHaveLength(0);
  });

  it("lets a view-only user read but not record", async () => {
    open({}, { ...owner, storePermissions: ["BRANCH_VIEW", "EXPENSE_VIEW"] });

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thêm khoản chi" })).not.toBeInTheDocument();
  });
});

describe("Record an expense (D3n screen 53)", () => {
  async function openForm(handlers: Parameters<typeof renderAdmin>[1] = {}) {
    const app = open(handlers);
    await app.user.click(await screen.findByRole("button", { name: "Thêm khoản chi" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm khoản chi" });
    return { ...app, form: within(dialog) };
  }

  it("records it with an Idempotency-Key and shows it in the reloaded list", async () => {
    const created = anExpense({ expenseId: "e-new", vendorName: "Cửa hàng bao bì A", category: "SUPPLIES", amount: 450_000 });
    let items = [anExpense()];
    const { api, form, user } = await openForm({
      "GET /expenses": () => pageOf(items),
      "POST /expenses": () => {
        items = [created, ...items];
        return json(created, 201);
      },
    });

    expect(form.getByLabelText("Ngày chi")).toHaveValue(todayInBranch());
    await user.type(form.getByLabelText("Số tiền (₫)"), "450.000");
    await user.click(form.getByRole("radio", { name: "Vật dụng" }));
    await user.selectOptions(form.getByLabelText("Chi cho"), "Quận 1 · Lê Lợi");
    await user.type(form.getByLabelText("Nơi mua / người nhận (tuỳ chọn)"), "  Cửa hàng bao bì A ");
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));

    expect(await screen.findByText("Cửa hàng bao bì A")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.bodyOf("POST /expenses")).toEqual({
      paidOn: todayInBranch(),
      category: "SUPPLIES",
      amount: 450000,
      branchId: "b-q1",
      vendorName: "Cửa hàng bao bì A",
      note: null,
    });
    expect(api.calls.find((c) => c.route === "POST /expenses")?.headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("stops a future date, a bad amount and a missing category before sending", async () => {
    const { api, form, user } = await openForm();

    fireEvent.change(form.getByLabelText("Ngày chi"), { target: { value: "2999-01-01" } });
    await user.type(form.getByLabelText("Số tiền (₫)"), "0");
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));

    expect(form.getByText("Ngày chi không được ở tương lai.")).toBeInTheDocument();
    expect(form.getByText("Nhập số tiền nguyên lớn hơn 0.")).toBeInTheDocument();
    expect(form.getByText("Chọn một loại chi.")).toBeInTheDocument();
    await waitFor(() => expect(form.getByLabelText("Ngày chi")).toHaveFocus());
    expect(api.calls.some((c) => c.route === "POST /expenses")).toBe(false);
  });

  it.each(["1.5", "450.00", "45,000", "1.2345"])("refuses the amount %s instead of dropping its separators", async (text) => {
    const { api, form, user } = await openForm();

    await user.type(form.getByLabelText("Số tiền (₫)"), text);
    await user.click(form.getByRole("radio", { name: "Khác" }));
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));

    expect(form.getByText("Nhập số tiền nguyên lớn hơn 0.")).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === "POST /expenses")).toBe(false);
  });

  it("shows the server's refusal of the date and the amount on their fields", async () => {
    let answer = () =>
      Response.json(
        { status: 400, code: "VALIDATION_FAILED", errors: [{ field: "paidOn", code: "MUST_NOT_BE_FUTURE", message: "x" }] },
        { status: 400, headers: { "Content-Type": "application/problem+json" } },
      );
    const { form, user } = await openForm({ "POST /expenses": () => answer() });

    await user.type(form.getByLabelText("Số tiền (₫)"), "1000");
    await user.click(form.getByRole("radio", { name: "Khác" }));
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));
    expect(await form.findByText("Ngày chi không được ở tương lai.")).toBeInTheDocument();

    answer = () => problem(422, "EXPENSE_AMOUNT_INVALID");
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));
    expect(await form.findByText("Nhập số tiền nguyên lớn hơn 0.")).toBeInTheDocument();
  });

  it("keeps the form and the Idempotency-Key when the same entry is sent again after a failure", async () => {
    const { api, form, user } = await openForm({ "POST /expenses": () => problem(500, "INTERNAL_ERROR") });

    await user.type(form.getByLabelText("Số tiền (₫)"), "1000");
    await user.click(form.getByRole("radio", { name: "Khác" }));
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));
    expect(await form.findByText(/Chưa lưu được khoản chi/)).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));
    await waitFor(() => expect(api.calls.filter((c) => c.route === "POST /expenses")).toHaveLength(2));

    const keys = api.calls.filter((c) => c.route === "POST /expenses").map((c) => c.headers.get("Idempotency-Key"));
    expect(new Set(keys).size).toBe(1);
  });
});
