"use client";

import { Button, Chip, Sheet, Skeleton, cn, focusRing } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePublicApi } from "../../../lib/public-query";
import { pickupSlotsQuery } from "../api/slots";
import { type PickupChoice, type SlotStatus, bookable, dayLabel, firstOpenSlot, pickupLabel, stillBookable } from "../pickup-choice";
import { savePickupChoice, usePickupChoice } from "../use-pickup-choice";

/** What a slot that cannot be picked says (D3g legend). */
const slotNote: Partial<Record<SlotStatus, string>> = {
  CUTOFF_PASSED: "quá giờ đặt",
  FULL: "đầy",
  CLOSED: "nghỉ",
};

interface PickupSheetProps {
  branchId: string;
  branchName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * D3g screen 2c: choose the pickup day and slot (public slots, API 02 §3). Applying saves the choice for this Branch
 * and renders the page again, so the menu and product are evaluated at that time (`at`, Decision AK2).
 */
export function PickupSheet({ branchId, branchName, open, onOpenChange }: PickupSheetProps) {
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange}>
      <Sheet.Content aria-describedby={undefined}>
        {open ? <PickupSheetBody branchId={branchId} branchName={branchName} onDone={() => onOpenChange(false)} /> : null}
      </Sheet.Content>
    </Sheet.Root>
  );
}

function PickupSheetBody({ branchId, branchName, onDone }: { branchId: string; branchName: string; onDone: () => void }) {
  const router = useRouter();
  const api = usePublicApi();
  const slots = useQuery(pickupSlotsQuery(api, branchId, 0));
  const saved = usePickupChoice(branchId);
  const earliest = slots.data ? firstOpenSlot(slots.data) : null;
  const current = saved && slots.data && stillBookable(slots.data, saved) ? saved : null;
  const [picked, setPicked] = useState<PickupChoice | null>(null);
  const [dayPicked, setDay] = useState<string | null>(null);
  const choice = picked ?? current ?? earliest;
  const days = slots.data?.days ?? [];
  const day = days.find((d) => d.date === (dayPicked ?? choice?.date)) ?? days[0];

  function apply() {
    if (!choice || choice.date !== day?.date) return;
    savePickupChoice(branchId, choice);
    onDone();
    router.refresh();
  }

  const applyLabel = choice && day && choice.date === day.date ? pickupLabel(choice).replace(/^Lấy /, "Lấy lúc ") : "Chọn khung giờ";

  return (
    <div className="grid gap-3.5">
      <header className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1">
          <Sheet.Title className="text-title">Giờ lấy</Sheet.Title>
          <p className="text-body text-ink-muted break-words">{branchName}</p>
        </div>
        <button type="button" aria-label="Đóng" onClick={onDone} className={cn("grid size-11 place-items-center rounded-full text-ink hover:bg-sunken", focusRing)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      {slots.isPending ? (
        <Skeleton className="h-40 rounded-md" />
      ) : slots.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Chưa tải được khung giờ lấy.</p>
          <Button variant="outline" density="compact" onClick={() => void slots.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : (
        <>
          {!current && earliest && !picked ? (
            <p className="rounded-md bg-cream px-3 py-2.5 text-body font-medium">
              {`Chưa chọn giờ: menu đang hiện theo giờ lấy sớm nhất, ${earliest.slotStart} ${dayLabel(earliest.date).toLowerCase()}.`}
            </p>
          ) : null}
          <div role="group" aria-label="Ngày lấy" className="flex gap-2 overflow-x-auto overscroll-x-contain">
            {days.map((d) => (
              <Chip key={d.date} pressed={d.date === day?.date} className="shrink-0" onClick={() => setDay(d.date)}>
                {dayLabel(d.date)}
              </Chip>
            ))}
          </div>
          {day && day.isOpen && day.slots.length > 0 ? (
            <div className="grid gap-2.5">
              <div role="group" aria-label={`Khung giờ ${dayLabel(day.date).toLowerCase()}`} className="grid grid-cols-3 gap-2">
                {day.slots.map((s) => {
                  const note = slotNote[s.status] ?? (s.status === "NEARLY_FULL" ? "sắp đầy" : null);
                  const can = bookable(s.status);
                  return (
                    <Chip
                      key={s.slotStart}
                      pressed={choice?.date === day.date && choice.slotStart === s.slotStart}
                      unavailable={!can}
                      className="h-11 justify-center px-2 text-label whitespace-nowrap tabular-nums"
                      onClick={() => can && setPicked({ date: day.date, slotStart: s.slotStart })}
                    >
                      {note && s.status !== "CUTOFF_PASSED" ? `${s.slotStart} · ${note}` : s.slotStart}
                    </Chip>
                  );
                })}
              </div>
              <p className="flex flex-wrap gap-3 text-caption text-ink-muted">
                <span>
                  <s>14:00</s> quá giờ đặt
                </span>
                <span>“đầy”: chọn giờ khác</span>
                <span>“sắp đầy”: vẫn đặt được</span>
              </p>
            </div>
          ) : day ? (
            <div className="grid justify-items-center gap-1.5 rounded-lg border border-line p-4 text-center">
              <p className="text-body-lg font-semibold">Chi nhánh nghỉ ngày này</p>
              <p className="text-body text-ink-muted">Chọn một ngày khác để xem khung giờ.</p>
            </div>
          ) : (
            <p className="text-body text-ink-muted">Chưa có khung giờ nào nhận đơn trong những ngày tới.</p>
          )}
          {days.length > 0 ? (
            <p className="text-caption text-ink-muted">{`Đặt trước tối đa ${days.length} ngày. Giá và món hết hàng trên menu tính theo giờ bạn chọn.`}</p>
          ) : null}
        </>
      )}

      <Button block density="touch" disabled={!choice || choice.date !== day?.date} onClick={apply}>
        {applyLabel}
      </Button>
    </div>
  );
}

/** The menu header chip (D3a screen 2, D3g): the chosen pickup time, opening the sheet. */
export function PickupChip({ branchId, branchName, label }: { branchId: string; branchName: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Opens a dialog, so a plain button styled as a chip (a Chip would say "pressed"). */}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(
          "ml-auto inline-flex h-9 cursor-pointer touch-manipulation items-center rounded-pill border border-line-strong bg-paper px-3 text-label font-medium text-ink tabular-nums hover:bg-sunken",
          focusRing,
        )}
      >
        {label}
      </button>
      <PickupSheet branchId={branchId} branchName={branchName} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** "Đổi giờ lấy món" on a product outside its selling hours (D3e screen 3b): opens the same sheet. */
export function ChangePickupLink({ branchId, branchName }: { branchId: string; branchName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="link" className="justify-self-start" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Đổi giờ lấy món
      </Button>
      <PickupSheet branchId={branchId} branchName={branchName} open={open} onOpenChange={setOpen} />
    </>
  );
}
