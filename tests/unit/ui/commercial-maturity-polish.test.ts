import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const UI_SCAN_DIRS = [
  "src/components",
  "src/modules/retail/components",
  "src/modules/billing/components",
  "src/app/(tenant)/dashboard",
  "src/app/(platform)/admin",
];

function collectTsxFiles(relDir: string): string[] {
  const fullDir = path.join(ROOT, relDir);
  if (!fs.existsSync(fullDir)) return [];

  const results: string[] = [];
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(fullDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(path.join(relDir, entry.name)));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("Commercial UI Maturity & Visual Polish Regressions", () => {
  it("preserva metadata e favicon oficiais em src/app/layout.tsx", () => {
    const layoutSource = fs.readFileSync(
      path.join(ROOT, "src/app/layout.tsx"),
      "utf8"
    );
    expect(layoutSource).toContain("DevEssent Platform");
    expect(layoutSource).toContain("/images/brand/devessent-symbol-dark.png");
  });

  it("não utiliza tokens Tailwind inexistentes (border-border, divide-border, surface-card, brand-primary)", () => {
    const files = UI_SCAN_DIRS.flatMap(collectTsxFiles);
    const forbidden = /\b(border-border|divide-border|bg-surface-card|surface-card|text-brand-primary|ring-brand-primary|border-brand-primary)\b/;
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (forbidden.test(content)) {
        violations.push(path.relative(ROOT, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it("não combina bg-accent com text-white (quebra contraste no Dark Mode)", () => {
    const files = UI_SCAN_DIRS.flatMap(collectTsxFiles);
    const contrastBug = /(bg-accent[^\r\n"']*text-white|text-white[^\r\n"']*bg-accent)/;
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (contrastBug.test(content)) {
        violations.push(path.relative(ROOT, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it("não utiliza window.confirm nativo nas interfaces comerciais e administrativas", () => {
    const files = [
      ...collectTsxFiles("src/modules/retail/components"),
      ...collectTsxFiles("src/components"),
    ];
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (/\bwindow\.confirm\s*\(/.test(content)) {
        violations.push(path.relative(ROOT, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it("não expõe jargão técnico interno em telas comerciais e administrativas", () => {
    const files = UI_SCAN_DIRS.flatMap(collectTsxFiles);
    const jargon =
      /(Fluxo B|Fluxo C|Zero PII|Supabase Storage|fail-closed|Fail-Closed|governança RBAC|Bloqueadas via RLS|protegidos por RLS|via RLS)/;
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (jargon.test(content)) {
        violations.push(path.relative(ROOT, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it("mantém atributos de acessibilidade em ConfirmationDialog e cabeçalhos de tabela", () => {
    const dialogSrc = fs.readFileSync(
      path.join(ROOT, "src/components/ui/confirmation-dialog.tsx"),
      "utf8"
    );
    expect(dialogSrc).toContain("aria-describedby={descId}");
    expect(dialogSrc).toContain("closedby");
    expect(dialogSrc).toContain('dialog.returnValue = ""');

    const membersSrc = fs.readFileSync(
      path.join(ROOT, "src/components/dashboard/members-manager.tsx"),
      "utf8"
    );
    expect(membersSrc).toContain('<th scope="col"');

    const tenantsSrc = fs.readFileSync(
      path.join(ROOT, "src/components/admin/tenants-manager.tsx"),
      "utf8"
    );
    expect(tenantsSrc).toContain('<th scope="col"');
  });
});
