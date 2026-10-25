import path from "node:path";
import { expect, it } from "vitest";
import { serverEntry } from "../scripts/lib/server.mjs";

it("C01 serves the baseline with its own framework and the ZIP with its own launcher", () => {
  const legacy = path.resolve("synthetic-legacy");
  const release = path.resolve("synthetic-release");
  expect(serverEntry(legacy, false)).toBe(path.join(legacy, "node_modules", "next", "dist", "bin", "next"));
  expect(serverEntry(release, true)).toBe(path.join(release, "start.mjs"));
});
