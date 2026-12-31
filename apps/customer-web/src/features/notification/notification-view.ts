import type { CustomerComponents } from "@hayi/api-client";
import { branchDaysFromToday, formatBranchDayMonth, formatBranchTime } from "@hayi/domain-utils";

export type Notification = CustomerComponents["schemas"]["Notification"];

/**
 * When a notification came, as D3m screen 10b writes it: "Vừa xong", "2 phút trước" within the hour, the time later
 * the same day, "Hôm qua · 20:12", then "29/12 · 18:05". Days follow the shop's calendar (Asia/Ho_Chi_Minh).
 */
export function noticeTime(createdAt: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(createdAt)) / 60_000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const days = branchDaysFromToday(createdAt, now);
  const time = formatBranchTime(createdAt);
  if (days === 0) return time;
  if (days === -1) return `Hôm qua · ${time}`;
  return `${formatBranchDayMonth(createdAt)} · ${time}`;
}

/** The bell's badge: nothing at 0, the count up to 9, then "9+". */
export function badgeText(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? "9+" : String(count);
}
