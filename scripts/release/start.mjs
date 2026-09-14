import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import path from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
process.chdir(here);
process.env.HOSTNAME = "127.0.0.1";
process.env.PORT ||= "3000";
if (process.env.LEDGER_DATABASE_PATH && !process.env.LEDGER_DATA_DIRECTORY) {
  process.env.LEDGER_DATA_DIRECTORY = path.dirname(path.resolve(process.env.LEDGER_DATABASE_PATH));
}
const data = path.resolve(process.env.LEDGER_DATA_DIRECTORY || path.join(here, "data"));
mkdirSync(data, { recursive: true });
process.env.LEDGER_DATABASE_PATH ||= path.join(data, "ledger.db");
process.env.LEDGER_DATA_DIRECTORY = data;
process.env.NEXT_TELEMETRY_DISABLED = "1";
console.log(`Billing: http://127.0.0.1:${process.env.PORT}`);
await import("./server.js");
