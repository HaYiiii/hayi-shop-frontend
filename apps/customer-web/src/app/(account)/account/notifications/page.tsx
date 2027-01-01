import type { Metadata } from "next";
import { NotificationSettingsScreen } from "../../../../features/notification/components/notification-settings-screen";
import { TabBar } from "../../../../features/shell/tab-bar";

export const metadata: Metadata = { title: "Cài đặt thông báo · HaYi Shop", robots: { index: false } };

/** D3m screens 10d–10e: the signed-in Customer's notification settings (FE #175), opened from Tài khoản. */
export default function NotificationSettingsPage() {
  return (
    <>
      <NotificationSettingsScreen />
      <TabBar current="account" menuHref="/" />
    </>
  );
}
