import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, SafeAreaView, ActivityIndicator, StyleSheet } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import type { ContactReview, ContactReviewRow, ProfileFieldName } from '@lumo/types';
import { IconArrowLeft } from '../constants';
import * as api from '../services/apiService';

const Container = styled(SafeAreaView)`flex: 1; background-color: white;`;
const Header = styled(View)`flex-direction: row; align-items: center; padding: 16px;`;
const Back = styled(TouchableOpacity)`min-width: 48px; min-height: 48px; justify-content: center; align-items: center;`;
const Title = styled(Text)`flex: 1; font-size: 22px; font-weight: bold; color: #0A2030; margin-start: 12px;`;
const Body = styled(Text)`font-size: 15px; color: #2B3E4E; margin-top: 8px;`;
const Card = styled(View)`margin-top: 16px; padding: 14px; border-width: 2px; border-color: #CCD8DF; border-radius: 14px;`;
const CardLate = styled(Card)`border-color: #92400e; background-color: #fffbeb;`;
const Name = styled(Text)`font-size: 19px; font-weight: bold; color: #041623;`;
const Status = styled(Text)`font-size: 15px; font-weight: 700; color: #041623; margin-top: 4px;`;
const Line = styled(Text)`font-size: 15px; color: #041623; margin-top: 6px;`;
const Row = styled(View)`flex-direction: row; gap: 12px; margin-top: 12px;`;
const Primary = styled(TouchableOpacity)`flex: 1; min-height: 52px; justify-content: center; align-items: center; border-radius: 9999px; background-color: #1F7A64; padding: 10px;`;
const PrimaryText = styled(Text)`font-size: 16px; font-weight: bold; color: white;`;
const Quiet = styled(TouchableOpacity)`flex: 1; min-height: 52px; justify-content: center; align-items: center; border-radius: 9999px; border-width: 2px; border-color: #b91c1c; padding: 10px;`;
const QuietText = styled(Text)`font-size: 16px; font-weight: bold; color: #b91c1c;`;
const Notice = styled(Text)`font-size: 15px; font-weight: 600; color: #041623; margin-top: 12px; padding: 12px; border-width: 2px; border-color: #041623; border-radius: 12px;`;
const styles = StyleSheet.create({ scroll: { paddingHorizontal: 16, paddingBottom: 32 } });

const FIELD: Record<ProfileFieldName, string> = { bloodType: 'blood type', allergies: 'allergies' };
const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

/** When the question is next due, in words. Overdue is said plainly, and says what it does and does not change. */
export function statusLine(c: Pick<ContactReviewRow, 'state' | 'dueAt' | 'lastConfirmedAt'>, now: Date = new Date()): string {
  const days = Math.ceil((Date.parse(c.dueAt) - now.getTime()) / 86_400_000);
  if (c.state === 'overdue') return `Overdue: last confirmed ${day(c.lastConfirmedAt)}.`;
  if (c.state === 'soon') return `Due in ${Math.max(days, 1)} ${days <= 1 ? 'day' : 'days'}: last confirmed ${day(c.lastConfirmedAt)}.`;
  return `Confirmed ${day(c.lastConfirmedAt)}. Next check in ${days} days.`;
}

/** What this contact receives, in the person's terms: the point of the screen is that a contact they did not expect is seen here. */
export function receivesLines(c: ContactReviewRow, alertsIncludePosition: boolean): string[] {
  const lines = ['Is alerted if you press SOS or miss a check-in.', alertsIncludePosition ? 'Their alert includes your last position.' : 'Their alert does not include your position.'];
  if (c.profileFields.length > 0) {
    const what = c.profileFields.map(f => FIELD[f]).join(' and ');
    lines.push(c.profilePaused ? `Your ${what} would be shown to them after an alert, but that is paused until you confirm them.` : `Can see your ${what} after an alert, once they respond.`);
  }
  return lines;
}

/**
 * Who can reach you (PRO-8, docs/specs/CONSENT_RECONFIRMATION.md). Every contact who has agreed, what they receive, when you last confirmed them, and "still right" or
 * remove. The honest limit is said on the screen: an answer is never required for an alert to go to them.
 */
export default function ContactReviewScreen() {
  const navigation = useNavigation<any>();
  const [data, setData] = useState<ContactReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api.getContactReview()); }
    catch { setError("Couldn't load your contacts. Nothing has changed. Check your connection and try again."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const confirm = async (c: ContactReviewRow) => {
    setBusy(true); setNote(null);
    try { await api.reconfirmContact(c.id); await load(); setNote(`${c.name} confirmed.`); }
    catch { setNote(`Couldn't confirm ${c.name} just now. Nothing changed.`); }
    finally { setBusy(false); }
  };
  const confirmAll = async () => {
    setBusy(true); setNote(null);
    try { await api.reconfirmAllContacts(); await load(); setNote('Everyone confirmed.'); }
    catch { setNote("Couldn't confirm just now. Nothing changed."); }
    finally { setBusy(false); }
  };
  // Removing uses the same settings call as the Contact screen, so the contact is dropped the same way (soft-deleted, the delivery record kept).
  const remove = async (c: ContactReviewRow) => {
    setBusy(true); setNote(null);
    try {
      const s = await api.getSettings();
      await api.updateSettings({ ...s, trustedContacts: s.trustedContacts.filter(x => x.id !== c.id) });
      setRemoving(null); await load(); setNote(`${c.name} removed. They will not be alerted.`);
    } catch { setNote(`Couldn't remove ${c.name} just now. They are still a contact.`); }
    finally { setBusy(false); }
  };

  return (
    <Container>
      <Header>
        <Back onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back"><IconArrowLeft size={24} color="#0A2030" /></Back>
        <Title accessibilityRole="header">Who can reach you</Title>
      </Header>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Body>Every few months, check that the people who can be alerted about you are still the people you want. If you don't, nothing is switched off: they keep being alerted. Medical details you chose to share with a contact are paused a month after the check is due, until you confirm them.</Body>
        {!data && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        {error ? <Notice accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</Notice> : null}
        {data && data.contacts.length === 0 ? <Body>No contact has agreed to be alerted yet.</Body> : null}
        {data && data.needReview > 0 ? (
          <Row><Primary disabled={busy} onPress={confirmAll} accessibilityRole="button" accessibilityLabel="Everyone here is still right. Confirm all your contacts"><PrimaryText>Everyone is still right</PrimaryText></Primary></Row>
        ) : null}
        {data?.contacts.map(c => {
          const Wrap = c.state === 'overdue' ? CardLate : Card;
          return (
            <Wrap key={c.id}>
              <Name accessibilityRole="header">{c.name}</Name>
              <Status>{statusLine(c)}</Status>
              {receivesLines(c, data.alertsIncludePosition).map(l => <Line key={l}>{l}</Line>)}
              {removing === c.id ? (
                <Row>
                  <Quiet disabled={busy} onPress={() => remove(c)} accessibilityRole="button" accessibilityLabel={`Yes, remove ${c.name}. They will no longer be alerted`}><QuietText>Remove {c.name}?</QuietText></Quiet>
                  <Primary disabled={busy} onPress={() => setRemoving(null)} accessibilityRole="button" accessibilityLabel="Keep them"><PrimaryText>Keep</PrimaryText></Primary>
                </Row>
              ) : (
                <Row>
                  <Primary disabled={busy} onPress={() => confirm(c)} accessibilityRole="button" accessibilityLabel={`${c.name} is still right`}><PrimaryText>Still right</PrimaryText></Primary>
                  <Quiet disabled={busy} onPress={() => setRemoving(c.id)} accessibilityRole="button" accessibilityLabel={`Remove ${c.name} as a contact`}><QuietText>Remove</QuietText></Quiet>
                </Row>
              )}
            </Wrap>
          );
        })}
        {note ? <Notice accessibilityLiveRegion="polite">{note}</Notice> : null}
      </ScrollView>
    </Container>
  );
}
