import { SCENARIOS, buildTrace, cleanDevice, deliveredHz, traceFileName, usableRecording, type RawSample } from '../services/traceRecorder';

const at = (n: number, ms: number): RawSample[] => Array.from({ length: n }, (_, i) => ({ t: i * ms, x: 0, y: 0, z: 1 }));

describe('trace recorder (pure)', () => {
  it('scenarios have unique ids and a fixed expectation; no car-crash scenario exists (nobody is asked to crash)', () => {
    const ids = SCENARIOS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some(i => /crash/.test(i))).toBe(false);
    expect(SCENARIOS.every(s => ['none', 'fall', 'impact'].includes(s.expect))).toBe(true);
    expect(SCENARIOS.filter(s => s.expect === 'impact')).toHaveLength(0); // impact stays unmeasured
  });
  it('the soft fall onto a mat is optional and says never onto anything hard; passenger-only for car scenarios', () => {
    const mat = SCENARIOS.find(s => s.id === 'soft_fall_mat')!;
    expect(mat.volunteerOnly).toBe(true);
    expect(mat.instruction).toMatch(/never fall on purpose onto anything hard/i);
    for (const id of ['braking_hard', 'pothole']) expect(SCENARIOS.find(s => s.id === id)!.instruction).toMatch(/PASSENGER/);
  });
  it('a device name is cleaned for a file name, and blank is refused', () => {
    expect(cleanDevice('  iPhone X!! ')).toBe('iphone-x');
    expect(cleanDevice('   ')).toBeNull();
    expect(cleanDevice('???')).toBeNull();
    expect(cleanDevice('a'.repeat(80))).toHaveLength(40);
  });
  it('reports the rate the phone actually delivered', () => {
    expect(deliveredHz(at(51, 20))).toBe(50);
    expect(deliveredHz(at(11, 100))).toBe(10);
    expect(deliveredHz(at(1, 20))).toBe(0);
    expect(deliveredHz([{ t: 5, x: 0, y: 0, z: 0 }, { t: 5, x: 0, y: 0, z: 0 }])).toBe(0);
  });
  it('a recording that is too short or too slow is not kept (the detector would abstain on it)', () => {
    expect(usableRecording(at(500, 20))).toBe(true);
    expect(usableRecording(at(20, 20))).toBe(false);
    expect(usableRecording(at(100, 100))).toBe(false); // 10 Hz
  });
  it('builds a file the harness reads, with no name, sound or place in it', () => {
    const s = SCENARIOS[0];
    const t = buildTrace(s, 'iphone-x', at(50, 20), new Date('2026-12-08T10:00:00.000Z'));
    expect(Object.keys(t).sort()).toEqual(['deliveredHz', 'device', 'expect', 'label', 'recordedAt', 'samples']);
    expect(t).toMatchObject({ label: s.id, expect: s.expect, device: 'iphone-x', deliveredHz: 50 });
    expect(traceFileName(t)).toBe(`${s.id}__iphone-x__2026-12-08T10-00-00-000Z.json`);
  });
});
