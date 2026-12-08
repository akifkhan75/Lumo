import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import styled from 'styled-components/native';
import { IconArrowLeft } from '../constants';
import { HAZARD_TYPE_LABELS, type HazardReport } from '../types';
import * as apiService from '../services/apiService';
import { useLocation } from '../hooks/useLocation';
import { daysUp, readiness, REPORT_TYPES, submitOutcome, type SubmitOutcome } from '../services/hazardReportForm';
import { formatAccuracy } from '../services/locationFormat';

/**
 * Report a condition of a place (PREV-1, docs/specs/HAZARD_REPORT_FORM.md).
 *
 *  - It asks about the PLACE, never a person: five conditions, no free text, nothing to accuse anyone with.
 *  - It is made FROM where the person is standing, with the device's own fresh, precise position; there is no map to pick a point on, because a report about a place you are not at is the
 *    easiest thing to fake.
 *  - It READS the position and never asks on its own: permission is requested only on the button.
 *  - "Reported" appears only after the server answered with the report it made. A refusal shows the server's own words; a timeout or no connection says NOTHING WAS REPORTED. It never
 *    claims anyone was told: no police, no authority, no alert.
 *  - A duplicate is not created twice: the person is shown the existing one and may confirm it, which the server only accepts from near the place.
 */

const Container = styled(View)`
  flex: 1;
  background-color: white;
`;
const Header = styled(View)`
  flex-direction: row;
  align-items: center;
  padding: 32px 16px 0;
`;
const BackButton = styled(TouchableOpacity)`
  padding: 8px;
  min-width: 44px;
  min-height: 44px;
  justify-content: center;
`;
const Title = styled(Text)`
  font-size: 24px;
  font-weight: bold;
  color: #1f2937;
  margin-start: 16px;
`;
const Body = styled(ScrollView).attrs({ contentContainerStyle: { padding: 16, gap: 16 } })``;
const Card = styled(View)`
  background-color: #f1f5f9;
  border-radius: 8px;
  padding: 16px;
  gap: 8px;
`;
const Paragraph = styled(Text)`
  color: #334155;
  font-size: 15px;
  line-height: 22px;
`;
const Strong = styled(Text)`
  color: #0f172a;
  font-size: 16px;
  font-weight: 700;
`;
const SectionTitle = styled(Text)`
  color: #1f2937;
  font-size: 17px;
  font-weight: 700;
`;
const Radio = styled(TouchableOpacity)<{ selected: boolean }>`
  min-height: 56px;
  justify-content: center;
  padding: 12px 16px;
  border-radius: 12px;
  border-width: 2px;
  border-color: ${(p: { selected: boolean }) => (p.selected ? '#1e3a8a' : '#cbd5e1')};
  background-color: ${(p: { selected: boolean }) => (p.selected ? '#eff6ff' : 'white')};
`;
const RadioText = styled(Text)`
  font-size: 16px;
  font-weight: 600;
  color: #0f172a;
`;
const Primary = styled(TouchableOpacity)<{ off?: boolean }>`
  min-height: 56px;
  justify-content: center;
  align-items: center;
  padding: 14px 20px;
  border-radius: 9999px;
  background-color: ${(p: { off?: boolean }) => (p.off ? '#94a3b8' : '#1e3a8a')};
`;
const PrimaryText = styled(Text)`
  color: white;
  font-size: 18px;
  font-weight: bold;
`;
const Quiet = styled(TouchableOpacity)`
  min-height: 48px;
  justify-content: center;
  align-items: center;
  padding: 12px 16px;
  border-radius: 9999px;
  border-width: 2px;
  border-color: #1e3a8a;
`;
const QuietText = styled(Text)`
  color: #1e3a8a;
  font-size: 16px;
  font-weight: 700;
`;

type Phase =
  | { step: 'form' }
  | { step: 'sending' }
  | { step: 'sent'; report: HazardReport }
  | { step: 'problem'; outcome: SubmitOutcome }
  | { step: 'confirmed'; report: HazardReport }
  | { step: 'confirm_failed'; message: string };

const ReportHazardScreen = () => {
  const navigation = useNavigation();
  const location = useLocation(true);
  const [type, setType] = useState<(typeof REPORT_TYPES)[number] | null>(null);
  const [phase, setPhase] = useState<Phase>({ step: 'form' });
  // A clock, so a position that goes stale while the form is open stops being usable.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(h);
  }, []);

  const fix = location.fix;
  const ready = readiness(fix, now);
  const canSend = ready.ok && type !== null && phase.step === 'form';

  const send = useCallback(async () => {
    if (!fix || type === null) return;
    setPhase({ step: 'sending' });
    try {
      const report = await apiService.reportHazard({ type, latitude: fix.latitude, longitude: fix.longitude, accuracyMetres: fix.accuracyM });
      // Only a report the server made is a report. A response with no id is not one.
      if (report && typeof report.id === 'string') setPhase({ step: 'sent', report });
      else setPhase({ step: 'problem', outcome: { kind: 'not_sent', message: 'Lumo did not confirm the report. Nothing was reported. Try again.' } });
    } catch (err) {
      setPhase({ step: 'problem', outcome: submitOutcome(err) });
    }
  }, [fix, type]);

  const confirmExisting = useCallback(async (existing: HazardReport) => {
    if (!fix) return;
    setPhase({ step: 'sending' });
    try {
      setPhase({ step: 'confirmed', report: await apiService.confirmHazardReport(existing.id, { latitude: fix.latitude, longitude: fix.longitude }) });
    } catch (err) {
      setPhase({ step: 'confirm_failed', message: submitOutcome(err).message });
    }
  }, [fix]);

  const again = () => { setType(null); setPhase({ step: 'form' }); };
  const permission = location.permission;

  return (
    <Container>
      <Header>
        <BackButton onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <IconArrowLeft size={24} color="#1f2937" />
        </BackButton>
        <Title accessibilityRole="header">Report a condition</Title>
      </Header>

      <Body>
        <Paragraph>
          Tell people nearby about a condition of this place, like a light that is out or a path that is blocked. Describe the place, not a person: there is nothing to write and nothing here accuses anyone.
        </Paragraph>

        {(phase.step === 'form' || phase.step === 'sending') && (
          <>
            <SectionTitle accessibilityRole="header">Where</SectionTitle>
            {permission === 'checking' && <ActivityIndicator />}
            {(permission === 'undetermined' || permission === 'denied') && (
              <Card>
                <Paragraph>A report is made from where you are standing, so Lumo needs your position. It reads it on this phone while this screen is open.</Paragraph>
                <Quiet onPress={location.request} accessibilityRole="button" accessibilityLabel="Allow Lumo to read your position to place a report">
                  <QuietText>Use my position</QuietText>
                </Quiet>
              </Card>
            )}
            {permission === 'blocked' && (
              <Card>
                <Paragraph>Location is turned off for Lumo, so it cannot place a report. You can turn it on in your phone's settings.</Paragraph>
              </Card>
            )}
            {permission === 'granted' && (
              <Card accessibilityLiveRegion="polite">
                {fix && ready.ok ? (
                  <Paragraph>{`Reporting at your position now, accurate to ${formatAccuracy(fix.accuracyM)}. It is not shown on a map and cannot be moved.`}</Paragraph>
                ) : (
                  <Paragraph>{ready.ok ? '' : ready.message}</Paragraph>
                )}
              </Card>
            )}

            <SectionTitle accessibilityRole="header">What is the condition?</SectionTitle>
            {REPORT_TYPES.map(t => (
              <Radio
                key={t}
                selected={type === t}
                onPress={() => setType(t)}
                accessibilityRole="radio"
                accessibilityState={{ selected: type === t }}
                accessibilityLabel={HAZARD_TYPE_LABELS[t]}
              >
                <RadioText>{HAZARD_TYPE_LABELS[t]}</RadioText>
              </Radio>
            ))}

            {type !== null && (
              <Paragraph>
                {`It will show for ${daysUp(type)} days unless someone nearby confirms it again. Lumo keeps your account with the report so it can limit abuse; other people never see who reported it. Lumo does not tell the police or anyone else.`}
              </Paragraph>
            )}

            <Primary
              off={!canSend}
              disabled={!canSend}
              onPress={send}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSend }}
              accessibilityLabel={canSend ? 'Send this report' : 'Send this report. Not ready: choose a condition and wait for a good position'}
            >
              {phase.step === 'sending' ? <ActivityIndicator color="white" /> : <PrimaryText>Send report</PrimaryText>}
            </Primary>
          </>
        )}

        {phase.step === 'sent' && (
          <Card accessibilityRole="alert">
            <Strong>Reported</Strong>
            <Paragraph>
              {`People near here can now see it for about ${daysUp(phase.report.type as (typeof REPORT_TYPES)[number])} days. A report is one person's observation: it is shown with its age and how many people confirm it, and nothing more. Lumo has not told the police or anyone else.`}
            </Paragraph>
            <Quiet onPress={again} accessibilityRole="button"><QuietText>Report another</QuietText></Quiet>
          </Card>
        )}

        {phase.step === 'confirmed' && (
          <Card accessibilityRole="alert">
            <Strong>Confirmed</Strong>
            <Paragraph>
              {`Your confirmation was recorded. ${phase.report.confirmationCount === 1 ? 'One person has' : `${phase.report.confirmationCount} people have`} now confirmed it.`}
            </Paragraph>
            <Quiet onPress={again} accessibilityRole="button"><QuietText>Report another</QuietText></Quiet>
          </Card>
        )}

        {phase.step === 'problem' && phase.outcome.kind === 'duplicate' && (
          <Card accessibilityRole="alert">
            <Strong>{phase.outcome.mine ? 'You already reported this' : 'Already reported here'}</Strong>
            <Paragraph>{phase.outcome.message}</Paragraph>
            {!phase.outcome.mine && (
              <Primary onPress={() => confirmExisting((phase.outcome as Extract<SubmitOutcome, { kind: 'duplicate' }>).existing)} accessibilityRole="button" accessibilityLabel="Confirm the existing report. You are standing near it">
                <PrimaryText>Confirm it</PrimaryText>
              </Primary>
            )}
            <Quiet onPress={again} accessibilityRole="button"><QuietText>Back to the form</QuietText></Quiet>
          </Card>
        )}

        {phase.step === 'problem' && phase.outcome.kind !== 'duplicate' && (
          <Card accessibilityRole="alert">
            <Strong>{phase.outcome.kind === 'refused' ? 'Lumo did not take this report' : 'Nothing was reported'}</Strong>
            <Paragraph>{phase.outcome.message}</Paragraph>
            <Quiet onPress={again} accessibilityRole="button"><QuietText>Back to the form</QuietText></Quiet>
          </Card>
        )}

        {phase.step === 'confirm_failed' && (
          <Card accessibilityRole="alert">
            <Strong>Not confirmed</Strong>
            <Paragraph>{phase.message}</Paragraph>
            <Quiet onPress={again} accessibilityRole="button"><QuietText>Back to the form</QuietText></Quiet>
          </Card>
        )}
      </Body>
    </Container>
  );
};

export default ReportHazardScreen;
