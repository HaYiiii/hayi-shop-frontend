"use client";

import { Button, Field, cn } from "@hayi/ui";
import { type FormEvent, type ReactNode, useId, useState } from "react";

interface CouponEntryProps {
  /** Holds the typed code; rejects when the server refused it (the message comes in `error`). */
  onApply: (code: string) => Promise<unknown>;
  busy: boolean;
  /** The server's refusal, in words. */
  error: string | null;
  /** Shown next to "Áp dụng", e.g. "Huỷ" while changing a code. */
  children?: ReactNode;
}

/** "Nhập mã…" + "Áp dụng" (D3o 4c); the code is sent as typed, the server keeps it upper case. */
export function CouponEntry({ onApply, busy, error, children }: CouponEntryProps) {
  const [empty, setEmpty] = useState(false);
  const message = empty ? "Nhập mã trước khi bấm Áp dụng." : error;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("couponCode");
    const code = typeof value === "string" ? value.trim() : "";
    setEmpty(!code);
    if (!code || busy) return;
    await onApply(code).catch(() => undefined);
  }
  return (
    <form aria-label="Nhập mã giảm giá" noValidate onSubmit={(e) => void submit(e)} className="grid gap-1.5">
      <div className="flex items-start gap-2">
        <Field.Root className="min-w-0 flex-1">
          <Field.Label className="sr-only">Mã giảm giá</Field.Label>
          <Field.Input
            name="couponCode"
            placeholder="Nhập mã…"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            translate="no"
            maxLength={64}
            density="touch"
            onChange={() => empty && setEmpty(false)}
          />
          {message ? <Field.Error>{message}</Field.Error> : null}
        </Field.Root>
        <Button type="submit" variant="outline" density="touch" busy={busy}>
          {busy ? "Đang áp…" : "Áp dụng"}
        </Button>
      </div>
      {children}
    </form>
  );
}

interface CouponChipProps {
  code: string;
  /** "đã gắn vào giỏ", "đã áp", "chưa áp được". */
  state: string;
  /** The code does not apply: the chip is greyed. */
  off?: boolean;
  onRemove: () => void;
  removing: boolean;
  /** "Đổi mã" (checkout). */
  onChange?: () => void;
}

/** The held code, with "Bỏ" (D3o 4c, 5d). */
export function CouponChip({ code, state, off = false, onRemove, removing, onChange }: CouponChipProps) {
  const stateId = useId();
  return (
    <div
      className={cn(
        "flex min-h-control-touch flex-wrap items-center gap-x-2.5 rounded-md border border-dashed py-1 pr-1 pl-3",
        off ? "border-line-strong bg-sunken" : "border-houjicha-500 bg-houjicha-100",
      )}
    >
      <span translate="no" className="font-mono text-body font-semibold tracking-wide break-all">
        {code}
      </span>
      <span id={stateId} className="text-caption text-ink-muted">
        {state}
      </span>
      <span className="ml-auto flex">
        {onChange ? (
          <Button variant="ghost" density="compact" onClick={onChange}>
            Đổi mã
          </Button>
        ) : null}
        <Button variant="ghost" density="compact" busy={removing} aria-label={`Bỏ mã ${code}`} onClick={onRemove}>
          Bỏ
        </Button>
      </span>
    </div>
  );
}
