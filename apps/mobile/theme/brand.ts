/**
 * Lumo's brand colours, from the identity sheet (docs/gtm/BRANDING.md). The vector masters are in /branding; this file is the one place the app's colours are named.
 *
 * Read the CONTRAST column before using a colour. The brand's own teal and amber do not pass on white, so they are FILLS (with ink text on them) or sit on ink, never text or an icon on white:
 *   brand teal on white 2.76:1 (fails)   ink on teal 6.64:1   teal on ink 6.64:1
 *   brand amber on white 1.68:1 (fails)  ink on amber 10.93:1  amber on ink 10.93:1
 * `tealDeep` does the jobs the old blue did (buttons with white text, links, icons on white): 5.22:1 on white.
 *
 * EMERGENCY RED IS NOT A BRAND COLOUR AND DOES NOT CHANGE. The brand has no red, and an SOS, a countdown and an alarm must stay unmistakably red for anyone, including a person who
 * has never seen the app. A safety signal never takes the brand's palette.
 */
export const brand = {
  // From the sheet.
  ink: '#041623',
  teal: '#35AE8E',
  tealLight: '#4EBFA0',
  tealOnDark: '#41B999',
  amber: '#FEBD12',
  white: '#FFFFFF',

  // Derived for use on light surfaces (contrast against white in the comment).
  tealDeep: '#1F7A64', // 5.22:1
  tealDeeper: '#17705A', // 6.00:1, for text and "on" states
  tealTint: '#E8F6F2', // a light surface for teal strips; tealDeep text on it is 4.69:1
  inkSoft: '#0A2030', // a surface a step lighter than ink
  deepTeal: '#0E3B43', // a dark teal surface (Practice), white on it 12.17:1

  // Neutrals, tinted toward ink so greys sit with the brand.
  text: '#2B3E4E', // 11.04:1 on white
  textMuted: '#44586A', // 7.37:1
  textSecondary: '#5A6D7D', // 5.36:1
  textDisabled: '#91A3B0', // 2.60:1: for disabled or decorative only, never for words that matter
  border: '#DDE6EB',
  borderStrong: '#CCD8DF',
  surface: '#F1F5F6',
  surfaceRaised: '#F7FAFA',
} as const;

/** The emergency palette. Deliberately outside the brand and never remapped. */
export const emergency = {
  red: '#DC2626',
  redDark: '#B91C1C',
  redDeep: '#7F1D1D',
} as const;

/** The line under the logo on the sheet. Set in capitals with wide tracking, never as a claim of protection. */
export const TAGLINE = 'Your light in the dark';
