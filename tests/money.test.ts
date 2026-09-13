import { expect, it } from "vitest";
import { parseMinor, withdrawalGross } from "@/domain/ledger/money";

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
