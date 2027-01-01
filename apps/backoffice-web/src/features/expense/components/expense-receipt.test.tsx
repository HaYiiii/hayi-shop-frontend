import type * as ApiClient from "@hayi/api-client";
import type { BackofficeComponents } from "@hayi/api-client";
import { fireEvent, type queries, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";

const storage = vi.hoisted(() => ({ put: vi.fn(async () => {}) }));
vi.mock("@hayi/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  putToStorage: storage.put,
}));

type Expense = BackofficeComponents["schemas"]["Expense"];

const bookkeeper: Me = { ...owner, storePermissions: [...owner.storePermissions, "EXPENSE_VIEW", "EXPENSE_MANAGE"] };

const anExpense = (overrides: Partial<Expense> = {}): Expense => ({
  expenseId: "e-1",
  paidOn: "2026-12-30",
  category: "SUPPLIES",
  amount: 450_000,
  branchId: null,
  vendorName: "Cửa hàng bao bì A",
  note: null,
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

const uploadRoutes = (id: string) => ({
  "POST /uploads": () =>
    json({ storedObjectId: id, upload: { method: "PUT", url: "https://storage.test/x", headers: {} }, expiresAt: "2099-01-01T00:00:00Z" }, 201),
  [`POST /uploads/${id}/finalize`]: () => json({ storedObjectId: id, status: "ACTIVE", sizeBytes: 3 }),
});

const photo = new File(["abc"], "hoa-don.jpg", { type: "image/jpeg" });

afterEach(() => {
  vi.unstubAllGlobals();
  storage.put.mockClear();
});

function open(path: string, handlers: Parameters<typeof renderAdmin>[1] = {}, stored = anExpense()) {
  return renderAdmin(
    path,
    {
      "GET /branches": () => json({ items: [aBranch()] }),
      "GET /expenses": () => json({ items: [stored], page: { number: 0, size: 20, totalItems: 1, totalPages: 1 } }),
      "GET /expenses/e-1": () => json(stored),
      ...handlers,
    },
    bookkeeper,
  );
}

async function openCreate(handlers: Parameters<typeof renderAdmin>[1]) {
  const app = open("/expenses", handlers);
  await app.user.click(await screen.findByRole("button", { name: "Thêm khoản chi" }));
  const form = within(await screen.findByRole("dialog", { name: "Thêm khoản chi" }));
  await app.user.type(form.getByLabelText("Số tiền (₫)"), "1000");
  await app.user.click(form.getByRole("radio", { name: "Khác" }));
  return { ...app, form };
}

type Form = ReturnType<typeof within<typeof queries>>;

const fileInput = (form: Form) => form.getByLabelText("Chọn ảnh hoặc PDF");

describe("Receipt on the form (API 06 §1)", () => {
  it("uploads the file as EXPENSE_RECEIPT and saves its id with the entry", async () => {
    const { api, form, user } = await openCreate({ ...uploadRoutes("o-1"), "POST /expenses": () => json(anExpense(), 201) });

    await user.upload(fileInput(form), photo);
    expect(await form.findByText("hoa-don.jpg")).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.bodyOf("POST /uploads")).toMatchObject({ purpose: "EXPENSE_RECEIPT", contentType: "image/jpeg", sizeBytes: 3 });
    expect(api.bodyOf("POST /expenses")).toMatchObject({ receiptObjectId: "o-1" });
  });

  it("drops a removed file before saving", async () => {
    const { api, form, user } = await openCreate({ ...uploadRoutes("o-1"), "POST /expenses": () => json(anExpense(), 201) });

    await user.upload(fileInput(form), photo);
    await user.click(await form.findByRole("button", { name: "Gỡ ảnh" }));
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));

    await waitFor(() => expect(api.calls.some((c) => c.route === "POST /expenses")).toBe(true));
    expect(api.bodyOf("POST /expenses")).not.toHaveProperty("receiptObjectId");
  });

  it.each([
    ["a HEIC photo", new File(["abc"], "bill.heic", { type: "image/heic" })],
    ["a file over 5 MB", new File([new Uint8Array(5 * 1024 * 1024 + 1)], "to.pdf", { type: "application/pdf" })],
  ])("refuses %s in Vietnamese without uploading", async (_name, file) => {
    const { api, form } = await openCreate({});

    fireEvent.change(fileInput(form), { target: { files: [file] } });

    expect(await form.findByText(`“${file.name}”: chỉ nhận JPEG, PNG, WebP, PDF, tối đa 5 MB.`)).toBeInTheDocument();
    expect(api.calls.some((c) => c.route === "POST /uploads")).toBe(false);
  });

  it("says when the server refuses the stored file", async () => {
    const { form, user } = await openCreate({
      ...uploadRoutes("o-1"),
      "POST /uploads/o-1/finalize": () => problem(422, "UPLOAD_MIME_MISMATCH"),
    });

    await user.upload(fileInput(form), photo);

    expect(await form.findByText("Tệp “hoa-don.jpg” không đúng định dạng đã chọn. Chọn tệp khác.")).toBeInTheDocument();
  });

  it("sends receiptObjectId on edit only when the file changed, and null when removed", async () => {
    const stored = anExpense({ receiptObjectId: "o-old" });
    const { api, user } = open("/expenses/e-1", { "PATCH /expenses/e-1": () => json(stored), "GET /expenses/e-1/receipt": () => json({ url: "https://storage.test/r", expiresAt: "2099-01-01T00:00:00Z" }) }, stored);
    const patch = async (act: (form: Form) => Promise<unknown>) => {
      await user.click(await screen.findByRole("button", { name: "Sửa" }));
      const form = within(await screen.findByRole("dialog", { name: "Sửa khoản chi" }));
      await act(form);
      await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      return api.bodyOf("PATCH /expenses/e-1");
    };

    expect(await patch(async () => {})).not.toHaveProperty("receiptObjectId");
    api.calls.length = 0;
    expect(await patch((form) => user.click(form.getByRole("button", { name: "Gỡ ảnh" })))).toMatchObject({ receiptObjectId: null });
  });
});

describe("Receipt on the detail (D3n screen 55)", () => {
  const withReceipt = anExpense({ receiptObjectId: "o-1" });

  it("shows it through the signed link, and offers to open the file", async () => {
    open("/expenses/e-1", { "GET /expenses/e-1/receipt": () => json({ url: "https://storage.test/signed", expiresAt: "2099-01-01T00:00:00Z" }) }, withReceipt);

    const image = await screen.findByRole("img", { name: "Ảnh hoá đơn của Cửa hàng bao bì A" });
    expect(image).toHaveAttribute("src", "https://storage.test/signed");
    expect(screen.getByRole("link", { name: "Mở tệp" })).toHaveAttribute("href", "https://storage.test/signed");

    fireEvent.error(image);
    expect(screen.getByText(/Không xem trước được/)).toBeInTheDocument();
  });

  it("offers to reload a link that cannot be fetched", async () => {
    let fail = true;
    const { user } = open(
      "/expenses/e-1",
      { "GET /expenses/e-1/receipt": () => (fail ? problem(404, "EXPENSE_RECEIPT_NOT_FOUND") : json({ url: "https://storage.test/s", expiresAt: "2099-01-01T00:00:00Z" })) },
      withReceipt,
    );

    expect(await screen.findByText("Không mở được ảnh hoá đơn.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Tải lại ảnh" }));
    expect(await screen.findByRole("img", { name: /Ảnh hoá đơn/ })).toBeInTheDocument();
  });

  it("is marked in the list", async () => {
    open("/expenses", {}, withReceipt);

    expect(await screen.findByRole("link", { name: /^Xem hoá đơn khoản/ })).toHaveAttribute("href", "/expenses/e-1");
  });
});

describe("After the entry was voided elsewhere, and focus (#202 review)", () => {
  it("stops the void dialog once the reloaded entry is voided", async () => {
    let stored = anExpense();
    const { user } = open("/expenses/e-1", {
      "GET /expenses/e-1": () => json(stored),
      "POST /expenses/e-1/void": () => {
        stored = anExpense({ status: "VOIDED", voidReason: "x", voidedAt: "2026-12-31T00:00:00Z", version: 4 });
        return problem(412, "VERSION_CONFLICT");
      },
    });

    await user.click(await screen.findByRole("button", { name: "Huỷ khoản chi" }));
    const form = within(await screen.findByRole("dialog"));
    await user.type(form.getByLabelText("Lý do huỷ (bắt buộc)"), "Sai");
    await user.click(form.getByRole("button", { name: "Huỷ khoản chi" }));

    expect(await form.findByText("Khoản chi này đã bị huỷ trước đó.")).toBeInTheDocument();
    expect(form.queryByRole("button", { name: "Huỷ khoản chi" })).not.toBeInTheDocument();
  });

  it("stops the edit dialog once the reloaded entry is voided", async () => {
    let stored = anExpense();
    const { user } = open("/expenses/e-1", {
      "GET /expenses/e-1": () => json(stored),
      "PATCH /expenses/e-1": () => {
        stored = anExpense({ status: "VOIDED", voidReason: "x", voidedAt: "2026-12-31T00:00:00Z", version: 4 });
        return problem(412, "VERSION_CONFLICT");
      },
    });

    await user.click(await screen.findByRole("button", { name: "Sửa" }));
    const form = within(await screen.findByRole("dialog"));
    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));
    await user.click(await form.findByRole("button", { name: "Tải bản mới" }));

    expect(await form.findByText("Khoản chi này đã bị huỷ nên không sửa được.")).toBeInTheDocument();
    expect(form.queryByRole("button", { name: "Lưu thay đổi" })).not.toBeInTheDocument();
  });

  it("returns focus to the button that opened the dialog", async () => {
    const { user } = open("/expenses/e-1");

    const edit = await screen.findByRole("button", { name: "Sửa" });
    await user.click(edit);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Đóng" }));

    await waitFor(() => expect(edit).toHaveFocus());
  });
});

describe("Receipt fixes (FE #213)", () => {
  const link = (url: string) => json({ url, expiresAt: "2099-01-01T00:00:00Z" });

  it("asks for a new signed link before the 5 minutes are over", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let n = 0;
      open("/expenses/e-1", { "GET /expenses/e-1/receipt": () => link(`https://storage.test/${++n}`) }, anExpense({ receiptObjectId: "o-1" }));
      expect(await screen.findByRole("img", { name: /Ảnh hoá đơn/ })).toHaveAttribute("src", "https://storage.test/1");

      await vi.advanceTimersByTimeAsync(4 * 60_000 + 1000);

      await waitFor(() => expect(screen.getByRole("img", { name: /Ảnh hoá đơn/ })).toHaveAttribute("src", "https://storage.test/2"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("forgets that the server refused the receipt once it is removed", async () => {
    const { form, user } = await openCreate({ ...uploadRoutes("o-1"), "POST /expenses": () => problem(404, "EXPENSE_RECEIPT_NOT_FOUND") });
    await user.upload(fileInput(form), photo);
    await user.click(form.getByRole("button", { name: "Lưu khoản chi" }));
    expect(await form.findByText("Ảnh hoá đơn không còn dùng được. Gỡ rồi chọn lại.")).toBeInTheDocument();

    await user.click(form.getByRole("button", { name: "Gỡ ảnh" }));

    expect(form.queryByText(/không còn dùng được/)).not.toBeInTheDocument();
  });

  it("removing a replacement goes back to the saved image", async () => {
    const stored = anExpense({ receiptObjectId: "o-old" });
    const { api, user } = open(
      "/expenses/e-1",
      { ...uploadRoutes("o-new"), "PATCH /expenses/e-1": () => json(stored), "GET /expenses/e-1/receipt": () => link("https://storage.test/r") },
      stored,
    );
    await user.click(await screen.findByRole("button", { name: "Sửa" }));
    const form = within(await screen.findByRole("dialog", { name: "Sửa khoản chi" }));

    await user.upload(form.getByLabelText("Đổi ảnh hoặc PDF"), photo);
    await form.findByText("hoa-don.jpg");
    await user.click(form.getByRole("button", { name: "Gỡ ảnh" }));

    expect(form.getByText("Ảnh hoá đơn đang lưu")).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.bodyOf("PATCH /expenses/e-1")).not.toHaveProperty("receiptObjectId");
  });
});
