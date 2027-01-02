import type { PromotionCreateRequest } from "./api/promotions";

export type PromotionScope = PromotionCreateRequest["scope"];
export type PromotionTarget = NonNullable<PromotionScope["targets"]>[number];
/** The scopes the editor offers; VARIANT and COLLECTION come with S19 (BE `SUPPORTED_SCOPES`). */
export type ScopeType = "ORDER" | "PRODUCT" | "CATEGORY";
export type TargetType = "PRODUCT" | "CATEGORY";

/** Short, for the list's "Áp cho" column (D3o screen 60). */
export const scopeLabel: Record<ScopeType, string> = { ORDER: "Cả đơn", PRODUCT: "Theo món", CATEGORY: "Theo danh mục" };

export function scopeTypeOf(value: string | undefined): ScopeType {
  return value === "PRODUCT" || value === "CATEGORY" ? value : "ORDER";
}

/** A target as one form value, `TYPE:id:0|1`, so the editor's FormData carries the list. */
export function targetValue(target: PromotionTarget): string {
  return `${target.type}:${target.id}:${target.excluded ? 1 : 0}`;
}

export function readTargets(values: string[]): PromotionTarget[] {
  return values.flatMap((value) => {
    const [type, id, excluded] = value.split(":");
    if ((type !== "PRODUCT" && type !== "CATEGORY") || !id) return [];
    return [{ type, id, excluded: excluded === "1" }];
  });
}

/**
 * What is sent for a scope: nothing for the whole order; otherwise the included targets of the chosen kind
 * and every exclusion, Product or Category (Decision BU4).
 */
export function shownTargets(type: ScopeType, targets: PromotionTarget[]): PromotionTarget[] {
  if (type === "ORDER") return [];
  return targets.filter((t) => t.excluded || t.type === type);
}

export function sameTarget(a: Pick<PromotionTarget, "type" | "id">, b: Pick<PromotionTarget, "type" | "id">): boolean {
  return a.type === b.type && a.id === b.id;
}

/** "Áp cho" of the detail and the editor summary: the targets by name, then the exclusions. */
export function scopeText(scope: PromotionScope, nameOf: (target: PromotionTarget) => string): string {
  const type = scopeTypeOf(scope.type);
  if (type === "ORDER") return "Cả đơn";
  const targets = shownTargets(type, scope.targets ?? []);
  const included = targets.filter((t) => !t.excluded).map(nameOf);
  const excluded = targets.filter((t) => t.excluded).map((t) => (t.type === "CATEGORY" ? `danh mục ${nameOf(t)}` : nameOf(t)));
  const base = included.length
    ? type === "CATEGORY"
      ? `Danh mục: ${included.join(", ")} (gồm danh mục con)`
      : `Món: ${included.join(", ")}`
    : "Mọi món";
  return excluded.length ? `${base} · trừ ${excluded.join(", ")}` : base;
}
