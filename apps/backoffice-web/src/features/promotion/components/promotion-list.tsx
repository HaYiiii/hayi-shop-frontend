import { branchInstant } from "@hayi/domain-utils";
import { Button, Chip, ChipGroup, Field, Skeleton, StatusBadge, Table } from "@hayi/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { PAGE_SIZE, type Promotion, type PromotionFilters, promotionsQuery } from "../api/promotions";
import {
  activationLabel,
  activationTypes,
  benefitText,
  periodText,
  statusLabel,
  statusTone,
  statuses,
  toLocalInput,
  usedText,
} from "../promotion";
import { scopeLabel, scopeTypeOf } from "../scope";

interface PromotionListProps {
  /** From the URL. */
  filters: PromotionFilters;
  onFiltersChange: (filters: PromotionFilters) => void;
}

/** D3o screen 60: every Promotion of the shop, newest first. */
export function PromotionList({ filters, onFiltersChange }: PromotionListProps) {
  const api = useApi();
  const { permissions } = useWorkspace();
  const canManage = permissions.has("PROMOTION_MANAGE");
  const { data, error, refetch, isFetching } = useQuery({ ...promotionsQuery(api, filters), placeholderData: keepPreviousData });
  const filtered = Object.entries(filters).some(([key, value]) => key !== "page" && value !== undefined);
  // Any change of filter starts again at the first page.
  const set = (change: PromotionFilters) => onFiltersChange({ ...filters, ...change, page: undefined });

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">Khuyến mãi</h1>
        <span className="text-body text-ink-muted">Tự động áp hoặc theo mã coupon</span>
        <div className="ml-auto flex gap-2">
          <Button asChild variant="outline">
            <Link to="/promotions/simulate">Thử áp giỏ hàng</Link>
          </Button>
          {canManage ? (
            <Button asChild>
              <Link to="/promotions/new">Tạo khuyến mãi</Link>
            </Button>
          ) : null}
        </div>
      </div>

      <ChipGroup aria-label="Lọc theo trạng thái">
        <Chip pressed={!filters.status} onClick={() => set({ status: undefined })}>
          Tất cả
        </Chip>
        {statuses.map((s) => (
          <Chip key={s} pressed={filters.status === s} onClick={() => set({ status: s })}>
            {statusLabel[s]}
          </Chip>
        ))}
      </ChipGroup>

      <MoreFilters filters={filters} set={set} />

      {errorCode(error) === "PERMISSION_DENIED" ? (
        <FormAlert tone="danger">Bạn không có quyền xem khuyến mãi.</FormAlert>
      ) : error ? (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">Chưa tải được danh sách khuyến mãi. Kiểm tra mạng rồi thử lại.</FormAlert>
          <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Đang tải khuyến mãi…">
          <Skeleton className="h-60 w-full" />
        </div>
      ) : data.page.totalItems === 0 ? (
        <div role="status" className="grid justify-items-center gap-3 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
          <h2 className="font-display text-heading-md text-balance">
            {filtered ? "Không có khuyến mãi khớp bộ lọc" : "Chưa có khuyến mãi nào"}
          </h2>
          <p className="max-w-[48ch] text-body text-pretty text-ink-muted">
            {filtered
              ? "Đổi trạng thái hoặc bỏ bớt điều kiện."
              : "Tạo một khuyến mãi tự động (ví dụ giảm 10% trà sữa buổi sáng) hoặc một mã coupon để khách nhập ở giỏ hàng."}
          </p>
          {filtered ? (
            <Button variant="outline" onClick={() => onFiltersChange({})}>
              Xoá bộ lọc
            </Button>
          ) : canManage ? (
            <Button asChild>
              <Link to="/promotions/new">Tạo khuyến mãi</Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <PromotionTable promotions={data.items} />
          <Pages
            noun="khuyến mãi"
            shown={data.items.length}
            page={data.page.number}
            totalItems={data.page.totalItems}
            totalPages={data.page.totalPages}
            onPage={(page) => onFiltersChange({ ...filters, page: page || undefined })}
          />
        </>
      )}
    </>
  );
}

function MoreFilters({ filters, set }: { filters: PromotionFilters; set: (change: PromotionFilters) => void }) {
  const { branches } = useWorkspace();
  const options = typeof branches === "object" ? [...branches] : [];
  return (
    <form aria-label="Lọc thêm" className="flex flex-wrap items-end gap-3 *:w-48 max-md:*:w-full" onSubmit={(e) => e.preventDefault()}>
      <Field.Root>
        <Field.Label>Cách áp</Field.Label>
        <Field.Select
          name="activationType"
          value={filters.activationType ?? ""}
          onChange={(e) => set({ activationType: activationTypes.find((a) => a === e.target.value) })}
        >
          <option value="">Tất cả</option>
          {activationTypes.map((a) => (
            <option key={a} value={a}>
              {activationLabel[a]}
            </option>
          ))}
        </Field.Select>
      </Field.Root>
      <Field.Root>
        <Field.Label>Chi nhánh</Field.Label>
        <Field.Select name="branchId" value={filters.branchId ?? ""} onChange={(e) => set({ branchId: e.target.value || undefined })}>
          <option value="">Tất cả</option>
          {options.map(([branchId, b]) => (
            <option key={branchId} value={branchId}>
              {b.name}
            </option>
          ))}
        </Field.Select>
      </Field.Root>
      <Field.Root>
        <Field.Label>Đang chạy lúc</Field.Label>
        <Field.Input
          type="datetime-local"
          name="activeAt"
          value={toLocalInput(filters.activeAt ?? null)}
          onChange={(e) => {
            const [date, time] = e.target.value.split("T");
            // While the year is typed digit by digit the field reports "0002-…": wait for a real one.
            if (date && date < "2000") return;
            set({ activeAt: date && time ? branchInstant(date, time) : undefined });
          }}
        />
      </Field.Root>
    </form>
  );
}

function PromotionTable({ promotions }: { promotions: Promotion[] }) {
  return (
    <div className="overflow-x-auto">
      <Table.Root aria-label="Khuyến mãi, mới nhất trước">
        <Table.Head>
          <Table.Row>
            <Table.HeaderCell>Tên · mã</Table.HeaderCell>
            <Table.HeaderCell>Cách áp</Table.HeaderCell>
            <Table.HeaderCell>Ưu đãi</Table.HeaderCell>
            <Table.HeaderCell>Áp cho</Table.HeaderCell>
            <Table.HeaderCell>Thời gian</Table.HeaderCell>
            <Table.HeaderCell numeric>Đã dùng</Table.HeaderCell>
            <Table.HeaderCell>Trạng thái</Table.HeaderCell>
          </Table.Row>
        </Table.Head>
        <Table.Body>
          {promotions.map((p) => {
            const branches = p.eligibility.branchIds?.length ?? 0;
            return (
              <Table.Row key={p.promotionId}>
                <Table.Cell className="min-w-56 max-w-80 break-words">
                  <Link
                    to="/promotions/$promotionId"
                    params={{ promotionId: p.promotionId }}
                    className="font-medium text-matcha-700 underline-offset-2 hover:underline"
                  >
                    {p.name}
                  </Link>
                  <span translate="no" className="block font-mono text-caption text-ink-muted">
                    {p.code}
                  </span>
                </Table.Cell>
                <Table.Cell>
                  <StatusBadge tone={p.activationType === "COUPON" ? "promo" : "brand"}>{activationLabel[p.activationType]}</StatusBadge>
                </Table.Cell>
                <Table.Cell className="whitespace-nowrap">{benefitText(p)}</Table.Cell>
                <Table.Cell className="whitespace-nowrap">{branches ? `${scopeLabel[scopeTypeOf(p.scope.type)]} · ${branches} chi nhánh` : scopeLabel[scopeTypeOf(p.scope.type)]}</Table.Cell>
                <Table.Cell className="whitespace-nowrap tabular-nums">{periodText(p)}</Table.Cell>
                <Table.Cell numeric className="whitespace-nowrap">
                  {usedText(p)}
                </Table.Cell>
                <Table.Cell>
                  <StatusBadge tone={statusTone[p.status]} dot>
                    {statusLabel[p.status]}
                  </StatusBadge>
                </Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table.Root>
    </div>
  );
}

interface PagesProps {
  /** What is counted: "khuyến mãi", "mã". */
  noun: string;
  shown: number;
  page: number;
  totalItems: number;
  totalPages: number;
  onPage: (page: number) => void;
}

export function Pages({ noun, shown, page, totalItems, totalPages, onPage }: PagesProps) {
  const first = page * PAGE_SIZE + 1;
  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-end gap-3">
      <span className="text-label font-normal text-ink-muted tabular-nums">
        {shown ? `${first}–${first + shown - 1} trong ${totalItems} ${noun}` : `${totalItems} ${noun}`}
      </span>
      <Button variant="outline" density="compact" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Trang trước
      </Button>
      <Button variant="outline" density="compact" disabled={page + 1 >= totalPages} onClick={() => onPage(page + 1)}>
        Trang sau
      </Button>
    </nav>
  );
}
