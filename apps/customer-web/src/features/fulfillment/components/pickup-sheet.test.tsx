import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProviders } from "../../../lib/public-query";
import { signedOutAnswer } from "../../../test/customer-session";
import { PickupChip } from "./pickup-sheet";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const slots = {
  branchId: "b-q1",
  fulfillmentType: "PICKUP",
  timezone: "Asia/Ho_Chi_Minh",
  asapAvailable: false,
  days: [
    {
      date: "2026-12-01",
      isOpen: true,
      slots: [
        { slotStart: "14:00", slotEnd: "14:30", status: "CUTOFF_PASSED" },
        { slotStart: "15:00", slotEnd: "15:30", status: "AVAILABLE" },
        { slotStart: "15:30", slotEnd: "16:00", status: "FULL" },
        { slotStart: "16:00", slotEnd: "16:30", status: "NEARLY_FULL" },
      ],
    },
    { date: "2026-12-02", isOpen: false, slots: [] },
    { date: "2026-12-03", isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "AVAILABLE" }] },
  ],
};

const clearCookie = () => {
  document.cookie = "hy_pickup=; Path=/; Max-Age=0";
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
  clearCookie();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      return signedOutAnswer(url) ?? (url.pathname.endsWith("/fulfillment/slots") ? Response.json(slots) : Response.json({}, { status: 404 }));
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  refresh.mockReset();
  clearCookie();
});

const renderChip = () =>
  render(
    <ShopProviders>
      <PickupChip branchId="b-q1" branchName="Quận 1 · Lê Lợi" label="Lấy sớm nhất 15:00 hôm nay" />
    </ShopProviders>,
  );

describe("pickup time sheet (D3g screen 2c, FE #85)", () => {
  it("opens from the menu chip with the earliest slot, marks slots that cannot be picked, and saves the choice", async () => {
    const user = userEvent.setup();
    renderChip();
    await user.click(screen.getByRole("button", { name: "Lấy sớm nhất 15:00 hôm nay" }));

    const sheet = within(screen.getByRole("dialog", { name: "Giờ lấy" }));
    expect(await sheet.findByText("Chưa chọn giờ: menu đang hiện theo giờ lấy sớm nhất, 15:00 hôm nay.")).toBeInTheDocument();
    const times = within(sheet.getByRole("group", { name: "Khung giờ hôm nay" }));
    expect(times.getByRole("button", { name: "15:00" })).toHaveAttribute("aria-pressed", "true");
    expect(times.getByRole("button", { name: "14:00" })).toHaveAttribute("aria-disabled", "true");
    expect(times.getByRole("button", { name: "15:30 · đầy" })).toHaveAttribute("aria-disabled", "true");

    await user.click(times.getByRole("button", { name: "16:00 · sắp đầy" }));
    await user.click(sheet.getByRole("button", { name: "Lấy lúc 16:00 hôm nay" }));

    expect(document.cookie).toContain(`hy_pickup=${encodeURIComponent("b-q1|2026-12-01|16:00")}`);
    // The page renders again, so the menu is evaluated at that time.
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says when the Branch is closed on a day, and cannot apply until a slot of an open day is picked", async () => {
    const user = userEvent.setup();
    renderChip();
    await user.click(screen.getByRole("button", { name: "Lấy sớm nhất 15:00 hôm nay" }));
    const sheet = within(screen.getByRole("dialog", { name: "Giờ lấy" }));

    await user.click(await sheet.findByRole("button", { name: "Mai 02/12" }));
    expect(sheet.getByText("Chi nhánh nghỉ ngày này")).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "Chọn khung giờ" })).toBeDisabled();

    await user.click(sheet.getByRole("button", { name: "T5 03/12" }));
    await user.click(sheet.getByRole("button", { name: "09:00" }));
    expect(sheet.getByRole("button", { name: "Lấy lúc 09:00 · T5 03/12" })).toBeEnabled();
  });
});
