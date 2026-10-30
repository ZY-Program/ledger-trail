import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { accessSync, appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const steps = [
  { id: "install", command: "npm", args: ["ci"] },
  { id: "typecheck", command: "npm", args: ["run", "typecheck"] },
  { id: "tests", command: "npm", args: ["test"] },
  { id: "build", command: "npm", args: ["run", "build"] },
  { id: "package", command: "npm", args: ["run", "package"] },
  { id: "chromium", command: "npx", args: ["playwright", "install", "--with-deps", "chromium"] },
  { id: "release", command: "npm", args: ["run", "test:release"] },
];

const renameDelays = [50, 100, 200, 400, 800];
async function save(output, report, { platform = process.platform, rename = renameSync, wait = delay } = {}) {
  mkdirSync(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp`;
  writeFileSync(temporary, JSON.stringify(report, null, 2) + "\n");
  // A short-lived Windows file handle can deny replacement. Retry only the
  // atomic rename so the last complete report stays visible and commands run once.
  for (let attempt = 0; ; attempt++) {
    try {
      rename(temporary, output);
      return;
    } catch (error) {
      if (platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= renameDelays.length) throw error;
      await wait(renameDelays[attempt]);
    }
  }
}

export function executeStep(step, cwd, environment, { signal } = {}) {
  if (signal?.aborted) return Promise.resolve({ exitCode: null, signal: "SIGTERM" });
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    // Check the system tool before starting commands that might need cancellation.
    // A minimal runner PATH may not include System32.
    const taskkill = windows ? path.join(process.env.SystemRoot ?? process.env.windir, "System32", "taskkill.exe") : null;
    if (taskkill) accessSync(taskkill);
    // CI commands and arguments come exclusively from the fixed table above.
    const command = windows ? [`${step.command}.cmd`, ...step.args].join(" ") : step.command;
    const child = spawn(command, windows ? [] : step.args, {
      cwd, env: environment, stdio: "inherit", shell: windows, detached: !windows,
    });
    let interrupted = null;
    let stopping;
    const stop = requestedSignal => {
      if (interrupted) return;
      interrupted = requestedSignal;
      if (!child.pid) return;
      if (windows) {
        stopping = new Promise((done, fail) => {
          const killer = spawn(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
          killer.once("error", fail);
          killer.once("close", code => {
            if (code !== 0) fail(new Error(`Unable to confirm command tree stopped (taskkill ${code})`));
            else done();
          });
        });
      } else {
        try { process.kill(-child.pid, "SIGKILL"); }
        catch (error) { if (error.code !== "ESRCH") stopping = Promise.reject(error); }
      }
      // A failed stop must be visible even if the command itself never closes.
      stopping?.catch(error => { dispose(); reject(error); });
    };
    const interrupt = () => stop("SIGINT");
    const terminate = () => stop("SIGTERM");
    const dispose = () => {
      process.removeListener("SIGINT", interrupt);
      process.removeListener("SIGTERM", terminate);
      signal?.removeEventListener("abort", terminate);
    };
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", terminate);
    signal?.addEventListener("abort", terminate, { once: true });
    child.once("error", error => { dispose(); reject(error); });
    child.once("close", async (exitCode, exitSignal) => {
      dispose();
      try {
        await stopping;
        resolve({ exitCode: interrupted ? null : exitCode, signal: interrupted ?? exitSignal });
      } catch (error) { reject(error); }
    });
  });
}

export async function runVerification({
  cwd = root,
  output = path.join(cwd, "dist", "verification.json"),
  artifact = path.join(cwd, "dist", "Billing.zip"),
  environment = process.env,
  commit = environment.GITHUB_SHA ?? (spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).stdout?.trim() || null),
  execute = step => executeStep(step, cwd, environment),
  publication,
} = {}) {
  const ci = {
    runId: environment.GITHUB_RUN_ID ?? null,
    attempt: environment.GITHUB_RUN_ATTEMPT ?? null,
    job: environment.GITHUB_JOB ?? null,
    workflow: environment.GITHUB_WORKFLOW ?? null,
    url: environment.GITHUB_SERVER_URL && environment.GITHUB_REPOSITORY && environment.GITHUB_RUN_ID
      ? `${environment.GITHUB_SERVER_URL}/${environment.GITHUB_REPOSITORY}/actions/runs/${environment.GITHUB_RUN_ID}` : null,
  };
  const report = {
    schemaVersion: 1, commit, runtime: { os: process.platform, architecture: process.arch, node: process.version }, ci,
    status: "running", startedAt: new Date().toISOString(), finishedAt: null, artifact: null,
    steps: steps.map(step => ({ id: step.id, command: [step.command, ...step.args].join(" "), status: "not_run", startedAt: null, finishedAt: null, exitCode: null, signal: null })),
  };
  await save(output, report, publication);
  for (let index = 0; index < steps.length; index++) {
    const item = report.steps[index];
    item.status = "running";
    item.startedAt = new Date().toISOString();
    await save(output, report, publication);
    try {
      const result = await execute(steps[index]);
      item.exitCode = result.exitCode ?? null;
      item.signal = result.signal ?? null;
      item.status = item.signal ? "interrupted" : item.exitCode === 0 ? "passed" : "failed";
    } catch (error) {
      item.status = "failed";
      item.error = error instanceof Error ? error.message : String(error);
    }
    item.finishedAt = new Date().toISOString();
    if (item.status !== "passed") {
      report.status = item.status;
      break;
    }
    await save(output, report, publication);
  }
  if (report.status === "running") {
    try {
      const bytes = readFileSync(artifact);
      report.artifact = { file: path.basename(artifact), bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
      report.status = "passed";
    } catch (error) {
      report.status = "failed";
      report.error = error instanceof Error ? error.message : String(error);
    }
  }
  report.finishedAt = new Date().toISOString();
  await save(output, report, publication);
  return report;
}

function summary(report) {
  return [
    "## Billing verification", "",
    `Result **${report.status}** for commit \`${report.commit ?? "unknown"}\`.`, "",
    `Runtime \`${report.runtime.os}/${report.runtime.architecture}\` with Node \`${report.runtime.node}\`.`, "",
    "| Check | Result | Exit code | Signal |", "| --- | --- | --- | --- |",
    ...report.steps.map(step => `| ${step.id} | ${step.status} | ${step.exitCode ?? "—"} | ${step.signal ?? "—"} |`), "",
    report.artifact ? `Verified ZIP SHA-256 \`${report.artifact.sha256}\`.` : "No verified release artifact was accepted.", "",
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const report = await runVerification();
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(report));
  console.log(JSON.stringify(report));
  process.exitCode = report.status === "passed" ? 0 : 1;
}
