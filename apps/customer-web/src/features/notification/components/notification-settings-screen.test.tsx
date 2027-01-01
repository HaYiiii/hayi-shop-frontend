import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import type { NotificationSettings } from "../api/settings";
import { NotificationSettingsScreen } from "./notification-settings-screen";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }) }));

const settings = (overrides: Partial<NotificationSettings> = {}): NotificationSettings => ({
  locale: "vi-VN",
  quietHours: null,
  preferences: [
    { category: "ORDER_UPDATES", channel: "IN_APP", enabled: true, mandatory: true },
    { category: "PAYMENT", channel: "IN_APP", enabled: true, mandatory: true },
    { category: "DIGEST", channel: "IN_APP", enabled: true, mandatory: false },
    { category: "PROMOTION", channel: "IN_APP", enabled: true, mandatory: false },
  ],
  ...overrides,
});

const problem = (status: number, code: string) =>
  Response.json({ status, code }, { status, headers: { "Content-Type": "application/problem+json" } });

type Put = { ifMatch: string | null; body: { quietHours?: unknown; preferences: { category: string; enabled: boolean }[] } };

/** `/me/notification-settings` over fetch: each GET answers the next of `reads` (the last one repeats). */
function serve({ reads = [settings()], put, signedIn = true }: { reads?: NotificationSettings[]; put?: (body: Put["body"]) => Response; signedIn?: boolean } = {}) {
  const puts: Put[] = [];
  let version = 0;
  let gets = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const path = url.pathname.replace("/api/customer/v1", "");
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (path === "/auth/me") return Response.json(me);
      if (path === "/me/notification-settings" && input.method === "GET") {
        const read = reads[Math.min(gets, reads.length - 1)];
        version = gets++;
        return Response.json(read, { headers: { ETag: `"v${version}"` } });
      }
      if (path === "/me/notification-settings" && input.method === "PUT") {
        const body = (await input.json()) as Put["body"];
        puts.push({ ifMatch: input.headers.get("If-Match"), body });
        if (put) return put(body);
        return Response.json(settings({ quietHours: (body.quietHours as NotificationSettings["quietHours"]) ?? null }), { headers: { ETag: `"v${version + 1}"` } });
      }
      return problem(404, "NOT_FOUND");
    }),
  );
  return { puts };
}

const renderScreen = () =>
  render(
    <CustomerProviders>
      <NotificationSettingsScreen />
    </CustomerProviders>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

describe("Cài đặt thông báo (D3m screens 10d–10e, FE #175, API 15 §2)", () => {
  it("loads the categories: mandatory ones locked with their reason, security always on, promotions optional", async () => {
    serve({ reads: [settings({ preferences: settings().preferences.map((p) => (p.category === "PROMOTION" ? { ...p, enabled: false } : p)) })] });
    renderScreen();

    const order = await screen.findByRole("switch", { name: "Đơn đang đặt" });
    expect(order).toBeChecked();
    expect(order).toBeDisabled();
    expect(order).toHaveAccessibleDescription("Luôn bật: tiệm xác nhận, đơn sẵn sàng, đơn bị huỷ.");
    expect(screen.getByRole("switch", { name: "Thanh toán và hoàn tiền" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Bảo mật tài khoản" })).toBeDisabled();
    const promo = screen.getByRole("switch", { name: "Khuyến mãi và ưu đãi" });
    expect(promo).not.toBeChecked();
    expect(promo).toBeEnabled();
    expect(promo).toHaveAccessibleDescription("Tuỳ bạn. Đang tắt.");
    // Digests go to Staff: not on the Customer's screen.
    expect(screen.getAllByRole("switch")).toHaveLength(5);
    expect(screen.getByRole("switch", { name: "Bật giờ yên lặng" })).not.toBeChecked();
    expect(screen.queryByLabelText("Từ")).not.toBeInTheDocument();
  });

  it("saves promotions off and quiet hours across midnight with If-Match, and says so", async () => {
    const { puts } = serve();
    renderScreen();

    await userEvent.click(await screen.findByRole("switch", { name: "Khuyến mãi và ưu đãi" }));
    await userEvent.click(screen.getByRole("switch", { name: "Bật giờ yên lặng" }));
    expect(screen.getByLabelText("Từ")).toHaveValue("22:00");
    expect(screen.getByLabelText("Đến")).toHaveValue("07:00");
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu cài đặt thông báo");
    expect(puts).toEqual([
      {
        ifMatch: '"v0"',
        body: {
          locale: "vi-VN",
          quietHours: { start: "22:00", end: "07:00" },
          preferences: [
            { category: "ORDER_UPDATES", enabled: true, channel: "IN_APP" },
            { category: "PAYMENT", enabled: true, channel: "IN_APP" },
            { category: "PROMOTION", enabled: false, channel: "IN_APP" },
          ],
        },
      },
    ]);
  });

  it("sends the next save with the version the last one returned", async () => {
    const { puts } = serve();
    renderScreen();
    const save = await screen.findByRole("button", { name: "Lưu cài đặt" });
    await userEvent.click(save);
    await screen.findByRole("status");
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts.map((p) => p.ifMatch)).toEqual(['"v0"', '"v1"']);
  });

  it("turning quiet hours off sends none", async () => {
    const { puts } = serve({ reads: [settings({ quietHours: { start: "21:30", end: "06:00" } })] });
    renderScreen();
    expect(await screen.findByLabelText("Từ")).toHaveValue("21:30");
    await userEvent.click(screen.getByRole("switch", { name: "Bật giờ yên lặng" }));
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]?.body.quietHours).toBeNull();
  });

  it("refuses the same start and end before sending", async () => {
    const { puts } = serve({ reads: [settings({ quietHours: { start: "22:00", end: "07:00" } })] });
    renderScreen();
    const end = await screen.findByLabelText("Đến");
    await userEvent.clear(end);
    await userEvent.type(end, "22:00");
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));

    expect(end).toHaveAttribute("aria-invalid", "true");
    expect(end).toHaveFocus();
    expect(end).toHaveAccessibleDescription("Giờ bắt đầu và giờ kết thúc phải khác nhau.");
    expect(screen.getByLabelText("Từ")).toHaveAttribute("aria-invalid", "true");
    expect(puts).toHaveLength(0);
  });

  it("a change from another device (412) is not overwritten: reloading shows the newer one", async () => {
    serve({
      reads: [settings(), settings({ quietHours: { start: "23:00", end: "06:30" } })],
      put: () => problem(412, "PRECONDITION_FAILED"),
    });
    renderScreen();
    await userEvent.click(await screen.findByRole("switch", { name: "Khuyến mãi và ưu đãi" }));
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Cài đặt vừa được đổi ở thiết bị khác. Tải lại để xem bản mới nhất rồi đổi lại.");
    await userEvent.click(within(alert).getByRole("button", { name: "Tải lại cài đặt" }));

    expect(await screen.findByLabelText("Từ")).toHaveValue("23:00");
    expect(screen.getByRole("switch", { name: "Khuyến mãi và ưu đãi" })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a mandatory category refused (422) puts the settings back and says why", async () => {
    serve({ put: () => problem(422, "NOTIFICATION_PREFERENCE_MANDATORY") });
    renderScreen();
    await userEvent.click(await screen.findByRole("switch", { name: "Khuyến mãi và ưu đãi" }));
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Không tắt được loại thông báo bắt buộc. Cài đặt đã trở về như cũ.");
    await waitFor(() => expect(screen.getByRole("switch", { name: "Khuyến mãi và ưu đãi" })).toBeChecked());
  });

  it("shows the server's quiet-hours refusal at the times, by its code and field (#204 review)", async () => {
    serve({
      reads: [settings({ quietHours: { start: "22:00", end: "07:00" } })],
      put: () =>
        Response.json(
          { status: 400, code: "VALIDATION_FAILED", errors: [{ field: "quietHours", code: "START_EQUALS_END_OR_MISSING" }] },
          { status: 400, headers: { "Content-Type": "application/problem+json" } },
        ),
    });
    renderScreen();
    await userEvent.click(await screen.findByRole("button", { name: "Lưu cài đặt" }));
    await waitFor(() => expect(screen.getByLabelText("Đến")).toHaveAccessibleDescription("Giờ bắt đầu và giờ kết thúc phải khác nhau."));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("another 400 is not blamed on the quiet hours", async () => {
    serve({ reads: [settings({ quietHours: { start: "22:00", end: "07:00" } })], put: () => problem(400, "VALIDATION_FAILED") });
    renderScreen();
    await userEvent.click(await screen.findByRole("button", { name: "Lưu cài đặt" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa lưu được cài đặt.");
    expect(screen.getByLabelText("Đến")).not.toHaveAttribute("aria-invalid");
  });

  it("says so when the save fails for another reason, and keeps the changes", async () => {
    serve({ put: () => problem(503, "SERVICE_UNAVAILABLE") });
    renderScreen();
    await userEvent.click(await screen.findByRole("switch", { name: "Khuyến mãi và ưu đãi" }));
    await userEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa lưu được cài đặt.");
    expect(screen.getByRole("switch", { name: "Khuyến mãi và ưu đãi" })).not.toBeChecked();
  });

  it("sends a signed-out visitor to sign in, back here afterwards", async () => {
    serve({ signedIn: false });
    renderScreen();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?next=%2Faccount%2Fnotifications"));
  });
});
