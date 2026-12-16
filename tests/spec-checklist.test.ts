// G21/D26: the planning checklist, the acceptance register and the issue list stay in step.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AREAS, REQUIREMENT_AREAS, loadInputs, renderRegisterAppendix, replaceAppendix } from '../scripts/spec-checklist.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { registry, issues, document } = await loadInputs(root);
const STATUSES = ['done', 'partly done', 'not done'];

describe('specification checklist', () => {
  it('assesses every mandatory requirement exactly once with a known status and area', () => {
    const rows = document.split('\n').filter(line => /^\| [DG]\d\d \| requirements\.json \|/.test(line)).map(line => line.split('|').map(cell => cell.trim()));
    const ids = rows.map(row => row[1]);
    expect(ids).toEqual(registry.requirements.map(row => row.id));
    for (const row of rows) {
      expect(STATUSES, row[1]).toContain(row[4]);
      expect(row[5]!.length, `${row[1]} needs evidence`).toBeGreaterThan(20);
    }
    for (const row of registry.requirements) expect(Object.keys(AREAS)).toContain(REQUIREMENT_AREAS[row.id]);
  });

  it('keeps the summary counts equal to the table', () => {
    const rows = document.split('\n').filter(line => /^\| [DG]\d\d \| requirements\.json \|/.test(line)).map(line => line.split('|').map(cell => cell.trim())[4]);
    for (const status of STATUSES) {
      const stated = document.match(new RegExp(`^\\| ${status} \\| (\\d+) \\|$`, 'm'));
      expect(Number(stated?.[1]), status).toBe(rows.filter(value => value === status).length);
    }
  });

  it('has a register appendix that matches requirements.json and issues.json', () => {
    // Run `node scripts/spec-checklist.mjs` after changing either register.
    expect(replaceAppendix(document, renderRegisterAppendix(registry, issues))).toBe(document);
    for (const row of registry.criteria) expect(document).toContain(`| ${row.id} | ${row.status} |`);
  });

  it('lists every KNOWN-ISSUES defect in the issue register and the other way round', async () => {
    const known = await readFile(`${root}docs/KNOWN-ISSUES.md`, 'utf8');
    const headings = [...known.matchAll(/^## (TCR-\d{3}):/gm)].map(match => match[1]);
    expect(issues.issues.map(issue => issue.id).sort()).toEqual([...new Set(headings)].sort());
  });

  it('refuses a checklist without the generated markers', () => {
    expect(() => replaceAppendix('# no markers', 'x')).toThrow(/markers/);
  });
});
