import { branchInstant } from "@hayi/domain-utils";
import { Button, Chip, ChipGroup, Dialog, Field, cn, focusRing } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useDeferredValue, useId, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { listingKeys, listingsQuery } from "../api/listings";
import { optionGroupsQuery } from "../api/option-groups";
import { type SoldOutActionInput, type SoldOutActionResult, applySoldOutAction, soldOutKeys } from "../api/sold-out";
import type { SoldOutRow } from "../sold-out";
import {
  type ActionTarget,
  type MarkKind,
  type ProductMatch,
  type ResultNotice,
  actionErrorText,
  dayChoices,
  extendChoices,
  extendInput,
  markInput,
  optionMatches,
  productMatches,
  reloadsAfter,
  resultNotice,
  submitLabel,
  untilFieldError,
  untilFormValues,
  untilProblem,
  untilText,
} from "../sold-out-action";

/** Runs one action; the workspace and the listings reload after it and after an error that made the row stale. */
export function useSoldOutAction(branchId: string, onDone: (notice: ResultNotice) => void) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: soldOutKeys.all(branchId) });
    void queryClient.invalidateQueries({ queryKey: listingKeys.all(branchId) });
  };
  return useMutation({
    mutationFn: ({ body }: { body: SoldOutActionInput; target: ActionTarget }) => applySoldOutAction(api, branchId, body),
    onSuccess: (result: SoldOutActionResult, { body, target }) => {
      reload();
      onDone(resultNotice(body.action, target, result, new Date()));
    },
    onError: (error) => {
      if (reloadsAfter(errorCode(error))) reload();
    },
  });
}

export const rowTarget = (row: SoldOutRow): ActionTarget => ({ target: row.target, name: row.name, short: row.short });

/** The success notice (D3l screen 46): what changed and the Products it made unsellable. */
export function ActionNotice({ notice }: { notice: ResultNotice }) {
  return (
    <div className="grid gap-2 rounded-md bg-success-soft px-4 py-3.5">
      <p className="text-body font-semibold text-success">{notice.title}</p>
      {notice.intro ? (
        <>
          <p className="text-body">{notice.intro}</p>
          <ul className="grid list-disc gap-0.5 pl-5 text-body">
            {notice.affected.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Right-hand panel on wide screens (D3l screen 45), full width below. */
const panel =
  "top-0 right-0 left-auto h-dvh w-[min(100%,420px)] translate-x-0 translate-y-0 content-start overflow-y-auto overscroll-contain rounded-none p-5";

const radio =
  "flex min-h-11 flex-wrap items-center gap-2.5 rounded-md border border-line px-3 py-1.5 text-body font-medium has-[input[type=radio]:checked]:border-matcha-700 has-[input[type=radio]:checked]:bg-matcha-50";

/** Day and time inside a choice card: smaller than a Field control, same border and focus ring. */
const inline = cn("h-9 rounded-md border border-line-strong bg-paper px-2 text-body", focusRing);

/** A choice card; `extra` controls (sizes, day and time) sit beside the label, so they do not join the radio's name. */
function Radio({ name, checked, onChange, children, extra }: { name: string; checked: boolean; onChange: () => void; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className={radio}>
      <label className="flex min-h-9 flex-1 cursor-pointer items-center gap-2.5 whitespace-nowrap">
        <input type="radio" name={name} checked={checked} onChange={onChange} className="size-4.5 accent-matcha-700" />
        {children}
      </label>
      {extra ? <span className="flex flex-wrap gap-1.5">{extra}</span> : null}
    </div>
  );
}

interface MarkSheetProps {
  branchId: string;
  /** "Đổi…" on a row: the target is fixed and the form starts from its state. */
  row?: SoldOutRow | undefined;
  now: Date;
  onDone: (notice: ResultNotice) => void;
}

type Picked =
  | { kind: "product"; product: ProductMatch; variantId: string | null }
  | { kind: "option"; optionItemId: string; name: string };

function pickedTarget(picked: Picked): ActionTarget {
  if (picked.kind === "option") return { target: { type: "OPTION_ITEM", id: picked.optionItemId }, name: picked.name, short: picked.name };
  const { product, variantId } = picked;
  const variant = product.variants.find((v) => v.variantId === variantId);
  if (!variant) return { target: { type: "PRODUCT", id: product.productId }, name: product.name, short: product.name };
  return {
    target: { type: "VARIANT", id: variant.variantId, productId: product.productId },
    name: `${product.name} · Size ${variant.name}`,
    short: `size ${variant.name}`,
  };
}

function startKind(row: SoldOutRow | undefined): MarkKind {
  if (row?.state === "PAUSED") return "PAUSE";
  if (row?.soldOutUntil) return "SOLD_OUT_UNTIL";
  return "SOLD_OUT_NOW";
}

/** D3l screen 45: Báo hết… (search) or Đổi… (one row). Render inside a controlled `<Dialog.Root>`. */
export function MarkSheet({ branchId, row, now, onDone }: MarkSheetProps) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const start = row?.soldOutUntil ? untilFormValues(row.soldOutUntil) : { day: dayChoices(now)[0]!.value, time: "" };
  const [kind, setKind] = useState<MarkKind>(startKind(row));
  const [day, setDay] = useState(start.day);
  const [time, setTime] = useState(start.time);
  const days = dayChoices(now, day);
  const [reason, setReason] = useState(row?.reason ?? "");
  const [tried, setTried] = useState(false);
  const action = useSoldOutAction(branchId, onDone);
  const kinds = useId();

  const target = row ? rowTarget(row) : picked ? pickedTarget(picked) : null;
  const code = errorCode(action.error);
  const until = time ? branchInstant(day, time) : null;
  const timeProblem = kind === "SOLD_OUT_UNTIL" ? untilFieldError(until, { tried, code, now: new Date() }) : null;

  function submit() {
    setTried(true);
    if (!target) return;
    if (kind === "SOLD_OUT_UNTIL" && (!until || untilProblem(until, new Date()))) return;
    action.mutate({ body: markInput(target, { kind, day, time, reason }), target });
  }

  return (
    <Dialog.Content className={panel} aria-describedby={undefined}>
      <Dialog.Title>{row ? `Đổi · ${row.name}` : "Báo hết"}</Dialog.Title>
      {row ? null : <TargetSearch branchId={branchId} picked={picked} onPick={setPicked} />}

      {target ? (
        <>
          {picked?.kind === "product" && picked.product.variants.length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="mb-1.5 text-label">{`Áp dụng cho ${picked.product.name}`}</legend>
              <Radio name={`${kinds}-target`} checked={picked.variantId === null} onChange={() => setPicked({ ...picked, variantId: null })}>
                Cả món
              </Radio>
              <Radio
                name={`${kinds}-target`}
                checked={picked.variantId !== null}
                onChange={() => setPicked({ ...picked, variantId: picked.product.variants[0]!.variantId })}
                extra={
                  <ChipGroup aria-label="Size">
                    {picked.product.variants.map((v) => (
                      <Chip
                        key={v.variantId}
                        className="h-8"
                        pressed={picked.variantId === v.variantId}
                        onClick={() => setPicked({ ...picked, variantId: v.variantId })}
                      >
                        {v.name}
                      </Chip>
                    ))}
                  </ChipGroup>
                }
              >
                Chỉ size
              </Radio>
            </fieldset>
          ) : null}

          <fieldset className="grid gap-2">
            <legend className="mb-1.5 text-label">Kiểu</legend>
            <Radio name={`${kinds}-kind`} checked={kind === "SOLD_OUT_NOW"} onChange={() => setKind("SOLD_OUT_NOW")}>
              Hết đến khi mở lại
            </Radio>
            <Radio
              name={`${kinds}-kind`}
              checked={kind === "SOLD_OUT_UNTIL"}
              onChange={() => setKind("SOLD_OUT_UNTIL")}
              extra={
                <>
                  <select
                    aria-label="Ngày mở lại"
                    value={day}
                    onChange={(e) => {
                      setDay(e.target.value);
                      setKind("SOLD_OUT_UNTIL");
                      action.reset();
                    }}
                    className={cn(inline, "pr-1")}
                  >
                    {days.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    aria-label="Giờ mở lại"
                    value={time}
                    aria-invalid={timeProblem ? true : undefined}
                    aria-describedby={timeProblem ? `${kinds}-until` : undefined}
                    onChange={(e) => {
                      setTime(e.target.value);
                      setKind("SOLD_OUT_UNTIL");
                      action.reset();
                    }}
                    className={cn(inline, "w-32 tabular-nums aria-invalid:border-danger")}
                  />
                </>
              }
            >
              Hết đến
            </Radio>
            {timeProblem ? (
              <p id={`${kinds}-until`} className="text-label text-danger">
                {timeProblem}
              </p>
            ) : null}
            <Radio name={`${kinds}-kind`} checked={kind === "PAUSE"} onChange={() => setKind("PAUSE")}>
              Tạm ngưng (không phải do hết)
            </Radio>
          </fieldset>

          <Field.Root>
            <Field.Label>Lý do (khách không thấy)</Field.Label>
            <Field.Input value={reason} maxLength={255} placeholder="Ví dụ: hết ly size L…" autoComplete="off" onChange={(e) => setReason(e.target.value)} />
          </Field.Root>

          <p className="text-caption text-ink-muted">
            {kind === "SOLD_OUT_UNTIL" ? `Đơn đã đặt không bị đổi. Đến giờ đã chọn, ${target.short} tự mở bán lại.` : "Đơn đã đặt không bị đổi."}
          </p>
        </>
      ) : null}

      {action.isError && code !== "SOLD_OUT_UNTIL_IN_PAST" ? <FormAlert tone="danger">{actionErrorText(code)}</FormAlert> : null}

      <Dialog.Actions className="mt-auto">
        <Dialog.Close asChild>
          <Button variant="ghost">Huỷ</Button>
        </Dialog.Close>
        {target ? (
          <Button variant={kind === "PAUSE" ? "primary" : "danger"} busy={action.isPending} onClick={submit}>
            {submitLabel(target, kind)}
          </Button>
        ) : null}
      </Dialog.Actions>
    </Dialog.Content>
  );
}

function TargetSearch({ branchId, picked, onPick }: { branchId: string; picked: Picked | null; onPick: (picked: Picked) => void }) {
  const api = useApi();
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const listbox = useId();
  const products = useQuery({ ...listingsQuery(api, branchId, { q: deferred }), enabled: deferred.length > 0 });
  const groups = useQuery(optionGroupsQuery(api));
  const productList = deferred && products.data ? productMatches(products.data.items) : [];
  const optionList = groups.data ? optionMatches(groups.data, deferred) : [];
  const none = deferred && products.data && groups.data && productList.length === 0 && optionList.length === 0;

  const result = (key: string, selected: boolean, onClick: () => void, name: string, hint: string) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className="flex min-h-11 w-full items-center gap-2.5 border-t border-line px-3 text-left text-body font-medium aria-selected:bg-matcha-50"
    >
      <span className="min-w-0 break-words">{name}</span>
      <span className="ml-auto shrink-0 text-caption text-ink-muted">{hint}</span>
    </button>
  );

  return (
    <>
      <Field.Root>
        <Field.Label>Món hoặc tuỳ chọn</Field.Label>
        <Field.Input
          type="search"
          role="combobox"
          aria-expanded={Boolean(deferred)}
          aria-controls={listbox}
          autoComplete="off"
          spellCheck={false}
          placeholder="Tìm theo tên…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </Field.Root>
      {deferred ? (
        <div id={listbox} role="listbox" aria-label="Kết quả" className={cn("rounded-md border border-line [&>:first-child]:border-t-0", none && "border-0")}>
          {productList.length > 0 ? <p className="px-3 pt-2 pb-1 text-caption font-semibold tracking-wide text-ink-muted uppercase">Món</p> : null}
          {productList.map((p) =>
            result(
              p.productId,
              picked?.kind === "product" && picked.product.productId === p.productId,
              () => onPick({ kind: "product", product: p, variantId: null }),
              p.name,
              p.hint,
            ),
          )}
          {optionList.length > 0 ? <p className="px-3 pt-2 pb-1 text-caption font-semibold tracking-wide text-ink-muted uppercase">Tuỳ chọn</p> : null}
          {optionList.map((o) =>
            result(
              o.optionItemId,
              picked?.kind === "option" && picked.optionItemId === o.optionItemId,
              () => onPick({ kind: "option", optionItemId: o.optionItemId, name: o.name }),
              o.name,
              o.hint,
            ),
          )}
          {none ? <p className="text-body text-ink-muted">{`Không tìm thấy món hay tuỳ chọn nào khớp “${deferred}”.`}</p> : null}
        </div>
      ) : null}
    </>
  );
}

interface ExtendDialogProps {
  branchId: string;
  row: SoldOutRow & { soldOutUntil: string };
  now: Date;
  onDone: (notice: ResultNotice) => void;
  /** "Đổi…": the same row in the mark sheet, for another kind. */
  onChangeKind: () => void;
}

/** D3l screen 46: a later reopen time for a stop that has one (`EXTEND`). Render inside a controlled `<Dialog.Root>`. */
export function ExtendDialog({ branchId, row, now, onDone, onChangeKind }: ExtendDialogProps) {
  const choices = extendChoices(row.soldOutUntil, now);
  const start = untilFormValues(choices[0]!.until);
  const [day, setDay] = useState(start.day);
  const [time, setTime] = useState(start.time);
  const [reason, setReason] = useState("");
  const action = useSoldOutAction(branchId, onDone);
  const code = errorCode(action.error);
  const days = dayChoices(now, day);
  const until = time ? branchInstant(day, time) : null;
  const [tried, setTried] = useState(false);
  const problem = untilFieldError(until, { tried, code, now: new Date() });
  /** A new day or time clears the server's answer about the old one. */
  const pick = (nextDay: string, nextTime: string) => {
    setDay(nextDay);
    setTime(nextTime);
    action.reset();
  };
  const target = rowTarget(row);

  function submit() {
    setTried(true);
    if (!until || untilProblem(until, new Date())) return;
    action.mutate({ body: extendInput(target, until, reason), target });
  }

  return (
    <Dialog.Content aria-describedby={undefined}>
      <Dialog.Title>{`Gia hạn · ${row.name}`}</Dialog.Title>
      <p className="text-body">
        Đang hết đến <strong className="tabular-nums">{untilText(row.soldOutUntil, now)}</strong>.
        {row.affectedProductCount !== null ? ` Ảnh hưởng ${row.affectedProductCount} món.` : null}
      </p>
      <div className="flex flex-wrap gap-3">
        <Field.Root className="min-w-36 flex-1">
          <Field.Label>Ngày mở lại</Field.Label>
          <Field.Select value={day} onChange={(e) => pick(e.target.value, time)}>
            {days.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
        <Field.Root className="w-32">
          <Field.Label>Giờ</Field.Label>
          <Field.Input type="time" className="tabular-nums" value={time} aria-invalid={problem ? true : undefined} onChange={(e) => pick(day, e.target.value)} />
          {problem ? <Field.Error>{problem}</Field.Error> : null}
        </Field.Root>
      </div>
      <ChipGroup aria-label="Chọn nhanh">
        {choices.map((c) => (
          <Chip
            key={c.label}
            className="h-8"
            pressed={until === c.until}
            onClick={() => {
              const values = untilFormValues(c.until);
              pick(values.day, values.time);
            }}
          >
            {c.label}
          </Chip>
        ))}
      </ChipGroup>
      <Field.Root>
        <Field.Label>Lý do (khách không thấy)</Field.Label>
        <Field.Input
          value={reason}
          maxLength={255}
          autoComplete="off"
          placeholder={row.reason ? `Để trống thì giữ: ${row.reason}` : "Không bắt buộc"}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field.Root>
      <p className="text-caption text-ink-muted">
        Muốn hết đến khi mở tay?{" "}
        <Button variant="link" className="text-caption" onClick={onChangeKind}>
          Đổi kiểu…
        </Button>
      </p>
      {action.isError && code !== "SOLD_OUT_UNTIL_IN_PAST" ? <FormAlert tone="danger">{actionErrorText(code)}</FormAlert> : null}
      <Dialog.Actions>
        <Dialog.Close asChild>
          <Button variant="ghost">Huỷ</Button>
        </Dialog.Close>
        <Button busy={action.isPending} onClick={submit}>
          {time ? `Gia hạn đến ${time}` : "Gia hạn"}
        </Button>
      </Dialog.Actions>
    </Dialog.Content>
  );
}
