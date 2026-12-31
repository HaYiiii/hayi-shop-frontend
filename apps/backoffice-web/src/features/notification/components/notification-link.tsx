import { useNavigate } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";
import { type Notification, internalPath } from "../notification-view";

/**
 * Opens a notification's page (payment detail, sold-out workspace …): a real link, so a new tab works too. Opening
 * it marks it read first; in this tab the router takes over. The page checks access itself (§14.7). Without a usable
 * deep link it is plain text.
 */
export function NotificationLink({
  notification,
  onOpen,
  className,
  children,
}: {
  notification: Notification;
  /** Marks it read (when UNREAD) and closes a panel. */
  onOpen: () => void;
  className?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const href = internalPath(notification.deepLink);
  if (!href) return <span className={className}>{children}</span>;
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onOpen();
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void navigate({ href });
  };
  return (
    <a href={href} onClick={click} className={className}>
      {children}
    </a>
  );
}
