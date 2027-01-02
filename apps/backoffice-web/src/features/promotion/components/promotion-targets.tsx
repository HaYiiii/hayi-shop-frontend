import { Button, Field } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useApi } from "../../../lib/api";
import { categoryTreeQuery } from "../../catalog/api/categories";
import { allProductsQuery } from "../../catalog/api/collections";
import { type PromotionTarget, type ScopeType, type TargetType, sameTarget, targetValue } from "../scope";

interface Pickable {
  type: TargetType;
  id: string;
  /** As listed in a picker: a child Category shows its parent. */
  label: string;
  /** Archived Categories keep their name but are not offered. */
  offered: boolean;
}

/**
 * The Products and Categories a scope can name (API 08 §1.2–1.3, `CATALOG_VIEW`), and their names.
 * `enabled: false` loads nothing, for a whole-order Promotion.
 */
export function useTargetCatalog(enabled = true) {
  const api = useApi();
  const products = useQuery({ ...allProductsQuery(api), enabled });
  // Archived too, so a Category left out since the Promotion was saved is still named.
  const categories = useQuery({ ...categoryTreeQuery(api, true), enabled });

  const pickable: Pickable[] = [];
  for (const root of categories.data ?? []) {
    pickable.push({ type: "CATEGORY", id: root.categoryId, label: root.name, offered: root.status === "ACTIVE" });
    for (const child of root.children) {
      pickable.push({
        type: "CATEGORY",
        id: child.categoryId,
        label: `${root.name} / ${child.name}`,
        offered: root.status === "ACTIVE" && child.status === "ACTIVE",
      });
    }
  }
  const byName = [...(products.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, "vi"));
  for (const p of byName) pickable.push({ type: "PRODUCT", id: p.productId, label: p.name, offered: true });

  const nameOf = (target: PromotionTarget): string => {
    const found = pickable.find((p) => p.type === target.type && p.id === target.id);
    if (found) return found.label;
    const query = target.type === "CATEGORY" ? categories : products;
    if (query.isPending) return "Đang tải…";
    // Not known to be gone: the list did not load.
    if (query.isError) return "Chưa tải được tên";
    return target.type === "CATEGORY" ? "Danh mục không còn" : "Món đã lưu trữ hoặc xoá";
  };

  return { pickable, nameOf, failed: products.isError || categories.isError };
}

type Catalog = ReturnType<typeof useTargetCatalog>;

interface TargetPickerProps {
  scopeType: Exclude<ScopeType, "ORDER">;
  targets: PromotionTarget[];
  onTargets: (targets: PromotionTarget[]) => void;
  catalog: Catalog;
  locked: boolean;
  error: string | undefined;
}

/** "Được giảm" and "Trừ ra" of D3o screen 61 (Decision BU4). */
export function TargetPicker({ scopeType, targets, onTargets, catalog, locked, error }: TargetPickerProps) {
  const errorId = useId();
  const noun = scopeType === "CATEGORY" ? "danh mục" : "món";
  const included = targets.filter((t) => !t.excluded && t.type === scopeType);
  const excluded = targets.filter((t) => t.excluded);
  // Only what is on screen: an included target of the other kind, left from a scope switch, is not sent.
  const taken = (p: Pickable) => [...included, ...excluded].some((t) => sameTarget(t, p));
  // A hidden entry for the same item (the other scope's included one) gives way, so none is listed twice.
  const add = (target: PromotionTarget) => onTargets([...targets.filter((t) => !sameTarget(t, target)), target]);
  const remove = (target: PromotionTarget) => onTargets(targets.filter((t) => t !== target));

  return (
    <div className="grid gap-4">
      <TargetList
        title={scopeType === "CATEGORY" ? "Danh mục được giảm" : "Món được giảm"}
        listName="được giảm"
        items={included}
        catalog={catalog}
        locked={locked}
        onRemove={remove}
        picker={
          <AddTarget
            label={scopeType === "CATEGORY" ? "Thêm danh mục" : "Thêm món"}
            field="targets"
            placeholder={`Chọn ${noun}…`}
            groups={[{ options: catalog.pickable.filter((p) => p.type === scopeType && p.offered && !taken(p)) }]}
            onAdd={(p) => add({ type: p.type, id: p.id, excluded: false })}
            describedBy={error ? errorId : undefined}
          />
        }
      />
      <TargetList
        title="Trừ ra (tuỳ chọn)"
        listName="trừ ra"
        note="không tính giảm"
        items={excluded}
        catalog={catalog}
        locked={locked}
        onRemove={remove}
        picker={
          <AddTarget
            label="Thêm món hoặc danh mục trừ ra"
            placeholder="Chọn món hoặc danh mục…"
            groups={[
              { label: "Danh mục", options: catalog.pickable.filter((p) => p.type === "CATEGORY" && p.offered && !taken(p)) },
              { label: "Món", options: catalog.pickable.filter((p) => p.type === "PRODUCT" && !taken(p)) },
            ]}
            onAdd={(p) => add({ type: p.type, id: p.id, excluded: true })}
          />
        }
      />
      {error ? (
        <p id={errorId} className="m-0 text-caption font-medium text-danger">
          {error}
        </p>
      ) : null}
      {catalog.failed ? <p className="m-0 text-caption text-ink-muted">Chưa tải được danh sách món và danh mục. Tải lại trang để thử lại.</p> : null}
      {/* What the form sends: the included targets of this kind and every exclusion. */}
      {[...included, ...excluded].map((t) => (
        <input key={targetValue(t)} type="hidden" name="target" value={targetValue(t)} />
      ))}
    </div>
  );
}

function TargetList({
  title,
  listName,
  note,
  items,
  catalog,
  locked,
  onRemove,
  picker,
}: {
  title: string;
  listName: string;
  note?: string;
  items: PromotionTarget[];
  catalog: Catalog;
  locked: boolean;
  onRemove: (target: PromotionTarget) => void;
  picker: ReactNode;
}) {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId} className="grid gap-2">
      <span id={titleId} className="text-label text-ink">
        {title}
      </span>
      {items.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {items.map((t) => {
            const name = catalog.nameOf(t);
            const shown = t.type === "CATEGORY" && listName === "trừ ra" ? `Danh mục ${name}` : name;
            return (
              <li key={targetValue(t)} className="flex min-h-control-touch items-center gap-2 rounded-md border border-line bg-sunken py-1 pr-1 pl-3">
                <span className="min-w-0 font-medium break-words">{shown}</span>
                {note ? <span className="text-caption text-ink-muted">{note}</span> : null}
                {locked ? null : (
                  <Button variant="ghost" density="compact" className="ml-auto" aria-label={`Bỏ ${shown} khỏi danh sách ${listName}`} onClick={() => onRemove(t)}>
                    Bỏ
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-caption text-ink-muted">Chưa chọn.</p>
      )}
      {locked ? null : picker}
    </div>
  );
}

function AddTarget({
  label,
  field,
  placeholder,
  groups,
  onAdd,
  describedBy,
}: {
  label: string;
  field?: string;
  placeholder: string;
  groups: { label?: string; options: Pickable[] }[];
  onAdd: (picked: Pickable) => void;
  describedBy?: string;
}) {
  const [picked, setPicked] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  const options = groups.flatMap((g) => g.options);

  function add() {
    const found = options.find((o) => `${o.type}:${o.id}` === picked);
    if (!found) return;
    flushSync(() => {
      onAdd(found);
      setPicked("");
    });
    select.current?.focus();
  }

  const list = (items: Pickable[]) =>
    items.map((o) => (
      <option key={`${o.type}:${o.id}`} value={`${o.type}:${o.id}`}>
        {o.label}
      </option>
    ));

  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field.Root className="min-w-[240px] flex-1">
        <Field.Label>{label}</Field.Label>
        <Field.Select ref={select} data-field={field} aria-describedby={describedBy} value={picked} onChange={(e) => setPicked(e.currentTarget.value)}>
          <option value="">{placeholder}</option>
          {groups.map((g, i) =>
            g.label ? (
              g.options.length ? (
                <optgroup key={g.label} label={g.label}>
                  {list(g.options)}
                </optgroup>
              ) : null
            ) : (
              <Fragment key={i}>{list(g.options)}</Fragment>
            ),
          )}
        </Field.Select>
      </Field.Root>
      <Button variant="outline" density="compact" aria-disabled={!picked || undefined} onClick={add}>
        Thêm
      </Button>
    </div>
  );
}
