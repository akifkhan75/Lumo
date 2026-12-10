import React from 'react';
import renderer, { act } from 'react-test-renderer';
import EvidenceRecorder from '../components/EvidenceRecorder';

jest.mock('../services/apiService');
const gate = { flagOn: true, isDuress: false, marketCleared: true, cameraGranted: true };
const render = (el: React.ReactElement) => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(el); }); return t; };
const text = (t: renderer.ReactTestRenderer) => JSON.stringify(t.toJSON());
const camera = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => n.props.testID === 'camera-view');

describe('EvidenceRecorder', () => {
  it('shows nothing and mounts no camera when it is not active', () => {
    const t = render(<EvidenceRecorder active={false} gate={gate} />);
    expect(t.toJSON()).toBeNull();
    expect(camera(t)).toHaveLength(0);
  });
  it.each([{ flagOn: false }, { marketCleared: false }, { isDuress: true }])('with %j it mounts no camera and says NOTHING (no text on a screen someone else may see)', (patch) => {
    const t = render(<EvidenceRecorder active gate={{ ...gate, ...patch }} />);
    expect(camera(t)).toHaveLength(0);
    expect(t.toJSON()).toBeNull();
    act(() => t.unmount());
  });
  it('with no camera permission it mounts no camera and says so in words', () => {
    const t = render(<EvidenceRecorder active gate={{ ...gate, cameraGranted: false }} />);
    expect(camera(t)).toHaveLength(0);
    expect(text(t)).toContain('Allow the camera');
    act(() => t.unmount());
  });
  it('when allowed it mounts a MUTED video camera with a visible indicator and a Stop control', () => {
    const t = render(<EvidenceRecorder active gate={gate} />);
    const cam = camera(t)[0];
    expect(cam.props.mute).toBe(true);
    expect(cam.props.mode).toBe('video');
    expect(text(t)).toContain('Recording video. No sound is recorded.');
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Stop recording').length).toBeGreaterThan(0);
    act(() => t.unmount());
  });

  it('after Stop it stops saying "Recording" and says it is stopping', () => {
    const t = render(<EvidenceRecorder active gate={gate} />);
    const stop = t.root.findAll((n) => n.props.accessibilityLabel === 'Stop recording' && typeof n.props.onPress === 'function')[0];
    act(() => { stop.props.onPress(); });
    expect(text(t)).toContain('Stopping the recording');
    expect(text(t)).not.toContain('Recording video. No sound');
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Stop recording')).toHaveLength(0);
    act(() => t.unmount());
  });
});
