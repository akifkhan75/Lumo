/**
 * Switch a feature, or stage its rollout, without an app release (PLAT-6, docs/specs/KILL_SWITCH.md).
 *
 *   pnpm --filter api flag:set <key> off  --reason "false-positive storm"
 *   pnpm --filter api flag:set <key> on   --percent 10 --reason "first stage"
 *   pnpm --filter api flag:set <key> on                       (back to 100%)
 *   pnpm --filter api flag:set --list
 *
 * Only keys in src/flags/registry.ts. It is a script, not an endpoint, on purpose: nothing reachable over the network can switch a
 * feature. Every change is written to the AuditLog (action `flag.changed`). Needs DATABASE_URL.
 */
import { PrismaClient } from '@prisma/client';
import { FLAG_KEYS, isFlagKey } from '../src/flags/registry';

async function main() {
  const args = process.argv.slice(2);
  const prisma = new PrismaClient();
  try {
    if (args.includes('--list')) {
      const rows = await prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
      console.log(JSON.stringify({ registered: FLAG_KEYS, overrides: rows }, null, 2));
      return;
    }
    const [key, state] = args;
    const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
    if (!key || !isFlagKey(key) || (state !== 'on' && state !== 'off')) {
      console.error(`Usage: flag:set <${FLAG_KEYS.join('|')}> <on|off> [--percent 0-100] [--reason "..."]  |  flag:set --list`);
      process.exitCode = 2;
      return;
    }
    const percent = opt('--percent') === undefined ? 100 : Number(opt('--percent'));
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) { console.error('--percent must be a whole number from 0 to 100'); process.exitCode = 2; return; }
    const reason = opt('--reason') ?? null;
    await prisma.$transaction([
      prisma.featureFlag.upsert({ where: { key }, create: { key, enabled: state === 'on', rolloutPercent: percent, reason }, update: { enabled: state === 'on', rolloutPercent: percent, reason } }),
      prisma.auditLog.create({ data: { actorId: null, action: 'flag.changed', subjectType: 'FeatureFlag', subjectId: key, metadata: { enabled: state === 'on', rolloutPercent: percent, reason } } }),
    ]);
    console.log(`${key}: ${state}${state === 'on' ? ` at ${percent}%` : ''}${reason ? ` (${reason})` : ''}`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
