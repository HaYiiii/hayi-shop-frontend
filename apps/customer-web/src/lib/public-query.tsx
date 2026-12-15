"use client";

import { createPublicClient } from "@hayi/api-client";
import { type ReactNode, createContext, use, useState } from "react";
import { CustomerProviders } from "./customer-api";

export type BrowserPublicClient = ReturnType<typeof createPublicClient>;

const PublicApiContext = createContext<BrowserPublicClient | null>(null);

/** The public API client for the browser (`/api/public` on this origin, proxied by next.config.ts, Decision AU1). */
export function PublicApiProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => createPublicClient({ baseUrl: typeof window === "undefined" ? "" : window.location.origin }));
  return <PublicApiContext value={client}>{children}</PublicApiContext>;
}

/**
 * Client islands of a Branch's pages (the cart): they price a guest cart with the public API (each visitor's own IP
 * counts against its rate limit) and use the Customer's server cart once signed in (API 03 §1), so they get both
 * clients and one query cache.
 */
export function ShopProviders({ children }: { children: ReactNode }) {
  return (
    <CustomerProviders>
      <PublicApiProvider>{children}</PublicApiProvider>
    </CustomerProviders>
  );
}

export function usePublicApi(): BrowserPublicClient {
  const client = use(PublicApiContext);
  if (!client) throw new Error("usePublicApi must be used inside <ShopProviders>");
  return client;
}
