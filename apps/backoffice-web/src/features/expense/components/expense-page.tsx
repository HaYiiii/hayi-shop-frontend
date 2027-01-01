import { Button, Dialog } from "@hayi/ui";
import { type ReactNode, useState } from "react";
import { useWorkspace } from "../../../lib/workspace";
import { ExpenseCreateDialog } from "./expense-create-dialog";
import { branchOptionsOf } from "./expense-fields";
import { ExpenseTabs } from "./expense-tabs";

/** What both tabs of Sổ chi share: the heading, the tabs and recording an expense (D3n screens 51, 56). */
export function ExpensePage({ children }: { children: ReactNode }) {
  const { me, branches } = useWorkspace();
  const canRecord = me.storePermissions.includes("EXPENSE_MANAGE");
  const [recording, setRecording] = useState(false);

  return (
    <Dialog.Root open={recording} onOpenChange={setRecording}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">Sổ chi</h1>
        <span className="text-body text-ink-muted">Tiền quán đã chi</span>
        {canRecord ? (
          <Dialog.Trigger asChild>
            <Button className="ml-auto max-md:fixed max-md:inset-x-4 max-md:bottom-4 max-md:z-10 max-md:h-control-touch">
              Thêm khoản chi
            </Button>
          </Dialog.Trigger>
        ) : null}
      </div>

      <ExpenseTabs />

      {children}

      {/* Keeps the last row clear of the fixed button on a phone. */}
      {canRecord ? <div aria-hidden="true" className="h-12 md:hidden" /> : null}
      {recording ? (
        <ExpenseCreateDialog
          branches={branchOptionsOf(branches)}
          branchesFailed={branches === "failed"}
          onSaved={() => setRecording(false)}
        />
      ) : null}
    </Dialog.Root>
  );
}
