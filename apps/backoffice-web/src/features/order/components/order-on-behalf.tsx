import { formatIsoDate, formatVnd } from "@hayi/domain-utils";
import { Button, Card, Chip, ChipGroup, Field, Skeleton } from "@hayi/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import {
  type CustomerLookup,
  type OnBehalfPreviewRequest,
  type PricingResult,
  type ProductDetail,
  createOnBehalf,
  findCustomers,
  menuQuery,
  previewQuery,
  problemDetails,
  productQuery,
  slotsQuery,
} from "../api/on-behalf";
import {
  type DraftLine,
  defaultSelection,
  invalidGroups,
  issueSentence,
  lineLabel,
  menuProducts,
  pricingNotes,
  searchMenu,
  slotBlocked,
} from "../on-behalf";
import { failureReason } from "../order-board";

const PHONE = /^(?:0|\+84)\d{9}$/;
const normalizePhone = (value: string) => value.replace(/[\s.-]/g, "");

type Slot = { date: string; slotStart: string };
type Notice = { tone: "danger" | "warning"; lines: string[] };

/** D3i screen 32: a staff member places an Order for a Customer who has an account (API 04 §3.5). */
export function OrderOnBehalf({ branchId }: { branchId: string }) {
  return (
    <>
      <div className="grid gap-1">
        <Link to="/branches/$branchId/orders" params={{ branchId }} className="text-label text-ink-muted hover:underline">
          ← Bảng đơn
        </Link>
        <h1 className="font-display text-heading-lg text-balance">Tạo đơn hộ khách</h1>
      </div>
      <PermissionGuard permission="ORDER_CREATE_ON_BEHALF">
        <OnBehalfForm branchId={branchId} />
      </PermissionGuard>
    </>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setCurrent(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return current;
}

function OnBehalfForm({ branchId }: { branchId: string }) {
  const api = useApi();
  const navigate = useNavigate();
  const [customer, setCustomer] = useState<CustomerLookup | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // After 422 PRICING_ACK_REQUIRED: the new pricing, valid only for the body it was given for.
  const [ack, setAck] = useState<{ body: string; pricing: PricingResult } | null>(null);
  // One Idempotency-Key per body + fingerprint: a double click or a retry never makes a second Order.
  const keys = useRef(new Map<string, string>());
  const inFlight = useRef(false);

  const recipientOk = name.trim().length > 0 && PHONE.test(normalizePhone(phone));
  const body: OnBehalfPreviewRequest | null =
    customer && lines.length > 0 && slot && recipientOk
      ? {
          customerId: customer.customerId,
          lines: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            optionItemIds: l.optionItemIds,
            quantity: l.quantity,
            note: l.note.trim() || null,
          })),
          fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: slot.date, slotStart: slot.slotStart },
          recipient: { name: name.trim(), phone: normalizePhone(phone) },
          paymentMethod: "PAY_AT_STORE",
        }
      : null;
  const debounced = useDebounced(body, 400);
  const bodyText = debounced ? JSON.stringify(debounced) : null;
  const settled = bodyText === (body ? JSON.stringify(body) : null);

  const preview = useQuery({
    ...previewQuery(api, branchId, debounced ?? ({} as OnBehalfPreviewRequest)),
    enabled: debounced !== null,
    placeholderData: keepPreviousData,
  });
  const pricing = ack && ack.body === bodyText ? ack.pricing : debounced ? preview.data : undefined;
  const notes = pricing ? pricingNotes(pricing, lines) : { blocking: [], changes: [] };

  const acked = ack !== null && ack.body === bodyText;
  const blocked = notes.blocking.length > 0 || pricing?.pricingResult === "BLOCKED";
  // The pricing on screen belongs to the current body (not a placeholder while the preview reloads).
  const ready = settled && (acked || (!preview.isFetching && !preview.isPlaceholderData));

  const create = useMutation({
    mutationFn: ({ request, fingerprint, key }: { request: OnBehalfPreviewRequest; fingerprint: string; key: string }) =>
      createOnBehalf(api, branchId, request, fingerprint, key),
  });

  function submit() {
    if (inFlight.current || !debounced || !bodyText || !pricing || !ready || blocked) return;
    const fingerprint = pricing.fingerprint;
    const id = `${bodyText}|${fingerprint}`;
    const key = keys.current.get(id) ?? crypto.randomUUID();
    keys.current.set(id, key);
    inFlight.current = true;
    setNotice(null);
    create.mutate(
      { request: debounced, fingerprint, key },
      {
        onSuccess: (placed) =>
          void navigate({ to: "/branches/$branchId/orders/$orderId", params: { branchId, orderId: placed.orderId } }),
        onError: (e) => {
          const code = errorCode(e);
          const extra = problemDetails(e);
          if (code === "PRICING_ACK_REQUIRED" && extra.pricing) {
            setAck({ body: bodyText, pricing: extra.pricing });
            setNotice({
              tone: "warning",
              lines: ["Giá vừa thay đổi so với lần xem trước. Kiểm tra lại phần xem trước rồi bấm tạo đơn lần nữa."],
            });
          } else if (code === "CHECKOUT_BLOCKED") {
            if (extra.pricing) setAck({ body: bodyText, pricing: extra.pricing });
            const sentences = extra.issues?.map((i) => issueSentence(i, undefined, extra.pricing)) ?? [];
            setNotice({ tone: "danger", lines: ["Chưa tạo được đơn:", ...sentences] });
          } else if (code === "IDEMPOTENCY_IN_PROGRESS") {
            setNotice({ tone: "warning", lines: ["Đơn này đang được tạo. Chờ vài giây rồi bấm lại."] });
          } else {
            setNotice({ tone: "danger", lines: [`Chưa tạo được đơn: ${failureReason(code)}.`] });
          }
        },
        onSettled: () => {
          inFlight.current = false;
        },
      },
    );
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-6">
        <CustomerSection
          customer={customer}
          onSelect={(c, typed) => {
            setCustomer(c);
            setName(c?.displayName ?? "");
            setPhone(c ? (c.phone ?? typed) : "");
          }}
          name={name}
          phone={phone}
          onName={setName}
          onPhone={setPhone}
        />
        <ItemsSection
          branchId={branchId}
          lines={lines}
          onAdd={(line) => setLines((prev) => [...prev, line])}
          onRemove={(key) => setLines((prev) => prev.filter((l) => l.key !== key))}
        />
        <SlotSection branchId={branchId} slot={slot} onSlot={setSlot} />
      </div>

      <section aria-labelledby="ob-preview" className="grid gap-3 lg:sticky lg:top-4">
        <Card>
          <h2 id="ob-preview" className="text-heading-sm">
            Xem trước
          </h2>
          {!body ? (
            <p className="text-label font-normal text-ink-muted">
              Chọn khách, thêm món, chọn giờ lấy và điền người nhận để xem giá.
            </p>
          ) : !pricing ? (
            preview.isError ? (
              <FormAlert tone="danger">{`Chưa xem trước được: ${failureReason(errorCode(preview.error))}.`}</FormAlert>
            ) : (
              <Skeleton className="h-24" />
            )
          ) : (
            <PricingSummary pricing={pricing} lines={lines} />
          )}
          {notes.blocking.length > 0 ? (
            <FormAlert tone="danger">
              <ul className="grid gap-1">
                {notes.blocking.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </FormAlert>
          ) : null}
          {notes.changes.length > 0 ? (
            <FormAlert tone="warning">
              <ul className="grid gap-1">
                {notes.changes.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </FormAlert>
          ) : null}
          {notice ? (
            <FormAlert tone={notice.tone}>
              <ul className="grid gap-1">
                {notice.lines.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </FormAlert>
          ) : null}
          <Button
            type="button"
            busy={create.isPending}
            aria-disabled={!pricing || !ready || blocked || undefined}
            onClick={submit}
          >
            {create.isPending ? "Đang tạo đơn…" : acked && !blocked ? "Tạo đơn với giá mới" : "Tạo đơn"}
          </Button>
          <p className="text-caption text-ink-muted">Trả tại quầy. Bấm nhiều lần hoặc thử lại vẫn chỉ tạo một đơn.</p>
        </Card>
      </section>
    </div>
  );
}

function PricingSummary({ pricing, lines }: { pricing: PricingResult; lines: DraftLine[] }) {
  return (
    <dl className="grid gap-2 text-body">
      {pricing.lines.map((l, n) => (
        <div key={l.cartItemId} className="flex justify-between gap-3">
          <dt className="min-w-0">{lines[n] ? lineLabel(lines[n]) : `${l.quantity} món`}</dt>
          <dd className="tabular-nums">{l.netLineTotal != null ? formatVnd(l.netLineTotal) : "—"}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-line pt-2 font-semibold">
        <dt>Tổng cộng</dt>
        <dd className="tabular-nums">{formatVnd(pricing.totals.grandTotal)}</dd>
      </div>
    </dl>
  );
}

interface CustomerSectionProps {
  customer: CustomerLookup | null;
  onSelect: (customer: CustomerLookup | null, typedPhone: string) => void;
  name: string;
  phone: string;
  onName: (value: string) => void;
  onPhone: (value: string) => void;
}

function CustomerSection({ customer, onSelect, name, phone, onName, onPhone }: CustomerSectionProps) {
  const api = useApi();
  const [query, setQuery] = useState("");
  const lookup = useMutation({ mutationFn: (value: string) => findCustomers(api, value) });
  const typed = normalizePhone(query);

  return (
    <section aria-labelledby="ob-customer" className="grid gap-3">
      <h2 id="ob-customer" className="text-heading-sm">
        1 · Khách hàng
      </h2>
      {customer ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-paper p-3">
          <span className="font-medium">{customer.displayName}</span>
          <span className="text-label font-normal text-ink-muted tabular-nums">{customer.phoneMasked}</span>
          <span className="text-label text-success">Đã chọn</span>
          <Button type="button" variant="ghost" density="compact" className="ms-auto" onClick={() => onSelect(null, "")}>
            Đổi khách
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (PHONE.test(typed)) lookup.mutate(typed);
          }}
        >
          <Field.Root className="w-[220px]">
            <Field.Label>Số điện thoại khách</Field.Label>
            <Field.Input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              name="customerPhone"
              placeholder="0901234567…"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </Field.Root>
          <Button type="submit" variant="secondary" busy={lookup.isPending}>
            Tìm
          </Button>
        </form>
      )}
      {!customer && lookup.isError ? (
        <FormAlert tone="danger">{errorCode(lookup.error) === "PERMISSION_DENIED"
            ? "Bạn chưa có quyền tìm khách ở chi nhánh này. Nhờ quản lý cấp quyền xem khách hàng."
            : `Chưa tìm được khách: ${failureReason(errorCode(lookup.error))}.`}</FormAlert>
      ) : null}
      {!customer && lookup.data?.length === 0 ? (
        <p role="status" className="text-label font-normal text-ink-muted">
          Không có khách nào với số này. Khách cần có tài khoản trước khi đặt hộ.
        </p>
      ) : null}
      {!customer && lookup.data && lookup.data.length > 0 ? (
        <ul aria-label="Khách tìm được" className="grid gap-2">
          {lookup.data.map((c) => (
            <li key={c.customerId}>
              <Button type="button" variant="secondary" onClick={() => onSelect(c, lookup.variables ?? typed)}>
                {`Chọn ${c.displayName} · ${c.phoneMasked}`}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {customer ? (
        <Field.Group columns={2}>
          <Field.Root>
            <Field.Label>Tên người nhận</Field.Label>
            <Field.Input name="recipientName" autoComplete="off" value={name} onChange={(e) => onName(e.currentTarget.value)} />
          </Field.Root>
          <Field.Root>
            <Field.Label>SĐT người nhận</Field.Label>
            <Field.Input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              name="recipientPhone"
              value={phone}
              aria-invalid={phone !== "" && !PHONE.test(normalizePhone(phone))}
              onChange={(e) => onPhone(e.currentTarget.value)}
            />
            {phone !== "" && !PHONE.test(normalizePhone(phone)) ? (
              <Field.Error>Số điện thoại gồm 10 số, bắt đầu bằng 0.</Field.Error>
            ) : null}
          </Field.Root>
        </Field.Group>
      ) : null}
    </section>
  );
}

interface ItemsSectionProps {
  /** The section's heading; default "2 · Món" (the on-behalf order's second step). */
  title?: string;
  branchId: string;
  lines: DraftLine[];
  onAdd: (line: DraftLine) => void;
  onRemove: (key: string) => void;
}

/** The Branch's menu to pick items from (public menu at the Branch), as on-behalf orders and the promotion simulator use it. */
export function ItemsSection({ branchId, lines, onAdd, onRemove, title = "2 · Món" }: ItemsSectionProps) {
  const menu = useQuery(menuQuery(branchId));
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const results = menu.data ? searchMenu(menuProducts(menu.data.categories), query) : [];

  return (
    <section aria-labelledby="ob-items" className="grid gap-3">
      <h2 id="ob-items" className="text-heading-sm">
        {title}
      </h2>
      {lines.length > 0 ? (
        <ul aria-label="Món trong đơn" className="grid gap-2">
          {lines.map((l) => (
            <li key={l.key} className="flex items-start gap-3 rounded-md border border-line bg-paper p-3">
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{lineLabel(l)}</span>
                {l.note ? <span className="text-label font-normal text-ink-muted">{`Ghi chú: ${l.note}`}</span> : null}
              </div>
              <Button type="button" variant="ghost" density="compact" aria-label={`Bỏ ${l.productName}`} onClick={() => onRemove(l.key)}>
                Bỏ
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Field.Root className="max-w-[360px]">
        <Field.Label>Tìm món</Field.Label>
        <Field.Input
          type="search"
          name="menuSearch"
          autoComplete="off"
          placeholder="Tên món…"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </Field.Root>
      {menu.isError ? <FormAlert tone="danger">Chưa tải được menu. Thử lại sau ít phút.</FormAlert> : null}
      {query.trim() && menu.data && results.length === 0 ? (
        <p role="status" className="text-label font-normal text-ink-muted">
          Không có món nào khớp.
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul aria-label="Món tìm được" className="grid gap-1">
          {results.map((p) => (
            <li key={p.productId}>
              <button
                type="button"
                aria-pressed={picking === p.productId}
                aria-disabled={p.availability !== "AVAILABLE" || undefined}
                onClick={() => p.availability === "AVAILABLE" && setPicking(p.productId)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-start hover:bg-sunken aria-disabled:cursor-not-allowed aria-disabled:text-ink-subtle aria-pressed:bg-sunken"
              >
                <span>{p.name}</span>
                <span className="text-label font-normal text-ink-muted tabular-nums">
                  {p.availability === "AVAILABLE" ? `từ ${formatVnd(p.fromPrice)}` : "Hết / tạm ngưng"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {picking ? (
        <ProductPicker
          key={picking}
          branchId={branchId}
          productId={picking}
          onCancel={() => setPicking(null)}
          onAdd={(line) => {
            onAdd(line);
            setPicking(null);
            setQuery("");
          }}
        />
      ) : null}
    </section>
  );
}

interface ProductPickerProps {
  branchId: string;
  productId: string;
  onAdd: (line: DraftLine) => void;
  onCancel: () => void;
}

function ProductPicker({ branchId, productId, onAdd, onCancel }: ProductPickerProps) {
  const { data: product, isError } = useQuery(productQuery(branchId, productId));
  if (isError) return <FormAlert tone="danger">Chưa tải được món này. Thử lại sau ít phút.</FormAlert>;
  if (!product) return <Skeleton className="h-32" />;
  return <PickerForm product={product} onAdd={onAdd} onCancel={onCancel} />;
}

function PickerForm({ product, onAdd, onCancel }: { product: ProductDetail; onAdd: (line: DraftLine) => void; onCancel: () => void }) {
  const defaults = defaultSelection(product);
  const [variantId, setVariantId] = useState(defaults.variantId);
  const [options, setOptions] = useState<string[]>(defaults.optionItemIds);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const invalid = invalidGroups(product, options);

  function toggle(groupItems: string[], itemId: string, single: boolean) {
    setOptions((prev) => {
      if (single) return [...prev.filter((id) => !groupItems.includes(id)), itemId];
      return prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId];
    });
  }

  function add() {
    setTried(true);
    const variant = product.variants.find((v) => v.variantId === variantId);
    if (!variant || invalid.length > 0 || quantity < 1) return;
    const items = product.optionGroups.flatMap((g) => g.items);
    onAdd({
      key: crypto.randomUUID(),
      productId: product.productId,
      productName: product.name,
      variantId: variant.variantId,
      variantName: product.variants.length > 1 ? `Size ${variant.name}` : "",
      optionItemIds: options,
      optionNames: items.filter((i) => options.includes(i.optionItemId)).map((i) => i.name),
      quantity,
      note: note.trim(),
    });
  }

  return (
    <Card aria-label={`Chọn ${product.name}`} role="group">
      <h3 className="text-body font-semibold">{product.name}</h3>
      {product.variants.length > 1 ? (
        <fieldset className="grid gap-2">
          <legend className="text-label">Size</legend>
          <div className="flex flex-wrap gap-3">
            {product.variants.map((v) => (
              <label key={v.variantId} className="inline-flex items-center gap-2 text-body">
                <input
                  type="radio"
                  name={`variant-${product.productId}`}
                  checked={variantId === v.variantId}
                  disabled={v.availability !== "AVAILABLE"}
                  onChange={() => setVariantId(v.variantId)}
                />
                {`${v.name} · ${formatVnd(v.price)}`}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {product.optionGroups.map((g) => {
        const single = g.selectionType === "SINGLE";
        const ids = g.items.map((i) => i.optionItemId);
        return (
          <fieldset key={g.optionGroupId} className="grid gap-2">
            <legend className="text-label">
              {g.name}
              <span className="font-normal text-ink-muted">
                {g.minSelect > 0 ? " · bắt buộc" : " · tuỳ chọn"}
                {!single && g.maxSelect > 1 ? `, tối đa ${g.maxSelect}` : ""}
              </span>
            </legend>
            <div className="flex flex-wrap gap-3">
              {g.items.map((i) => (
                <label key={i.optionItemId} className="inline-flex items-center gap-2 text-body">
                  <input
                    type={single ? "radio" : "checkbox"}
                    name={`group-${g.optionGroupId}`}
                    checked={options.includes(i.optionItemId)}
                    disabled={i.availability !== "AVAILABLE"}
                    onChange={() => toggle(ids, i.optionItemId, single)}
                  />
                  {i.extraPrice > 0 ? `${i.name} · +${formatVnd(i.extraPrice)}` : i.name}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      <Field.Group columns={2}>
        <Field.Root>
          <Field.Label>Số lượng</Field.Label>
          <Field.Input
            type="number"
            name="quantity"
            min={1}
            max={99}
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Math.min(99, Math.trunc(Number(e.currentTarget.value)) || 1)))}
          />
        </Field.Root>
        <Field.Root>
          <Field.Label>Ghi chú món</Field.Label>
          <Field.Input name="lineNote" maxLength={200} autoComplete="off" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        </Field.Root>
      </Field.Group>
      {tried && invalid.length > 0 ? (
        <FormAlert tone="danger">{`Chọn lại: ${invalid.join(", ")}.`}</FormAlert>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" onClick={add}>
          Thêm vào đơn
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Thôi
        </Button>
      </div>
    </Card>
  );
}

function SlotSection({ branchId, slot, onSlot }: { branchId: string; slot: Slot | null; onSlot: (slot: Slot) => void }) {
  const { data, isError } = useQuery(slotsQuery(branchId));
  const days = data?.days.filter((d) => d.isOpen && d.slots.length > 0).slice(0, 3) ?? [];
  return (
    <section aria-labelledby="ob-slot" className="grid gap-3">
      <h2 id="ob-slot" className="text-heading-sm">
        3 · Giờ lấy
      </h2>
      {isError ? <FormAlert tone="danger">Chưa tải được khung giờ. Thử lại sau ít phút.</FormAlert> : null}
      {!data && !isError ? <Skeleton className="h-10" /> : null}
      {data && days.length === 0 ? (
        <p className="text-label font-normal text-ink-muted">Chi nhánh chưa có khung giờ nhận đơn trong mấy ngày tới.</p>
      ) : null}
      {days.map((d) => (
        <div key={d.date} className="grid gap-2">
          <h3 className="text-label">{formatIsoDate(d.date)}</h3>
          <ChipGroup aria-label={`Khung giờ ${formatIsoDate(d.date)}`}>
            {d.slots.map((s) => {
              const reason = slotBlocked(s.status);
              return (
                <Chip
                  key={s.slotStart}
                  pressed={slot?.date === d.date && slot.slotStart === s.slotStart}
                  unavailable={reason !== null}
                  onClick={() => onSlot({ date: d.date, slotStart: s.slotStart })}
                >
                  {reason ? `${s.slotStart} · ${reason}` : s.slotStart}
                </Chip>
              );
            })}
          </ChipGroup>
        </div>
      ))}
    </section>
  );
}
