import { ApiError } from "@hayi/api-client";
import { formatBranchDate, formatBranchTime } from "@hayi/domain-utils";
import { Button, Dialog, Field, Skeleton, StatusBadge, Table } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import {
  type CouponCode,
  type CouponCodeCreateRequest,
  type CouponCodeFilters,
  type Promotion,
  couponCodesQuery,
  couponKeys,
  createCouponCodes,
  disableCouponCode,
  promotionKeys,
} from "../api/promotions";
import {
  type GenerateField,
  couponStatusLabel,
  couponStatusTone,
  couponStatuses,
  exampleCode,
  readCodes,
  readGenerate,
  takenCodes,
} from "../coupons";
import { PromotionHeader, PromotionLoader } from "./promotion-header";
import { Pages } from "./promotion-list";

interface Props {
  promotionId: string;
  filters: CouponCodeFilters;
  onFiltersChange: (next: CouponCodeFilters) => void;
}

/** D3o screen 63: the coupon codes of a `COUPON` Promotion; add typed codes, generate a batch, disable one. */
export function PromotionCoupons({ promotionId, filters, onFiltersChange }: Props) {
  return (
    <PromotionLoader promotionId={promotionId}>
      {(promotion) => (
        <div className="grid gap-4">
          <PromotionHeader promotion={promotion} current="coupons" />
          {promotion.activationType === "COUPON" ? (
            <Codes promotion={promotion} filters={filters} onFiltersChange={onFiltersChange} />
          ) : (
            <p role="status" className="text-body text-ink-muted">
              Khuyến mãi này tự áp nên không có mã coupon.{" "}
              <Link to="/promotions/$promotionId" params={{ promotionId }} className="font-medium text-matcha-700 underline">
                Xem tổng quan
              </Link>
            </p>
          )}
        </div>
      )}
    </PromotionLoader>
  );
}

type Dialogs = { kind: "add" } | { kind: "generate" } | { kind: "disable"; code: CouponCode } | null;

function Codes({ promotion, filters, onFiltersChange }: { promotion: Promotion } & Omit<Props, "promotionId">) {
  const api = useApi();
  const { permissions } = useWorkspace();
  const canManage = permissions.has("PROMOTION_MANAGE") && promotion.status !== "ARCHIVED";
  const { data, error, refetch, isFetching } = useQuery(couponCodesQuery(api, promotion.promotionId, filters));
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [done, setDone] = useState<string | null>(null);

  const opened = (next: Dialogs) => {
    setDone(null);
    setDialog(next);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-64 flex-1 text-label font-normal text-ink-muted">
          Khách nhập một trong các mã này ở giỏ hàng. Mỗi giỏ chỉ dùng một mã. Lượt dùng tính chung cho cả khuyến mãi.
        </p>
        {canManage ? (
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={() => opened({ kind: "generate" })}>
              Sinh hàng loạt…
            </Button>
            <Button onClick={() => opened({ kind: "add" })}>Thêm mã…</Button>
          </div>
        ) : null}
      </div>

      {done ? <FormAlert tone="success">{done}</FormAlert> : null}

      <form aria-label="Lọc mã" className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()}>
        <Search value={filters.q ?? ""} onSearch={(q) => onFiltersChange({ status: filters.status, q: q || undefined, page: undefined })} />
        <Field.Root className="w-48">
          <Field.Label>Trạng thái</Field.Label>
          <Field.Select
            name="status"
            value={filters.status ?? ""}
            onChange={(e) => {
              const status = couponStatuses.find((s) => s === e.target.value);
              onFiltersChange({ status, q: filters.q, page: undefined });
            }}
          >
            <option value="">Tất cả</option>
            {couponStatuses.map((s) => (
              <option key={s} value={s}>
                {s === "ACTIVE" ? "Đang dùng được" : couponStatusLabel[s]}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
      </form>

      {error ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Chưa tải được mã coupon. Kiểm tra mạng rồi thử lại.</p>
          <Button variant="outline" density="compact" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Đang tải mã coupon…">
          <Skeleton className="h-48 w-full" />
        </div>
      ) : data.items.length === 0 && filters.q ? (
        <div role="status" className="grid justify-items-center gap-2 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
          <p className="text-body font-medium">
            {`Không có mã nào bắt đầu bằng “${filters.q}”${filters.status ? ` ở trạng thái “${couponStatusLabel[filters.status]}”` : ""}.`}
          </p>
          <Button variant="outline" density="compact" onClick={() => onFiltersChange({ status: filters.status })}>
            Xoá tìm kiếm
          </Button>
        </div>
      ) : data.items.length === 0 ? (
        <div className="grid justify-items-center gap-2 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
          <p className="text-body font-medium">{filters.status ? "Không có mã nào ở trạng thái này." : "Chưa có mã coupon nào."}</p>
          {!filters.status && canManage ? (
            <p className="text-label font-normal text-ink-muted">Thêm mã khách sẽ nhập, hoặc sinh hàng loạt để phát mỗi khách một mã.</p>
          ) : null}
        </div>
      ) : (
        <>
          <CodeTable codes={data.items} canManage={canManage} onDisable={(code) => opened({ kind: "disable", code })} />
          <Pages
            noun="mã"
            shown={data.items.length}
            page={data.page.number}
            totalItems={data.page.totalItems}
            totalPages={data.page.totalPages}
            onPage={(page) => onFiltersChange({ ...filters, page: page > 0 ? page : undefined })}
          />
        </>
      )}

      <Dialog.Root open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === "add" ? (
          <AddCodes promotion={promotion} onDone={(message) => (setDialog(null), setDone(message))} />
        ) : dialog?.kind === "generate" ? (
          <GenerateCodes promotion={promotion} onDone={(message) => (setDialog(null), setDone(message))} />
        ) : dialog?.kind === "disable" ? (
          <DisableCode code={dialog.code} onDone={(message) => (setDialog(null), setDone(message))} />
        ) : null}
      </Dialog.Root>
    </>
  );
}

/** "Tìm mã": follows the URL, and sends what is typed once typing pauses, so each key does not load a page. */
function Search({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  // The URL changed elsewhere (cleared, back button): show its value. When it only caught up with this field,
  // keep the text, so keys typed meanwhile are not lost.
  if (value !== synced) {
    setSynced(value);
    if (text.trim().slice(0, 64) !== value) setText(value);
  }
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  });
  useEffect(() => {
    const q = text.trim().slice(0, 64);
    if (q === value) return;
    const timer = setTimeout(() => latest.current(q), 300);
    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <Field.Root className="w-64">
      <Field.Label>Tìm mã</Field.Label>
      <Field.Input
        type="search"
        name="q"
        value={text}
        maxLength={64}
        autoComplete="off"
        spellCheck={false}
        translate="no"
        placeholder="HY7K…"
        onChange={(e) => setText(e.target.value)}
      />
    </Field.Root>
  );
}

function CodeTable({ codes, canManage, onDisable }: { codes: CouponCode[]; canManage: boolean; onDisable: (code: CouponCode) => void }) {
  return (
    <div className="overflow-x-auto">
      <Table.Root aria-label="Mã coupon của khuyến mãi, cũ nhất trước">
        <Table.Head>
          <Table.Row>
            <Table.HeaderCell>Mã</Table.HeaderCell>
            <Table.HeaderCell>Tạo lúc</Table.HeaderCell>
            <Table.HeaderCell numeric>Đã dùng</Table.HeaderCell>
            <Table.HeaderCell>Trạng thái</Table.HeaderCell>
            {canManage ? (
              <Table.HeaderCell className="text-right">Thao tác</Table.HeaderCell>
            ) : null}
          </Table.Row>
        </Table.Head>
        <Table.Body>
          {codes.map((c) => (
            <Table.Row key={c.codeId} className={c.status === "ACTIVE" ? undefined : "text-ink-muted"}>
              <Table.Cell translate="no" className="font-mono font-semibold tracking-wide break-all">
                {c.code}
              </Table.Cell>
              <Table.Cell className="whitespace-nowrap tabular-nums">
                {formatBranchDate(c.createdAt)} {formatBranchTime(c.createdAt)}
              </Table.Cell>
              <Table.Cell numeric>
                {c.redeemedCount.toLocaleString("vi-VN")}
                {c.maxRedemptions ? ` / ${c.maxRedemptions.toLocaleString("vi-VN")}` : ""}
              </Table.Cell>
              <Table.Cell>
                <StatusBadge tone={couponStatusTone[c.status]}>{couponStatusLabel[c.status]}</StatusBadge>
              </Table.Cell>
              {canManage ? (
                <Table.Cell className="text-right">
                  {c.status === "ACTIVE" ? (
                    <Button variant="ghost" density="compact" aria-label={`Tắt mã ${c.code}`} onClick={() => onDisable(c)}>
                      Tắt
                    </Button>
                  ) : null}
                </Table.Cell>
              ) : null}
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </div>
  );
}

/**
 * Adding codes: one `Idempotency-Key` per attempt, kept for a retry after a network failure (the server
 * answers a repeat with its first answer) and renewed once the server has refused the request.
 */
function useAddCodes(promotion: Promotion) {
  const api = useApi();
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  return useMutation({
    mutationFn: (body: CouponCodeCreateRequest) => createCouponCodes(api, promotion.promotionId, body, key.current),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: couponKeys.all(promotion.promotionId) }),
    onError: (error) => {
      if (error instanceof ApiError) key.current = crypto.randomUUID();
      // Archived meanwhile: show its state.
      if (errorCode(error) === "PROMOTION_INVALID_TRANSITION") {
        void queryClient.invalidateQueries({ queryKey: promotionKeys.detail(promotion.promotionId) });
      }
    },
  });
}

/** The message for an add failure that no field explains. */
function addProblem(error: unknown): string {
  switch (errorCode(error)) {
    case "CONCURRENT_MODIFICATION":
      return "Có người khác đang thêm mã cùng lúc. Bấm lưu lại lần nữa.";
    // Taken by a request that ran at the same time: the server names no code (`errors[] { field: "codes" }`).
    case "COUPON_CODE_TAKEN":
      return "Có mã vừa được thêm ở nơi khác cùng lúc. Bấm lưu lại lần nữa.";
    case "PROMOTION_INVALID_TRANSITION":
      return "Khuyến mãi đã lưu trữ nên không thêm mã được nữa.";
    case "PROMOTION_INVALID_CONFIG":
      return "Khuyến mãi này tự áp, không dùng mã coupon.";
    case "PERMISSION_DENIED":
      return "Bạn không có quyền thêm mã coupon.";
    case "VALIDATION_FAILED":
      return "Có mã không hợp lệ hoặc nhập hai lần. Kiểm tra lại rồi lưu.";
    default:
      return "Chưa thêm được mã. Kiểm tra mạng rồi thử lại.";
  }
}

function AddCodes({ promotion, onDone }: { promotion: Promotion; onDone: (message: string) => void }) {
  const add = useAddCodes(promotion);
  const [local, setLocal] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  const field = useRef<HTMLTextAreaElement>(null);

  const taken = takenCodes(add.error, sent);
  const fieldError =
    local ??
    (taken.length > 0
      ? `Mã ${taken.join(", ")} đã có (ở khuyến mãi này hoặc khuyến mãi khác). Bỏ ${taken.length > 1 ? "các mã đó" : "mã đó"} rồi lưu lại.`
      : null);
  const problem = add.isError && taken.length === 0 ? addProblem(add.error) : null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { codes, error } = readCodes(field.current?.value ?? "");
    setLocal(error ?? null);
    if (error) {
      field.current?.focus();
      return;
    }
    setSent(codes);
    add.mutate(
      { codes },
      {
        onSuccess: ({ items }) => onDone(`Đã thêm ${items.length.toLocaleString("vi-VN")} mã. Mã mới nằm ở cuối danh sách.`),
        onError: (error) => {
          if (takenCodes(error, codes).length > 0) field.current?.focus();
        },
      },
    );
  };

  return (
    <Dialog.Content className="w-[min(calc(100%-32px),520px)] p-6">
      <Dialog.Title>Thêm mã coupon</Dialog.Title>
      <Dialog.Description className="sr-only">Nhập mã khách sẽ dùng ở giỏ hàng.</Dialog.Description>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        {problem ? <FormAlert tone="danger">{problem}</FormAlert> : null}
        <Field.Root>
          <Field.Label>Mã, mỗi dòng một mã</Field.Label>
          <Field.Textarea
            ref={field}
            name="codes"
            rows={4}
            spellCheck={false}
            autoComplete="off"
            translate="no"
            className="font-mono font-semibold uppercase"
            placeholder={"BANMOI2\nHAYI20…"}
          />
          {fieldError ? <Field.Error>{fieldError}</Field.Error> : <Field.Hint>Tối đa 500 mã mỗi lần. Mã trùng với mã đã có sẽ bị báo lại.</Field.Hint>}
        </Field.Root>
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={add.isPending}>
            Thêm mã
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

function GenerateCodes({ promotion, onDone }: { promotion: Promotion; onDone: (message: string) => void }) {
  const add = useAddCodes(promotion);
  const [form, setForm] = useState<Record<GenerateField, string>>({ count: "100", prefix: "", length: "8" });
  const [errors, setErrors] = useState<Partial<Record<GenerateField, string>>>({});
  const countRef = useRef<HTMLInputElement>(null);
  const prefixRef = useRef<HTMLInputElement>(null);
  const lengthRef = useRef<HTMLInputElement>(null);

  const read = readGenerate(form);
  const change = (name: GenerateField, value: string) => {
    setForm((f) => ({ ...f, [name]: value }));
    // A field the user fixes loses its message.
    setErrors((e) => (e[name] && !readGenerate({ ...form, [name]: value }).errors[name] ? { ...e, [name]: undefined } : e));
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrors(read.errors);
    const first = (["count", "prefix", "length"] as const).find((f) => read.errors[f]);
    if (first) {
      ({ count: countRef, prefix: prefixRef, length: lengthRef })[first].current?.focus();
      return;
    }
    const { prefix, length } = read.body;
    add.mutate(
      { generate: read.body },
      {
        onSuccess: ({ items }) =>
          onDone(
            `Đã sinh ${items.length.toLocaleString("vi-VN")} mã ${prefix ? `dạng ${prefix} + ${length} ký tự` : `${length} ký tự`}. Mã mới nằm ở cuối danh sách.`,
          ),
      },
    );
  };

  const count = read.errors.count ? null : read.body.count;
  const length = read.errors.length ? 8 : read.body.length;
  return (
    <Dialog.Content className="w-[min(calc(100%-32px),560px)] p-6">
      <Dialog.Title>Sinh mã hàng loạt</Dialog.Title>
      <Dialog.Description>Dùng khi phát mỗi khách một mã riêng (tờ rơi, tin nhắn). Mã sinh ngẫu nhiên, không trùng.</Dialog.Description>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        {add.isError ? <FormAlert tone="danger">{addProblem(add.error)}</FormAlert> : null}
        <Field.Group columns={3}>
          <Field.Root>
            <Field.Label>Số lượng</Field.Label>
            <Field.Input
              ref={countRef}
              name="count"
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={form.count}
              onChange={(e) => change("count", e.target.value)}
            />
            {errors.count ? <Field.Error>{errors.count}</Field.Error> : <Field.Hint>Tối đa 5.000.</Field.Hint>}
          </Field.Root>
          <Field.Root>
            <Field.Label>Tiền tố (tuỳ chọn)</Field.Label>
            <Field.Input
              ref={prefixRef}
              name="prefix"
              spellCheck={false}
              autoComplete="off"
              translate="no"
              className="uppercase"
              placeholder="HY…"
              value={form.prefix}
              onChange={(e) => change("prefix", e.target.value)}
            />
            {errors.prefix ? <Field.Error>{errors.prefix}</Field.Error> : <Field.Hint>Chữ không dấu và số.</Field.Hint>}
          </Field.Root>
          <Field.Root>
            <Field.Label>Số ký tự sau tiền tố</Field.Label>
            <Field.Input
              ref={lengthRef}
              name="length"
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={form.length}
              onChange={(e) => change("length", e.target.value)}
            />
            {errors.length ? <Field.Error>{errors.length}</Field.Error> : <Field.Hint>Từ 6 đến 16.</Field.Hint>}
          </Field.Root>
        </Field.Group>
        <p className="rounded-md bg-sunken px-3 py-2 text-label font-normal">
          Ví dụ:{" "}
          <span translate="no" className="font-mono font-semibold tracking-wide break-all">
            {exampleCode(read.errors.prefix ? "" : read.body.prefix, length)}
          </span>
        </p>
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={add.isPending}>
            {count ? `Sinh ${count.toLocaleString("vi-VN")} mã` : "Sinh mã"}
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

function DisableCode({ code, onDone }: { code: CouponCode; onDone: (message: string) => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const disable = useMutation({
    mutationFn: () => disableCouponCode(api, code),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: couponKeys.all(code.promotionId) });
      onDone(`Đã tắt mã ${code.code}. Khách nhập mã này sẽ thấy “Mã không hợp lệ”.`);
    },
  });
  return (
    <Dialog.Content className="w-[min(calc(100%-32px),480px)] p-6">
      <Dialog.Title>{`Tắt mã ${code.code}?`}</Dialog.Title>
      <Dialog.Description className="text-ink">
        Khách sẽ không dùng được mã này nữa; giỏ đang gắn mã sẽ thấy báo mã không hợp lệ. Đơn đã đặt giữ nguyên mức giảm. Không bật lại
        được, cần thì thêm mã mới.
      </Dialog.Description>
      {disable.isError ? (
        <FormAlert tone="danger">
          {errorCode(disable.error) === "PERMISSION_DENIED" ? "Bạn không có quyền tắt mã." : "Chưa tắt được mã. Kiểm tra mạng rồi thử lại."}
        </FormAlert>
      ) : null}
      <Dialog.Actions>
        <Dialog.Close asChild>
          <Button variant="outline">Quay lại</Button>
        </Dialog.Close>
        <Button variant="danger" busy={disable.isPending} onClick={() => disable.mutate()}>
          Tắt mã
        </Button>
      </Dialog.Actions>
    </Dialog.Content>
  );
}
