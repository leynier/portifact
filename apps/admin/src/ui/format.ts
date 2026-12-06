// How the panel writes numbers, sizes and times: English, UTC, so every operator reads the
// same value.
const integer = new Intl.NumberFormat("en-US");

export function count(value: number): string {
  return integer.format(value);
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function bytes(value: number): string {
  let size = value;
  let unit = 0;
  while (size >= 1000 && unit < UNITS.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return unit === 0 ? `${value} B` : `${size.toFixed(size < 10 ? 1 : 0)} ${UNITS[unit]}`;
}

export function date(value: number | null): string {
  if (value === null) return "None";
  return `${new Date(value).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function usd(value: number): string {
  return `US$${value.toFixed(2)}`;
}

export function yes(value: boolean): string {
  return value ? "Yes" : "No";
}
