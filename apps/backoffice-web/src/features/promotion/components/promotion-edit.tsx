import { Button, Skeleton } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { promotionQuery } from "../api/promotions";
import { canEdit, statusLabel } from "../promotion";
import { PromotionEditor } from "./promotion-editor";

/** Loads the Promotion, then the editor of D3o screen 61; `ACTIVE`, `EXPIRED` and `ARCHIVED` are not edited. */
export function PromotionEdit({ promotionId }: { promotionId: string }) {
  const api = useApi();
  const { data: promotion, error, refetch, isFetching } = useQuery({ ...promotionQuery(api, promotionId), staleTime: 0 });

  if (error) {
    const missing = errorCode(error) === "PROMOTION_NOT_FOUND" || errorCode(error) === "NOT_FOUND";
    return (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">{missing ? "Không tìm thấy khuyến mãi." : "Chưa tải được khuyến mãi. Kiểm tra mạng rồi thử lại."}</FormAlert>
        {missing ? null : (
          <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        )}
      </div>
    );
  }
  if (!promotion) {
    return (
      <div role="status" aria-label="Đang tải khuyến mãi…">
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }
  if (!canEdit(promotion)) {
    return (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">
          {promotion.status === "ACTIVE"
            ? "Khuyến mãi đang chạy nên không sửa được. Tạm dừng nó trước rồi sửa."
            : `Khuyến mãi ${statusLabel[promotion.status].toLowerCase()} nên không sửa được nữa.`}
        </FormAlert>
        <Link to="/promotions/$promotionId" params={{ promotionId }} className="text-body font-medium text-matcha-700 underline">
          Về khuyến mãi
        </Link>
      </div>
    );
  }
  return <PromotionEditor promotion={promotion} />;
}
