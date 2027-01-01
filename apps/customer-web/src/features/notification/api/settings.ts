"use client";

import { ApiError, type CustomerComponents, toProblem } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import type { CustomerClient } from "../../../lib/customer-api";

type Schemas = CustomerComponents["schemas"];
export type NotificationSettings = Schemas["NotificationSettings"];
export type NotificationCategory = Schemas["NotificationCategory"];
export type QuietHours = Schemas["QuietHours"];

/** The settings and the `ETag` (`"v{n}"`, `"v0"` before the first save) that a save sends back as `If-Match`. */
export interface VersionedSettings {
  settings: NotificationSettings;
  etag: string;
}

export const settingsKey = ["me", "notification-settings"] as const;

async function versioned(
  result: Promise<{ data?: NotificationSettings; error?: unknown; response: Response }>,
): Promise<VersionedSettings> {
  const { data, error, response } = await result;
  if (!response.ok || !data) throw new ApiError(toProblem(response.status, error));
  const etag = response.headers.get("ETag");
  if (!etag) throw new Error("Notification settings without an ETag");
  return { settings: data, etag };
}

/** `GET /me/notification-settings` (API 15 §2). */
export function settingsQuery(api: CustomerClient) {
  return queryOptions({
    queryKey: settingsKey,
    queryFn: () => versioned(api.GET("/me/notification-settings")),
  });
}

export interface SettingsChange {
  /** Only the categories this screen shows; the server keeps the ones left out. */
  preferences: { category: NotificationCategory; enabled: boolean }[];
  quietHours: QuietHours | null;
}

/**
 * `PUT /me/notification-settings` at the version it was read at: a newer one answers `412`, turning a mandatory
 * category off `422 NOTIFICATION_PREFERENCE_MANDATORY`, start = end `400`.
 */
export function saveSettings(api: CustomerClient, base: VersionedSettings, change: SettingsChange) {
  return versioned(
    api.PUT("/me/notification-settings", {
      params: { header: { "If-Match": base.etag } },
      body: {
        locale: base.settings.locale,
        quietHours: change.quietHours,
        preferences: change.preferences.map((p) => ({ ...p, channel: "IN_APP" as const })),
      },
    }),
  );
}
