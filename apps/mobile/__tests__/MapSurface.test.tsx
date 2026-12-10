import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import MapSurface from '../components/MapSurface';
import { MAP_ATTRIBUTION, MAP_STYLE_URL } from '../services/mapGeometry';

const fix = { latitude: 33.6844, longitude: 73.0479, accuracyM: 15, capturedAt: Date.now() - 1000 };
const render = (el: React.ReactElement) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(el); }); return t; };
const byId = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => n.props.testID === id);
const text = (t: renderer.ReactTestRenderer) => JSON.stringify(t.toJSON());
afterEach(() => jest.restoreAllMocks());

describe('the dashboard map, by platform', () => {
  it('ANDROID draws MapLibre and NEVER creates the Google map (which kills the app without an API key)', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const t = render(<MapSurface fix={fix} />);
    expect(byId(t, 'maplibre-map').length).toBeGreaterThan(0);
    expect(byId(t, 'map')).toHaveLength(0); // react-native-maps' MapView
    act(() => t.unmount());
  });
  it('iOS keeps Apple Maps and does not load MapLibre', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const t = render(<MapSurface fix={fix} />);
    expect(byId(t, 'map').length).toBeGreaterThan(0);
    expect(byId(t, 'maplibre-map')).toHaveLength(0);
    act(() => t.unmount());
  });
});

describe('the Android map', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
  const map = (t: renderer.ReactTestRenderer) => byId(t, 'maplibre-map')[0];

  it('uses OpenFreeMap\'s style, which needs no key', () => {
    const t = render(<MapSurface fix={fix} />);
    expect(map(t).props.mapStyle).toBe(MAP_STYLE_URL);
    expect(MAP_STYLE_URL).not.toMatch(/key=|apikey|token/i);
    act(() => t.unmount());
  });
  it('draws only the device\'s own position and its accuracy circle, and nothing for a made-up place', () => {
    const t = render(<MapSurface fix={fix} />);
    const sources = byId(t, 'maplibre-source').filter((n) => n.props.data);
    const ids = [...new Set(sources.map((n) => n.props.id))];
    expect(ids.sort()).toEqual(['lumo-accuracy', 'lumo-position']);
    const point = sources.find((n) => n.props.id === 'lumo-position')!.props.data;
    expect(point.geometry.coordinates).toEqual([fix.longitude, fix.latitude]); // longitude first
    const poly = sources.find((n) => n.props.id === 'lumo-accuracy')!.props.data;
    expect(poly.geometry.type).toBe('Polygon');
    act(() => t.unmount());
  });
  it('with no position it draws nothing of its own, shows the world, and says it is not centred on you', () => {
    const t = render(<MapSurface fix={null} />);
    expect(byId(t, 'maplibre-source')).toHaveLength(0);
    expect(byId(t, 'maplibre-camera')[0].props.initialViewState).toMatchObject({ center: [0, 20], zoom: 1 });
    expect(text(t)).toContain("Your position isn't known");
    act(() => t.unmount());
  });
  it('starts centred on a real position at a zoom that suits its accuracy', () => {
    const t = render(<MapSurface fix={fix} />);
    const view = byId(t, 'maplibre-camera')[0].props.initialViewState;
    expect(view.center).toEqual([fix.longitude, fix.latitude]);
    expect(view.zoom).toBeGreaterThan(14);
    act(() => t.unmount());
  });
  it('a stale position is drawn in grey, a current one in the brand teal', () => {
    const current = render(<MapSurface fix={fix} />);
    expect(JSON.stringify(byId(current, 'maplibre-layer').map((n) => n.props.paint))).toContain('#1F7A64');
    act(() => current.unmount());
    const old = render(<MapSurface fix={{ ...fix, capturedAt: Date.now() - 60 * 60 * 1000 }} />);
    const paint = JSON.stringify(byId(old, 'maplibre-layer').map((n) => n.props.paint));
    expect(paint).toContain('#5A6D7D');
    expect(paint).not.toContain('#1F7A64');
    act(() => old.unmount());
  });
  it('ALWAYS shows the tile attribution on the map', () => {
    for (const f of [fix, null]) {
      const t = render(<MapSurface fix={f} />);
      expect(text(t)).toContain(MAP_ATTRIBUTION);
      act(() => t.unmount());
    }
  });
  it('if the map cannot load it says so in words, and not with a blank rectangle', () => {
    const t = render(<MapSurface fix={fix} />);
    expect(text(t)).not.toContain('could not be loaded');
    act(() => { map(t).props.onDidFailLoadingMap(); });
    expect(text(t)).toContain('The map could not be loaded');
    expect(text(t)).toContain('Your position, if known, is written at the top of the screen');
    act(() => { map(t).props.onDidFinishLoadingMap(); });
    expect(text(t)).not.toContain('could not be loaded'); // it recovers when it loads
    act(() => t.unmount());
  });
  it('is one labelled element for a screen reader, with the position available as text elsewhere', () => {
    const t = render(<MapSurface fix={fix} />);
    expect(t.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /Your position, if known, is also written as text/.test(n.props.accessibilityLabel)).length).toBeGreaterThan(0);
    act(() => t.unmount());
  });
});

describe('community report pins (Android)', () => {
  const report = (id: string, confidence: 'unconfirmed' | 'confirmed') => ({ id, type: 'POOR_LIGHTING', confidence, coordinates: { latitude: 33.68, longitude: 73.04 } }) as never;
  it('draws a hazards source and says in words that they are unverified', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const t = render(<MapSurface fix={null} hazards={[report('a', 'unconfirmed'), report('b', 'confirmed')]} />);
    expect(text(t)).toContain('2 community reports nearby, unverified');
    expect(byId(t, 'maplibre-source').length).toBeGreaterThan(0);
    act(() => t.unmount());
  });
  it('draws nothing and says nothing with no reports', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const t = render(<MapSurface fix={null} hazards={[]} />);
    expect(text(t)).not.toContain('community report');
    expect(byId(t, 'maplibre-source')).toHaveLength(0);
    act(() => t.unmount());
  });

  it('tapping a pin opens its card: type, age, confidence in words, and "not checked by Lumo"; Close dismisses it', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const r = { id: 'a', type: 'POOR_LIGHTING', source: 'COMMUNITY', confidence: 'unconfirmed', confirmationCount: 0, reportedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), coordinates: { latitude: 33.68, longitude: 73.04 } } as never;
    const t = render(<MapSurface fix={null} hazards={[r]} />);
    const src = t.root.findAll((n) => n.props.id === 'lumo-hazards' && typeof n.props.onPress === 'function')[0];
    act(() => { src.props.onPress({ nativeEvent: { features: [{ properties: { id: 'a' } }] } }); });
    expect(text(t)).toContain('reported 2 hours ago');
    expect(text(t)).toContain("One person's observation, not confirmed");
    expect(text(t)).toContain('not checked by Lumo');
    const close = t.root.findAll((n) => n.props.accessibilityLabel === 'Close this report' && typeof n.props.onPress === 'function')[0];
    act(() => { close.props.onPress(); });
    expect(text(t)).not.toContain('not checked by Lumo');
    act(() => { src.props.onPress({ nativeEvent: { features: [] } }); });
    expect(text(t)).not.toContain('not checked by Lumo'); // a tap that hits no feature opens nothing
    act(() => t.unmount());
  });

  it('iOS draws a pin per report, titled by type, with age, confidence and "not checked by Lumo" in the callout', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const mk = (id: string, confidence: string) => ({ id, type: 'POOR_LIGHTING', source: 'COMMUNITY', confidence, confirmationCount: 0, reportedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), coordinates: { latitude: 33.68, longitude: 73.04 } }) as never;
    const t = render(<MapSurface fix={null} hazards={[mk('a', 'unconfirmed'), mk('b', 'confirmed')]} />);
    const pins = t.root.findAll((n) => typeof n.props.description === 'string' && /community report/.test(n.props.description));
    expect(pins.length).toBeGreaterThanOrEqual(2);
    expect(pins[0].props.title).toBe('Lighting out');
    expect(pins[0].props.description).toContain('reported 2 hours ago');
    expect(pins[0].props.description).toContain('not checked by Lumo');
    act(() => t.unmount());
  });
});
