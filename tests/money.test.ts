import { expect, it } from "vitest";
import { addMinor, formatMoney, parseMinor, withdrawalGross } from "@/domain/ledger/money";

it.each([["1.005", 101], ["￥1,234.56", 123456], ["-0.005", -1], ["0.29", 29], ["-", 0], ["", 0]])("represents %s as integer minor units", (input, expected) => {
  expect(parseMinor(input)).toBe(expected);
  expect(Number.isInteger(parseMinor(input))).toBe(true);
});

it("rejects malformed amounts and calculates the explicit withdrawal fee ceiling", () => {
  expect(() => parseMinor("not-money")).toThrow();
  expect(withdrawalGross(10000)).toBe(10010);
});

it.each(["NaN", "Infinity", "-Infinity", "1e17", "90071992547409.92"])("rejects unsafe integer cents before staging: %s", input => {
  expect(() => parseMinor(input)).toThrow(/安全的整数分/);
});

it.each([
  [9_007_199_254_740_991, "CNY", "¥90,071,992,547,409.91"],
  [-9_007_199_254_740_991, "CNY", "-¥90,071,992,547,409.91"],
  [9_007_199_254_740_991, "BHD", "BHD 90,071,992,547,409.910"],
  [12_350, "JPY", "JP¥124"],
  [-1, "CNY", "-¥0.01"],
])("M02 formats %s safe cents in %s without dropping digits", (minor, currency, expected) => {
  expect(formatMoney(minor, currency)).toBe(expected);
});

it.each([
  [4_503_599_627_370_496, 4_503_599_627_370_495, 9_007_199_254_740_991],
  [-4_503_599_627_370_496, -4_503_599_627_370_495, -9_007_199_254_740_991],
  [9_007_199_254_740_991, -9_007_199_254_740_991, 0],
])("M02 adds safe cents %s and %s exactly", (left, right, expected) => {
  expect(addMinor(left, right)).toBe(expected);
});

it.each([
  [4_503_599_627_370_496, 4_503_599_627_370_497], [-9_007_199_254_740_991, -1],
  [0.1, 0], [0, Number.NaN], [Number.POSITIVE_INFINITY, 0], [9_007_199_254_740_992, -1],
])("M02 rejects unsafe results or operands %s and %s", (left, right) => {
  expect(() => addMinor(left, right)).toThrow(/安全的整数分/);
});

it("M02 rejects unsafe fee calculations and formatting", () => {
  expect(() => withdrawalGross(9_007_199_254_740_991)).toThrow(/安全的整数分/);
  expect(() => formatMoney(9_007_199_254_740_992)).toThrow(/安全的整数分/);
});
