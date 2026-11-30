import type { ReactNode } from "react";
import { PublicProviders } from "../../../../lib/public-query";

/** A Branch's pages stay Server Components; their guest-cart islands price the cart from the browser (API 02 §2.3). */
export default function BranchLayout({ children }: { children: ReactNode }) {
  return <PublicProviders>{children}</PublicProviders>;
}
