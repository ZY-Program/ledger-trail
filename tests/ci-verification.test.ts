import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const runner = pathToFileURL(path.resolve("scripts/ci/verify.mjs")).href;
const loadRunner = () => import(/* @vite-ignore */ runner);

async function fixture(run: (directory: string) => Promise<void>) {
  const directory = mkdtempSync(path.join(tmpdir(), "billing-ci-evidence-"));
  try { await run(directory); } finally { rmSync(directory, { recursive: true, force: true }); }
}

it("records an independently known release digest only after all seven CI checks pass", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const archive = path.join(directory, "Billing.zip");
    const bytes = Buffer.from("independent synthetic release bytes");
    writeFileSync(archive, bytes);
    const output = path.join(directory, "verification.json");
    const calls: string[] = [];
    const report = await runVerification({
      output, artifact: archive, commit: "0123456789abcdef", environment: { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "2" },
      execute: async (step: { id: string }) => { calls.push(step.id); return { exitCode: 0, signal: null }; },
    });
    expect(calls).toEqual(["install", "typecheck", "tests", "build", "package", "chromium", "release"]);
    expect(report.status).toBe("passed");
    expect(report.steps.map((step: { status: string }) => step.status)).toEqual(Array(7).fill("passed"));
    expect(report.artifact).toEqual({ file: "Billing.zip", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    expect(report.commit).toBe("0123456789abcdef");
    expect(report.runtime).toEqual({ os: process.platform, architecture: process.arch, node: process.version });
    expect(report.ci).toEqual({ runId: "123", attempt: "2", job: null, workflow: null, url: null });
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(report);
  });
});

it("retries a locked Windows report after packaging without deleting the previous record or rerunning a command", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const output = path.join(directory, "verification.json");
    const artifact = path.join(directory, "Billing.zip");
    writeFileSync(artifact, "synthetic package");
    const commands: string[] = [];
    const waits: number[] = [];
    let previous = "";
    const faults = ["EPERM", "EBUSY", "EACCES"];
    const result = await runVerification({
      output, artifact, commit: "after-package", environment: {},
      execute: async ({ id }: { id: string }) => {
        commands.push(id);
        if (id === "package") previous = readFileSync(output, "utf8");
        return { exitCode: 0 };
      },
      publication: {
        platform: "win32",
        rename: (from: string, to: string) => {
          if (previous && commands.at(-1) === "package" && faults.length) {
            expect(readFileSync(to, "utf8")).toBe(previous);
            const next = JSON.parse(readFileSync(from, "utf8"));
            expect(next.steps[4]).toMatchObject({ id: "package", status: "passed" });
            throw Object.assign(new Error("report in use"), { code: faults.shift() });
          }
          renameSync(from, to);
        },
        wait: async (ms: number) => { waits.push(ms); expect(readFileSync(output, "utf8")).toBe(previous); },
      },
    });
    expect(waits).toEqual([50, 100, 200]);
    expect(commands).toEqual(["install", "typecheck", "tests", "build", "package", "chromium", "release"]);
    expect(result.status).toBe("passed");
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(result);
    expect(existsSync(output + ".tmp")).toBe(false);
  });
});

it.each([
  ["win32", "EPERM", 6],
  ["win32", "ENOSPC", 1],
  ["linux", "EACCES", 1],
] as const)("fails closed when publishing the report on %s with %s", async (platform, code, attempts) => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const output = path.join(directory, "verification.json");
    const previous = '{"commit":"earlier","status":"running"}\n';
    writeFileSync(output, previous);
    const waits: number[] = [];
    let renames = 0;
    let commands = 0;
    const fault = Object.assign(new Error("cannot replace verification report"), { code });
    await expect(runVerification({
      output, commit: "blocked", environment: {},
      execute: async () => { commands++; return { exitCode: 0 }; },
      publication: {
        platform,
        rename: () => { renames++; throw fault; },
        wait: async (ms: number) => { waits.push(ms); },
      },
    })).rejects.toBe(fault);
    expect(renames).toBe(attempts);
    expect(waits).toEqual(attempts === 1 ? [] : [50, 100, 200, 400, 800]);
    expect(commands).toBe(0);
    expect(readFileSync(output, "utf8")).toBe(previous);
  });
});

it("rejects the release when its final passed report cannot replace the running record", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const output = path.join(directory, "verification.json");
    const artifact = path.join(directory, "Billing.zip");
    writeFileSync(artifact, "verified bytes");
    const fault = Object.assign(new Error("final report locked"), { code: "EBUSY" });
    let attempts = 0;
    await expect(runVerification({
      output, artifact, commit: "final-report", environment: {},
      execute: async () => ({ exitCode: 0 }),
      publication: {
        platform: "win32",
        rename: (from: string, to: string) => {
          if (JSON.parse(readFileSync(from, "utf8")).status === "passed") { attempts++; throw fault; }
          renameSync(from, to);
        },
        wait: async () => {},
      },
    })).rejects.toBe(fault);
    expect(attempts).toBe(6);
    expect(JSON.parse(readFileSync(output, "utf8"))).toMatchObject({ commit: "final-report", status: "running", artifact: null });
  });
});

it("marks a failed build and all later checks without accepting an existing ZIP", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const archive = path.join(directory, "Billing.zip");
    writeFileSync(archive, "stale unverified artifact");
    const calls: string[] = [];
    const report = await runVerification({
      output: path.join(directory, "verification.json"), artifact: archive, commit: "failed-build", environment: {},
      execute: async (step: { id: string }) => { calls.push(step.id); return { exitCode: step.id === "build" ? 2 : 0, signal: null }; },
    });
    expect(calls).toEqual(["install", "typecheck", "tests", "build"]);
    expect(report.status).toBe("failed");
    expect(report.artifact).toBeNull();
    expect(report.steps.map((step: { status: string }) => step.status)).toEqual(["passed", "passed", "passed", "failed", "not_run", "not_run", "not_run"]);
    expect(report.steps[3].exitCode).toBe(2);
  });
});

it("persists an interrupted check before execution and never reports a successful release", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const output = path.join(directory, "verification.json");
    const report = await runVerification({
      output, artifact: path.join(directory, "Billing.zip"), commit: "interrupted", environment: {},
      execute: async (step: { id: string }) => {
        const current = JSON.parse(readFileSync(output, "utf8"));
        expect(current.status).toBe("running");
        expect(current.steps.find((item: { id: string }) => item.id === step.id).status).toBe("running");
        return { exitCode: null, signal: "SIGTERM" };
      },
    });
    expect(report.status).toBe("interrupted");
    expect(report.artifact).toBeNull();
    expect(report.steps[0]).toMatchObject({ id: "install", status: "interrupted", exitCode: null, signal: "SIGTERM" });
    expect(report.steps.slice(1).every((step: { status: string }) => step.status === "not_run")).toBe(true);
  });
});

it("records runner errors and missing delivery files as failures", async () => {
  const { runVerification } = await loadRunner();
  await fixture(async directory => {
    const output = path.join(directory, "verification.json");
    const thrown = await runVerification({
      output, artifact: path.join(directory, "Billing.zip"), commit: "spawn-error", environment: {},
      execute: async () => { throw new Error("synthetic spawn error"); },
    });
    expect(thrown.status).toBe("failed");
    expect(thrown.steps[0].error).toBe("synthetic spawn error");
    const missing = await runVerification({
      output, artifact: path.join(directory, "missing.zip"), commit: "missing-artifact", environment: {},
      execute: async () => ({ exitCode: 0, signal: null }),
    });
    expect(missing.status).toBe("failed");
    expect(missing.artifact).toBeNull();
    expect(missing.error).toMatch(/missing.zip/);
  });
});

it("stops the real command's active descendants before reporting an interruption even after delayed cancellation", async () => {
  const { executeStep } = await loadRunner();
  await fixture(async directory => {
    const ready = path.join(directory, "ready");
    const writes = path.join(directory, "writes");
    const worker = path.join(directory, "worker.cjs");
    const parent = path.join(directory, "parent.cjs");
    writeFileSync(worker, `
      const fs = require('node:fs');
      const writes = ${JSON.stringify(writes)};
      const ready = ${JSON.stringify(ready)};
      fs.appendFileSync(writes, '.');
      fs.writeFileSync(ready, 'ready');
      const timer = setInterval(() => {
        if (!fs.existsSync(ready)) return clearInterval(timer);
        fs.appendFileSync(writes, '.');
      }, 20);
      setTimeout(() => clearInterval(timer), 30_000).unref();
    `);
    // Keep fixture cleanup independent of the executor even when a regression
    // leaves the synthetic descendants alive and holding their working directory.
    writeFileSync(parent, `
      process.chdir(require('node:os').tmpdir());
      require('node:child_process').spawn(process.execPath, [${JSON.stringify(worker)}], { stdio: 'inherit' });
    `);
    const command = path.join(directory, process.platform === "win32" ? "npm.cmd" : "npm");
    writeFileSync(command, process.platform === "win32" ? `@echo off\r\n"${process.execPath}" "${parent}"\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${parent}"\n`);
    if (process.platform !== "win32") chmodSync(command, 0o755);
    const controller = new AbortController();
    const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
    environment.PATH = directory + path.delimiter + process.env.PATH;
    const execution = executeStep({ command: "npm", args: ["ci"] }, directory, environment, { signal: controller.signal });
    let outcome: unknown;
    try {
      const deadline = Date.now() + 10_000;
      while (!existsSync(ready) && Date.now() < deadline) await delay(10);
      expect(existsSync(ready)).toBe(true);
      const started = readFileSync(writes).length;
      // A busy test runner may observe readiness after earlier writes. Only writes
      // after the awaited stop returns violate the cancellation contract.
      await delay(1250);
      expect(readFileSync(writes).length).toBeGreaterThan(started);
    } finally {
      // Windows runners can provide a PATH without System32. The controller
      // must still stop the tree, independent of command lookup on PATH.
      const previousPath = process.env.PATH;
      try {
        if (process.platform === "win32") process.env.PATH = directory;
        controller.abort();
      } finally {
        if (previousPath === undefined) delete process.env.PATH;
        else process.env.PATH = previousPath;
      }
      outcome = await execution;
    }
    expect(outcome).toEqual({ exitCode: null, signal: "SIGTERM" });
    const stopped = readFileSync(writes, "utf8");
    expect(stopped.length).toBeGreaterThanOrEqual(2);
    await delay(1200);
    expect(readFileSync(writes, "utf8")).toBe(stopped);
  });
}, 15_000);

it("keeps CI evidence for failed jobs and uploads a release only after successful verification", () => {
  const workflow = readFileSync(".github/workflows/quality.yml", "utf8");
  expect(workflow).toContain("node scripts/ci/verify.mjs");
  expect(workflow).toMatch(/if: always\(\)[\s\S]*?path: dist\/verification\.json/);
  expect(workflow).toMatch(/if: success\(\)[\s\S]*?path: \|\s+dist\/Billing\.zip\s+dist\/Billing\.zip\.sha256/);
});
