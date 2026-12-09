import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import Constants from 'expo-constants';
import MapSurface from '../components/MapSurface';
import { mapAvailable, mapsKeyConfigured } from '../services/mapAvailability';

const fix = { latitude: 33.6844, longitude: 73.0479, accuracyM: 15, capturedAt: Date.now() - 1000 };
const setKey = (v: boolean | undefined) => { (Constants as unknown as { expoConfig: { extra: Record<string, unknown> } }).expoConfig = { extra: v === undefined ? {} : { mapsKeyConfigured: v } }; };
const render = (el: React.ReactElement) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(el); }); return t; };
const hasMap = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => n.props.testID === 'map').length > 0;
const text = (t: renderer.ReactTestRenderer) => JSON.stringify(t.toJSON());

afterEach(() => { jest.restoreAllMocks(); setKey(undefined); });

describe('whether a map may be created (a Google map without a key kills the app on Android)', () => {
  it('iOS always may: Apple Maps needs no key', () => {
    expect(mapAvailable('ios', false)).toBe(true);
    expect(mapAvailable('ios', true)).toBe(true);
  });
  it('Android may only when the build recorded a key', () => {
    expect(mapAvailable('android', true)).toBe(true);
    expect(mapAvailable('android', false)).toBe(false);
  });
  it('a missing or odd flag counts as NO key, never as "probably fine"', () => {
    for (const v of [undefined, false]) { setKey(v as boolean | undefined); expect(mapsKeyConfigured()).toBe(false); }
    (Constants as unknown as { expoConfig: unknown }).expoConfig = { extra: { mapsKeyConfigured: 'true' } };
    expect(mapsKeyConfigured()).toBe(false);
    (Constants as unknown as { expoConfig: unknown }).expoConfig = undefined;
    expect(mapsKeyConfigured()).toBe(false);
  });
  it('is true only for the flag being exactly true', () => { setKey(true); expect(mapsKeyConfigured()).toBe(true); });
});

describe('the dashboard map surface', () => {
  it('Android WITHOUT a key never creates the map (the crash), and says so in words', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setKey(false);
    const t = render(<MapSurface fix={fix} />);
    expect(hasMap(t)).toBe(false);
    expect(text(t)).toContain('Map not available');
    expect(text(t)).toContain('Your position, if known, is written at the top of the screen');
    act(() => t.unmount());
  });
  it('Android with NO flag at all (an older or odd build) is treated the same: no map', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setKey(undefined);
    const t = render(<MapSurface fix={fix} />);
    expect(hasMap(t)).toBe(false);
    act(() => t.unmount());
  });
  it('Android WITH a key draws the map, the accuracy circle and the position marker', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setKey(true);
    const t = render(<MapSurface fix={fix} />);
    expect(hasMap(t)).toBe(true);
    expect(t.root.findAll((n) => n.props.testID === 'map-marker').length).toBeGreaterThan(0);
    expect(t.root.findAll((n) => n.props.testID === 'map-circle').length).toBeGreaterThan(0);
    act(() => t.unmount());
  });
  it('iOS draws the map whatever the key flag says', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    setKey(false);
    const t = render(<MapSurface fix={null} />);
    expect(hasMap(t)).toBe(true);
    expect(text(t)).toContain("Your position isn't known");
    act(() => t.unmount());
  });
  it('the placeholder is one labelled element for a screen reader, in the brand\'s ink', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setKey(false);
    const t = render(<MapSurface fix={null} />);
    const label = t.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /not available in this build/.test(n.props.accessibilityLabel));
    expect(label.length).toBeGreaterThan(0);
    expect(text(t)).toContain('#0A2030');
    act(() => t.unmount());
  });
});
