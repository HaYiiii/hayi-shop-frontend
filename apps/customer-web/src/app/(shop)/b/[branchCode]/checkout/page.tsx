import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { loadBranches } from "../../../../../features/branch/api/branches";
import { BranchListError } from "../../../../../features/branch/components/branch-list";
import { branchOf } from "../../../../../features/branch/find-branch";
import { CheckoutScreen } from "../../../../../features/checkout/components/checkout-screen";
import { publicApi } from "../../../../../lib/api";

export const metadata: Metadata = { title: "Đặt đơn · HaYi Shop" };

/**
 * D3a screen 5: checkout for the Branch in the URL. The server only finds the Branch (cached list, X1); the preview
 * is the signed-in Customer's and is asked from the browser (API 03 §2).
 */
export default async function CheckoutPage({ params }: { params: Promise<{ branchCode: string }> }) {
  await connection();
  const [{ branchCode }, result] = await Promise.all([params, loadBranches(publicApi())]);
  if (!result.ok) {
    return (
      <main className="mx-auto grid max-w-content gap-4 px-4 py-6">
        <BranchListError code={result.code} retryHref={`/b/${branchCode}/checkout`} />
      </main>
    );
  }
  const branch = branchOf(result, branchCode);
  if (!branch) notFound();
  return <CheckoutScreen branchId={branch.branchId} branchCode={branch.branchCode} branchName={branch.name} />;
}
