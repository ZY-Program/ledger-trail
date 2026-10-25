import path from "node:path";
import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import net from "node:net";
import { once } from "node:events";

export async function freePort() {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

/** The framework that produced the legacy build must also serve it. */
export function serverEntry(cwd, standalone) {
  return path.resolve(cwd, standalone ? "start.mjs" : "node_modules/next/dist/bin/next");
}

export async function startServer({ cwd, database, directory, log, standalone = false, environment = {} }) {
  const port = await freePort();
  const out = openSync(log, "a");
  const entry = serverEntry(cwd, standalone);
  const child = spawn(process.execPath, standalone ? [entry] : [entry, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd, stdio: ["ignore", out, out],
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", PORT: String(port), HOSTNAME: "127.0.0.1",
      LEDGER_DATABASE_PATH: database, LEDGER_DATA_DIRECTORY: directory, ...environment },
  });
  closeSync(out);
  let failure;
  child.on("error", error => { failure = error; });
  const baseURL = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const settled = once(child, "exit").catch(() => {});
    child.kill();
    await settled;
  };
  const deadline = Date.now() + 60_000;
  try {
    while (Date.now() < deadline) {
      if (failure) throw failure;
      if (child.exitCode !== null || child.signalCode) throw new Error(`Production server exited; inspect ${log}`);
      try {
        const response = await fetch(`${baseURL}/api/accounts`, { signal: AbortSignal.timeout(2000) });
        if (response.ok) return { baseURL, stop };
      } catch { /* Startup is not ready yet. */ }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(`Production server readiness timed out; inspect ${log}`);
  } catch (error) { await stop(); throw error; }
}
