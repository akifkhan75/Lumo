import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, SafeAreaView } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { usePreventScreenCapture } from 'expo-screen-capture';
import type { SharedProfile } from '@lumo/types';
import { reportReceived } from '../services/pushService';
import { enteredText } from '../services/profileCopy';
import * as api from '../services/apiService';

const Container = styled(SafeAreaView)`flex: 1; background-color: #1e293b; padding: 24px; justify-content: space-between;`;
const Title = styled(Text)`font-size: 30px; font-weight: bold; color: white;`;
const Body = styled(Text)`font-size: 18px; color: white; margin-top: 12px;`;
const Note = styled(Text)`font-size: 15px; color: rgba(255,255,255,0.85); margin-top: 12px;`;
const Primary = styled(TouchableOpacity)`min-height: 56px; justify-content: center; align-items: center; border-radius: 9999px; background-color: white; padding: 16px;`;
const PrimaryText = styled(Text)`font-size: 20px; font-weight: bold; color: #0f172a;`;
const Quiet = styled(TouchableOpacity)`min-height: 48px; justify-content: center; align-items: center; margin-top: 12px;`;
const QuietText = styled(Text)`font-size: 16px; font-weight: bold; color: white;`;

const Card = styled(View)`margin-top: 16px; padding: 14px; border-width: 2px; border-color: white; border-radius: 12px;`;
const CardTitle = styled(Text)`font-size: 17px; font-weight: bold; color: white;`;
const Field = styled(Text)`font-size: 18px; color: white; margin-top: 8px;`;

const FIELD_LABEL = { bloodType: 'Blood type', allergies: 'Allergies' } as const;

/**
 * What the person chose to share with THIS contact (PRO-6, docs/specs/EMERGENCY_PROFILE.md). Mounted only when there is something to show,
 * because the screen it sits on is then marked secure (no screenshots on Android). iOS cannot prevent them, and says so. Read-only, no copy.
 */
function SharedDetails({ profile }: { profile: SharedProfile }) {
  usePreventScreenCapture();
  return (
    <Card accessible accessibilityLabel={`Details ${profile.from} chose to share with you. ${profile.fields.map(f => `${FIELD_LABEL[f.field]}: ${f.value}`).join('. ')}. Entered by them. ${profile.fields.map(f => enteredText(f.enteredAt)).join(' ')} Lumo has not checked it.`}>
      <CardTitle accessibilityRole="header">{`What ${profile.from} chose to share with you`}</CardTitle>
      {profile.fields.map(f => <Field key={f.field} importantForAccessibility="no">{`${FIELD_LABEL[f.field]}: ${f.value}`}</Field>)}
      {profile.fields.map(f => <Note key={`${f.field}-age`}>{`${FIELD_LABEL[f.field]}: ${enteredText(f.enteredAt)}`}</Note>)}
      <Note>{`Entered by ${profile.from}. Lumo has not checked it, and it is not medical advice. Only you can see this, and only for this alert. It may be screenshotted on an iPhone: please don't.`}</Note>
    </Card>
  );
}

/**
 * Someone alerted this phone (docs/specs/NOTIFICATIONS.md). One decision: "I'm responding". It is reported to the server,
 * which tells THEM, and the screen says only what the server answered; it never claims they know before it does.
 */
export default function ContactAlertScreen() {
  const navigation = useNavigation();
  const p = (useRoute().params ?? {}) as { attemptId?: string; title?: string; body?: string; responded?: boolean };
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'already' | 'failed'>(p.responded ? 'done' : 'idle');
  const [incidentId, setIncidentId] = useState<string | null>(null);
  // This alert was raised under duress: the person's own phone shows nothing, on purpose, so "they'll see" would be untrue (docs/specs/DURESS.md).
  const [duress, setDuress] = useState(false);
  const [shared, setShared] = useState<SharedProfile | null>(null);

  // Answered from the notification's own button: this screen did not send it, so it asks again (a repeat is harmless) to learn the incident.
  useEffect(() => {
    if (!p.responded || !p.attemptId) return;
    let off = false;
    reportReceived(p.attemptId, 'acknowledged').then(r => { if (off) return; if (r?.incidentId) setIncidentId(r.incidentId); if (r?.duress) setDuress(true); });
    return () => { off = true; };
  }, [p.responded, p.attemptId]);

  // Only after THIS person has pressed it. Any refusal (nothing shared, feature off, window over) is the same silence: no message, no gap.
  useEffect(() => {
    if (!incidentId) return;
    let off = false;
    Promise.resolve(api.getSharedProfile(incidentId)).then(r => { if (!off && r?.fields?.length) setShared(r); }).catch(() => undefined);
    return () => { off = true; };
  }, [incidentId]);

  const respond = async () => {
    if (!p.attemptId) return;
    setState('sending');
    const r = await reportReceived(p.attemptId, 'acknowledged');
    setState(r === null ? 'failed' : r.recorded ? 'done' : 'already');
    if (r?.incidentId) setIncidentId(r.incidentId);
    if (r?.duress) setDuress(true);
  };

  return (
    <Container>
      <View>
        <Title accessibilityRole="header">{p.title ?? 'Lumo alert'}</Title>
        <Body>{p.body ?? 'Someone asked Lumo to alert you.'}</Body>
        <Note>If this looks serious and you cannot reach them, call your local emergency number. Lumo does not contact emergency services.</Note>
        <Note accessibilityLiveRegion="polite">
          {state === 'done' ? (duress ? 'Your answer was recorded. It is not shown on their phone, on purpose: do not call or text them.' : "Your answer was sent. They'll see that you are responding.") : null}
          {state === 'already' ? "Your answer had already been recorded." : null}
          {state === 'failed' ? "Couldn't send your answer just now. Check your connection and try again." : null}
          {state === 'sending' ? 'Sending…' : null}
        </Note>
        {shared ? <SharedDetails profile={shared} /> : null}
      </View>
      <View>
        {state !== 'done' && state !== 'already' ? (
          <Primary onPress={respond} accessibilityRole="button" accessibilityLabel="I'm responding. Tells them you are on it">
            <PrimaryText>I'm responding</PrimaryText>
          </Primary>
        ) : null}
        <Quiet onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close"><QuietText>Close</QuietText></Quiet>
      </View>
    </Container>
  );
}
