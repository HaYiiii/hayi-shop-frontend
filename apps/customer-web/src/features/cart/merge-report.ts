import type { CartMergeLine, MergeLineResult } from "./api/server-cart";
import { issueSentence, lineNames } from "./cart-view";
import type { CartLine } from "./local-cart";

/** A guest line that did not simply join the account's cart, said to the customer (Cart §6.8, Decision AX). */
export interface MergeNote {
  ref: string;
  productName: string;
  text: string;
}

/** What the merge request sends for this device's lines: intent only (the server ignores local prices). */
export const toMergeLines = (lines: CartLine[]): CartMergeLine[] =>
  lines.map(({ ref, productId, variantId, optionItemIds, quantity, note }) => ({ ref, productId, variantId, optionItemIds, quantity, note }));

/**
 * One note per line the customer should know about: `REJECTED` (not added: wrong or stale choice, quantity or cart
 * limit) and `ADDED_FLAGGED` (added, but sold out / outside selling hours now). `MERGED` / `ADDED` say nothing.
 */
export function mergeNotes(lines: CartLine[], results: MergeLineResult[]): MergeNote[] {
  const byRef = new Map(lines.map((l) => [l.ref, l]));
  return results.flatMap((result) => {
    if (result.result !== "REJECTED" && result.result !== "ADDED_FLAGGED") return [];
    const line = byRef.get(result.ref);
    const reason = issueSentence(line ? lineNames(line) : { variantName: null, options: [] }, { code: result.issueCode ?? "" });
    const outcome = result.result === "REJECTED" ? "Món này chưa được thêm vào giỏ." : "Món vẫn ở trong giỏ để bạn sửa hoặc xoá.";
    return [{ ref: result.ref, productName: line?.label.productName ?? "Một món", text: `${reason} ${outcome}` }];
  });
}
