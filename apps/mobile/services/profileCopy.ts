/**
 * How old a shared medical value is, in words (PRO-6, rule 7). The owner typed it and Lumo checks none of it, so the contact is told when it was
 * entered, and a value that may have gone stale says so. A value with no known date says that too, rather than looking fresh.
 */
export const STALE_AFTER_DAYS = 183;
const DAY = 86_400_000;

export function enteredText(enteredAt: string | null, now: Date = new Date()): string {
  if (!enteredAt) return 'Date entered not known: check it is still right.';
  const days = Math.floor((now.getTime() - Date.parse(enteredAt)) / DAY);
  if (days < 1) return 'Entered today.';
  if (days < STALE_AFTER_DAYS) return `Entered ${days === 1 ? '1 day' : `${days} days`} ago.`;
  const months = Math.floor(days / 30.4);
  return `Last updated ${months} months ago: it may be out of date. Check it is still right.`;
}

/**
 * The owner's own prompt (PRO-6 rule 7): a saved value not changed or confirmed for six months, or whose date is not known, is asked about.
 * Null when there is nothing to ask: the value is empty, or recent.
 */
export function recheckText(label: string, value: string, enteredAt: string | null | undefined, now: Date = new Date()): string | null {
  if (!value.trim()) return null;
  if (!enteredAt) return `${label}: we don't know when you last checked this. Is it still right?`;
  const days = Math.floor((now.getTime() - Date.parse(enteredAt)) / DAY);
  if (days < STALE_AFTER_DAYS) return null;
  return `${label}: you last checked this ${Math.floor(days / 30.4)} months ago. Is it still right?`;
}
