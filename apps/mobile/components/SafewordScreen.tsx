import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import { speechSignals } from '@lumo/safety-domain';
import { useSafeword } from '../hooks/useSafeword';
import { safewordStore } from '../services/safeword';
import { voiceBus } from '../services/voiceBus';
import { SAFEWORD_COUNTDOWN_SECONDS } from '../services/sosCountdown';

const Container = styled(View)`flex: 1; background-color: #F6F9FA;`;
const Pad = styled(ScrollView)`padding: 16px;`;
const H = styled(Text)`font-size: 26px; font-weight: 800; color: #041623; margin-top: 8px;`;
const H2 = styled(Text)`font-size: 19px; font-weight: 800; color: #041623; margin-top: 20px;`;
const P = styled(Text)`font-size: 16px; color: #0A2030; margin-top: 8px;`;
const Warn = styled(Text)`font-size: 15px; font-weight: 600; color: #7c2d12; margin-top: 12px; padding: 12px; border-width: 2px; border-color: #7c2d12; border-radius: 12px; background-color: #fff7ed;`;
const Input = styled(TextInput)`min-height: 52px; margin-top: 8px; padding: 10px 12px; border-radius: 10px; border-width: 2px; border-color: #8FA1AE; font-size: 18px; background-color: #ffffff;`;
const Btn = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; margin-top: 12px; padding: 12px 16px; border-radius: 12px; background-color: #1F7A64;`;
const BtnText = styled(Text)`font-size: 17px; font-weight: 800; color: #ffffff;`;
const Quiet = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; margin-top: 12px; padding: 12px 16px; border-radius: 12px; border-width: 2px; border-color: #1F7A64;`;
const QuietText = styled(Text)`font-size: 17px; font-weight: 800; color: #1F7A64;`;
const Back = styled(TouchableOpacity)`min-height: 44px; justify-content: center;`;
const BackText = styled(Text)`font-size: 16px; font-weight: 700; color: #1F7A64;`;
const Result = styled(Text)`font-size: 17px; font-weight: 700; color: #041623; margin-top: 12px; padding: 12px; border-width: 2px; border-color: #041623; border-radius: 12px; background-color: #ffffff;`;

/** How long the test listens before saying nothing matched. */
export const TEST_SECONDS = 15;

type Test = { phase: 'idle' } | { phase: 'off' } | { phase: 'listening' } | { phase: 'result'; text: string };

/**
 * Safeword (DET-6, docs/specs/SPEECH_TRIGGERS.md). Set, test and remove a word or phrase that starts an alert.
 *  - It is stored ONLY on this phone and never sent. It is hidden on screen until the person chooses to show it (someone holding the phone must not read it: threat T1).
 *  - It must pass the same validation the matcher uses, and a refusal says why.
 *  - TEST listens to the live recogniser and SUSPENDS the live triggers while the screen is listening, so saying the word to try it cannot start a real alert. It shows what the phone
 *    heard, on screen only (never stored or sent). A pass is ONE try on one day, not a guarantee: the copy says so.
 *  - Removing it says so truthfully: if the phone cannot delete it, it stays set and the screen says that.
 */
export default function SafewordScreen() {
  const navigation = useNavigation<any>();
  const word = useSafeword();
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [test, setTest] = useState<Test>({ phase: 'idle' });
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);

  const save = async () => {
    const reason = await safewordStore.set(draft);
    if (reason) { setMessage(reason); return; }
    setDraft(''); setShown(false);
    setMessage(`Saved. Test it before you rely on it. Saying it starts an alert with a ${SAFEWORD_COUNTDOWN_SECONDS}-second window to cancel.`);
  };

  const remove = async () => {
    const reason = await safewordStore.clear();
    setMessage(reason ?? 'Removed. Saying it no longer does anything.');
    setShown(false);
  };

  const runTest = () => {
    stop.current();
    if (!word) return;
    if (!voiceBus.isListening()) { setTest({ phase: 'off' }); return; }
    const release = voiceBus.suspend();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsub: (() => void) | null = null;
    const finish = (t: Test) => { if (timer) clearTimeout(timer); unsub?.(); release(); stop.current = () => undefined; setTest(t); };
    unsub = voiceBus.subscribe(alts => {
      const hit = speechSignals(alts, { safeword: word, at: Date.now(), context: { sessionActive: false, isNight: false } }).find(s => s.kind === 'safeword');
      const heard = `Your phone heard: "${alts[0] ?? ''}".`;
      if (!hit) { setTest({ phase: 'result', text: `${heard} That is not your safeword. Say it again, or stop.` }); return; }
      finish({ phase: 'result', text: hit.confidence >= 0.9
        ? `${heard} It heard your safeword clearly. This was one try: test it again in the places and the voice you would really use it in.`
        : `${heard} Your safeword was only a lower guess, not the best one. In real use that would only ask "Are you OK?" first. Try a different word, or say it more clearly.` });
    });
    timer = setTimeout(() => finish({ phase: 'result', text: 'Nothing matched in 15 seconds. Your phone may not hear this word well. Try a different word.' }), TEST_SECONDS * 1000);
    stop.current = () => { if (timer) clearTimeout(timer); unsub?.(); release(); };
    setTest({ phase: 'listening' });
  };

  const cancelTest = () => { stop.current(); stop.current = () => undefined; setTest({ phase: 'idle' }); };

  return (
    <Container>
      <Pad>
        <Back onPress={() => { cancelTest(); navigation.goBack(); }} accessibilityRole="button" accessibilityLabel="Go back"><BackText>‹ Back</BackText></Back>
        <H accessibilityRole="header">Safeword</H>
        <P>A word or short phrase that starts an alert when you say it, with a {SAFEWORD_COUNTDOWN_SECONDS}-second window to cancel. It stays on this phone and is never sent anywhere.</P>
        <Warn>Your phone may not hear it. Accents, a quiet voice, noise or an unusual word can all make it miss. The SOS button always works. Test your word, and do not rely on it alone.</Warn>

        {word ? (
          <>
            <H2 accessibilityRole="header">Your safeword is set</H2>
            <P accessibilityLiveRegion="polite">{shown ? `"${word}"` : '••••••••'}</P>
            <Quiet onPress={() => setShown(s => !s)} accessibilityRole="button" accessibilityLabel={shown ? 'Hide your safeword' : 'Show your safeword. Make sure nobody is looking'}><QuietText>{shown ? 'Hide it' : 'Show it'}</QuietText></Quiet>

            <H2 accessibilityRole="header">Test it</H2>
            <P>While the test is open, nothing will be raised: saying your word here will not start an alert.</P>
            {test.phase === 'listening' ? (
              <>
                <Result accessibilityLiveRegion="polite">Listening for {TEST_SECONDS} seconds. Say your safeword now.</Result>
                <Quiet onPress={cancelTest} accessibilityRole="button" accessibilityLabel="Stop the test"><QuietText>Stop the test</QuietText></Quiet>
              </>
            ) : (
              <Btn onPress={runTest} accessibilityRole="button" accessibilityLabel="Test your safeword. Nothing will be sent"><BtnText>Test it</BtnText></Btn>
            )}
            {test.phase === 'off' ? <Result accessibilityLiveRegion="polite">Voice activation is not running, so there is nothing to test with. Turn on voice activation in Settings, then come back. (It needs a development or native build, and the app open.)</Result> : null}
            {test.phase === 'result' ? <Result accessibilityLiveRegion="polite">{test.text}</Result> : null}

            <Quiet onPress={remove} accessibilityRole="button" accessibilityLabel="Remove your safeword"><QuietText>Remove it</QuietText></Quiet>
          </>
        ) : (
          <H2 accessibilityRole="header">Choose a safeword</H2>
        )}

        <P>{word ? 'Change it:' : 'Two or more words work best, and something you would never say by accident. Not "help" or "stop".'}</P>
        <Input value={draft} onChangeText={setDraft} placeholder="Type your word or phrase" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Your safeword" />
        <Btn onPress={save} accessibilityRole="button" accessibilityLabel="Save your safeword"><BtnText>Save</BtnText></Btn>
        {message ? <P accessibilityLiveRegion="polite">{message}</P> : null}
      </Pad>
    </Container>
  );
}
