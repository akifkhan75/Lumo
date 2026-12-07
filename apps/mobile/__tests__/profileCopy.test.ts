import { enteredText, recheckText } from '../services/profileCopy';

const now = new Date('2026-12-07T12:00:00Z');
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe('how old a shared medical value is, in words', () => {
  it('says when it is recent', () => {
    expect(enteredText(ago(0), now)).toBe('Entered today.');
    expect(enteredText(ago(1), now)).toBe('Entered 1 day ago.');
    expect(enteredText(ago(40), now)).toBe('Entered 40 days ago.');
  });
  it('after six months warns that it may be out of date', () => {
    expect(enteredText(ago(182), now)).toMatch(/^Entered 182 days ago/);
    expect(enteredText(ago(200), now)).toMatch(/may be out of date/);
    expect(enteredText(ago(400), now)).toContain('13 months ago');
  });
  it('an unknown date is said, never shown as fresh', () => {
    expect(enteredText(null, now)).toContain('not known');
  });
});

describe('the owner\'s re-check prompt', () => {
  it('asks about an old value, an unknown date, and not about a recent or empty one', () => {
    expect(recheckText('Blood type', 'O+', ago(10), now)).toBeNull();
    expect(recheckText('Blood type', '', ago(900), now)).toBeNull();
    expect(recheckText('Allergies', 'nuts', ago(400), now)).toContain('13 months ago');
    expect(recheckText('Allergies', 'nuts', null, now)).toContain("don't know when");
    expect(recheckText('Allergies', 'nuts', undefined, now)).toContain("don't know when");
  });
});
