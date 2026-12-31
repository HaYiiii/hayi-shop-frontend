import type { Metadata } from "next";
import { NotificationsScreen } from "../../../features/notification/components/notifications-screen";
import { TabBar } from "../../../features/shell/tab-bar";

export const metadata: Metadata = { title: "Thông báo · HaYi Shop" };

/** D3m screens 10b–10c: the signed-in Customer's Notification Center; `?tab=all` for read ones too (FE #173). */
export default async function NotificationsPage({ searchParams }: { searchParams?: Promise<{ tab?: string | string[] }> }) {
  const query = await searchParams;
  return (
    <>
      <NotificationsScreen tab={query?.tab === "all" ? "all" : "unread"} />
      <TabBar current="notifications" menuHref="/" />
    </>
  );
}
