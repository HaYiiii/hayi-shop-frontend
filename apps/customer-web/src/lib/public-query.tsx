"use client";

import { createPublicClient } from "@hayi/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, createContext, use, useState } from "react";

export type BrowserPublicClient = ReturnType<typeof createPublicClient>;

const PublicApiContext = createContext<BrowserPublicClient | null>(null);

/**
 * Client islands of the public pages (the guest cart, API 02 §2.3): they call `/api/public` on this origin from the
 * browser (proxied by next.config.ts, Decision AU1), so each visitor's own IP counts against the rate limit.
 */
export function PublicProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  const [client] = useState(() => createPublicClient({ baseUrl: typeof window === "undefined" ? "" : window.location.origin }));
  return (
    <QueryClientProvider client={queryClient}>
      <PublicApiContext value={client}>{children}</PublicApiContext>
    </QueryClientProvider>
  );
}

export function usePublicApi(): BrowserPublicClient {
  const client = use(PublicApiContext);
  if (!client) throw new Error("usePublicApi must be used inside <PublicProviders>");
  return client;
}
