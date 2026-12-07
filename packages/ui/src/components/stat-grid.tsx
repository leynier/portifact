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
   * `framed` tiles have their own border and shadow, for the backdrop of a page; unframed tiles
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
  const tile = framed
    ? "rounded-lg border border-border bg-canvas p-4 shadow-sm"
    : "rounded-md bg-surface p-4";
  return (
    <dl className={`grid gap-3 ${COLUMNS[columns]}`}>
      {items.map((item) => (
        <div key={item.label} className={`flex min-w-0 flex-col gap-1 ${tile}`}>
          <dt className="text-sm text-text-muted">{item.label}</dt>
          <dd className="text-2xl font-semibold tracking-tight break-words tabular-nums">
            {item.value}
          </dd>
          {item.detail ? (
            <dd className="text-xs break-words text-text-muted">{item.detail}</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
