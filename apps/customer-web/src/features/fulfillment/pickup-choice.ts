import type { PublicComponents } from "@hayi/api-client";
import { todayInBranch } from "@hayi/domain-utils";

export type PickupSlots = PublicComponents["schemas"]["PickupSlots"];
export type SlotStatus = PublicComponents["schemas"]["SlotStatus"];

/** A pickup time: a slot start on a date, both in Branch time (API 02 §3). */
export interface PickupChoice {
  date: string;
  slotStart: string;
}

/**
 * The pickup time the customer chose, shared by the menu, the product page and checkout (FE #85). A cookie so the
 * Server Components can price and mark the menu at that time; a UI preference, never anything secret. One value for
 * the Branch it was chosen at: another Branch reads nothing (the choice is reset).
 */
export const PICKUP_COOKIE = "hy_pickup";

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const serializePickup = (branchId: string, choice: PickupChoice) => `${branchId}|${choice.date}|${choice.slotStart}`;

export function parsePickupCookie(raw: string | undefined, branchId: string): PickupChoice | null {
  const [branch, date, slotStart, ...rest] = (raw ?? "").split("|");
  if (rest.length > 0 || branch !== branchId || !date || !slotStart || !DATE.test(date) || !TIME.test(slotStart)) return null;
  return { date, slotStart };
}

/** Branch time is Asia/Ho_Chi_Minh, UTC+7 all year (no daylight saving). */
const BRANCH_OFFSET = "+07:00";

/** The slot start as an instant (ISO, UTC): what `at` takes (API 02 §2.4, Decision AK2). */
export const pickupInstant = (choice: PickupChoice) => new Date(`${choice.date}T${choice.slotStart}:00${BRANCH_OFFSET}`).toISOString();

/** The choice while its time is still ahead; a past one (the cookie lives a day) counts as no choice. */
export function currentChoice(choice: PickupChoice | null, now: Date = new Date()): PickupChoice | null {
  return choice && Date.parse(pickupInstant(choice)) >= now.getTime() ? choice : null;
}

/** `at` for the menu: the chosen slot, else the Branch's earliest pickup, else none (the server uses now). */
export function pickupAt(choice: PickupChoice | null, earliestPickupAt: string | null): string | undefined {
  if (choice) return pickupInstant(choice);
  return earliestPickupAt ?? undefined;
}

const weekday = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "Hôm nay", "Mai 02/12", "T7 05/12" for a calendar date (`yyyy-MM-dd`, Branch time; D3a screen 5, D3g). */
export function dayLabel(date: string, now: Date = new Date()): string {
  const day = new Date(`${date}T00:00:00Z`);
  const days = Math.round((day.getTime() - Date.parse(`${todayInBranch(now)}T00:00:00Z`)) / 86_400_000);
  const dm = `${String(day.getUTCDate()).padStart(2, "0")}/${String(day.getUTCMonth() + 1).padStart(2, "0")}`;
  if (days === 0) return "Hôm nay";
  if (days === 1) return `Mai ${dm}`;
  return `${weekday[day.getUTCDay()] ?? ""} ${dm}`;
}

/** `dayLabel` inside a sentence: "hôm nay", "mai 02/12", but "T7 05/12" keeps its capital (a weekday short name). */
export function dayPhrase(date: string, now: Date = new Date()): string {
  const label = dayLabel(date, now);
  return label === "Hôm nay" || label.startsWith("Mai ") ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

/** The menu chip's words for a chosen time: "Lấy 15:00 hôm nay", "Lấy 09:30 · Mai 02/12". */
export function pickupLabel(choice: PickupChoice, now: Date = new Date()): string {
  const day = dayLabel(choice.date, now);
  return day === "Hôm nay" ? `Lấy ${choice.slotStart} hôm nay` : `Lấy ${choice.slotStart} · ${day}`;
}

/** Slots that can be picked (Decision T4): a guide only, capacity is claimed when the order is created. */
export const bookable = (status: SlotStatus) => status === "AVAILABLE" || status === "NEARLY_FULL";

/** The first slot that can still be booked, or `null` when none is open in the coming days. */
export function firstOpenSlot(slots: PickupSlots): PickupChoice | null {
  for (const day of slots.days) {
    if (!day.isOpen) continue;
    const slot = day.slots.find((s) => bookable(s.status));
    if (slot) return { date: day.date, slotStart: slot.slotStart };
  }
  return null;
}

/** Whether the choice is still a bookable slot in these slots. */
export function stillBookable(slots: PickupSlots, choice: PickupChoice): boolean {
  const day = slots.days.find((d) => d.date === choice.date);
  return Boolean(day?.isOpen && day.slots.some((s) => s.slotStart === choice.slotStart && bookable(s.status)));
}
