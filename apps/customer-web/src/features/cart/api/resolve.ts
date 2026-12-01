"use client";

import type { PublicComponents } from "@hayi/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { unwrap } from "../../../lib/customer-api";
import { type BrowserPublicClient, usePublicApi } from "../../../lib/public-query";

type Schemas = PublicComponents["schemas"];
export type ResolveLine = Schemas["ResolveLine"];
export type ResolveIssue = Schemas["ResolveIssue"];
export type ResolveLineRequest = Schemas["ResolveLineRequest"];

/**
 * `POST /branches/{branchId}/catalog/resolve` (API 02 §2.3, Decision AJ): prices and issues at `at` (the pickup time,
 * AK4; none = now); writes nothing.
 */
export function resolveLines(api: BrowserPublicClient, branchId: string, lines: ResolveLineRequest[], at?: string) {
  return unwrap(api.POST("/branches/{branchId}/catalog/resolve", { params: { path: { branchId } }, body: { lines, ...(at && { at }) } }));
}

/**
 * Server prices for these lines at the pickup time `at`, by `ref`. Off while there is nothing to price. The previous
 * answer stays on screen while a changed cart is priced again, so totals do not blink.
 */
export function useResolve(branchId: string, lines: ResolveLineRequest[], at?: string) {
  const api = usePublicApi();
  return useQuery({
    queryKey: ["catalog", "resolve", branchId, at ?? "now", lines],
    queryFn: async () => {
      const answer = await resolveLines(api, branchId, lines, at);
      return new Map(answer.lines.map((l) => [l.ref, l]));
    },
    enabled: lines.length > 0,
    placeholderData: keepPreviousData,
    // Resolve is rate limited per IP (Decision AJ): not again just because the tab got focus.
    refetchOnWindowFocus: false,
  });
}
