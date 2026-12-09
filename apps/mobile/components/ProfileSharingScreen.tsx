import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, SafeAreaView, ActivityIndicator, StyleSheet } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { ProfileAccessLog, ProfileFieldName, ProfileSharing, UserSettings } from '@lumo/types';
import { IconArrowLeft } from '../constants';
import * as api from '../services/apiService';
import { ApiError } from '@lumo/api-client';

const Container = styled(SafeAreaView)`flex: 1; background-color: white;`;
const Header = styled(View)`flex-direction: row; align-items: center; padding: 16px;`;
const Back = styled(TouchableOpacity)`min-width: 48px; min-height: 48px; justify-content: center; align-items: center;`;
const Title = styled(Text)`flex: 1; font-size: 22px; font-weight: bold; color: #0A2030; margin-start: 12px;`;
const Body = styled(Text)`font-size: 15px; color: #2B3E4E; margin-top: 8px;`;
const Strong = styled(Text)`font-size: 18px; font-weight: bold; color: #041623; margin-top: 20px;`;
const Row = styled(TouchableOpacity)`min-height: 56px; flex-direction: row; align-items: center; justify-content: space-between; padding: 8px 4px; border-bottom-width: 1px; border-bottom-color: #DDE6EB;`;
const RowText = styled(Text)`flex: 1; font-size: 16px; color: #041623;`;
const State = styled(Text)`font-size: 15px; font-weight: bold; color: #041623;`;
const Danger = styled(TouchableOpacity)`min-height: 52px; justify-content: center; align-items: center; margin-top: 16px; border-radius: 9999px; border-width: 2px; border-color: #b91c1c;`;
const DangerText = styled(Text)`font-size: 16px; font-weight: bold; color: #b91c1c;`;
const Notice = styled(Text)`font-size: 15px; font-weight: 600; color: #041623; margin-top: 12px; padding: 12px; border-width: 2px; border-color: #041623; border-radius: 12px;`;
const styles = StyleSheet.create({ scroll: { paddingHorizontal: 16, paddingBottom: 32 } });

const LABEL: Record<ProfileFieldName, string> = { bloodType: 'Blood type', allergies: 'Allergies' };
const FIELDS: ProfileFieldName[] = ['bloodType', 'allergies'];

const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Who may see your blood type and allergies during an alert (PRO-6, docs/specs/EMERGENCY_PROFILE.md). Everything is off until you turn it on, per
 * contact, per field; stopping is instant and nobody is told. This screen says only what the server answered: a toggle moves after the server has
 * accepted it, not before.
 */
export default function ProfileSharingScreen() {
  const navigation = useNavigation<any>();
  const settings = (useRoute().params as { settings?: UserSettings } | undefined)?.settings;
  const [sharing, setSharing] = useState<ProfileSharing | null>(null);
  const [log, setLog] = useState<ProfileAccessLog | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, l] = await Promise.all([api.getProfileSharing(), api.getProfileAccessLog()]);
      setSharing(s); setLog(l);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setUnavailable(true);
      else setError("Couldn't load your sharing settings. Nothing has changed. Check your connection and try again.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const contacts = (settings?.trustedContacts ?? []).filter(c => c.consentStatus === 'agreed');
  const fieldsFor = (id: string): ProfileFieldName[] => sharing?.sharing.find(s => s.contactId === id)?.fields ?? [];
  const entered = (f: ProfileFieldName) => Boolean(settings?.personalInfo?.[f]);

  const toggle = async (contactId: string, name: string, f: ProfileFieldName) => {
    const have = fieldsFor(contactId);
    const next = have.includes(f) ? have.filter(x => x !== f) : [...have, f];
    setBusy(true); setNote(null);
    try {
      setSharing(await api.setProfileSharing(contactId, next));
      setNote(next.includes(f) ? `${name} can now see your ${LABEL[f].toLowerCase()}, during an alert, after they press "I'm responding".` : `${name} can no longer see your ${LABEL[f].toLowerCase()}. They were not told.`);
    } catch (e) {
      setNote(e instanceof ApiError && e.status === 404
        ? `Couldn't share with ${name}. They need to have opened your invite link while signed in to Lumo. Nothing changed.`
        : "Couldn't save that. Nothing changed. Try again.");
    } finally { setBusy(false); }
  };

  const stopAll = async () => {
    setBusy(true); setNote(null);
    try { await api.revokeAllProfileSharing(); setSharing({ sharing: [] }); setNote('Stopped. Nobody can see your details now, and nobody was told.'); }
    catch { setNote("Couldn't stop sharing just now. It is still on. Try again."); }
    finally { setBusy(false); }
  };

  return (
    <Container>
      <Header>
        <Back onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back"><IconArrowLeft size={24} color="#0A2030" /></Back>
        <Title accessibilityRole="header">Share medical details</Title>
      </Header>
      <ScrollView contentContainerStyle={styles.scroll}>
        {unavailable ? <Notice accessibilityRole="alert">This isn't available where you are yet. Nothing about your health is shared with anyone.</Notice> : null}
        {error ? <Notice accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</Notice> : null}
        {!sharing && !unavailable && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        {sharing ? (
          <>
            <Body>Off for everyone until you turn it on. A contact sees only what you choose, only during an alert they were sent, and only after they press "I'm responding". It is never in a message or a link.</Body>
            <Body>Lumo has not checked what you entered. This does not replace your phone's own Medical ID, which paramedics can open from the lock screen.</Body>
            {contacts.length === 0 ? <Body>Add a contact who has agreed and opened your link in Lumo to share with them.</Body> : null}
            {contacts.map(c => (
              <View key={c.id}>
                <Strong accessibilityRole="header">{c.name}</Strong>
                {FIELDS.map(f => {
                  const on = fieldsFor(c.id).includes(f);
                  return (
                    <Row key={f} disabled={busy} onPress={() => toggle(c.id, c.name, f)} accessibilityRole="switch" accessibilityState={{ checked: on, disabled: busy }}
                      accessibilityLabel={`Share ${LABEL[f].toLowerCase()} with ${c.name}. ${entered(f) ? '' : 'You have not entered it yet. '}${on ? 'On' : 'Off'}`}>
                      <RowText>{LABEL[f]}{entered(f) ? '' : ' (not entered yet)'}</RowText>
                      <State>{on ? 'On' : 'Off'}</State>
                    </Row>
                  );
                })}
              </View>
            ))}
            {note ? <Notice accessibilityLiveRegion="polite">{note}</Notice> : null}
            <Danger disabled={busy} onPress={stopAll} accessibilityRole="button" accessibilityLabel="Stop sharing with everyone. Instant, and nobody is told"><DangerText>Stop sharing with everyone</DangerText></Danger>
            <Strong accessibilityRole="header">Who has seen it</Strong>
            {log && log.reads.length === 0 ? <Body>Nobody has.</Body> : null}
            {log?.reads.map((r, i) => (
              <Body key={`${r.at}-${i}`}>{`${when(r.at)}: ${r.viewer} saw ${r.fields.map(f => LABEL[f].toLowerCase()).join(' and ')}.`}</Body>
            ))}
          </>
        ) : null}
      </ScrollView>
    </Container>
  );
}
