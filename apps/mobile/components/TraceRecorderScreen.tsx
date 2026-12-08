import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import styled from 'styled-components/native';
import { Accelerometer } from 'expo-sensors';
import { accelerometerBus } from '../services/accelerometerBus';
import { useNavigation } from '@react-navigation/native';
import {
  CONSENT_TEXT, COUNTDOWN_SECONDS, RECORD_SECONDS, SAMPLE_INTERVAL_MS, SCENARIOS,
  buildTrace, cleanDevice, traceFileName, usableRecording, type RawSample, type Scenario, type TraceFile,
} from '../services/traceRecorder';

const Container = styled(View)`flex: 1; background-color: #f8fafc;`;
const Banner = styled(View)`background-color: #fde047; padding: 14px 16px; padding-top: 44px; border-bottom-width: 4px; border-bottom-color: #111827;`;
const BannerText = styled(Text)`font-size: 16px; font-weight: 800; color: #111827; text-align: center;`;
const H = styled(Text)`font-size: 22px; font-weight: 800; color: #0f172a; margin-top: 16px;`;
const P = styled(Text)`font-size: 15px; color: #1f2937; margin-top: 8px;`;
const Btn = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; margin-top: 12px; padding: 12px 16px; border-radius: 12px; background-color: #1e3a8a;`;
const BtnText = styled(Text)`font-size: 17px; font-weight: 800; color: #ffffff;`;
const Row = styled(TouchableOpacity)`min-height: 56px; justify-content: center; margin-top: 8px; padding: 10px 14px; border-radius: 12px; border-width: 2px; border-color: #94a3b8; background-color: #ffffff;`;
const RowText = styled(Text)`font-size: 16px; font-weight: 700; color: #0f172a;`;
const Big = styled(Text)`font-size: 72px; font-weight: 800; color: #1e3a8a; text-align: center; margin-top: 16px;`;
const Input = styled(TextInput)`min-height: 48px; margin-top: 8px; padding: 10px 12px; border-radius: 10px; border-width: 2px; border-color: #94a3b8; font-size: 16px; background-color: #ffffff;`;

const BackLink = styled(TouchableOpacity)`min-height: 44px; justify-content: center;`;
const BackText = styled(Text)`font-size: 16px; font-weight: 700; color: #1e3a8a;`;
const Optional = styled(Text)`font-size: 13px; color: #92400e; margin-top: 2px;`;
const styles = StyleSheet.create({ scroll: { padding: 16, paddingBottom: 40 }, on: { opacity: 1 }, off: { opacity: 0.4 } });

type Phase = 'consent' | 'pick' | 'countdown' | 'recording' | 'done';

/**
 * DEV BUILDS ONLY (docs/specs/EVALUATION_PROTOCOL.md, stage 1): records 10 s of accelerometer for a labelled scenario so the evaluation harness has data.
 * It is registered and linked only in a development build or an internal test build that sets EXPO_PUBLIC_TRACE_RECORDER=1 (services/devTools.ts); never in `production`. It records motion ONLY: no sound, no location, no name. Nothing is stored by the app or sent anywhere;
 * the person shares the file themselves (the share sheet), and the consent text must be agreed to, each time the screen is opened.
 */
export default function TraceRecorderScreen() {
  const navigation = useNavigation<any>();
  const [phase, setPhase] = useState<Phase>('consent');
  const [device, setDevice] = useState('');
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [left, setLeft] = useState(COUNTDOWN_SECONDS);
  const [trace, setTrace] = useState<TraceFile | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const cleanup = useRef<() => void>(() => undefined);
  useEffect(() => () => cleanup.current(), []);

  const begin = (s: Scenario) => {
    setScenario(s); setNote(null); setPhase('countdown'); setLeft(COUNTDOWN_SECONDS);
    let n = COUNTDOWN_SECONDS;
    let sub: { remove: () => void } | null = null;
    let stop: ReturnType<typeof setTimeout> | null = null;
    const samples: RawSample[] = [];
    const finish = () => {
      sub?.remove(); sub = null;
      const dev = cleanDevice(device) ?? 'unknown';
      if (!usableRecording(samples)) { setNote('That recording was too short or too slow to use (the sensor stalled, or the app was in the background). Try again.'); setTrace(null); }
      else setTrace(buildTrace(s, dev, samples, new Date()));
      setPhase('done');
    };
    const tick = setInterval(async () => {
      n -= 1; setLeft(n);
      if (n > 0) return;
      clearInterval(tick);
      try {
        if (!(await Accelerometer.isAvailableAsync())) { setNote('This phone has no usable motion sensor.'); setPhase('done'); return; }
        const t0 = Date.now();
        setPhase('recording');
        // Through the shared bus, so another detector cannot change the interval under the recording (the platform's interval is global).
        sub = { remove: accelerometerBus.subscribe({ intervalMs: SAMPLE_INTERVAL_MS, onSample: ({ x, y, z }, at) => { samples.push({ t: at - t0, x, y, z }); } }) };
        stop = setTimeout(finish, RECORD_SECONDS * 1000);
      } catch { setNote('The motion sensor could not be read.'); setPhase('done'); }
    }, 1000);
    cleanup.current = () => { clearInterval(tick); if (stop) clearTimeout(stop); sub?.remove(); };
  };

  const share = async () => {
    if (!trace) return;
    try { await Share.share({ title: traceFileName(trace), message: JSON.stringify(trace) }); } catch { setNote('The share sheet could not be opened.'); }
  };

  const dev = cleanDevice(device);
  return (
    <Container>
      <Banner><BannerText>Developer tool: records motion for testing. Not part of the app people use.</BannerText></Banner>
      <ScrollView contentContainerStyle={styles.scroll}>
        <BackLink onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back"><BackText>‹ Back</BackText></BackLink>

        {phase === 'consent' && (
          <>
            <H accessibilityRole="header">Before you record</H>
            <P>{CONSENT_TEXT}</P>
            <Btn onPress={() => setPhase('pick')} accessibilityRole="button" accessibilityLabel="I have read this and I agree"><BtnText>I have read this and I agree</BtnText></Btn>
          </>
        )}

        {phase === 'pick' && (
          <>
            <H accessibilityRole="header">Which phone is this?</H>
            <Input value={device} onChangeText={setDevice} placeholder="e.g. iphone-x or low-end-android" autoCapitalize="none" accessibilityLabel="Name of this phone" />
            <P>{dev ? `Recorded as "${dev}".` : 'A name is required, so a problem on one phone cannot hide inside an average.'}</P>
            <H accessibilityRole="header">What will you do?</H>
            {SCENARIOS.map(s => (
              <Row key={s.id} disabled={!dev} style={dev ? styles.on : styles.off} onPress={() => begin(s)} accessibilityRole="button" accessibilityLabel={`${s.label}. ${s.instruction}`}>
                <RowText>{s.label}</RowText>
                {s.volunteerOnly ? <Optional>Optional. Only if you choose to; never onto anything hard.</Optional> : null}
              </Row>
            ))}
          </>
        )}

        {phase === 'countdown' && scenario && (
          <>
            <H accessibilityRole="header">{scenario.label}</H>
            <P>{scenario.instruction}</P>
            <Big accessibilityLiveRegion="polite">{left}</Big>
            <P>Recording starts at 0 and lasts {RECORD_SECONDS} seconds. Put the phone where it belongs for this test now.</P>
          </>
        )}

        {phase === 'recording' && scenario && (
          <>
            <H accessibilityRole="header">Recording…</H>
            <P accessibilityLiveRegion="polite">{scenario.instruction}</P>
            <P>Keep the app open for {RECORD_SECONDS} seconds.</P>
          </>
        )}

        {phase === 'done' && (
          <>
            <H accessibilityRole="header">{trace ? 'Recorded' : 'Not recorded'}</H>
            {note ? <P>{note}</P> : null}
            {trace ? (
              <>
                <P>{`${trace.label} on ${trace.device}: ${trace.samples.length} samples at about ${trace.deliveredHz} Hz.${trace.deliveredHz < 30 ? ' This phone delivered well under 50 Hz. That matters: below about 16 Hz the detector cannot see a free fall.' : ''}`}</P>
                <Btn onPress={share} accessibilityRole="button" accessibilityLabel="Share this file to your computer"><BtnText>Share this file</BtnText></Btn>
                <P>Save it as {traceFileName(trace)} in eval-data/motion on your computer. Delete it from the phone's notes or messages afterwards.</P>
              </>
            ) : null}
            <Btn onPress={() => { setTrace(null); setPhase('pick'); }} accessibilityRole="button" accessibilityLabel="Record another"><BtnText>Record another</BtnText></Btn>
          </>
        )}
      </ScrollView>
    </Container>
  );
}
