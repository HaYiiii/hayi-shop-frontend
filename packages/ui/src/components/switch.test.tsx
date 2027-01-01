import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Switch } from "./switch";

describe("Switch", () => {
  it("is a labelled switch that toggles", async () => {
    render(
      <>
        <label htmlFor="s">Khuyến mãi</label>
        <Switch id="s" />
      </>,
    );
    const sw = screen.getByRole("switch", { name: "Khuyến mãi" });
    expect(sw).not.toBeChecked();
    await userEvent.click(sw);
    expect(sw).toBeChecked();
  });

  it("a locked one stays on", async () => {
    render(<Switch aria-label="Đơn đang đặt" checked disabled readOnly />);
    const sw = screen.getByRole("switch", { name: "Đơn đang đặt" });
    await userEvent.click(sw);
    expect(sw).toBeChecked();
    expect(sw).toBeDisabled();
  });
});
