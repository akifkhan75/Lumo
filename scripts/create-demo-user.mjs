#!/usr/bin/env node
/**
 * Creates a demo account on a running Lumo API, through the app's own signup and settings routes, with a STRONG RANDOM password that is printed once and stored nowhere.
 *
 *   node scripts/create-demo-user.mjs --api https://<your-api> [--email demo@lumo.example] [--backdate-days 10] [--service lumo-api]
 *
 * Why not the repo's `prisma db seed`? That seed uses a fixed, publicly documented password: fine for a throwaway local database, wrong for an internet-facing server.
 *
 * What it sets up (docs/engineering/DEPLOYMENT.md, "Demo account"):
 *  - the account itself and a name, blood type and allergies, entered the way the app enters them (so they are encrypted at rest like any other);
 *  - ONE contact, obviously fictional (a reserved test number) with NO consent record, so nothing can ever be sent to it: an SOS from the demo account alerts nobody;
 *  - its creation date moved back (default 10 days) THROUGH THE SERVER'S OWN DATABASE, because an account under 3 days old cannot report, confirm or flag a hazard (docs/specs/HAZARD_MODERATION.md)
 *    and a demo exists to try those. That moves one account past an anti-abuse rule on purpose: do not use this on an account you do not own.
 * It will not run without --api, so it cannot hit a server by accident. If the email is already taken it stops and says so (there is no password reset to fall back on).
 */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : fallback; };
const api = arg('api');
const email = arg('email', 'demo@lumo.example');
const days = Number(arg('backdate-days', '10'));
const service = arg('service', 'lumo-api');
if (!api || !/^https?:\/\//.test(api)) { console.error('Give the API explicitly: --api https://your-api (it will not guess).'); process.exit(2); }
if (!Number.isFinite(days) || days < 0 || days > 3650) { console.error('--backdate-days must be a number from 0 to 3650.'); process.exit(2); }

const password = randomBytes(18).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
const json = async (path, init) => {
  const res = await fetch(`${api.replace(/\/$/, '')}${path}`, init);
  let body = null; try { body = await res.json(); } catch { /* no body */ }
  return { status: res.status, body };
};

// 1. The account, by the same route the app uses.
const signup = await json('/api/v1/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'Demo User', name: 'Demo User', email, password }) });
if (signup.status === 409 || (signup.status === 400 && /exist|taken|already/i.test(JSON.stringify(signup.body)))) { console.error(`${email} already exists. Choose another --email: this script cannot recover an existing account's password.`); process.exit(1); }
if (signup.status !== 201 || !signup.body?.token) { console.error(`Signup failed (${signup.status}): ${JSON.stringify(signup.body)}`); process.exit(1); }
const token = signup.body.token;

// 2. Profile and one fictional contact, by the settings route (so encryption at rest is the app's own).
const settings = await json('/api/v1/settings', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ personalInfo: { fullName: 'Demo User', bloodType: 'O+', allergies: 'None' }, trustedContacts: [{ name: 'Demo Contact', phone: '+1 555 010 0100' }] }),
});
if (settings.status !== 200) { console.error(`Setting up the profile failed (${settings.status}): ${JSON.stringify(settings.body)}`); process.exit(1); }

// 3. Age the account, in the server's own database, from inside its container (the database has no public address). Idempotent, so a dropped connection is simply retried.
const js = `const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.updateMany({where:{email:${JSON.stringify(email)}},data:{createdAt:new Date(Date.now()-${days}*86400000)}}).then(r=>{console.log("AGED "+r.count);return p.$disconnect()});`;
let aged = false;
for (let attempt = 1; attempt <= 3 && !aged; attempt++) {
  const r = spawnSync('railway', ['ssh', '--service', service, '--', 'sh', '-c', `cd /repo/apps/api && node -e '${js.replace(/'/g, "'\\''")}'`], { encoding: 'utf8', timeout: 120_000 });
  aged = /AGED 1/.test(r.stdout ?? '');
  if (!aged) console.error(`(attempt ${attempt}: the connection to the server did not confirm the change${r.stderr ? `: ${r.stderr.trim().split('\n').pop()}` : ''})`);
}
if (!aged) { console.error('The account exists but could NOT be aged, so it cannot use the hazard report form for 3 days. Re-run the aging step or wait.'); }

// 4. Prove the credentials work, against the real login route.
const login = await json('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
if (login.status !== 200) { console.error(`Created, but logging in failed (${login.status}). Do not use these credentials.`); process.exit(1); }

console.log('');
console.log('Demo account ready. This password is shown ONCE and is stored nowhere:');
console.log(`  email:    ${email}`);
console.log(`  password: ${password}`);
console.log(`  aged:     ${aged ? `created ${days} days ago, so the hazard form works` : 'NO (see above)'}`);
