import type { ReactNode } from "react";

export interface StatItem {
  /** What the figure counts, such as "Accounts". It names the figure. */
  label: string;
  /** The figure itself, already formatted, such as "1,234" or "5.0 MB". */
  value: ReactNode;
  /** A short line under the figure, such as the period it covers. */
  detail?: ReactNode;
}

export interface StatGridProps {
  items: readonly StatItem[];
  /**
   * `framed` tiles share a border and shadow on the backdrop of a page. Unframed tiles
   * sit on the surface tint inside a panel that already has a frame.
   */
  framed?: boolean;
  /** Tiles per row on the widest screens; phones always show two, so a figure stays readable. */
  columns?: 2 | 3 | 4 | 6;
}

const COLUMNS = {
  2: "grid-cols-2",
  3: "grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6",
} as const;

/**
 * Headline figures as a row of tiles, such as totals at the top of an overview: a description
 * list, so each figure is read with its label, the label above in small text and the figure
 * large with tabular digits.
 */
export function StatGrid({ items, framed = true, columns = 4 }: StatGridProps) {
  const tile = framed ? "bg-canvas p-3 sm:p-5" : "rounded-md bg-surface p-3 sm:p-4";
  return (
    <dl
      className={`grid ${framed ? "gap-px overflow-hidden rounded-lg border border-border bg-border shadow-sm" : "gap-3"} ${COLUMNS[columns]}`}
    >
      {items.map((item) => (
        <div key={item.label} className={`flex min-w-0 flex-col gap-1 ${tile}`}>
          <dt className="text-xs font-medium text-text-muted sm:text-sm">{item.label}</dt>
          <dd className="text-xl font-semibold tracking-tight break-words tabular-nums sm:text-2xl">
            {item.value}
          </dd>
          {item.detail ? (
            <dd className="mt-1 text-xs break-words text-text-muted">{item.detail}</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
