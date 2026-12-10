/**
 * Import safety places from a JSON file (PREV-4).
 *
 *   pnpm --filter api places:import <file.json> [--dry-run]
 *
 * The file is an array of { name, kind, latitude, longitude, tier, source, verifiedAt? }. Every entry is checked (src/safety-places/tiers.ts: official and partner entries need a source AND a verifiedAt date); if ANY entry is invalid
 * nothing is written and each problem is listed. A script and not an endpoint on purpose: no app user can add a place. Lumo ships NO place data: the file must come from a source you can name, and that name is stored with every row. Writes an AuditLog entry.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { entryProblems } from '../src/safety-places/tiers';

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) { console.error('Usage: places:import <file.json> [--dry-run]'); process.exitCode = 2; return; }
  let entries: unknown;
  try { entries = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error('The file is not valid JSON.'); process.exitCode = 1; return; }
  if (!Array.isArray(entries) || entries.length === 0) { console.error('The file must be a non-empty JSON array.'); process.exitCode = 1; return; }
  const problems = entries.flatMap((e, i) => entryProblems(e ?? {}).map((p) => `entry ${i}: ${p}`));
  if (problems.length) { console.error(`Nothing imported. ${problems.length} problem(s):\n${problems.join('\n')}`); process.exitCode = 1; return; }
  if (args.includes('--dry-run')) { console.log(JSON.stringify({ dryRun: true, wouldImport: entries.length })); return; }
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.safetyPlace.createMany({ data: (entries as Array<Record<string, unknown>>).map((e) => ({ name: String(e.name).trim(), kind: String(e.kind), latitude: e.latitude as number, longitude: e.longitude as number, tier: String(e.tier), source: String(e.source).trim(), verifiedAt: e.verifiedAt ? new Date(String(e.verifiedAt)) : null })) });
      await tx.auditLog.create({ data: { actorId: null, action: 'safety-places.import', subjectType: 'SafetyPlace', subjectId: 'batch', metadata: { count: entries.length, file: file.split('/').pop() } } });
    });
    console.log(JSON.stringify({ imported: entries.length }));
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'error'); process.exit(1); });
