#!/usr/bin/env node
/**
 * Renders every raster brand asset from the vector masters in /branding (docs/gtm/BRANDING.md). Re-run after changing a master:
 *
 *   node scripts/build-brand-assets.mjs
 *
 * Needs `sharp` (already a transitive dependency of Expo in this repo). The outputs are committed, so CI and EAS do not run this.
 * Sizes and safe zones follow the platform rules: iOS wants a square with no transparency; Android adaptive icons are cropped to a circle-ish mask, so the mark stays inside the
 * central 66%; the Android notification icon must be a single-colour silhouette on transparent.
 */
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
let sharp;
try { sharp = require('sharp'); } catch { console.error('sharp is not installed: run `pnpm install` first.'); process.exit(1); }

export const BRAND = { ink: '#041623', teal: '#35AE8E', tealLight: '#4EBFA0', tealOnDark: '#41B999', amber: '#FEBD12', white: '#FFFFFF' };

const { ink, tealOnDark, amber, white } = BRAND;
const root = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(root, 'branding', f), 'utf8');
const shapes = (src) => ['ribbon', 'leaf', 'sun'].map((id) => ({ id, d: src.match(new RegExp(`<path id="${id}" [^>]*d="([^"]+)"`))[1], fill: src.match(new RegExp(`<path id="${id}" fill="(#[0-9A-Fa-f]{6})"`))[1] }));
const MARK_BOX = { x: 377, y: 319, w: 841, h: 1060 };

/** The mark placed on a square canvas, `height` px tall and optically centred. `colors` overrides the fills; `bg` is a colour or null (transparent). */
function markOnCanvas({ size, height, colors, bg, round }) {
  const s = height / MARK_BOX.h;
  const w = MARK_BOX.w * s;
  const tx = (size - w) / 2;
  const ty = (size - height) / 2;
  const src = shapes(read('lumo-mark.svg'));
  const body = src.map((p, i) => `<path fill="${colors ? colors[i] : p.fill}" fill-rule="evenodd" d="${p.d}"/>`).join('');
  const rect = bg ? `<rect width="${size}" height="${size}" ${round ? `rx="${size * round}"` : ''} fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${rect}<g transform="translate(${tx} ${ty}) scale(${s}) translate(${-MARK_BOX.x} ${-MARK_BOX.y})">${body}</g></svg>`;
}

/** `opaque`: no alpha channel at all (an iOS app icon with one is rejected by the App Store). */
const png = async (svg, out, size, opaque = false) => { let img = sharp(Buffer.from(svg)).resize(size, size); if (opaque) img = img.flatten({ background: ink }).removeAlpha(); await img.png({ compressionLevel: 9 }).toFile(out); console.log('wrote', out.replace(root, '')); };
const pngFromFile = async (file, out, width) => { await sharp(join(root, 'branding', file), { density: 300 }).resize({ width }).png({ compressionLevel: 9 }).toFile(out); console.log('wrote', out.replace(root, '')); };

const onDark = [tealOnDark, tealOnDark, amber];
const allWhite = [white, white, white];

const mobile = join(root, 'apps/mobile/assets/brand');
const web = join(root, 'apps/web/app');
mkdirSync(mobile, { recursive: true });

// App icon: the dark tile, full bleed (iOS rounds it, so no transparency and no corners drawn).
await png(markOnCanvas({ size: 1024, height: 600, colors: onDark, bg: ink }), join(mobile, 'icon.png'), 1024, true);
// Android adaptive icon: the mark alone inside the 66% safe zone; the ink background colour is set in app.json.
await png(markOnCanvas({ size: 1024, height: 520, colors: onDark, bg: null }), join(mobile, 'adaptive-icon-foreground.png'), 1024);
// Android 13 themed icon: one-colour silhouette (the system tints it).
await png(markOnCanvas({ size: 1024, height: 520, colors: allWhite, bg: null }), join(mobile, 'adaptive-icon-monochrome.png'), 1024);
// Splash: the mark on transparent (the ink background is set in app.json).
await png(markOnCanvas({ size: 1024, height: 760, colors: onDark, bg: null }), join(mobile, 'splash-icon.png'), 1024);
// Android notification small icon: white silhouette on transparent, as the platform requires.
await png(markOnCanvas({ size: 96, height: 80, colors: allWhite, bg: null }), join(mobile, 'notification-icon.png'), 96);
// In-app marks and lockups (displayed at a fraction of this size, so they stay sharp at 3x).
await png(markOnCanvas({ size: 768, height: 740, bg: null }), join(mobile, 'mark.png'), 768);
await png(markOnCanvas({ size: 768, height: 740, colors: onDark, bg: null }), join(mobile, 'mark-on-dark.png'), 768);
await pngFromFile('lumo-lockup.svg', join(mobile, 'lockup.png'), 1200);
await pngFromFile('lumo-lockup-on-dark.svg', join(mobile, 'lockup-on-dark.png'), 1200);

// Web (the journey page a contact opens): favicon and Apple touch icon, from the dark tile.
await png(markOnCanvas({ size: 512, height: 300, colors: onDark, bg: ink, round: 0.22 }), join(web, 'icon.png'), 512);
await png(markOnCanvas({ size: 180, height: 106, colors: onDark, bg: ink }), join(web, 'apple-icon.png'), 180, true);
// The lockups as static SVG for the web page (it picks the light or dark one from the viewer's setting).
mkdirSync(join(root, 'apps/web/public'), { recursive: true });
for (const f of ['lumo-lockup.svg', 'lumo-lockup-on-dark.svg']) { copyFileSync(join(root, 'branding', f), join(root, 'apps/web/public', f)); console.log('copied apps/web/public/' + f); }
console.log('done');
