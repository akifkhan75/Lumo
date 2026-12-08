import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, SafeAreaView, StyleSheet } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import { ApiError } from '@lumo/api-client';
import { IconArrowLeft } from '../constants';
import * as api from '../services/apiService';
import { clearVerifier, loadVerifier, makeVerifier, PIN_MAX, PIN_MIN, saveVerifier, setupProblem } from '../services/cancelPin';

const Container = styled(SafeAreaView)`flex: 1; background-color: white;`;
const Header = styled(View)`flex-direction: row; align-items: center; padding: 16px;`;
const Back = styled(TouchableOpacity)`min-width: 48px; min-height: 48px; justify-content: center; align-items: center;`;
const Title = styled(Text)`flex: 1; font-size: 22px; font-weight: bold; color: #1f2937; margin-start: 12px;`;
const Body = styled(Text)`font-size: 15px; color: #374151; margin-top: 10px;`;
const Strong = styled(Text)`font-size: 17px; font-weight: bold; color: #111827; margin-top: 20px;`;
const Input = styled(TextInput)`min-height: 52px; margin-top: 10px; padding: 8px 12px; border-width: 2px; border-color: #6b7280; border-radius: 8px; font-size: 18px; color: #111827;`;
const Go = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; margin-top: 20px; border-radius: 9999px; background-color: #1e3a8a;`;
const GoText = styled(Text)`font-size: 18px; font-weight: bold; color: white;`;
const Notice = styled(Text)`font-size: 15px; font-weight: 600; color: #111827; margin-top: 14px; padding: 12px; border-width: 2px; border-color: #111827; border-radius: 12px;`;

const styles = StyleSheet.create({ scroll: { paddingHorizontal: 16, paddingBottom: 32 } });

const digitsOnly = (s: string) => s.replace(/\D/g, '').slice(0, PIN_MAX);

/**
 * Set or remove the cancel PIN, and the second PIN (DET-8, docs/specs/DURESS.md). The only screen that says what the second one is for. Both live on this phone;
 * only the fact that a PIN is set is told to Lumo, so its SOS countdown is long enough to type one. Needs the account password, so a phone left unlocked
 * cannot quietly turn this off or change it.
 */
export default function CancelPinScreen() {
  const navigation = useNavigation<any>();
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [first, setFirst] = useState('');
  const [first2, setFirst2] = useState('');
  const [second, setSecond] = useState('');
  const [second2, setSecond2] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { let off = false; loadVerifier().then(v => { if (!off) setIsSet(v !== null); }); return () => { off = true; }; }, []);

  const wrongPassword = (e: unknown) => e instanceof ApiError && e.status === 403;

  const save = async () => {
    setNote(null);
    if (first !== first2 || second !== second2) return setNote("The two entries of a PIN don't match.");
    const problem = setupProblem(first, second);
    if (problem === 'FORMAT') return setNote(`Each PIN is ${PIN_MIN} to ${PIN_MAX} digits.`);
    if (problem === 'SAME') return setNote('The two PINs must be different.');
    setBusy(true);
    try {
      await api.setCancelPinFlag(true, password); // first: if Lumo cannot be reached or the password is wrong, nothing changes
      try { await saveVerifier(makeVerifier(first, second)); }
      catch { await api.setCancelPinFlag(false, password).catch(() => undefined); throw new Error('store'); }
      setIsSet(true); setPassword(''); setFirst(''); setFirst2(''); setSecond(''); setSecond2('');
      setNote('Saved. Cancelling an alert now asks for your PIN, and the countdown is 10 seconds so you have time to enter it.');
    } catch (e) {
      setNote(wrongPassword(e) ? "That password isn't right. Nothing was changed." : "Couldn't save that. Nothing was changed. Check your connection and try again.");
    } finally { setBusy(false); }
  };

  const remove = async () => {
    setNote(null); setBusy(true);
    try {
      await api.setCancelPinFlag(false, password);
      await clearVerifier();
      setIsSet(false); setPassword('');
      setNote('Removed. Cancelling an alert is one tap again, with the shorter countdown.');
    } catch (e) {
      setNote(wrongPassword(e) ? "That password isn't right. Nothing was changed." : "Couldn't remove it just now. Your PINs are unchanged.");
    } finally { setBusy(false); }
  };

  return (
    <Container>
      <Header>
        <Back onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back"><IconArrowLeft size={24} color="#1f2937" /></Back>
        <Title accessibilityRole="header">Cancel PIN</Title>
      </Header>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Body>Without a PIN, anyone who is holding your phone can cancel an alert with one tap. With one, cancelling an alert asks for your PIN. The countdown is then 10 seconds, so you have time to enter it.</Body>
        <Body>Set a second PIN as well. It looks exactly like cancelling: the screen shows the alert as cancelled. But the alert is still sent to your contacts, who are told you may be under pressure. Use it only if someone is making you cancel. Your phone shows nothing different, and neither does Lumo's history.</Body>
        <Body>Your PINs stay on this phone. Lumo is only told that a PIN exists. If you forget them, remove the PIN here with your password.</Body>

        {isSet === null ? null : isSet ? (
          <>
            <Strong accessibilityRole="header">A cancel PIN is set</Strong>
            <Input value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Your Lumo password, to remove the PIN" placeholder="Your Lumo password" placeholderTextColor="#4b5563" />
            <Go disabled={busy || password.length === 0} onPress={remove} accessibilityRole="button" accessibilityLabel="Remove the cancel PIN"><GoText>Remove the PIN</GoText></Go>
          </>
        ) : (
          <>
            <Strong accessibilityRole="header">PIN to cancel an alert</Strong>
            <Input value={first} onChangeText={t => setFirst(digitsOnly(t))} keyboardType="number-pad" secureTextEntry accessibilityLabel="PIN to cancel an alert" placeholder={`${PIN_MIN} to ${PIN_MAX} digits`} placeholderTextColor="#4b5563" />
            <Input value={first2} onChangeText={t => setFirst2(digitsOnly(t))} keyboardType="number-pad" secureTextEntry accessibilityLabel="Enter that PIN again" placeholder="Again" placeholderTextColor="#4b5563" />
            <Strong accessibilityRole="header">Second PIN, for when you are being forced</Strong>
            <Input value={second} onChangeText={t => setSecond(digitsOnly(t))} keyboardType="number-pad" secureTextEntry accessibilityLabel="Second PIN, used when you are being forced to cancel" placeholder={`${PIN_MIN} to ${PIN_MAX} digits, different`} placeholderTextColor="#4b5563" />
            <Input value={second2} onChangeText={t => setSecond2(digitsOnly(t))} keyboardType="number-pad" secureTextEntry accessibilityLabel="Enter the second PIN again" placeholder="Again" placeholderTextColor="#4b5563" />
            <Strong accessibilityRole="header">Your Lumo password</Strong>
            <Input value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Your Lumo password, to confirm" placeholder="Your Lumo password" placeholderTextColor="#4b5563" />
            <Go disabled={busy || password.length === 0} onPress={save} accessibilityRole="button" accessibilityLabel="Save the PINs"><GoText>Save</GoText></Go>
          </>
        )}
        {note ? <Notice accessibilityLiveRegion="polite">{note}</Notice> : null}
      </ScrollView>
    </Container>
  );
}
