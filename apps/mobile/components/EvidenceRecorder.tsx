import React, { useEffect, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import * as apiService from '../services/apiService';
import { captureRefusal, EvidenceUploader, REFUSAL_TEXT, SEGMENT_SECONDS, type CaptureGate, type UploadSnapshot } from '../services/evidenceCapture';

/**
 * Records VIDEO ONLY (muted: audio is not captured anywhere until counsel answers, docs/specs/RECORDING_CONSENT.md), in short segments that are uploaded as they finish, so an attacker taking the phone
 * cannot take what has already been sent. While it runs there is always a visible indicator with a Stop control on the person's own screen (invariant 4): there is no hidden mode.
 *
 * It does nothing at all unless `captureRefusal(gate)` is null, and it is NEVER awaited by the SOS path: the caller mounts it with `active` and carries on.
 * Built and unit-tested, NOT yet run on a real camera, and not yet mounted from the emergency flow (KI-166).
 */
const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const sha256Hex = async (bytes: Uint8Array): Promise<string> => Array.from(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes as Uint8Array<ArrayBuffer>))).map((b) => b.toString(16).padStart(2, '0')).join('');

export default function EvidenceRecorder({ active, gate, incidentId, country, onSnapshot }: { active: boolean; gate: CaptureGate; incidentId?: string; country?: string; onSnapshot?: (s: UploadSnapshot) => void }) {
  const camera = useRef<CameraView>(null);
  const uploader = useRef<EvidenceUploader | null>(null);
  const stopped = useRef(false);
  const [snap, setSnap] = useState<UploadSnapshot | null>(null);
  const [stopping, setStopping] = useState(false);
  const [done, setDone] = useState(false);
  const refusal = captureRefusal(gate);
  const running = active && refusal === null;

  useEffect(() => {
    if (!running) return;
    stopped.current = false;
    const up = new EvidenceUploader({ create: apiService.createEvidence, upload: apiService.uploadEvidenceChunk, seal: apiService.sealEvidence, sha256Hex, toBase64, now: () => new Date() }, { incidentId, country });
    uploader.current = up;
    const cam = camera.current;
    const publish = () => { const s = up.snapshot(); setSnap(s); onSnapshot?.(s); };
    (async () => {
      await up.start(); publish();
      // Each pass records one segment, then uploads it. Nothing here can throw into the caller.
      while (!stopped.current) {
        try {
          const rec = await camera.current?.recordAsync({ maxDuration: SEGMENT_SECONDS });
          if (rec?.uri) await up.addSegment(new Uint8Array(await new File(rec.uri).arrayBuffer()));
        } catch { break; }
        publish();
      }
      await up.finish(); publish();
      setDone(true);
    })().catch(() => undefined);
    return () => { stopped.current = true; cam?.stopRecording(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a recording is started once per activation
  }, [running]);

  // Only a missing camera permission is said aloud. A paused feature, an uncleared market or a duress incident render NOTHING: no text on a screen that someone else may be looking at (KI-28), and no "unavailable" noise on every SOS.
  if (!running) return active && refusal === 'no-camera-permission' ? <Text style={styles.refusal} accessibilityLiveRegion="polite">{REFUSAL_TEXT[refusal]}</Text> : null;
  // What the bar says must be true NOW: recording, stopping, or the outcome after the server sealed it. It never keeps saying "Recording" after Stop, and it only says "backed up" when the server did.
  if (done) {
    const ok = snap?.backedUp === true;
    return (
      <View style={styles.bar} accessibilityLiveRegion="polite">
        <Text style={styles.text}>{ok ? 'Recording stopped and backed up.' : 'Recording stopped. It could not be fully backed up; the rest is only on this phone.'}</Text>
      </View>
    );
  }
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      {/* Camera preview kept tiny but REAL: video is being recorded and the person can see that it is. */}
      <CameraView ref={camera} style={styles.preview} mode="video" mute facing="back" />
      <Text style={styles.text}>{stopping ? 'Stopping the recording…' : snap?.state === 'unavailable' ? 'Recording on this phone. It cannot be backed up right now.' : 'Recording video. No sound is recorded.'}</Text>
      {stopping ? null : (
        <TouchableOpacity onPress={() => { stopped.current = true; setStopping(true); camera.current?.stopRecording(); }} accessibilityRole="button" accessibilityLabel="Stop recording" style={styles.stop}>
          <Text style={styles.stopText}>Stop</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#8A1C1C', paddingHorizontal: 12, paddingBottom: 8, paddingTop: (StatusBar.currentHeight ?? 0) + 8, gap: 10 },
  preview: { width: 44, height: 44, borderRadius: 6 },
  text: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  stop: { minWidth: 64, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderRadius: 8 },
  stopText: { color: '#8A1C1C', fontWeight: '700', fontSize: 16 },
  refusal: { color: '#2B3E4E', fontSize: 14, padding: 8 },
});
