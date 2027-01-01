import type { BackofficeComponents } from "@hayi/api-client";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";

type Expense = BackofficeComponents["schemas"]["Expense"];

const bookkeeper: Me = { ...owner, storePermissions: [...owner.storePermissions, "EXPENSE_VIEW", "EXPENSE_MANAGE"] };

const anExpense = (overrides: Partial<Expense> = {}): Expense => ({
  expenseId: "e-1",
  paidOn: "2026-12-30",
  category: "SUPPLIES",
  amount: 450_000,
  branchId: "b-q1",
  vendorName: "Cửa hàng bao bì A",
  note: "500 ly",
  receiptObjectId: null,
  source: "MANUAL",
  status: "ACTIVE",
  voidReason: null,
  voidedAt: null,
  createdAt: "2026-12-30T03:00:00Z",
  updatedAt: "2026-12-30T03:00:00Z",
  version: 3,
  ...overrides,
});

const voided = (overrides: Partial<Expense> = {}) =>
  anExpense({ status: "VOIDED", voidReason: "Nhập trùng", voidedAt: "2026-12-31T09:20:00Z", version: 4, ...overrides });

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(path: string, handlers: Parameters<typeof renderAdmin>[1] = {}, me: Me = bookkeeper) {
  let current = anExpense();
  const app = renderAdmin(
    path,
    {
      "GET /branches": () => json({ items: [aBranch()] }),
      "GET /expenses": () => json({ items: [current], page: { number: 0, size: 20, totalItems: 1, totalPages: 1 } }),
      "GET /expenses/e-1": () => json(current),
      ...handlers,
    },
    me,
  );
  return { ...app, set: (next: Expense) => (current = next) };
}

describe("Expense detail (D3n screen 55)", () => {
  it("is reached from the list and shows the entry", async () => {
    const { user, router } = open("/expenses");

    await user.click(await screen.findByRole("link", { name: /^Chi tiết khoản 450\.000/ }));

    expect(await screen.findByRole("heading", { level: 2, name: /450\.000/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/expenses/e-1");
    expect(screen.getByText("Quận 1 · Lê Lợi", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("500 ly")).toBeInTheDocument();
    expect(screen.getByText("30/12/2026")).toBeInTheDocument();
  });

  it("marks a voided entry and leaves it read-only", async () => {
    open("/expenses/e-1", { "GET /expenses/e-1": () => json(voided()) });

    expect(await screen.findByText("Đã huỷ")).toBeInTheDocument();
    expect(screen.getByText(/Lý do: “Nhập trùng”/)).toHaveTextContent("31/12/2026");
    expect(screen.queryByRole("button", { name: "Sửa" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Huỷ khoản chi" })).not.toBeInTheDocument();
  });

  it("does not offer to edit an entry created from a stock receipt, which can still be voided", async () => {
    open("/expenses/e-1", { "GET /expenses/e-1": () => json(anExpense({ source: "INVENTORY_RECEIPT" })) });

    expect(await screen.findByRole("button", { name: "Huỷ khoản chi" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sửa" })).not.toBeInTheDocument();
    expect(screen.getByText(/tạo từ phiếu nhập hàng/)).toBeInTheDocument();
  });

  it("offers no change to a view-only user", async () => {
    open("/expenses/e-1", {}, { ...owner, storePermissions: ["BRANCH_VIEW", "EXPENSE_VIEW"] });

    expect(await screen.findByRole("heading", { level: 2, name: /450\.000/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sửa|Huỷ/ })).not.toBeInTheDocument();
  });

  it("says when the entry does not exist", async () => {
    open("/expenses/e-1", { "GET /expenses/e-1": () => problem(404, "EXPENSE_NOT_FOUND") });

    expect(await screen.findByText("Không tìm thấy khoản chi này.")).toBeInTheDocument();
  });
});

describe("Edit an expense", () => {
  async function openEdit(handlers: Parameters<typeof renderAdmin>[1] = {}) {
    const app = open("/expenses/e-1", handlers);
    await app.user.click(await screen.findByRole("button", { name: "Sửa" }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa khoản chi" });
    return { ...app, form: within(dialog) };
  }

  it("sends a merge patch with If-Match and shows the new values", async () => {
    let stored = anExpense();
    const { api, form, user } = await openEdit({
      "GET /expenses/e-1": () => json(stored),
      "PATCH /expenses/e-1": () => json((stored = anExpense({ amount: 500_000, branchId: null, version: 4 }))),
    });

    expect(form.getByLabelText("Số tiền (₫)")).toHaveValue("450.000");
    expect(form.getByRole("radio", { name: "Vật dụng" })).toBeChecked();
    await user.clear(form.getByLabelText("Số tiền (₫)"));
    await user.type(form.getByLabelText("Số tiền (₫)"), "500000");
    await user.selectOptions(form.getByLabelText("Chi cho"), "Toàn quán (chi chung)");
    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await screen.findByRole("heading", { level: 2, name: /500\.000/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const call = api.calls.find((c) => c.route === "PATCH /expenses/e-1");
    expect(call?.headers.get("If-Match")).toBe('"v3"');
    expect(call?.headers.get("Content-Type")).toBe("application/merge-patch+json");
    expect(api.bodyOf("PATCH /expenses/e-1")).toEqual({
      paidOn: "2026-12-30",
      category: "SUPPLIES",
      amount: 500000,
      branchId: null,
      vendorName: "Cửa hàng bao bì A",
      note: "500 ly",
    });
  });

  it("keeps the Branch of the entry when the Branches could not be loaded", async () => {
    const { api, form, user } = await openEdit({
      "GET /branches": () => problem(500, "INTERNAL_ERROR"),
      "PATCH /expenses/e-1": () => json(anExpense({ version: 4 })),
    });

    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(api.calls.some((c) => c.route === "PATCH /expenses/e-1")).toBe(true));
    expect(api.bodyOf("PATCH /expenses/e-1")).toMatchObject({ branchId: "b-q1" });
  });

  it("tells the user to reload on a version conflict, then saves against the new version", async () => {
    let stored = anExpense();
    let conflict = true;
    const { api, form, user } = await openEdit({
      "GET /expenses/e-1": () => json(stored),
      "PATCH /expenses/e-1": () => (conflict ? problem(412, "VERSION_CONFLICT") : json(anExpense({ version: 6 }))),
    });

    stored = anExpense({ amount: 900_000, version: 5 });
    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await form.findByText("Khoản chi vừa được người khác sửa.")).toBeInTheDocument();

    await user.click(form.getByRole("button", { name: "Tải bản mới" }));
    await waitFor(() => expect(form.getByLabelText("Số tiền (₫)")).toHaveValue("900.000"));
    conflict = false;
    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const patches = api.calls.filter((c) => c.route === "PATCH /expenses/e-1");
    expect(patches.at(-1)?.headers.get("If-Match")).toBe('"v5"');
  });

  it.each([
    ["EXPENSE_VOIDED", "Khoản chi này đã bị huỷ nên không sửa được."],
    ["EXPENSE_NOT_EDITABLE", "Khoản tự tạo từ phiếu nhập không sửa được. Nhập sai thì huỷ rồi ghi khoản mới."],
  ])("explains %s and stops saving", async (code, message) => {
    const { form, user } = await openEdit({ "PATCH /expenses/e-1": () => problem(409, code) });

    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await form.findByText(message)).toBeInTheDocument();
    expect(form.queryByRole("button", { name: "Lưu thay đổi" })).not.toBeInTheDocument();
  });

  it("opens from the list too", async () => {
    const { user } = open("/expenses");

    await user.click(await screen.findByRole("button", { name: /^Sửa khoản 450\.000/ }));

    expect(await screen.findByRole("dialog", { name: "Sửa khoản chi" })).toBeInTheDocument();
  });
});

describe("Void an expense (D3n screen 54)", () => {
  async function openVoid(handlers: Parameters<typeof renderAdmin>[1] = {}) {
    const app = open("/expenses/e-1", handlers);
    await app.user.click(await screen.findByRole("button", { name: "Huỷ khoản chi" }));
    const dialog = await screen.findByRole("dialog", { name: /^Huỷ khoản chi 450\.000/ });
    return { ...app, form: within(dialog) };
  }

  it("needs a reason, then sends it with If-Match and shows the entry as voided", async () => {
    let stored = anExpense();
    const { api, form, user } = await openVoid({
      "GET /expenses/e-1": () => json(stored),
      "POST /expenses/e-1/void": () => json((stored = voided())),
    });

    await user.click(form.getByRole("button", { name: "Huỷ khoản chi" }));
    expect(form.getByText("Nhập lý do huỷ.")).toBeInTheDocument();
    expect(form.getByLabelText("Lý do huỷ (bắt buộc)")).toHaveFocus();
    expect(api.calls.some((c) => c.route === "POST /expenses/e-1/void")).toBe(false);

    await user.type(form.getByLabelText("Lý do huỷ (bắt buộc)"), "  Nhập trùng ");
    await user.click(form.getByRole("button", { name: "Huỷ khoản chi" }));

    expect(await screen.findByText(/Lý do: “Nhập trùng”/)).toBeInTheDocument();
    expect(api.bodyOf("POST /expenses/e-1/void")).toEqual({ reason: "Nhập trùng" });
    expect(api.calls.find((c) => c.route === "POST /expenses/e-1/void")?.headers.get("If-Match")).toBe('"v3"');
  });

  it("reloads after a version conflict so the amount can be checked before voiding", async () => {
    let stored = anExpense();
    const { form, user } = await openVoid({
      "GET /expenses/e-1": () => json(stored),
      "POST /expenses/e-1/void": () => {
        stored = anExpense({ amount: 900_000, version: 5 });
        return problem(412, "VERSION_CONFLICT");
      },
    });

    await user.type(form.getByLabelText("Lý do huỷ (bắt buộc)"), "Sai");
    await user.click(form.getByRole("button", { name: "Huỷ khoản chi" }));

    expect(await screen.findByText("Khoản chi vừa được sửa. Kiểm tra lại số tiền rồi huỷ.")).toBeInTheDocument();
    expect(await screen.findByRole("dialog", { name: /^Huỷ khoản chi 900\.000/ })).toBeInTheDocument();
  });

  it("says when it was already voided", async () => {
    const { form, user } = await openVoid({ "POST /expenses/e-1/void": () => problem(409, "EXPENSE_VOIDED") });

    await user.type(form.getByLabelText("Lý do huỷ (bắt buộc)"), "Sai");
    await user.click(form.getByRole("button", { name: "Huỷ khoản chi" }));

    expect(await form.findByText("Khoản chi này đã bị huỷ trước đó.")).toBeInTheDocument();
    expect(form.queryByRole("button", { name: "Huỷ khoản chi" })).not.toBeInTheDocument();
  });
});
