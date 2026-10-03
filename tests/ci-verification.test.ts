import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

it("stops the real command's descendant processes before reporting an interruption", async () => {
  const { executeStep } = await loadRunner();
  await fixture(async directory => {
    const ready = path.join(directory, "ready");
    const unexpectedWrite = path.join(directory, "unexpected-write");
    const worker = path.join(directory, "worker.cjs");
    const parent = path.join(directory, "parent.cjs");
    writeFileSync(worker, `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(ready)}, 'ready'); setTimeout(() => fs.writeFileSync(${JSON.stringify(unexpectedWrite)}, 'continued'), 1000);`);
    writeFileSync(parent, `require('node:child_process').spawn(process.execPath, [${JSON.stringify(worker)}], { stdio: 'inherit' }); setInterval(() => {}, 1000);`);
    const command = path.join(directory, process.platform === "win32" ? "npm.cmd" : "npm");
    writeFileSync(command, process.platform === "win32" ? `@echo off\r\n"${process.execPath}" "${parent}"\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${parent}"\n`);
    if (process.platform !== "win32") chmodSync(command, 0o755);
    const controller = new AbortController();
    const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
    environment.PATH = directory + path.delimiter + process.env.PATH;
    const execution = executeStep({ command: "npm", args: ["ci"] }, directory, environment, { signal: controller.signal });
    try {
      for (let attempt = 0; attempt < 200 && !existsSync(ready); attempt++) await delay(10);
      expect(existsSync(ready)).toBe(true);
    } finally { controller.abort(); }
    expect(await execution).toEqual({ exitCode: null, signal: "SIGTERM" });
    await delay(1200);
    expect(existsSync(unexpectedWrite)).toBe(false);
  });
});

it("keeps CI evidence for failed jobs and uploads a release only after successful verification", () => {
  const workflow = readFileSync(".github/workflows/quality.yml", "utf8");
  expect(workflow).toContain("node scripts/ci/verify.mjs");
  expect(workflow).toMatch(/if: always\(\)[\s\S]*?path: dist\/verification\.json/);
  expect(workflow).toMatch(/if: success\(\)[\s\S]*?path: \|\s+dist\/Billing\.zip\s+dist\/Billing\.zip\.sha256/);
});
