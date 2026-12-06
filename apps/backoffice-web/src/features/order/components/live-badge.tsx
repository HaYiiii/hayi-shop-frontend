import type { StreamStatus } from "@hayi/api-client";
import { StatusBadge } from "@hayi/ui";

/** D3i "Trực tiếp": live while the stream is open; otherwise the screen reloads on a timer. */
export function LiveBadge({ status }: { status: StreamStatus }) {
  if (status === "connecting") return null;
  return status === "live" ? (
    <StatusBadge tone="info" dot role="status">
      Trực tiếp
    </StatusBadge>
  ) : (
    <StatusBadge tone="warning" dot role="status">
      Tự tải lại mỗi 20 giây
    </StatusBadge>
  );
}
