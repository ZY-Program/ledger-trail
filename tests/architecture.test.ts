import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = path.resolve("src");
function files(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? files(file) : /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

it("enforces the four production boundaries instead of trusting directory names", () => {
  const violations: string[] = [];
  for (const file of files(root)) {
    const name = path.relative(root, file).replaceAll("\\", "/");
    const text = readFileSync(file, "utf8");
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const node of tree.statements) {
      if ((!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
      const specifier = node.moduleSpecifier.text;
      if (!specifier.startsWith("@/")) continue;
      const from = name.split("/")[0];
      const to = specifier.slice(2).split("/")[0];
      if ((from === "domain" && to !== "domain") ||
        (from === "infrastructure" && ["application", "presentation", "app"].includes(to)) ||
        (from === "application" && ["presentation", "app"].includes(to)) ||
        (["app", "presentation"].includes(from) && to === "infrastructure") ||
        (text.startsWith("\"use client\"") && ["application", "infrastructure"].includes(to))) {
        violations.push(`${name} -> ${specifier}`);
      }
    }
    if (name.startsWith("application/") && /\.(?:prepare|exec)\s*\(/.test(text)) violations.push(`${name}: direct SQL`);
    if (name.startsWith("domain/") && /process\.env|node:(?:fs|sqlite)|next\//.test(text)) violations.push(`${name}: side effects`);
  }
  expect(violations).toEqual([]);
});

it("keeps tests and tooling versionable and prevents old flow field names", () => {
  const ignore = readFileSync(".gitignore", "utf8");
  for (const token of ["test.ts", "tests/", "scripts/", "vitest.config", "playwright.config"]) expect(ignore).not.toContain(token);
  const forbidden = ["source_type", "flow_category", "flowCategory", "FlowCategory", "flow-category"];
  const violations = files(root).flatMap(file => {
    const source = readFileSync(file, "utf8");
    return forbidden.filter(token => source.includes(token)).map(token => `${file}: ${token}`);
  });
  expect(violations).toEqual([]);
});

it("declares every active migration and its new workflow columns in the ORM schema", () => {
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
  const migrationFiles = readdirSync("drizzle").filter(name => /^\d+.*\.sql$/.test(name)).sort();
  expect(journal.entries.map((entry: { tag: string }) => entry.tag + ".sql")).toEqual(migrationFiles);
  const schema = readFileSync("src/infrastructure/sqlite/schema.ts", "utf8");
  for (const column of ["import_workflows", "expires_at", "mapping_key"]) expect(schema).toContain(`"${column}"`);
});
