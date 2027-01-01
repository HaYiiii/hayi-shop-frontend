import { Link } from "@tanstack/react-router";

const tabClass =
  "-mb-px flex h-control-touch items-center border-b-2 border-transparent px-3 text-body font-medium text-ink-muted no-underline hover:text-ink focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:border-matcha-700 aria-[current=page]:text-ink";

/** The two parts of Sổ chi (D3n screens 51, 56). Links, so each has its own URL. */
export function ExpenseTabs() {
  return (
    <nav aria-label="Phần của Sổ chi" className="flex gap-2 border-b border-line">
      <Link to="/expenses" activeOptions={{ exact: true, includeSearch: false }} className={tabClass}>
        Khoản chi
      </Link>
      <Link to="/expenses/summary" activeOptions={{ includeSearch: false }} className={tabClass}>
        Tổng hợp tháng
      </Link>
    </nav>
  );
}
