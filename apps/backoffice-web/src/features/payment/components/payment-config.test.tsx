import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, noContent, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { PaymentMethodConfig } from "../payment-config-form";

const PATH = "/branches/b-q1/payment-methods";
const BASE = "/branches/b-q1/payment-method-configs";

function manager(permissions: string[]): Me {
  return {
    userId: "u-m",
    email: "minh@hayi.vn",
    displayName: "Trần Minh",
    mfaEnrolled: true,
    storeRoles: [],
    storePermissions: [],
    branches: [{ branchId: "b-q1", roles: ["MANAGER"], permissions: ["BRANCH_VIEW", ...permissions] }],
  };
}

const owner = manager(["PAYMENT_VIEW", "PAYMENT_CONFIG_MANAGE"]);

/** Both methods as the server keeps them; never saved = defaults at version 0 (API 05 §3.5). */
function server() {
  const configs: Record<PaymentMethodConfig["method"], PaymentMethodConfig> = {
    PAY_AT_STORE: {
      method: "PAY_AT_STORE",
      orderType: null,
      isEnabled: true,
      prepaymentRequirement: "NOT_REQUIRED",
      deposit: null,
      dueMinutes: null,
      reviewGraceMinutes: null,
      transactionTtlMinutes: null,
      qrReceiver: null,
      version: 0,
    },
    MANUAL_QR_TRANSFER: {
      method: "MANUAL_QR_TRANSFER",
      orderType: null,
      isEnabled: false,
      prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
      deposit: null,
      dueMinutes: 15,
      reviewGraceMinutes: 60,
      transactionTtlMinutes: 30,
      qrReceiver: null,
      version: 0,
    },
  };
  function put(method: PaymentMethodConfig["method"]) {
    return (body: unknown) => {
      configs[method] = { ...configs[method], ...(body as object), method, version: configs[method].version + 1 };
      const response = json(configs[method]);
      response.headers.set("ETag", `"v${configs[method].version}"`);
      return response;
    };
  }
  return {
    configs,
    handlers: {
      "GET /branches": () => json({ items: [aBranch({})] }),
      [`GET ${BASE}`]: () => json({ items: [configs.PAY_AT_STORE, configs.MANUAL_QR_TRANSFER] }),
      [`PUT ${BASE}/PAY_AT_STORE`]: put("PAY_AT_STORE"),
      [`PUT ${BASE}/MANUAL_QR_TRANSFER`]: put("MANUAL_QR_TRANSFER"),
    } as Record<string, (body: unknown, request: Request) => Response>,
  };
}

function qrCard() {
  return within(screen.getByRole("region", { name: "Chuyển khoản QR" }));
}

async function loaded() {
  await screen.findByRole("region", { name: "Chuyển khoản QR" });
}

function ifMatchOf(api: ReturnType<typeof renderAdmin>["api"], route: string) {
  return api.calls.findLast((c) => c.route === route)?.headers.get("If-Match");
}

async function fillReceiver(user: ReturnType<typeof renderAdmin>["user"]) {
  await user.selectOptions(qrCard().getByLabelText("Ngân hàng"), "VCB");
  await user.type(qrCard().getByLabelText("Số tài khoản"), "0123456789");
  await user.type(qrCard().getByLabelText("Tên chủ tài khoản"), "cong ty hayi");
}

describe("Payment method config (D3j screen 36)", () => {
  it("shows both methods with their defaults before the first save", async () => {
    const s = server();
    renderAdmin(PATH, s.handlers, owner);

    expect(await screen.findByRole("heading", { level: 1, name: "Quận 1 · Lê Lợi" })).toBeInTheDocument();
    await loaded();
    expect(within(screen.getByRole("region", { name: "Trả tại quầy" })).getByRole("checkbox", { name: "Trả tại quầy Đang bật" })).toBeChecked();
    expect(qrCard().getByRole("checkbox", { name: "Chuyển khoản QR Đang tắt" })).not.toBeChecked();
    // The Branch's tabs (D3j screen 36) show only what this user can open.
    const tabs = within(screen.getByRole("navigation", { name: "Phần chi nhánh" }));
    expect(tabs.getAllByRole("link").map((l) => l.textContent)).toEqual(["Thanh toán"]);
    expect(tabs.getByRole("link", { name: "Thanh toán" })).toHaveAttribute("aria-current", "page");
  });

  it("shows every Branch tab to an Owner, with the Branch's status", async () => {
    const s = server();
    renderAdmin(PATH, s.handlers, {
      ...owner,
      storeRoles: ["OWNER"],
      storePermissions: ["BRANCH_VIEW", "BRANCH_MANAGE", "FULFILLMENT_CONFIG_MANAGE", "PAYMENT_VIEW", "PAYMENT_CONFIG_MANAGE"],
      branches: [],
    });

    await loaded();
    expect(screen.getByText("Đang hoạt động")).toBeInTheDocument();
    const tabs = within(screen.getByRole("navigation", { name: "Phần chi nhánh" }));
    expect(tabs.getAllByRole("link").map((l) => l.textContent)).toEqual(["Thông tin", "Giờ mở cửa", "Khung giờ nhận đơn", "Thanh toán"]);
    expect(tabs.getByRole("link", { name: "Thông tin" })).toHaveAttribute("href", "/admin/branches/b-q1");
    expect(within(screen.getByRole("navigation", { name: "Vị trí" })).getByRole("link", { name: "Chi nhánh" })).toHaveAttribute(
      "href",
      "/admin/branches",
    );
    expect(qrCard().getByRole("radio", { name: /Toàn bộ/ })).toBeChecked();
    expect(qrCard().getByLabelText("Hạn trả trước")).toHaveValue(15);
    expect(qrCard().getByLabelText("Mã QR dùng được")).toHaveValue(30);
    expect(qrCard().getByLabelText("Thời gian xem lại")).toHaveValue(60);
    // A deposit is asked only with "Đặt cọc".
    expect(qrCard().queryByLabelText("Mức cọc")).not.toBeInTheDocument();
  });

  it("turns QR on with a 50% deposit: creates the config with If-Match v0, deposit in basis points", async () => {
    const s = server();
    const { api, user } = renderAdmin(PATH, s.handlers, owner);

    await loaded();
    await user.click(qrCard().getByRole("checkbox", { name: /Chuyển khoản QR/ }));
    await user.click(qrCard().getByRole("radio", { name: /Đặt cọc/ }));
    await user.type(qrCard().getByLabelText("Mức cọc"), "50");
    await fillReceiver(user);
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu cấu hình thanh toán.");
    expect(ifMatchOf(api, `PUT ${BASE}/MANUAL_QR_TRANSFER`)).toBe('"v0"');
    expect(api.bodyOf(`PUT ${BASE}/MANUAL_QR_TRANSFER`)).toEqual({
      orderType: null,
      isEnabled: true,
      prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED",
      deposit: { type: "PERCENTAGE", value: 5000 },
      dueMinutes: 15,
      transactionTtlMinutes: 30,
      reviewGraceMinutes: 60,
      qrReceiver: { bankCode: "VCB", accountNo: "0123456789", accountName: "CONG TY HAYI" },
    });
    // Pay at store did not change, so it is not sent.
    expect(api.calls.some((c) => c.route === `PUT ${BASE}/PAY_AT_STORE`)).toBe(false);
    expect(screen.getByRole("button", { name: "Bỏ thay đổi" })).toBeDisabled();

    // The next save goes over the new version.
    await user.clear(qrCard().getByLabelText("Hạn trả trước"));
    await user.type(qrCard().getByLabelText("Hạn trả trước"), "20");
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));
    await waitFor(() => expect(ifMatchOf(api, `PUT ${BASE}/MANUAL_QR_TRANSFER`)).toBe('"v1"'));
  });

  it("saves pay at store on its own", async () => {
    const s = server();
    const { api, user } = renderAdmin(PATH, s.handlers, owner);

    await loaded();
    await user.click(screen.getByRole("checkbox", { name: /Trả tại quầy/ }));
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu cấu hình thanh toán.");
    expect(api.bodyOf(`PUT ${BASE}/PAY_AT_STORE`)).toEqual({ orderType: null, isEnabled: false, prepaymentRequirement: "NOT_REQUIRED" });
    expect(api.calls.some((c) => c.route === `PUT ${BASE}/MANUAL_QR_TRANSFER`)).toBe(false);
  });

  it("marks what to fix before sending, and focuses the first field", async () => {
    const s = server();
    const { api, user } = renderAdmin(PATH, s.handlers, owner);

    await loaded();
    await user.click(qrCard().getByRole("checkbox", { name: /Chuyển khoản QR/ }));
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Có ô chưa hợp lệ");
    expect(qrCard().getByLabelText("Số tài khoản")).toHaveAccessibleDescription("Bật chuyển khoản QR cần tài khoản nhận tiền.");
    expect(qrCard().getByLabelText("Ngân hàng")).toHaveFocus();
    expect(api.calls.some((c) => c.route.startsWith("PUT"))).toBe(false);
  });

  it("clears a field's error as soon as that field changes, and keeps the others", async () => {
    const s = server();
    const { user } = renderAdmin(PATH, s.handlers, owner);

    await loaded();
    await user.click(qrCard().getByRole("checkbox", { name: /Chuyển khoản QR/ }));
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));
    expect(qrCard().getByLabelText("Số tài khoản")).toHaveAccessibleDescription("Bật chuyển khoản QR cần tài khoản nhận tiền.");

    await user.type(qrCard().getByLabelText("Số tài khoản"), "0123");

    expect(qrCard().getByLabelText("Số tài khoản")).toHaveAccessibleDescription("Khách thấy số này trên màn QR.");
    expect(qrCard().getByLabelText("Số tài khoản")).not.toHaveAttribute("aria-invalid");
    expect(qrCard().getByLabelText("Tên chủ tài khoản")).toHaveAccessibleDescription("Nhập tên chủ tài khoản.");
    // Typing does not move the keyboard to another marked field.
    expect(qrCard().getByLabelText("Số tài khoản")).toHaveFocus();
  });

  it("shows the server's errors[] on their fields (422 PAYMENT_CONFIG_INVALID)", async () => {
    const s = server();
    const { user } = renderAdmin(
      PATH,
      {
        ...s.handlers,
        [`PUT ${BASE}/MANUAL_QR_TRANSFER`]: () =>
          Response.json(
            { status: 422, code: "PAYMENT_CONFIG_INVALID", errors: [{ field: "qrReceiver.accountNo", code: "BLANK" }] },
            { status: 422, headers: { "Content-Type": "application/problem+json" } },
          ),
      },
      owner,
    );

    await loaded();
    await user.click(qrCard().getByRole("checkbox", { name: /Chuyển khoản QR/ }));
    await fillReceiver(user);
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    await waitFor(() => expect(qrCard().getByLabelText("Số tài khoản")).toHaveAccessibleDescription("Nhập số tài khoản."));
    expect(qrCard().getByLabelText("Số tài khoản")).toHaveFocus();

    // Once the only marked field is fixed, nothing says the save failed for another reason.
    await user.type(qrCard().getByLabelText("Số tài khoản"), "9");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("on 412 keeps the edits and offers to reload", async () => {
    const s = server();
    const { user } = renderAdmin(PATH, { ...s.handlers, [`PUT ${BASE}/PAY_AT_STORE`]: () => problem(412, "VERSION_CONFLICT") }, owner);

    await loaded();
    await user.click(screen.getByRole("checkbox", { name: /Trả tại quầy/ }));
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("vừa được người khác lưu");
    expect(screen.getByRole("checkbox", { name: /Trả tại quầy/ })).not.toBeChecked();

    s.configs.PAY_AT_STORE = { ...s.configs.PAY_AT_STORE, isEnabled: false, version: 4 };
    await user.click(screen.getByRole("button", { name: "Tải lại" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: /Trả tại quầy/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Bỏ thay đổi" })).toBeDisabled();
  });

  it("says when pay at store was saved but the QR transfer was not", async () => {
    const s = server();
    const { user } = renderAdmin(PATH, { ...s.handlers, [`PUT ${BASE}/MANUAL_QR_TRANSFER`]: () => problem(409, "BRANCH_INVALID_TRANSITION") }, owner);

    await loaded();
    await user.click(screen.getByRole("checkbox", { name: /Trả tại quầy/ }));
    await user.clear(qrCard().getByLabelText("Hạn trả trước"));
    await user.type(qrCard().getByLabelText("Hạn trả trước"), "20");
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Đã lưu Trả tại quầy, nhưng Chuyển khoản QR chưa lưu. Chi nhánh đã đóng nên không sửa được cấu hình thanh toán nữa.",
    );
  });

  it("asks for step-up on save and replays it", async () => {
    const s = server();
    let steppedUp = false;
    const put = s.handlers[`PUT ${BASE}/PAY_AT_STORE`]!;
    const { api, user } = renderAdmin(
      PATH,
      {
        ...s.handlers,
        [`PUT ${BASE}/PAY_AT_STORE`]: (body, request) => (steppedUp ? put(body, request) : problem(403, "STEP_UP_REQUIRED")),
        "POST /auth/step-up": () => {
          steppedUp = true;
          return noContent();
        },
      },
      owner,
    );

    await loaded();
    await user.click(screen.getByRole("checkbox", { name: /Trả tại quầy/ }));
    await user.click(screen.getByRole("button", { name: "Lưu cấu hình" }));
    await user.type(await screen.findByLabelText("Mã từ ứng dụng xác thực"), "482913");
    await user.click(screen.getByRole("button", { name: "Xác thực và tiếp tục" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu cấu hình thanh toán.");
    expect(api.calls.filter((c) => c.route === `PUT ${BASE}/PAY_AT_STORE`)).toHaveLength(2);
  });

  it("is read-only without PAYMENT_CONFIG_MANAGE", async () => {
    const s = server();
    renderAdmin(PATH, s.handlers, manager(["PAYMENT_VIEW"]));

    await loaded();
    expect(screen.getByText(/Bạn chỉ xem được cấu hình này/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Trả tại quầy/ })).toBeDisabled();
    expect(qrCard().getByLabelText("Hạn trả trước")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Lưu cấu hình" })).not.toBeInTheDocument();
  });

  it("is not shown without PAYMENT_VIEW", async () => {
    const s = server();
    renderAdmin(PATH, s.handlers, manager([]));

    expect(await screen.findByText("Bạn không có quyền xem màn này ở phạm vi đang chọn.")).toBeInTheDocument();
  });
});
