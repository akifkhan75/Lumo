import { traceRecorderEnabled } from '../services/devTools';

describe('developer tools gate', () => {
  it('is on in a development build and in a test build that sets the flag, off otherwise', () => {
    expect(traceRecorderEnabled(true, undefined)).toBe(true);
    expect(traceRecorderEnabled(false, '1')).toBe(true);
    expect(traceRecorderEnabled(false, undefined)).toBe(false);
    expect(traceRecorderEnabled(false, '0')).toBe(false);
    expect(traceRecorderEnabled(false, 'true')).toBe(false);
  });
  it('the production profile never sets it, and the preview profile does', () => {
    const eas = require('../eas.json');
    expect(eas.build.production.env?.EXPO_PUBLIC_TRACE_RECORDER).toBeUndefined();
    expect(eas.build.preview.env.EXPO_PUBLIC_TRACE_RECORDER).toBe('1');
    expect(eas.build.preview.env.EXPO_PUBLIC_API_URL).toMatch(/^https:\/\/lumo-api-production/);
    expect(eas.build.preview.developmentClient).toBeUndefined();
  });
});
