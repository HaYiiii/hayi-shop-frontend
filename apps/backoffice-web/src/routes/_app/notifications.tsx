import { createFileRoute } from "@tanstack/react-router";
import type { NotificationTab } from "../../features/notification/api/notifications";
import { NotificationsPage } from "../../features/notification/components/notifications-page";
import { useWorkspace } from "../../lib/workspace";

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
  const { scope } = useWorkspace();
  // The bell keeps the Branch stream open and reloads this list; store-wide there is none, so the page polls.
  return <NotificationsPage tab={tab ?? "unread"} live={scope.kind === "branch"} />;
}
