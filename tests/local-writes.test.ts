import { expect, it } from "vitest";
import { requireSameOrigin } from "@/presentation/http/api";

it("accepts the real loopback Host when the framework rewrites the internal URL", () => {
  const request = new Request("http://localhost:3000/api/imports/preview", {
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" },
  });
  expect(() => requireSameOrigin(request)).not.toThrow();
});

it.each([
  ["127.0.0.1:3000", "http://localhost:3000"],
  ["127.0.0.1:3000", "http://127.0.0.1:3001"],
  ["example.invalid", "http://example.invalid"],
])("rejects unexpected Host or Origin (%s, %s)", (host, origin) => {
  const request = new Request("http://localhost:3000/api/accounts", { headers: { host, origin } });
  expect(() => requireSameOrigin(request)).toThrow(/本账本页面/);
});
