import { cn, focusRing } from "@hayi/ui";
import Link from "next/link";
import { NotificationsTabLink } from "../notification/components/unread-badge";

type Tab = "menu" | "orders" | "notifications" | "account";

/**
 * Bottom tab bar (D3a screen 2, D3m screen 10b): Menu, Đơn của tôi, Thông báo (with the unread badge, FE #173) and
 * Tài khoản. A Server Component with plain links; only the badge is a client island. It needs `<CustomerProviders>`
 * above it (the account pages' layout).
 */
export function TabBar({ current, menuHref }: { current: Tab; menuHref: string }) {
  const tabs: { id: Tab; label: string; href: string; icon: string }[] = [
    { id: "menu", label: "Menu", href: menuHref, icon: "M4 6h12M4 10h12M4 14h8" },
    { id: "orders", label: "Đơn của tôi", href: "/orders", icon: "M6 3.5h8l1.5 2V16a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5.5L6 3.5ZM7.5 9h5M7.5 12h5" },
    { id: "notifications", label: "Thông báo", href: "/notifications", icon: "M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 2h-13l1.5-2ZM8.5 17.5h3" },
    { id: "account", label: "Tài khoản", href: "/account", icon: "M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4.5 16.5a5.5 5.5 0 0 1 11 0" },
  ];
  return (
    <nav aria-label="Điều hướng" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-content">
        {tabs.map((tab) => {
          const className = cn(
            "relative grid min-h-14 place-items-center gap-0.5 py-1.5 text-caption font-medium text-ink-muted no-underline aria-[current=page]:text-ink",
            focusRing,
          );
          const content = (
            <>
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d={tab.icon} />
              </svg>
              {tab.label}
            </>
          );
          return (
            <li key={tab.id} className="flex-1">
              {tab.id === "notifications" ? (
                <NotificationsTabLink current={current === "notifications"} className={className}>
                  {content}
                </NotificationsTabLink>
              ) : (
                <Link href={tab.href} aria-current={tab.id === current ? "page" : undefined} className={className}>
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
