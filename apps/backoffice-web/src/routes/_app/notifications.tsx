import { createFileRoute } from "@tanstack/react-router";
import type { NotificationTab } from "../../features/notification/api/notifications";
import { NotificationsPage } from "../../features/notification/components/notifications-page";

interface NotificationsSearch {
  tab?: Exclude<NotificationTab, "unread"> | undefined;
}

const isTab = (value: unknown): value is "all" | "archived" => value === "all" || value === "archived";

/** D3m screen 49: the caller's Notification Center; `?tab=all|archived`, "Chưa đọc" by default. Needs no permission. */
export const Route = createFileRoute("/_app/notifications")({
  validateSearch: (search: Record<string, unknown>): NotificationsSearch => ({ tab: isTab(search.tab) ? search.tab : undefined }),
  component: NotificationsRoute,
});

function NotificationsRoute() {
  const { tab } = Route.useSearch();
  return <NotificationsPage tab={tab ?? "unread"} />;
}
