import { deviationMinutes, deviationNote, howFar, pickDestination } from '../services/destination';

describe('choosing a destination', () => {
  it('takes the first result that has coordinates, labelled with what the person typed', () => {
    expect(pickDestination('  12 Mall Road, Lahore ', [{}, { latitude: 31.55, longitude: 74.34 }, { latitude: 1, longitude: 2 }])).toEqual({ latitude: 31.55, longitude: 74.34, label: '12 Mall Road, Lahore' });
  });
  it('finds nothing for nothing typed, no results, or results without coordinates', () => {
    expect(pickDestination('   ', [{ latitude: 1, longitude: 2 }])).toBeNull();
    expect(pickDestination('x', [])).toBeNull();
    expect(pickDestination('x', null)).toBeNull();
    expect(pickDestination('x', [{ latitude: Number.NaN, longitude: 2 }])).toBeNull();
  });
  it('keeps the label short enough for the server', () => {
    expect(pickDestination('a'.repeat(300), [{ latitude: 1, longitude: 2 }])!.label).toHaveLength(120);
  });
  it('says how far it is, so a wrong match is seen, and says nothing with no position to measure from', () => {
    const d = { latitude: 33.7, longitude: 73.05, label: 'Home' };
    expect(howFar(d, { latitude: 33.7 + 0.0045, longitude: 73.05 })).toBe('about 500 m from you');
    expect(howFar(d, { latitude: 33.7 + 0.027, longitude: 73.05 })).toBe('about 3.0 km from you');
    expect(howFar(d, { latitude: 34.5, longitude: 73.05 })).toBe('about 89 km from you');
    expect(howFar(d, null)).toBeNull();
  });
});

describe('what the person is told about the moving-away check', () => {
  it('names the minutes for the kinds it judges, and nothing for the kinds it does not', () => {
    expect(deviationMinutes('walk_home')).toBe(8);
    expect(deviationMinutes('date')).toBe(10);
    expect(deviationMinutes('ride')).toBe(8);
    expect(deviationMinutes('outdoor')).toBeNull();
    expect(deviationMinutes('travel')).toBeNull();
    expect(deviationNote('outdoor', 'Home')).toBeNull();
  });
  it('says it asks first, that contacts hear only if there is no answer, and that it only checks while the app is open', () => {
    const t = deviationNote('walk_home', 'Home')!;
    expect(t).toContain('moving away from Home for about 8 minutes');
    expect(t).toContain("ask if you're OK a little early");
    expect(t).toContain('Lumo only checks while the app is open');
    expect(t).not.toMatch(/died|taken|danger|help is coming|notified/i);
  });
});
