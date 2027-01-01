"use client";

import { ApiError } from "@hayi/api-client";
import { Button, Card, Field, Skeleton, SkeletonGroup, Switch, cn, focusRing } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { meQuery } from "../../identity/api/session";
import {
  type NotificationCategory,
  type QuietHours,
  type VersionedSettings,
  saveSettings,
  settingsKey,
  settingsQuery,
} from "../api/settings";

const SIGN_IN = `/login?next=${encodeURIComponent("/account/notifications")}`;
const DEFAULT_QUIET: QuietHours = { start: "22:00", end: "07:00" };

/**
 * The categories a Customer sees, in the order of D3m screen 10d. `DIGEST` is left out: digests go to Staff (§14.10),
 * and a category left out of the save keeps its value on the server.
 */
const ROWS: { category: NotificationCategory; label: string; locked: string }[] = [
  { category: "ORDER_UPDATES", label: "Đơn đang đặt", locked: "Luôn bật: tiệm xác nhận, đơn sẵn sàng, đơn bị huỷ." },
  { category: "PAYMENT", label: "Thanh toán và hoàn tiền", locked: "Luôn bật: liên quan tới tiền của bạn, như mã QR sắp hết hạn." },
  { category: "PROMOTION", label: "Khuyến mãi và ưu đãi", locked: "Luôn bật." },
];

/** Security notices are always sent (§14.5) and have no preference in the API: screen 10d shows them locked. */
const SECURITY = { label: "Bảo mật tài khoản", locked: "Luôn bật: đăng nhập lạ, đổi mật khẩu." };

const SAME_TIME = "Giờ bắt đầu và giờ kết thúc phải khác nhau.";

type Notice = { tone: "success" | "danger" | "warning"; text: string; reload?: boolean } | null;

/**
 * D3m screens 10d–10e (FE #175, API 15 §2, Notification §14.5–14.6): the signed-in Customer's notification categories
 * (mandatory ones locked, with the reason) and quiet hours, which may cross midnight. Saved with `If-Match`: a change
 * made on another device (412) is not overwritten.
 */
export function NotificationSettingsScreen() {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const me = useQuery(meQuery(api));
  const signedOut = me.isSuccess && me.data === null && !me.isFetching;
  const settings = useQuery({ ...settingsQuery(api), enabled: Boolean(me.data) });
  // Bumped to put the form back to what the server has (after a 422, or "Tải lại cài đặt").
  const [resets, setResets] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);

  const router = useRouter();
  useEffect(() => {
    if (signedOut) router.replace(SIGN_IN);
  }, [signedOut, router]);

  const reload = async () => {
    setNotice(null);
    await queryClient.invalidateQueries({ queryKey: settingsKey });
    setResets((n) => n + 1);
  };

  return (
    <main className="mx-auto grid w-full max-w-content content-start gap-4 px-4 pt-4 pb-24">
      <div className="grid gap-1">
        <Link
          href="/account"
          className={cn("inline-flex min-h-11 items-center gap-1 justify-self-start rounded-md text-body font-medium text-matcha-700", focusRing)}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3 5 8l5 5" />
          </svg>
          Tài khoản
        </Link>
        <h1 className="font-display text-display-lg text-balance">Cài đặt thông báo</h1>
        <p className="text-body text-ink-muted">Thông báo hiện trong ứng dụng, ở tab Thông báo.</p>
      </div>

      {me.isError || settings.isError ? (
        <div role="alert" className="grid gap-3 rounded-md bg-danger-soft px-3 py-2.5 text-body text-danger">
          Chưa tải được cài đặt thông báo. Bạn thử lại sau ít phút nhé.
          <Button variant="outline" density="touch" className="justify-self-start" onClick={() => void (me.isError ? me.refetch() : settings.refetch())}>
            Thử lại
          </Button>
        </div>
      ) : settings.data ? (
        <SettingsForm
          key={`${settings.data.etag}#${resets}`}
          base={settings.data}
          onSaved={(saved) => {
            queryClient.setQueryData(settingsKey, saved);
            setNotice({ tone: "success", text: "Đã lưu cài đặt thông báo" });
          }}
          onNotice={setNotice}
          onReset={() => void reload()}
          notice={<NoticeView notice={notice} onReload={() => void reload()} />}
        />
      ) : (
        <SkeletonGroup label="Đang tải cài đặt thông báo…" className="grid gap-3">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-40 w-full" />
        </SkeletonGroup>
      )}

    </main>
  );
}

/** What the last save did, right above "Lưu cài đặt" so it is seen where the user tapped. */
function NoticeView({ notice, onReload }: { notice: Notice; onReload: () => void }) {
  return (
      <div aria-live="polite" className="grid empty:hidden">
        {notice ? (
          <div
            role={notice.tone === "success" ? "status" : "alert"}
            className={cn(
              "grid gap-2 rounded-md px-3 py-2.5 text-body",
              notice.tone === "success" && "bg-success-soft text-success",
              notice.tone === "warning" && "bg-warning-soft text-warning",
              notice.tone === "danger" && "bg-danger-soft text-danger",
            )}
          >
            {notice.text}
            {notice.reload ? (
              <Button type="button" variant="outline" density="touch" className="justify-self-start" onClick={onReload}>
                Tải lại cài đặt
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
  );
}

function SettingsForm({
  base,
  onSaved,
  onNotice,
  onReset,
  notice,
}: {
  base: VersionedSettings;
  onSaved: (saved: VersionedSettings) => void;
  onNotice: (notice: Notice) => void;
  onReset: () => void;
  notice: ReactNode;
}) {
  const api = useCustomerApi();
  const ids = useId();
  const shown = ROWS.flatMap((row) => {
    const pref = base.settings.preferences.find((p) => p.category === row.category && p.channel === "IN_APP");
    return pref ? [{ ...row, mandatory: pref.mandatory, saved: pref.enabled }] : [];
  });
  const [enabled, setEnabled] = useState<Partial<Record<NotificationCategory, boolean>>>(() =>
    Object.fromEntries(shown.map((r) => [r.category, r.mandatory || r.saved])),
  );
  const [quietOn, setQuietOn] = useState(base.settings.quietHours !== null);
  const [quiet, setQuiet] = useState<QuietHours>(base.settings.quietHours ?? DEFAULT_QUIET);
  const [timeError, setTimeError] = useState<string | null>(null);
  const endInput = useRef<HTMLInputElement>(null);

  const save = useMutation({
    mutationFn: () =>
      saveSettings(api, base, {
        preferences: shown.map((r) => ({ category: r.category, enabled: r.mandatory || Boolean(enabled[r.category]) })),
        quietHours: quietOn ? quiet : null,
      }),
    onMutate: () => onNotice(null),
    onSuccess: onSaved,
    onError: (error) => {
      const code = errorCode(error);
      if (error instanceof ApiError && error.status === 412) {
        onNotice({ tone: "warning", text: "Cài đặt vừa được đổi ở thiết bị khác. Tải lại để xem bản mới nhất rồi đổi lại.", reload: true });
      } else if (code === "NOTIFICATION_PREFERENCE_MANDATORY") {
        onReset();
        onNotice({ tone: "danger", text: "Không tắt được loại thông báo bắt buộc. Cài đặt đã trở về như cũ." });
      } else if (code === "VALIDATION_FAILED" && error instanceof ApiError && error.problem.errors?.some((e) => e.field === "quietHours")) {
        setTimeError(SAME_TIME);
      } else {
        onNotice({ tone: "danger", text: "Chưa lưu được cài đặt. Bạn kiểm tra mạng rồi thử lại nhé." });
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = !quietOn ? null : !quiet.start || !quiet.end ? "Chọn giờ bắt đầu và giờ kết thúc." : quiet.start === quiet.end ? SAME_TIME : null;
    setTimeError(problem);
    if (problem) {
      // Focus the field to fix, as a submit with an error should.
      endInput.current?.focus();
      return;
    }
    save.mutate();
  }

  const setTime = (part: keyof QuietHours, value: string) => {
    setQuiet((q) => ({ ...q, [part]: value }));
    setTimeError(null);
  };
  const errorId = `${ids}-time-error`;

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <section aria-labelledby={`${ids}-types`} className="grid gap-2">
        <h2 id={`${ids}-types`} className="text-label font-semibold text-ink-muted">
          Loại thông báo
        </h2>
        <Card className="gap-0 p-0">
          {shown.slice(0, 2).map((row) => (
            <PrefRow key={row.category} id={`${ids}-${row.category}`} row={row} checked={Boolean(enabled[row.category])} onChange={(on) => setEnabled((e) => ({ ...e, [row.category]: on }))} />
          ))}
          <PrefRow id={`${ids}-SECURITY`} row={{ ...SECURITY, mandatory: true }} checked onChange={() => {}} />
          {shown.slice(2).map((row) => (
            <PrefRow key={row.category} id={`${ids}-${row.category}`} row={row} checked={Boolean(enabled[row.category])} onChange={(on) => setEnabled((e) => ({ ...e, [row.category]: on }))} />
          ))}
        </Card>
      </section>

      <section aria-labelledby={`${ids}-quiet`} className="grid gap-2">
        <h2 id={`${ids}-quiet`} className="text-label font-semibold text-ink-muted">
          Giờ yên lặng
        </h2>
        <Card className="grid gap-3 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${ids}-quiet-on`} className="text-body-lg font-medium">
              Bật giờ yên lặng
            </label>
            <Switch id={`${ids}-quiet-on`} checked={quietOn} onChange={(e) => {
              setQuietOn(e.currentTarget.checked);
              setTimeError(null);
            }} />
          </div>
          {quietOn ? (
            <div className="grid grid-cols-2 gap-3">
              <Field.Root>
                <Field.Label>Từ</Field.Label>
                <Field.Input
                  type="time"
                  density="touch"
                  className="tabular-nums"
                  value={quiet.start}
                  onChange={(e) => setTime("start", e.currentTarget.value)}
                  aria-invalid={timeError ? true : undefined}
                  aria-describedby={timeError ? errorId : undefined}
                />
              </Field.Root>
              <Field.Root>
                <Field.Label>Đến</Field.Label>
                <Field.Input
                  type="time"
                  density="touch"
                  className="tabular-nums"
                  ref={endInput}
                  value={quiet.end}
                  onChange={(e) => setTime("end", e.currentTarget.value)}
                  aria-invalid={timeError ? true : undefined}
                  aria-describedby={timeError ? errorId : undefined}
                />
              </Field.Root>
            </div>
          ) : null}
          {timeError ? (
            <p id={errorId} className="text-caption font-medium text-danger">
              {timeError}
            </p>
          ) : null}
          <p className="text-label text-ink-muted">Trong giờ này chỉ hoãn tin khuyến mãi. Tin về đơn, thanh toán và bảo mật vẫn đến ngay.</p>
        </Card>
      </section>

      {notice}
      <Button type="submit" block density="touch" busy={save.isPending}>
        Lưu cài đặt
      </Button>
    </form>
  );
}

function PrefRow({
  id,
  row,
  checked,
  onChange,
}: {
  id: string;
  row: { label: string; locked: string; mandatory: boolean };
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const whyId = `${id}-why`;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 not-first:border-t not-first:border-line">
      <label htmlFor={id} className="text-body-lg font-medium">
        {row.label}
      </label>
      <Switch
        id={id}
        checked={row.mandatory || checked}
        disabled={row.mandatory}
        aria-describedby={whyId}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <p id={whyId} className="col-span-2 flex items-start gap-1.5 text-label text-ink-muted">
        {row.mandatory ? (
          <>
            <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 size-3.5 flex-none" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3.5" y="7" width="9" height="6.5" rx="1" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
            {row.locked}
          </>
        ) : checked ? (
          "Tuỳ bạn. Đang bật."
        ) : (
          "Tuỳ bạn. Đang tắt."
        )}
      </p>
    </div>
  );
}

/** The Tài khoản entry (screen 10e): "Cài đặt thông báo" and, once loaded, the quiet hours. */
export function NotificationSettingsLink() {
  const api = useCustomerApi();
  const settings = useQuery(settingsQuery(api));
  const quiet = settings.data?.settings.quietHours;
  return (
    <Link
      href="/account/notifications"
      className={cn("flex min-h-14 items-center gap-3 rounded-lg px-4 text-body-lg font-medium text-ink no-underline hover:bg-sunken", focusRing)}
    >
      Cài đặt thông báo
      {/* D3m screen 10e: the quiet hours sit on the right, just before the chevron. */}
      {quiet ? <span className="ml-auto text-body font-normal text-ink-muted tabular-nums">{`Yên lặng ${quiet.start}–${quiet.end}`}</span> : null}
      <svg aria-hidden="true" viewBox="0 0 16 16" className={cn("size-4 flex-none", !quiet && "ml-auto")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="m6 3.5 4.5 4.5L6 12.5" />
      </svg>
    </Link>
  );
}
