import Decimal from "decimal.js";

export class MinorRangeError extends RangeError {
  constructor() {
    super("金额及汇总必须可表示为安全的整数分，请缩小金额范围后重试");
    this.name = "MinorRangeError";
  }
}

function safeMinor(minor: number): number {
  if (!Number.isSafeInteger(minor)) throw new MinorRangeError();
  return minor;
}

/** Every operand and the result must remain exactly representable integer cents. */
export function addMinor(left: number, right: number): number {
  return safeMinor(safeMinor(left) + safeMinor(right));
}

export function parseMinor(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const normalized = String(value).trim().replace(/[¥￥,\s\t]/g, "");
  if (!normalized || normalized === "-") return 0;
  const minor = new Decimal(normalized).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return safeMinor(minor);
}

export function formatMoney(minor: number, currency = "CNY"): string {
  safeMinor(minor);
  const formatter = new Intl.NumberFormat("zh-CN", { style: "currency", currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const [whole, fraction] = new Decimal(minor).div(100).toFixed(digits, Decimal.ROUND_HALF_UP).split(".");
  return formatter.formatToParts(whole === "-0" ? -0 : BigInt(whole))
    .map(part => part.type === "fraction" ? fraction : part.value).join("");
}

export function withdrawalGross(netMinor: number): number {
  safeMinor(netMinor);
  return safeMinor(new Decimal(netMinor).mul(1.001).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
}
