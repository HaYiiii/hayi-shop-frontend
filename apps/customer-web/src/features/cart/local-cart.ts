/**
 * Guest Cart: kept on this device only, one per Branch (Cart §6.2). It holds shopping intent — product, size,
 * options, note, quantity — plus the names to show while offline. Never a price: prices and issues come from
 * `POST /catalog/resolve` every time the cart is shown (API 02 §2.3, Decision AJ). `localStorage` is allowed for
 * guest-cart intent only (CLAUDE.md).
 */

/** Resolve accepts 1..99 per line and 50 lines per request (Decision AJ4). */
export const MAX_QUANTITY = 99;
export const MAX_LINES = 50;
const MAX_OPTIONS = 20;

/** What the cart shows before (or without) the server's answer; names only, never prices. */
export interface CartLabel {
  productName: string;
  variantName: string;
  options: { optionItemId: string; name: string }[];
  imageUrl: string | null;
}

export interface CartIntent {
  productId: string;
  /** To open the product again ("Sửa món"). */
  productSlug: string;
  variantId: string;
  optionItemIds: string[];
  note: string | null;
  quantity: number;
  label: CartLabel;
}

export interface CartLine extends CartIntent {
  /** Local id, sent to resolve as `ref` and echoed back. */
  ref: string;
}

/** The subset of `Storage` the cart uses (tests and private modes may hand in a broken one). */
export type CartStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const VERSION = 1;

export const cartKey = (branchId: string) => `hayi.cart.v${VERSION}.${branchId}`;

const clampQuantity = (quantity: number) => Math.min(MAX_QUANTITY, Math.max(1, Math.trunc(quantity)));

/** Trimmed, inner whitespace collapsed; empty is no note. */
function normalizeNote(note: string | null): string | null {
  const text = note?.trim().replace(/\s+/g, " ") ?? "";
  return text === "" ? null : text;
}

/** Item identity (Cart §6.3): product + size + options as a set + normalized note. Quantity is not part of it. */
function identity(line: Pick<CartIntent, "productId" | "variantId" | "optionItemIds" | "note">): string {
  const options = [...new Set(line.optionItemIds)].sort();
  return JSON.stringify([line.productId, line.variantId, options, normalizeNote(line.note)]);
}

export const newRef = () => `l-${crypto.randomUUID()}`;

/** Adds the item; an equivalent line gets the quantity added instead (Cart §6.3). A full cart stays as it is. */
export function addLine(lines: CartLine[], intent: CartIntent, makeRef: () => string = newRef): CartLine[] {
  const key = identity(intent);
  const same = lines.find((l) => identity(l) === key);
  if (same) return lines.map((l) => (l === same ? { ...l, quantity: clampQuantity(l.quantity + intent.quantity) } : l));
  if (lines.length >= MAX_LINES) return lines;
  const line: CartLine = {
    ...intent,
    ref: makeRef(),
    optionItemIds: [...new Set(intent.optionItemIds)],
    note: normalizeNote(intent.note),
    quantity: clampQuantity(intent.quantity),
  };
  return [...lines, line];
}

/**
 * "Sửa món": the line takes the new choice in place. When it now equals another line, the two merge into that one
 * (Cart §6.3, edit collision). An unknown ref adds the item instead.
 */
export function replaceLine(lines: CartLine[], ref: string, intent: CartIntent, makeRef: () => string = newRef): CartLine[] {
  if (!lines.some((l) => l.ref === ref)) return addLine(lines, intent, makeRef);
  const key = identity(intent);
  const other = lines.find((l) => l.ref !== ref && identity(l) === key);
  if (other) return addLine(removeLine(lines, ref), intent, makeRef);
  return lines.map((l) =>
    l.ref === ref
      ? { ...intent, ref, optionItemIds: [...new Set(intent.optionItemIds)], note: normalizeNote(intent.note), quantity: clampQuantity(intent.quantity) }
      : l,
  );
}

export function setQuantity(lines: CartLine[], ref: string, quantity: number): CartLine[] {
  return lines.map((l) => (l.ref === ref ? { ...l, quantity: clampQuantity(quantity) } : l));
}

export function removeLine(lines: CartLine[], ref: string): CartLine[] {
  return lines.filter((l) => l.ref !== ref);
}

const isString = (v: unknown): v is string => typeof v === "string";
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function parseLabel(v: unknown): CartLabel | null {
  if (!isRecord(v) || !isString(v.productName) || !isString(v.variantName) || !Array.isArray(v.options)) return null;
  if (!(v.imageUrl === null || isString(v.imageUrl))) return null;
  const options = v.options.filter((o): o is { optionItemId: string; name: string } => isRecord(o) && isString(o.optionItemId) && isString(o.name));
  if (options.length !== v.options.length) return null;
  return { productName: v.productName, variantName: v.variantName, options, imageUrl: v.imageUrl };
}

/** A stored line, or `null` when anything about it is off (it is then dropped, never guessed). */
function parseLine(v: unknown): CartLine | null {
  if (!isRecord(v)) return null;
  const { ref, productId, productSlug, variantId, optionItemIds, note, quantity } = v;
  if (![ref, productId, productSlug, variantId].every(isString)) return null;
  if (!Array.isArray(optionItemIds) || optionItemIds.length > MAX_OPTIONS || !optionItemIds.every(isString)) return null;
  if (!(note === null || isString(note))) return null;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null;
  const label = parseLabel(v.label);
  if (!label) return null;
  return {
    ref: ref as string,
    productId: productId as string,
    productSlug: productSlug as string,
    variantId: variantId as string,
    optionItemIds: optionItemIds,
    note: note,
    quantity,
    label,
  };
}

/** The Branch's cart; anything damaged or unreadable is skipped safely (empty cart, or the good lines only). */
export function readCart(storage: CartStorage, branchId: string): CartLine[] {
  let raw: string | null;
  try {
    raw = storage.getItem(cartKey(branchId));
  } catch {
    return [];
  }
  if (raw === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(data) || data.v !== VERSION || !Array.isArray(data.lines)) return [];
  const seen = new Set<string>();
  const lines: CartLine[] = [];
  for (const entry of data.lines.slice(0, MAX_LINES)) {
    const line = parseLine(entry);
    if (!line || seen.has(line.ref)) continue;
    seen.add(line.ref);
    lines.push(line);
  }
  return lines;
}

/** Saves the Branch's cart (removed when empty). Storage that refuses (private mode, full) is ignored. */
export function writeCart(storage: CartStorage, branchId: string, lines: CartLine[]): void {
  try {
    if (lines.length === 0) storage.removeItem(cartKey(branchId));
    else storage.setItem(cartKey(branchId), JSON.stringify({ v: VERSION, lines }));
  } catch {
    // Storage refused (private mode, full): the change is lost and the cart stays as it was stored.
  }
}
