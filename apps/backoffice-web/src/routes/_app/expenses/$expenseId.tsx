import { createFileRoute } from "@tanstack/react-router";
import { ExpenseDetail } from "../../../features/expense/components/expense-detail";
import { ExpenseGuard } from "../../../features/expense/components/expense-guard";

export const Route = createFileRoute("/_app/expenses/$expenseId")({
  component: ExpenseScreen,
});

function ExpenseScreen() {
  const { expenseId } = Route.useParams();
  return (
    <ExpenseGuard>
      <ExpenseDetail expenseId={expenseId} />
    </ExpenseGuard>
  );
}
