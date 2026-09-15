export const readPaths = [
  "/api/statistics",
  "/api/statistics?from=2026-01-01&to=2026-02-28",
  "/api/statistics?currency=USD",
  "/api/statistics?from=2099-01-01&to=2099-12-31",
  "/api/transactions?pageSize=200",
  "/api/transactions?page=2&pageSize=200",
  "/api/transactions?source=wechat&pageSize=200",
  "/api/transactions?source=ccb_debit&flowDisplay=expense&pageSize=200",
  "/api/transactions?reviewStatus=pending&pageSize=200",
  "/api/transactions?q=%E5%BE%AE%E4%BF%A1&pageSize=200",
  "/api/reviews?status=all",
  "/api/reviews?status=pending&kind=ordered",
  "/api/reviews?status=all&kind=flow_pair",
  "/api/reviews?status=all&kind=investment_pair",
  "/api/flow-displays",
  "/api/accounts",
  "/api/export?format=json",
];

export async function captureReads(baseURL) {
  const reads = {};
  for (const route of readPaths) {
    const response = await fetch(baseURL + route);
    if (!response.ok) throw new Error(`Read parity fixture ${route}: ${response.status}`);
    const data = await response.json();
    if (route.startsWith("/api/export")) delete data.exportedAt;
    reads[route] = data;
  }
  // Compare every logical transaction, not just first pages.
  const all = [];
  for (let page = 1;; page++) {
    const response = await fetch(`${baseURL}/api/transactions?page=${page}&pageSize=200`);
    if (!response.ok) throw new Error("Transaction page failed");
    const data = await response.json();
    all.push(...data.items);
    if (all.length >= data.total) break;
  }
  reads["allTransactions"] = all;
  return reads;
}
