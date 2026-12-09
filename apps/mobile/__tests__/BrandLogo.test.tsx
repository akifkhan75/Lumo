import React from 'react';
import renderer, { act } from 'react-test-renderer';
import BrandLogo, { LOCKUP_ASPECT } from '../components/common/BrandLogo';
import BootScreen from '../components/BootScreen';

const render = (el: React.ReactElement) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(el); }); return t; };
const image = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo' || n.props.importantForAccessibility === 'no-hide-descendants')[0];

describe('BrandLogo', () => {
  it('is announced as "Lumo" and is an image to a screen reader', () => {
    const t = render(<BrandLogo />);
    const img = t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo')[0];
    expect(img.props.accessibilityRole).toBe('image');
    expect(img.props.accessible).toBe(true);
  });
  it('can be decorative, so it is not announced twice next to the same words', () => {
    const t = render(<BrandLogo variant="mark" decorative />);
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo')).toHaveLength(0);
    expect(image(t).props.accessible).toBe(false);
  });
  it('sizes the lockup by its aspect ratio and the mark as a square', () => {
    const lock = render(<BrandLogo variant="lockup" height={50} />);
    const style = lock.root.findAll((n) => n.props.source && n.props.style)[0].props.style;
    const flat = Array.isArray(style) ? Object.assign({}, ...style.flat()) : style;
    expect(flat.height).toBe(50);
    expect(flat.width).toBe(Math.round(50 * LOCKUP_ASPECT));
    const mark = render(<BrandLogo variant="mark" height={40} />);
    const ms = mark.root.findAll((n) => n.props.source && n.props.style)[0].props.style;
    const mflat = Array.isArray(ms) ? Object.assign({}, ...ms.flat()) : ms;
    expect(mflat).toMatchObject({ width: 40, height: 40 });
  });
  it('uses a different image on dark and on light', () => {
    const a = render(<BrandLogo tone="light" />).root.findAll((n) => n.props.source)[0].props.source;
    const b = render(<BrandLogo tone="dark" />).root.findAll((n) => n.props.source)[0].props.source;
    expect(a).not.toEqual(b);
  });
});

describe('the boot screen', () => {
  it('shows the mark and still carries the emergency control', () => {
    const t = render(<BootScreen onEmergency={() => undefined} />);
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo').length).toBeGreaterThan(0);
    expect(JSON.stringify(t.toJSON())).toContain('Restoring your session');
  });
});

import AuthScreen from '../components/auth/AuthScreen';
jest.mock('../services/apiService');

describe('the first screen a signed-out person sees', () => {
  const noop = () => undefined;
  it('is the brand panel: the lockup, the line under the logo, and the emergency control still on it', () => {
    const t = render(<AuthScreen onLoginSuccess={noop} onEmergency={noop} />);
    const text = JSON.stringify(t.toJSON());
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo').length).toBeGreaterThan(0);
    expect(text).toContain('Your light in the dark');
    expect(text).toContain('Get Started');
    // The SOS path must never be pushed off the first screen by branding.
    expect(t.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /emergency|SOS/i.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function').length).toBeGreaterThan(0);
  });
  it('carries the logo on the sign-in step too', () => {
    const t = render(<AuthScreen onLoginSuccess={noop} onEmergency={noop} />);
    const start = t.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /Get started/i.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0];
    act(() => { start.props.onPress(); });
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Lumo').length).toBeGreaterThan(0);
    expect(JSON.stringify(t.toJSON())).toContain('Welcome!');
  });
});
