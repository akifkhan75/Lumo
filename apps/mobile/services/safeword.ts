import * as SecureStore from 'expo-secure-store';
import { normalize, validateSafeword } from '@lumo/safety-domain';

/**
 * The person's safeword (DET-6, docs/specs/SPEECH_TRIGGERS.md). It lives ONLY on this phone, in the keychain/keystore: it is never sent to the server, never logged, and not in any
 * backup Lumo controls. (It has to be readable, not hashed: the phone compares it with what it hears.) A stored word that no longer passes validation is treated as none.
 * Nothing here may throw or hang: a storage fault means "no safeword", which is the safe direction (the trigger is simply off).
 */
const KEY = 'lumo.safeword';
const READ_TIMEOUT_MS = 1500;

let current: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export const safewordStore = {
  get: (): string | null => current,
  isLoaded: (): boolean => loaded,
  subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; },

  async load(): Promise<string | null> {
    try {
      const raw = await Promise.race([SecureStore.getItemAsync(KEY), new Promise<null>(r => setTimeout(() => r(null), READ_TIMEOUT_MS))]);
      current = raw && validateSafeword(raw).ok ? normalize(raw) : null;
    } catch {
      current = null;
    }
    loaded = true;
    emit();
    return current;
  },

  /** Validates, then stores the NORMALISED word. Returns why not, in words the person can act on, or null on success. */
  async set(raw: string): Promise<string | null> {
    const check = validateSafeword(raw);
    if (!check.ok) return check.reason;
    const word = normalize(raw);
    try {
      await SecureStore.setItemAsync(KEY, word);
    } catch {
      return 'Your phone could not save it. Nothing was changed.';
    }
    current = word;
    emit();
    return null;
  },

  /** Removes it. If the phone cannot delete it, it says so and keeps listening for it, rather than claim it is off. */
  async clear(): Promise<string | null> {
    try {
      await SecureStore.deleteItemAsync(KEY);
    } catch {
      return 'Your phone could not remove it. It is still set.';
    }
    current = null;
    emit();
    return null;
  },
};
