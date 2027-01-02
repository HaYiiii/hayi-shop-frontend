import { Button, Skeleton, StatusBadge, cn } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { type Promotion, couponCodesQuery, promotionQuery } from "../api/promotions";
import { statusLabel, statusTone } from "../promotion";

const tabClass = cn(
  "-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 border-transparent px-3 text-body font-medium text-ink-muted no-underline hover:text-ink",
  "aria-[current=page]:border-matcha-700 aria-[current=page]:font-semibold aria-[current=page]:text-matcha-700",
  "focus-visible:outline-2 focus-visible:outline-focus",
);

/**
 * The top of every Promotion page (D3o screens 62–63): back link, name, code and status, the page's own
 * actions, and the tabs (D3o 64: "Lượt dùng" for every Promotion). Only a `COUPON` Promotion has codes.
 */
export function PromotionHeader({
  promotion,
  current,
  children,
}: {
  promotion: Promotion;
  current: "overview" | "coupons" | "usages";
  children?: ReactNode;
}) {
  const params = { promotionId: promotion.promotionId };
  return (
    <>
      <Link to="/promotions" className="justify-self-start text-body text-matcha-700 underline">
        ← Khuyến mãi
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 font-display text-heading-lg text-balance break-words">{promotion.name}</h1>
        <span translate="no" className="font-mono text-body text-ink-muted">
          {promotion.code}
        </span>
        <StatusBadge tone={statusTone[promotion.status]} dot>
          {statusLabel[promotion.status]}
        </StatusBadge>
        {children}
      </div>
      <nav aria-label="Phần của khuyến mãi" className="flex gap-1 border-b border-line">
        <Link
          to="/promotions/$promotionId"
          params={params}
          // Exact: the router would otherwise also mark it current on its children.
          activeOptions={{ exact: true }}
          aria-current={current === "overview" ? "page" : undefined}
          className={tabClass}
        >
          Tổng quan
        </Link>
        {promotion.activationType === "COUPON" ? (
          <Link
            to="/promotions/$promotionId/coupons"
            params={params}
            aria-current={current === "coupons" ? "page" : undefined}
            className={tabClass}
          >
            Mã coupon
            <CouponCount promotionId={promotion.promotionId} />
          </Link>
        ) : null}
        <Link
          to="/promotions/$promotionId/usages"
          params={params}
          aria-current={current === "usages" ? "page" : undefined}
          className={tabClass}
        >
          Lượt dùng
        </Link>
      </nav>
    </>
  );
}

/** How many codes the Promotion has; shares its cache with the first page of the codes tab. */
function CouponCount({ promotionId }: { promotionId: string }) {
  const api = useApi();
  const { data } = useQuery(couponCodesQuery(api, promotionId, {}));
  if (!data) return null;
  return (
    <span className="rounded-pill bg-sunken px-2 text-caption text-ink-muted tabular-nums">
      <span className="sr-only">: </span>
      {data.page.totalItems.toLocaleString("vi-VN")}
    </span>
  );
}

/** Loads the Promotion of a page (overview or codes) and shows not found, error and loading states. */
export function PromotionLoader({ promotionId, children }: { promotionId: string; children: (promotion: Promotion) => ReactNode }) {
  const api = useApi();
  const { data: promotion, error, refetch, isFetching } = useQuery(promotionQuery(api, promotionId));

  if (errorCode(error) === "PROMOTION_NOT_FOUND" || errorCode(error) === "NOT_FOUND") {
    return (
      <div role="status" className="grid justify-items-center gap-3 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
        <h1 className="font-display text-heading-md">Không tìm thấy khuyến mãi</h1>
        <Link to="/promotions" className="text-body font-medium text-matcha-700 underline">
          Về danh sách khuyến mãi
        </Link>
      </div>
    );
  }
  if (error) {
    return (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">Chưa tải được khuyến mãi. Kiểm tra mạng rồi thử lại.</FormAlert>
        <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
          Thử lại
        </Button>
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
  return children(promotion);
}
