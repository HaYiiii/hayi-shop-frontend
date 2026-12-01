import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { loadBranches } from "../../../../../features/branch/api/branches";
import { BranchListError } from "../../../../../features/branch/components/branch-list";
import { branchOf } from "../../../../../features/branch/find-branch";
import { CartScreen } from "../../../../../features/cart/components/cart-screen";
import { publicApi } from "../../../../../lib/api";

export const metadata: Metadata = { title: "Giỏ hàng · HaYi Shop" };

/**
 * D3a screen 4: the cart for the Branch in the URL. The server only finds the Branch (cached list, X1); the guest
 * cart lives on the device and is priced from the browser (API 02 §2.3).
 */
export default async function CartPage({ params }: { params: Promise<{ branchCode: string }> }) {
  await connection();
  const [{ branchCode }, result] = await Promise.all([params, loadBranches(publicApi())]);
  if (!result.ok) {
    return (
      <main className="mx-auto grid max-w-content gap-4 px-4 py-6">
        <BranchListError code={result.code} retryHref={`/b/${branchCode}/cart`} />
      </main>
    );
  }
  const branch = branchOf(result, branchCode);
  if (!branch) notFound();
  return <CartScreen branchId={branch.branchId} branchCode={branch.branchCode} branchName={branch.name} earliestPickupAt={branch.earliestPickupAt} />;
}
