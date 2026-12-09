import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import styled from 'styled-components/native';
import { checkPin, loadVerifier, PIN_MAX, PIN_MIN } from '../services/cancelPin';

const Wrap = styled(View)`width: 100%; align-items: center;`;
const Dots = styled(Text)`font-size: 32px; letter-spacing: 8px; color: white; min-height: 44px; margin-bottom: 4px;`;
const Row = styled(View)`flex-direction: row; justify-content: center; gap: 12px; margin-top: 12px;`;
const Key = styled(TouchableOpacity)`width: 72px; min-height: 64px; border-radius: 16px; background-color: #EEF4F5; justify-content: center; align-items: center;`;
const KeyText = styled(Text)`font-size: 28px; font-weight: bold; color: #041623;`;
const Go = styled(TouchableOpacity)`width: 100%; min-height: 56px; margin-top: 16px; border-radius: 9999px; background-color: #fee2e2; justify-content: center; align-items: center;`;
const GoText = styled(Text)`font-size: 20px; font-weight: bold; color: #991b1b;`;
const Back = styled(TouchableOpacity)`min-height: 48px; justify-content: center; align-items: center; margin-top: 8px;`;
const BackText = styled(Text)`font-size: 16px; font-weight: bold; color: white;`;
const Msg = styled(Text)`font-size: 16px; font-weight: 600; color: white; margin-top: 8px; text-align: center;`;

const Spacer = styled(View)`width: 72px;`;

const DIGITS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];

/**
 * The PIN to cancel an alert (docs/specs/DURESS.md). It checks the PIN on the phone, with no network. It reports only WHICH of the person's two PINs was
 * entered, to the screen that asked; nothing here, in a label or a message, says what the second one is for. A wrong PIN says so and lets them try again,
 * and the alert's countdown keeps running underneath: the pad never pauses it.
 */
export default function CancelPinPad({ onFirst, onSecond, onDismiss }: { onFirst: () => void; onSecond: () => void; onDismiss: () => void }) {
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);

  const add = (d: string) => { setWrong(false); setPin(p => (p.length < PIN_MAX ? p + d : p)); };
  const submit = async () => {
    if (pin.length < PIN_MIN || busy) return;
    setBusy(true);
    const verifier = await loadVerifier();
    const result = verifier ? checkPin(pin, verifier) : 'wrong';
    setBusy(false);
    setPin('');
    if (result === 'first') onFirst();
    else if (result === 'second') onSecond();
    else setWrong(true);
  };

  return (
    <Wrap>
      <Dots accessibilityLabel={`${pin.length} digits entered`} accessibilityLiveRegion="polite">{'•'.repeat(pin.length) || ' '}</Dots>
      {DIGITS.map(r => (
        <Row key={r.join('')}>{r.map(d => <Key key={d} onPress={() => add(d)} accessibilityRole="button" accessibilityLabel={`Digit ${d}`}><KeyText>{d}</KeyText></Key>)}</Row>
      ))}
      <Row>
        <Key onPress={() => { setWrong(false); setPin(p => p.slice(0, -1)); }} accessibilityRole="button" accessibilityLabel="Delete the last digit"><KeyText>⌫</KeyText></Key>
        <Key onPress={() => add('0')} accessibilityRole="button" accessibilityLabel="Digit 0"><KeyText>0</KeyText></Key>
        <Spacer />
      </Row>
      {wrong ? <Msg accessibilityRole="alert" accessibilityLiveRegion="assertive">That PIN isn't right. Try again.</Msg> : null}
      <Go onPress={submit} disabled={pin.length < PIN_MIN || busy} accessibilityRole="button" accessibilityLabel="Cancel the alert with this PIN. Nothing has been sent yet" accessibilityState={{ disabled: pin.length < PIN_MIN || busy }}>
        <GoText>Cancel the alert</GoText>
      </Go>
      <Back onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Go back. The alert will still go out when the countdown ends"><BackText>Back</BackText></Back>
    </Wrap>
  );
}
