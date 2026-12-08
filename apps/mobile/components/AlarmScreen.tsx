import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Switch, AccessibilityInfo } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { ALARM_WORDS, STROBE_HALF_PERIOD_MS, soundState, strobeAvailable } from '../services/alarm';

// Nothing here reads the network, the account or any setting: this must work with no signal and signed out (RES-19).
const siren = require('../assets/audio/siren.wav');

const Body = styled(Text)`font-size: 18px; color: #111827; margin-top: 12px;`;
const Title = styled(Text)`font-size: 30px; font-weight: bold; color: #111827;`;
const Big = styled(TouchableOpacity)`min-height: 96px; justify-content: center; align-items: center; border-radius: 16px; border-width: 4px; border-color: #111827; background-color: #facc15; margin-top: 24px;`;
const BigText = styled(Text)`font-size: 28px; font-weight: bold; color: #111827;`;
const Row = styled(TouchableOpacity)`min-height: 64px; flex-direction: row; align-items: center; justify-content: space-between; margin-top: 16px; padding: 12px; border-width: 2px; border-color: #111827; border-radius: 12px; background-color: white;`;
const RowText = styled(Text)`flex: 1; font-size: 17px; color: #111827; margin-end: 12px;`;
const Note = styled(Text)`font-size: 15px; color: #111827; margin-top: 12px; padding: 10px; border-width: 2px; border-color: #111827; border-radius: 10px; background-color: white;`;
const Close = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; margin-top: 16px; border-radius: 9999px; border-width: 2px; border-color: #111827; background-color: white;`;
const CloseText = styled(Text)`font-size: 18px; font-weight: bold; color: #111827;`;
const Root = styled(View)<{ $dark: boolean }>`flex: 1; padding: 20px; justify-content: center; background-color: ${props => (props.$dark ? '#000000' : '#ffffff')};`;

/**
 * A loud alarm and an optional flashing screen (RES-19, docs/specs/ALARM.md). Local only. It never calls or tells anyone, and says so. The
 * screen says the sound is sounding only when the player reports it is, and says plainly when it did not start.
 */
export default function AlarmScreen() {
  const navigation = useNavigation();
  const player = useAudioPlayer(siren);
  const status = useAudioPlayerStatus(player);
  const [requested, setRequested] = useState(false);
  const [since, setSince] = useState(0);
  const [, setTick] = useState(0);
  const [strobe, setStrobe] = useState(false);
  const [lit, setLit] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const started = useRef(0);

  useEffect(() => {
    let off = false;
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled()).then(v => { if (!off) { setReduceMotion(Boolean(v)); if (v) setStrobe(false); } }).catch(() => undefined);
    return () => { off = true; };
  }, []);

  // Plays even with the silent switch on, and loops until stopped.
  useEffect(() => { Promise.resolve(setAudioModeAsync({ playsInSilentMode: true })).catch(() => undefined); }, []);

  const on = requested || strobe;
  useEffect(() => {
    if (on) activateKeepAwakeAsync('lumo-alarm').catch(() => undefined); else deactivateKeepAwake('lumo-alarm').catch(() => undefined);
    return () => { deactivateKeepAwake('lumo-alarm').catch(() => undefined); };
  }, [on]);

  // The clock for "did it start?" only while the sound is wanted and not yet heard.
  useEffect(() => {
    if (!requested || status?.playing) return;
    const h = setInterval(() => setTick(t => t + 1), 500);
    return () => clearInterval(h);
  }, [requested, status?.playing]);

  useEffect(() => {
    if (!strobe) { setLit(true); return; }
    const h = setInterval(() => setLit(v => !v), STROBE_HALF_PERIOD_MS);
    return () => clearInterval(h);
  }, [strobe]);

  // Always silenced on the way out: leaving the screen must not leave a siren running.
  useEffect(() => () => { try { player.pause(); } catch { /* already gone */ } }, [player]);

  const toggleSound = () => {
    if (requested) { try { player.pause(); } catch { /* ignore */ } setRequested(false); return; }
    try { player.loop = true; player.volume = 1; player.seekTo?.(0); player.play(); } catch { /* the state below will say it did not start */ }
    started.current = Date.now(); setSince(started.current); setRequested(true);
  };

  const sound = soundState(requested, Boolean(status?.playing), requested ? Date.now() - since : 0);
  const canStrobe = strobeAvailable(reduceMotion);
  const flashDark = strobe && !lit;

  return (
    <Root $dark={flashDark}>
      <Title accessibilityRole="header">Loud alarm</Title>
      <Body>{ALARM_WORDS.what}</Body>
      <Big onPress={toggleSound} accessibilityRole="button" accessibilityLabel={requested ? 'Stop the alarm sound' : 'Start the alarm sound. It will be very loud'}>
        <BigText>{requested ? 'STOP' : 'START ALARM'}</BigText>
      </Big>
      <Note accessibilityLiveRegion="polite">
        {sound === 'off' ? 'The alarm is off.' : null}
        {sound === 'starting' ? 'Starting…' : null}
        {sound === 'sounding' ? 'The alarm is sounding.' : null}
        {sound === 'failed' ? ALARM_WORDS.failed : null}
      </Note>
      <Row onPress={() => canStrobe && setStrobe(v => !v)} disabled={!canStrobe} accessibilityRole="switch" accessibilityState={{ checked: strobe, disabled: !canStrobe }}
        accessibilityLabel={`Flashing screen. ${canStrobe ? ALARM_WORDS.strobeWarning : ALARM_WORDS.reduceMotion}`}>
        <RowText>Flashing screen</RowText>
        <Switch accessibilityElementsHidden importantForAccessibility="no-hide-descendants" value={strobe} disabled={!canStrobe} onValueChange={v => setStrobe(v)} />
      </Row>
      <Note>{canStrobe ? ALARM_WORDS.strobeWarning : ALARM_WORDS.reduceMotion}</Note>
      <Close onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close. This also stops the alarm"><CloseText>Close</CloseText></Close>
    </Root>
  );
}
