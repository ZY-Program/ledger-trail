import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const domainRoot = path.resolve("src/domain");
const modules = [
  "ledger/flow-display.ts", "reconciliation/bank-transfer-matcher.ts", "reconciliation/flow-pair-helpers.ts",
  "reconciliation/flow-pair-types.ts", "reconciliation/investment-flow-matcher.ts",
  "reconciliation/ordered-matcher.ts", "reconciliation/payment-method.ts", "reconciliation/platform-bank-flow-matcher.ts",
];

it.each(modules)("keeps %s within the pure domain dependency boundary", (name) => {
  const file = path.join(domainRoot, name);
  const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      expect(ts.isStringLiteral(node.moduleSpecifier)).toBe(true);
      const specifier = (node.moduleSpecifier as ts.StringLiteral).text;
      expect(specifier.startsWith("@/domain/") || specifier.startsWith(".")).toBe(true);
      const target = specifier.startsWith("@/domain/")
        ? path.resolve(domainRoot, specifier.slice("@/domain/".length))
        : path.resolve(path.dirname(file), specifier);
      expect(target.startsWith(domainRoot + path.sep)).toBe(true);
    }
    if (ts.isCallExpression(node)) {
      expect(node.expression.kind).not.toBe(ts.SyntaxKind.ImportKeyword);
      if (ts.isIdentifier(node.expression)) expect(node.expression.text).not.toBe("require");
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
});
