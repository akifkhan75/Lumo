import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import * as tokenStorage from './tokenStorage';

/**
 * The cancel PIN and its second PIN (DET-8, docs/specs/DURESS.md). Pure but for storage.
 *
 * Both are checked ON THE PHONE, with no network and no account, because a cancel must work offline and signed out. Neither PIN ever leaves the phone;
 * only the stored verifiers (salted PBKDF2) are kept, in the keystore. A 4 to 8 digit PIN is a UI gate, not a cryptographic secret: anyone who could
 * read the keystore could brute-force it, and the doc says so.
 *
 * Nothing here, in a label, a log or a message, says which PIN is which. The setup screen is the only place that does.
 */
export const PIN_MIN = 4;
export const PIN_MAX = 8;
const ITERATIONS = 10_000;
const enc = new TextEncoder();

const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => Uint8Array.from((h.match(/.{2}/g) ?? []).map(x => parseInt(x, 16)));

export const isValidPin = (pin: string): boolean => new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin);

/** A salt only needs to be unique per phone, not secret. */
const newSalt = (): string => toHex(Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256)));

export function hashPin(pin: string, saltHex: string): string {
  return toHex(pbkdf2(sha256, enc.encode(pin), fromHex(saltHex), { c: ITERATIONS, dkLen: 32 }));
}

/** Compares without stopping at the first difference, so how long it takes says nothing about how much matched. */
function sameHash(x: string, y: string): boolean {
  if (x.length !== y.length) return false;
  let differences = 0;
  for (let i = 0; i < x.length; i++) differences += x.charCodeAt(i) === y.charCodeAt(i) ? 0 : 1; // every character, always: no early exit
  return differences === 0;
}

export type Verifier = { v: 1; salt: string; a: string; b: string };
export type PinResult = 'first' | 'second' | 'wrong';

/**
 * Which PIN was entered. ONE hash is computed whatever was typed and then compared with BOTH stored verifiers, so the work is the same for the
 * first PIN, the second and a wrong one. (A person watching cannot see this; a timing side channel on the device is the thing guarded against.)
 */
export function checkPin(entered: string, verifier: Verifier): PinResult {
  const h = hashPin(entered, verifier.salt);
  const first = sameHash(h, verifier.a);
  const second = sameHash(h, verifier.b);
  return first ? 'first' : second ? 'second' : 'wrong';
}

export function makeVerifier(first: string, second: string): Verifier {
  const salt = newSalt();
  return { v: 1, salt, a: hashPin(first, salt), b: hashPin(second, salt) };
}

export type SetupProblem = 'FORMAT' | 'SAME' | null;
/** Both must be 4 to 8 digits and they must differ: two identical PINs would make the second one cancel for real. */
export function setupProblem(first: string, second: string): SetupProblem {
  if (!isValidPin(first) || !isValidPin(second)) return 'FORMAT';
  return first === second ? 'SAME' : null;
}

// What the press path reads without waiting on storage: a press must never wait for the keystore.
let cachedSet = false;
export const cancelPinIsSet = (): boolean => cachedSet;
export async function primeCancelPin(): Promise<void> {
  try { cachedSet = (await tokenStorage.loadCancelVerifier()) !== null; } catch { cachedSet = false; }
}
export async function loadVerifier(): Promise<Verifier | null> {
  try { return await tokenStorage.loadCancelVerifier(); } catch { return null; }
}
export async function saveVerifier(v: Verifier): Promise<void> { await tokenStorage.saveCancelVerifier(v); cachedSet = true; }
export async function clearVerifier(): Promise<void> { await tokenStorage.clearCancelVerifier(); cachedSet = false; }
