import { Button, Card, Chip, ChipGroup, Dialog as UiDialog, EmptyState, Skeleton, StatusBadge, Table } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { LiveBadge } from "../../order/components/live-badge";
import { pollInterval, useBranchEvents } from "../../order/hooks/use-branch-events";
import { useNow } from "../../payment/use-now";
import { type SoldOutAffectedProduct, type SoldOutTargetType, soldOutQuery } from "../api/sold-out";
import {
  type SoldOutRow,
  causeText,
  changedText,
  levelCounts,
  levelLabel,
  levels,
  liveNotice,
  reopenText,
  soldOutRows,
  stateBadge,
} from "../sold-out";
import { type ResultNotice, actionErrorText } from "../sold-out-action";
import { ActionNotice, ExtendDialog, MarkSheet, rowTarget, useSoldOutAction } from "./sold-out-actions";

/** The open dialog: the mark sheet (new or for a row) or the extend dialog of a row. */
type Dialog = { type: "mark"; row?: SoldOutRow } | { type: "extend"; row: SoldOutRow & { soldOutUntil: string } };

/**
 * While live, `soldout.changed` reloads the list (the reopen job sends it too); the timer only keeps "tự mở … hôm
 * nay" true across midnight.
 */
const LIVE_RELOAD_MS = 5 * 60_000;

interface SoldOutScreenProps {
  branchId: string;
  level: SoldOutTargetType | undefined;
  onLevelChange: (level: SoldOutTargetType | undefined) => void;
}

/** D3l screens 44 and 47: what is off sale at the Branch, at the three levels (API 08 §3, Staff Ops §16.7). */
export function SoldOutScreen(props: SoldOutScreenProps) {
  return (
    <PermissionGuard permission="SOLD_OUT_MANAGE">
      <Workspace {...props} />
    </PermissionGuard>
  );
}

function Workspace({ branchId, level, onLevelChange }: SoldOutScreenProps) {
  const api = useApi();
  const stream = useBranchEvents(branchId);
  const now = useNow(60_000);
  const { data, error, refetch, isFetching } = useQuery(soldOutQuery(api, branchId, pollInterval(stream, LIVE_RELOAD_MS)));
  const rows = useMemo(() => (data ? soldOutRows(data) : undefined), [data]);

  // The live line compares each reload with the one before (D3l screen 47: "đã mở bán lại").
  const [seen, setSeen] = useState<{ rows: SoldOutRow[]; notice: string | null }>();
  if (rows && seen?.rows !== rows) setSeen({ rows, notice: liveNotice(seen?.rows, rows, now) });

  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<ResultNotice | null>(null);
  const done = (result: ResultNotice) => {
    setDialog(null);
    setNotice(result);
  };
  const reopen = useSoldOutAction(branchId, done);
  /** Opening a dialog starts a new action: the last row's reopen error no longer applies. */
  const open = (next: Dialog) => {
    reopen.reset();
    setDialog(next);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">Hết hàng</h1>
        <LiveBadge status={stream} />
        <span className="text-body text-ink-muted">Khách thấy thay đổi ngay trên menu của chi nhánh này</span>
        <Button className="ml-auto" onClick={() => open({ type: "mark" })}>
          Báo hết…
        </Button>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-caption text-ink-muted">
        {seen?.notice}
      </p>
      <div role="status" aria-live="polite" className="empty:hidden">
        {notice ? <ActionNotice notice={notice} /> : null}
      </div>
      {reopen.isError ? <FormAlert tone="danger">{actionErrorText(errorCode(reopen.error))}</FormAlert> : null}

      <UiDialog.Root open={dialog !== null} onOpenChange={(open) => (open ? undefined : setDialog(null))}>
        {dialog?.type === "mark" ? <MarkSheet key={dialog.row?.key ?? "new"} branchId={branchId} row={dialog.row} now={now} onDone={done} /> : null}
        {dialog?.type === "extend" ? (
          <ExtendDialog
            key={dialog.row.key}
            branchId={branchId}
            row={dialog.row}
            now={now}
            onDone={done}
            onChangeKind={() => setDialog({ type: "mark", row: dialog.row })}
          />
        ) : null}
      </UiDialog.Root>

      {!data || !rows ? (
        error ? (
          <div className="grid justify-items-start gap-2">
            <FormAlert tone="danger">
              {errorCode(error) === "PERMISSION_DENIED" || errorCode(error) === "BRANCH_SCOPE_DENIED"
                ? "Bạn không có quyền xem hết hàng ở chi nhánh này."
                : "Chưa tải được danh sách hết hàng. Kiểm tra mạng rồi thử lại."}
            </FormAlert>
            <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        ) : (
          <Skeleton className="h-80 w-full" />
        )
      ) : rows.length === 0 && data.derivedUnavailableProducts.length === 0 ? (
        <Card>
          <EmptyState.Root>
            <EmptyState.Title>Món nào cũng đang bán</EmptyState.Title>
            <EmptyState.Body className="max-w-[52ch]">
              Khi hết một món, một size hay một tuỳ chọn (ví dụ sữa yến mạch), báo hết ở đây. Khách thấy ngay trên menu, đơn đã
              đặt không bị đổi.
            </EmptyState.Body>
          </EmptyState.Root>
        </Card>
      ) : (
        <>
          <LevelChips rows={rows} level={level} onLevelChange={onLevelChange} />
          <RowsTable
            rows={level ? rows.filter((r) => r.level === level) : rows}
            level={level}
            now={now}
            onShowAll={() => onLevelChange(undefined)}
            actions={{
              change: (row) => open({ type: "mark", row }),
              extend: (row) => open({ type: "extend", row }),
              reopen: (row) => {
                setNotice(null);
                reopen.mutate({ body: { action: "REOPEN_NOW", target: row.target }, target: rowTarget(row) });
              },
              reopening: reopen.isPending ? reopen.variables.body.target.id : null,
            }}
          />
          {data.derivedUnavailableProducts.length > 0 ? <DerivedProducts products={data.derivedUnavailableProducts} /> : null}
          <p className="text-caption text-ink-muted">
            “Kho báo thiếu” chỉ là tín hiệu từ kho; mở bán không xoá nó. Lý do chỉ nhân viên thấy, khách chỉ thấy “Hết món” /
            “Tạm ngưng”.
          </p>
        </>
      )}
    </>
  );
}

function LevelChips({ rows, level, onLevelChange }: { rows: SoldOutRow[]; level: SoldOutTargetType | undefined; onLevelChange: SoldOutScreenProps["onLevelChange"] }) {
  const counts = levelCounts(rows);
  return (
    <ChipGroup aria-label="Lọc theo cấp">
      <Chip pressed={!level} onClick={() => onLevelChange(undefined)}>{`Tất cả · ${counts.all}`}</Chip>
      {levels.map((l) => (
        <Chip key={l.value} pressed={level === l.value} onClick={() => onLevelChange(l.value)}>
          {`${l.label} · ${counts[l.value]}`}
        </Chip>
      ))}
    </ChipGroup>
  );
}

interface RowActions {
  change: (row: SoldOutRow) => void;
  extend: (row: SoldOutRow & { soldOutUntil: string }) => void;
  reopen: (row: SoldOutRow) => void;
  /** Target id of the reopen in flight. */
  reopening: string | null;
}

function RowsTable({
  rows,
  level,
  now,
  onShowAll,
  actions,
}: {
  rows: SoldOutRow[];
  level: SoldOutTargetType | undefined;
  now: Date;
  onShowAll: () => void;
  actions: RowActions;
}) {
  if (rows.length === 0) {
    return (
      <Card className="justify-items-center p-8 text-center">
        <p className="text-title">{`Không có ${(level ? levelLabel(level) : "mục").toLowerCase()} nào đang hết`}</p>
        <Button variant="outline" onClick={onShowAll}>
          Xem tất cả cấp
        </Button>
      </Card>
    );
  }
  return (
    <Table.Root aria-label="Đang hết hoặc tạm ngưng">
      <Table.Head>
        <Table.Row>
          <Table.HeaderCell>Đang hết hoặc tạm ngưng</Table.HeaderCell>
          <Table.HeaderCell>Cấp</Table.HeaderCell>
          <Table.HeaderCell>Trạng thái</Table.HeaderCell>
          <Table.HeaderCell>Mở lại</Table.HeaderCell>
          <Table.HeaderCell>Người đổi</Table.HeaderCell>
          <Table.HeaderCell className="text-right">Thao tác</Table.HeaderCell>
        </Table.Row>
      </Table.Head>
      <Table.Body>
        {rows.map((row) => (
          <RowLine key={row.key} row={row} now={now} actions={actions} />
        ))}
      </Table.Body>
    </Table.Root>
  );
}

function RowLine({ row, now, actions }: { row: SoldOutRow; now: Date; actions: RowActions }) {
  const { soldOutUntil } = row;
  const badge = stateBadge(row, now);
  const reopen = reopenText(row, now);
  const changed = changedText(row, now);
  return (
    <Table.Row className="[&>td]:align-top">
      <Table.Cell>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold break-words">{row.name}</span>
          {row.stockShortage ? <StatusBadge tone="warning">Kho báo thiếu</StatusBadge> : null}
        </span>
        {row.detail ? <span className="block text-caption text-ink-muted break-words">{row.detail}</span> : null}
      </Table.Cell>
      <Table.Cell>
        <span className="inline-block rounded-sm border border-line-strong px-2 text-caption font-semibold whitespace-nowrap text-ink-muted uppercase">
          {levelLabel(row.level)}
        </span>
      </Table.Cell>
      <Table.Cell>
        <StatusBadge tone={badge.tone} dot>
          {badge.label}
        </StatusBadge>
      </Table.Cell>
      <Table.Cell>{reopen ? <span className="whitespace-nowrap tabular-nums">{reopen}</span> : <span className="text-ink-muted">khi mở tay</span>}</Table.Cell>
      <Table.Cell>
        {changed ? (
          <span className="text-caption whitespace-nowrap text-ink-muted tabular-nums">{changed}</span>
        ) : (
          <span className="text-ink-muted">
            <span aria-hidden="true">—</span>
            <span className="sr-only">Không rõ</span>
          </span>
        )}
      </Table.Cell>
      <Table.Cell className="text-right whitespace-nowrap">
        <span className="inline-flex gap-2">
          {row.state === "SOLD_OUT" && soldOutUntil ? (
            <Button variant="outline" density="compact" aria-label={`Gia hạn ${row.name}`} onClick={() => actions.extend({ ...row, soldOutUntil })}>
              Gia hạn…
            </Button>
          ) : (
            <Button variant="outline" density="compact" aria-label={`Đổi ${row.name}`} onClick={() => actions.change(row)}>
              Đổi…
            </Button>
          )}
          <Button
            variant="ghost"
            density="compact"
            aria-label={`Mở bán ${row.name}`}
            busy={actions.reopening === row.target.id}
            onClick={() => actions.reopen(row)}
          >
            Mở bán
          </Button>
        </span>
      </Table.Cell>
    </Table.Row>
  );
}

function DerivedProducts({ products }: { products: SoldOutAffectedProduct[] }) {
  return (
    <section aria-labelledby="sold-out-derived">
      <Card className="gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="sold-out-derived" className="text-title">{`Món không bán được gián tiếp · ${products.length}`}</h2>
          <span className="text-caption text-ink-muted">Do size hoặc tuỳ chọn ở trên. Mở lại chúng thì món bán lại, không cần đổi món.</span>
        </div>
        <ul className="grid">
          {products.map((p) => (
            <li key={p.productId} className="flex flex-wrap items-baseline gap-x-3 border-t border-line py-2">
              <span className="min-w-48 text-body font-semibold break-words">{p.name}</span>
              <span className="text-caption text-ink-muted">{causeText(p.cause)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
