import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorCode, useApi } from "../../lib/api";
import { archiveNotification, notificationKeys, readAllNotifications, readNotification } from "./api/notifications";

export const GONE_NOTICE = "Thông báo này không còn. Danh sách đã được tải lại.";

/**
 * Read, archive and read-all for the bell's panel and the center (API 15 §1). Each reloads every notification query.
 * A notification that is gone (`404 NOTIFICATION_NOT_FOUND`) reloads the lists too; `onNotice` gets one line to say.
 */
export function useNotificationActions(onNotice: (message: string) => void) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const onError = (error: unknown) => {
    if (errorCode(error) === "NOTIFICATION_NOT_FOUND") {
      onNotice(GONE_NOTICE);
      void reload();
    } else {
      onNotice("Chưa lưu được thay đổi. Thử lại sau.");
    }
  };
  const read = useMutation({ mutationFn: (id: string) => readNotification(api, id), onSuccess: reload, onError });
  const archive = useMutation({
    mutationFn: (id: string) => archiveNotification(api, id),
    onSuccess: () => {
      onNotice("Đã lưu trữ thông báo");
      return reload();
    },
    onError,
  });
  const readAll = useMutation({ mutationFn: () => readAllNotifications(api), onSuccess: reload, onError });
  return { read, archive, readAll };
}
