import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join } from 'path';
import { brand, emergency, TAGLINE } from '../theme/brand';

const root = join(__dirname, '..');
const repo = join(root, '..', '..');
const read = (p: string) => readFileSync(p, 'utf8');

const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
const lum = (hex: string) => { const h = hex.replace('#', ''); return 0.2126 * lin(parseInt(h.slice(0, 2), 16)) + 0.7152 * lin(parseInt(h.slice(2, 4), 16)) + 0.0722 * lin(parseInt(h.slice(4, 6), 16)); };
const contrast = (a: string, b: string) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Every .ts/.tsx under the UI folders, excluding tests. */
function uiFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) out.push(p); } };
  walk(join(root, 'components'));
  for (const f of ['App.tsx', 'App.styled.ts', 'constants.tsx']) out.push(join(root, f));
  return out;
}

describe('brand colours match the vector masters', () => {
  const fills = (file: string) => [...read(join(repo, 'branding', file)).matchAll(/<path id="(\w+)" fill="(#[0-9A-Fa-f]{6})"/g)].reduce<Record<string, string>>((m, x) => ({ ...m, [x[1]]: x[2].toUpperCase() }), {});
  it('the full-colour mark uses ink, the light teal and amber', () => {
    expect(fills('lumo-mark.svg')).toEqual({ ribbon: brand.ink, leaf: brand.tealLight.toUpperCase(), sun: brand.amber });
  });
  it('the on-dark mark uses the on-dark teal and amber', () => {
    expect(fills('lumo-mark-on-dark.svg')).toEqual({ ribbon: brand.tealOnDark.toUpperCase(), leaf: brand.tealOnDark.toUpperCase(), sun: brand.amber });
  });
  it('the app config uses the same ink and teal', () => {
    const cfg = JSON.parse(read(join(root, 'app.json'))).expo;
    expect(cfg.android.adaptiveIcon.backgroundColor.toUpperCase()).toBe(brand.ink);
    const splash = cfg.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];
    expect(splash.backgroundColor.toUpperCase()).toBe(brand.ink);
    const notif = cfg.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-notifications')[1];
    expect(notif.color.toUpperCase()).toBe(brand.teal);
  });
});

describe('contrast: the rules that keep the brand readable (WCAG AA is 4.5:1 for text, 3:1 for icons and borders)', () => {
  it('states the brand\'s own colours do NOT pass on white, so they are never text or an icon there', () => {
    expect(contrast(brand.teal, brand.white)).toBeLessThan(3);
    expect(contrast(brand.amber, brand.white)).toBeLessThan(2);
  });
  it('but pass as fills with ink text, and on ink', () => {
    expect(contrast(brand.ink, brand.teal)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.ink, brand.amber)).toBeGreaterThanOrEqual(7);
    expect(contrast(brand.teal, brand.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.tealOnDark, brand.ink)).toBeGreaterThanOrEqual(7);
    expect(contrast(brand.amber, brand.ink)).toBeGreaterThanOrEqual(7);
  });
  it('the deep teal does the old blue\'s jobs on white and on its tint', () => {
    expect(contrast(brand.white, brand.tealDeep)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.tealDeep, brand.white)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.tealDeep, brand.tealTint)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.tealDeeper, brand.white)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.white, brand.deepTeal)).toBeGreaterThanOrEqual(7);
    expect(contrast(brand.white, brand.inkSoft)).toBeGreaterThanOrEqual(7);
  });
  it('the text greys pass on white and on the surface', () => {
    for (const c of [brand.text, brand.textMuted, brand.textSecondary]) {
      expect(contrast(c, brand.white)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c, brand.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the disabled grey is flagged as not for words that matter', () => {
    expect(contrast(brand.textDisabled, brand.white)).toBeLessThan(3);
  });
});

describe('the UI uses the brand, and the emergency stays red', () => {
  it('none of the old palette is left in the UI (the blue family, the old greens, the stock greys, the old yellows)', () => {
    const banned = ['#1e3a8a', '#eff6ff', '#4f46e5', '#312e81', '#0891b2', '#16a34a', '#047857', '#fde047', '#fbbf04', '#facc15', '#1f2937', '#111827', '#0f172a', '#374151', '#4b5563', '#6b7280', '#9ca3af'];
    const offenders: string[] = [];
    for (const f of uiFiles()) {
      const src = read(f).toLowerCase();
      for (const b of banned) if (src.includes(b)) offenders.push(`${f.replace(root, '')}: ${b}`);
    }
    expect(offenders).toEqual([]);
  });
  it('the emergency screen, the "Are you OK?" prompt and the SOS control keep their reds', () => {
    expect(emergency).toEqual({ red: '#DC2626', redDark: '#B91C1C', redDeep: '#7F1D1D' });
    expect(read(join(root, 'components', 'EmergencyModal.tsx'))).toMatch(/#dc2626/i);
    expect(read(join(root, 'components', 'EmergencyModal.tsx'))).toMatch(/#7f1d1d/i);
    expect(read(join(root, 'components', 'AreYouOkPrompt.tsx'))).toMatch(/#b91c1c/i);
    expect(read(join(root, 'App.styled.ts'))).toMatch(/#(dc2626|ef4444|b91c1c)/i);
  });
  it('no brand colour is used for the emergency signal itself', () => {
    const sos = read(join(root, 'components', 'EmergencyModal.tsx'));
    const callButton = sos.match(/background-color: #dc2626/gi) ?? [];
    expect(callButton.length).toBeGreaterThan(0);
  });
  it('the SOS icon on the red button is white: green on red is poor contrast and unreadable to red-green colour blindness', () => {
    const app = read(join(root, 'App.tsx'));
    expect(app).toContain('<IconSOS size={32} color="white" />');
    expect(app).not.toMatch(/<IconSOS[^>]*color="green"/);
    expect(contrast('#FFFFFF', emergency.red)).toBeGreaterThanOrEqual(4.5);
  });
  it('the tagline is the sheet\'s words', () => {
    expect(TAGLINE).toBe('Your light in the dark');
  });
});

describe('the app and web assets exist at the sizes the platforms need', () => {
  const dims = (p: string) => { const b = readFileSync(p); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colourType: b[25] }; };
  const brandDir = join(root, 'assets', 'brand');
  it('the iOS icon is 1024 square with NO alpha channel (the App Store rejects one)', () => {
    expect(dims(join(brandDir, 'icon.png'))).toEqual({ w: 1024, h: 1024, colourType: 2 });
    expect(dims(join(repo, 'apps', 'web', 'app', 'apple-icon.png'))).toMatchObject({ w: 180, h: 180, colourType: 2 });
  });
  it('the Android adaptive foreground and monochrome icons are 1024 square and transparent', () => {
    for (const f of ['adaptive-icon-foreground.png', 'adaptive-icon-monochrome.png']) expect(dims(join(brandDir, f))).toEqual({ w: 1024, h: 1024, colourType: 6 });
  });
  it('the notification icon is 96 square and transparent (Android draws it as a silhouette)', () => {
    expect(dims(join(brandDir, 'notification-icon.png'))).toEqual({ w: 96, h: 96, colourType: 6 });
  });
  it('every asset app.json points at exists', () => {
    const cfg = JSON.parse(read(join(root, 'app.json'))).expo;
    const paths = [cfg.icon, cfg.android.adaptiveIcon.foregroundImage, cfg.android.adaptiveIcon.monochromeImage,
      ...cfg.plugins.filter((p: unknown) => Array.isArray(p)).map((p: [string, Record<string, string>]) => p[1].icon ?? p[1].image).filter(Boolean)];
    expect(paths.length).toBeGreaterThanOrEqual(5);
    for (const p of paths) expect(existsSync(join(root, p))).toBe(true);
  });
  it('the stock onboarding photo is gone and nothing refers to it', () => {
    expect(existsSync(join(root, 'assets', 'images', 'onboarding_hero.jpg'))).toBe(false);
    for (const f of uiFiles()) expect(read(f)).not.toContain('onboarding_hero');
  });
});
