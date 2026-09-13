import Decimal from "decimal.js";

export function parseMinor(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const normalized = String(value).trim().replace(/[¥￥,\s\t]/g, "");
  if (!normalized || normalized === "-") return 0;
  const minor = new Decimal(normalized).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  if (!Number.isSafeInteger(minor)) throw new RangeError("金额必须可表示为安全的整数分");
  return minor;
}

export function formatMoney(minor: number, currency = "CNY"): string {
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency }).format(minor / 100);
}

export function withdrawalGross(netMinor: number): number {
  return new Decimal(netMinor).mul(1.001).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}
