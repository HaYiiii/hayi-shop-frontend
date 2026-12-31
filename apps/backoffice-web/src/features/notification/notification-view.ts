import type { BackofficeComponents } from "@hayi/api-client";
import { branchDaysFromToday, formatBranchDayMonth, formatBranchTime } from "@hayi/domain-utils";

export type Notification = BackofficeComponents["schemas"]["Notification"];

/** When it came (D3m screens 48–49): "14:41" today, "Hôm qua · 20:12", then "30/12 · 21:00" (shop calendar). */
export function noticeTime(createdAt: string, now: Date = new Date()): string {
  const days = branchDaysFromToday(createdAt, now);
  const time = formatBranchTime(createdAt);
  if (days === 0) return time;
  if (days === -1) return `Hôm qua · ${time}`;
  return `${formatBranchDayMonth(createdAt)} · ${time}`;
}

const TYPE_LABELS: Record<string, string> = {
  PAYMENT_REVIEW_REMINDER: "Nhắc duyệt",
  SOLD_OUT_DIGEST: "Tóm tắt hết hàng",
};

/** The "Loại" column of screen 49. A type added later on the server shows as "Thông báo" until it gets a name. */
export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? "Thông báo";
}

/** The bell's badge: nothing at 0, the count up to 9, then "9+". */
export function badgeText(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? "9+" : String(count);
}

/** Only a path on this site opens: the deep link grants nothing and the page it opens checks again (§14.7). */
export function internalPath(link: string | null): string | null {
  // Browsers read `\` as `/`, so `/\evil.example` is another site: let the URL parser decide (#198 review).
  if (!link?.startsWith("/")) return null;
  const base = "https://this.site";
  const url = new URL(link, base);
  return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : null;
}
