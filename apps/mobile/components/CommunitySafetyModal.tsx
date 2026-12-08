import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import { IconShield, IconUsers, IconWalk, IconCar, IconRoute, IconArrowLeft } from '../constants';
import {
  HAZARD_CONFIRMATION_FLOOR,
  HAZARD_SOURCE_LABELS,
  HAZARD_TYPE_LABELS,
  HAZARD_FLAG_REASON_LABELS,
  HazardFlagReason,
  NearbyHazardPage,
  NearbyHazardReport,
} from '../types';
import { useLocation } from '../hooks/useLocation';
import * as apiService from '../services/apiService';
import DemoBanner from './common/DemoBanner';

const Container = styled(View)`
  flex: 1;
  background-color: #f3f4f6;
  padding: 16px;
`;

const Header = styled(View)`
  flex-direction: row;
  align-items: center;
  margin-bottom: 16px;
  padding-top: 32px;
`;

const BackButton = styled(TouchableOpacity)`
  padding: 8px;
`;

const Title = styled(Text)`
  font-size: 24px;
  font-weight: bold;
  color: #1f2937;
  margin-start: 16px;
`;

const ScrollContainer = styled(ScrollView).attrs({
    contentContainerStyle: { paddingBottom: 16, gap: 16 }
})`
    flex: 1;
`;

const CloseButton = styled(TouchableOpacity)`
  background-color: #1f2937;
  padding: 16px;
  border-radius: 9999px;
  align-items: center;
  margin-top: 16px;
`;

const ButtonText = styled(Text)`
  color: white;
  font-size: 18px;
  font-weight: bold;
`;

const FeatureInfoContainer = styled(View)`
    flex-direction: row;
    align-items: flex-start;
    gap: 16px;
    padding: 16px;
    background-color: #ffffff;
    border-radius: 8px;
`;

const FeatureInfoTextContainer = styled(View)`
    flex: 1;
`;

const FeatureTitle = styled(Text)`
    font-weight: 600;
    color: #1f2937;
    font-size: 16px;
`;

const FeatureDescription = styled(Text)`
    color: #4b5563;
    margin-top: 4px;
    margin-bottom: 8px;
`;

const FeatureActionButton = styled(TouchableOpacity)``;

const FeatureActionText = styled(Text)`
    font-weight: 600;
    color: #0891b2; /* cyan-600 */
`;

const ViewContainer = styled(View)`
    padding: 8px;
`;

const Subtitle = styled(Text)`
    font-size: 18px;
    font-weight: bold;
    color: #1f2937;
    margin-bottom: 16px;
`;

const ReportCard = styled(View)`
    background-color: white;
    padding: 12px;
    border-radius: 8px;
    gap: 4px;
`;

const ReportHeaderRow = styled(View)`
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
`;

const ReportType = styled(Text)`
    font-weight: 700;
    color: #1f2937;
    flex: 1;
`;

const SourceTag = styled(Text)<{ verified: boolean }>`
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.3px;
    color: ${props => (props.verified ? '#065f46' : '#475569')};
    background-color: ${props => (props.verified ? '#d1fae5' : '#f1f5f9')};
    padding: 2px 6px;
    border-radius: 4px;
    overflow: hidden;
`;

const ReportBody = styled(Text)`
    color: #374151;
`;

const ReportMeta = styled(Text)`
    color: #6b7280;
    font-size: 12px;
`;

const UnconfirmedNote = styled(Text)`
    color: #92400e;
    font-size: 12px;
    line-height: 17px;
`;

const PlainNote = styled(Text)`
    color: #4b5563;
    line-height: 20px;
`;

// --- Components --- //

const FeatureInfo: React.FC<{
    icon: React.ReactNode;
    title: string;
    description: string;
    onAction?: () => void;
    actionText?: string;
}> = ({ icon, title, description, onAction, actionText }) => (
  <FeatureInfoContainer>
    <View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
        {icon}
    </View>
    <FeatureInfoTextContainer>
      <FeatureTitle>{title}</FeatureTitle>
      <FeatureDescription>{description}</FeatureDescription>
      {onAction && actionText && (
        <FeatureActionButton onPress={onAction}>
          <FeatureActionText>{actionText} &rarr;</FeatureActionText>
        </FeatureActionButton>
      )}
    </FeatureInfoTextContainer>
  </FeatureInfoContainer>
);

const SafeWalkView = () => {
  const [requestStatus, setRequestStatus] = useState<'idle' | 'pending' | 'accepted'>('idle');
  
  if (requestStatus === 'pending') {
    return <ViewContainer><ActivityIndicator /><Text style={{textAlign: 'center', marginTop: 8}}>Contacting volunteers...</Text></ViewContainer>;
  }
  if (requestStatus === 'accepted') {
    return <ViewContainer><Text style={{textAlign: 'center', color: '#059669'}}>Sarah V. has accepted your request!</Text></ViewContainer>;
  }

  return (
    <ViewContainer>
       <Subtitle>Available Volunteers</Subtitle>
       <TouchableOpacity onPress={() => {
           setRequestStatus('pending');
           setTimeout(() => setRequestStatus('accepted'), 2000);
       }} style={{backgroundColor: 'white', padding: 12, borderRadius: 8}}>
            <Text style={{fontWeight: '600'}}>Sarah V. (0.2 miles away) - Tap to Request</Text>
       </TouchableOpacity>
    </ViewContainer>
  )
};

/** "2 days ago" — an observation's age is as important as its content. */
const describeAge = (iso: string): string => {
    const ms = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(ms)) return 'reported at an unknown time';
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return 'reported just now';
    if (minutes < 60) return `reported ${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `reported ${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    return `reported ${days} day${days === 1 ? '' : 's'} ago`;
};

const CONFIDENCE_LINE = (r: NearbyHazardReport): string =>
    r.confidence === 'verified'
        ? `From a verified source (${HAZARD_SOURCE_LABELS[r.source] ?? r.source})`
        : r.confidence === 'confirmed'
          ? `Confirmed by ${r.confirmationCount} people`
          : r.confirmationCount === 0
            ? "One person's observation, not confirmed"
            : `${r.confirmationCount} confirmation${r.confirmationCount === 1 ? '' : 's'}, not enough to act on`;

const distanceLabel = (m: number): string => (m < 1000 ? `${m} m away` : `${(m / 1000).toFixed(1)} km away`);

const ReasonList = styled(View)`
    gap: 4px;
`;

const FLAG_REASONS = Object.keys(HAZARD_FLAG_REASON_LABELS) as HazardFlagReason[];

const HazardReportCard = ({ report }: { report: NearbyHazardReport }) => {
    const verified = report.source !== 'COMMUNITY';
    const [flag, setFlag] = useState<{ step: 'idle' | 'choosing' | 'sent' } | { step: 'error'; message: string }>({ step: 'idle' });
    const send = async (reason: HazardFlagReason) => {
        try {
            await apiService.flagHazardReport(report.id, reason);
            setFlag({ step: 'sent' });
        } catch (err) {
            // The server says why (an account too new, too many flags, already flagged): show that, never a generic success.
            setFlag({ step: 'error', message: err instanceof Error && err.message ? err.message : 'Could not send your flag.' });
        }
    };
    return (
        <ReportCard>
            <ReportHeaderRow>
                <ReportType>{HAZARD_TYPE_LABELS[report.type] ?? report.type}</ReportType>
                <SourceTag verified={verified}>
                    {HAZARD_SOURCE_LABELS[report.source] ?? report.source}
                </SourceTag>
            </ReportHeaderRow>
            <ReportMeta>
                {distanceLabel(report.distanceM)} · {describeAge(report.reportedAt)}
            </ReportMeta>
            <ReportMeta>{CONFIDENCE_LINE(report)}</ReportMeta>
            {/* The floor is the server's decision and arrives as influencesRouting and confidence; this only renders them. A report is an observation
                with an age and a count, never a score, and nothing here says an area is unsafe. */}
            {!report.influencesRouting && (
                <UnconfirmedNote>
                    Unconfirmed: fewer than {HAZARD_CONFIRMATION_FLOOR} people have reported this condition, so Lumo does not act on it.
                </UnconfirmedNote>
            )}
            {flag.step === 'idle' && (
                <TouchableOpacity onPress={() => setFlag({ step: 'choosing' })} accessibilityRole="button" accessibilityLabel="Flag this report as a problem">
                    <FeatureActionText>Something wrong with this report?</FeatureActionText>
                </TouchableOpacity>
            )}
            {flag.step === 'choosing' && (
                <ReasonList>
                    <PlainNote>What is wrong with it?</PlainNote>
                    {FLAG_REASONS.map(reason => (
                        <TouchableOpacity key={reason} onPress={() => send(reason)} accessibilityRole="button" accessibilityLabel={`Flag: ${HAZARD_FLAG_REASON_LABELS[reason]}`}>
                            <FeatureActionText>{HAZARD_FLAG_REASON_LABELS[reason]}</FeatureActionText>
                        </TouchableOpacity>
                    ))}
                </ReasonList>
            )}
            {flag.step === 'sent' && <PlainNote>Your flag was sent. When several people flag a report, it is hidden.</PlainNote>}
            {flag.step === 'error' && <PlainNote>{flag.message}</PlainNote>}
        </ReportCard>
    );
};

/**
 * Real data, near you (PREV-2, docs/specs/HAZARD_NEARBY.md). It READS the device's position and never asks on its own: asking happens only on the button, a user action.
 * With no position it says so and shows NOTHING, because "the newest reports anywhere" is not what the person asked about. If nothing is there it says nothing is there (this view
 * once showed two invented reports). There is no Confirm button on purpose: confirming a condition means standing in front of it, and a control here would only inflate a count remotely.
 */
const HazardReportsView = () => {
    const location = useLocation(true);
    const [page, setPage] = useState<NearbyHazardPage | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const fixRef = useRef(location.fix);
    fixRef.current = location.fix;
    const hasFix = location.fix !== null;

    const load = useCallback(async () => {
        const fix = fixRef.current;
        if (!fix) return;
        setError(null);
        setLoading(true);
        try {
            const data = await apiService.getNearbyHazardReports({ latitude: fix.latitude, longitude: fix.longitude });
            // A malformed response renders as "no reports", never as a crash on a screen someone opened because they wanted to know what was nearby.
            setPage(data && Array.isArray(data.reports) ? data : { radiusM: 0, truncated: false, nextCursor: null, reports: [] });
        } catch (err) {
            console.error(err);
            setError('Could not load reports.');
        } finally {
            setLoading(false);
        }
    }, []);

    // Load once when the first position arrives, not on every position update.
    useEffect(() => {
        if (hasFix) load();
    }, [hasFix, load]);

    const permission = location.permission;
    return (
        <ViewContainer>
            <Subtitle>Reported conditions near you</Subtitle>
            {permission === 'checking' && <ActivityIndicator />}
            {(permission === 'undetermined' || permission === 'denied') && (
                <ReportCard>
                    <ReportBody>Lumo needs your position to show what has been reported near you.</ReportBody>
                    <PlainNote>It reads your position on this phone only while this screen is open. Nothing is stored or shared.</PlainNote>
                    <TouchableOpacity onPress={location.request} accessibilityRole="button" accessibilityLabel="Allow Lumo to read your position to show nearby reports">
                        <FeatureActionText>Use my position &rarr;</FeatureActionText>
                    </TouchableOpacity>
                </ReportCard>
            )}
            {permission === 'blocked' && (
                <ReportCard>
                    <ReportBody>Location is turned off for Lumo, so it cannot show what has been reported near you.</ReportBody>
                    <PlainNote>You can turn it on in your phone's settings for Lumo.</PlainNote>
                </ReportCard>
            )}
            {permission === 'granted' && !hasFix && (
                <ReportCard>
                    <ReportBody>Finding your position&hellip;</ReportBody>
                    {location.watchFailed && <PlainNote>Your phone could not give a position. Try again in a moment.</PlainNote>}
                </ReportCard>
            )}
            {error !== null && (
                <ReportCard>
                    <ReportBody>{error}</ReportBody>
                    <TouchableOpacity onPress={load} accessibilityRole="button">
                        <FeatureActionText>Try again &rarr;</FeatureActionText>
                    </TouchableOpacity>
                </ReportCard>
            )}
            {hasFix && error === null && (page === null || loading) && <ActivityIndicator />}
            {hasFix && error === null && page !== null && page.reports.length === 0 && (
                <ReportCard>
                    <ReportBody>No reports.</ReportBody>
                    <PlainNote>
                        Nobody has reported a condition that is still current within {page.radiusM >= 1000 ? `${page.radiusM / 1000} km` : `${page.radiusM} m`} of you. That does not mean
                        nothing is wrong: it means nobody has reported it here.
                    </PlainNote>
                </ReportCard>
            )}
            {hasFix && error === null && page !== null && page.reports.length > 0 && (
                <View style={{ gap: 8 }}>
                    {page.truncated && (
                        <PlainNote>There are more reports in this area than Lumo can show at once. These are the newest.</PlainNote>
                    )}
                    {page.reports.map(report => (
                        <HazardReportCard key={report.id} report={report} />
                    ))}
                    {page.nextCursor !== null && <PlainNote>Only the newest reports are shown.</PlainNote>}
                </View>
            )}
        </ViewContainer>
    );
};


const CommunitySafetyScreen = () => {
  const navigation = useNavigation();
  const [view, setView] = useState<'main' | 'safeWalk' | 'hazardReports'>('main');
  const onClose = () => navigation.goBack();

  const renderContent = () => {
    switch(view) {
      case 'safeWalk': return <SafeWalkView />;
      case 'hazardReports': return <HazardReportsView />;
      default:
        return (
          <>
            <FeatureInfo icon={<IconWalk size={32} color="#0891b2" />} title="Safe Walk" description="Planned: request a volunteer to virtually accompany you." actionText="Preview" onAction={() => setView('safeWalk')} />
            <FeatureInfo icon={<IconRoute size={32} color="#0891b2" />} title="Path Deviation Alerts" description="Planned. Lumo does not track a route or notice a deviation yet." />
            <FeatureInfo icon={<IconShield size={32} color="#0891b2" />} title="Hazard reports" description="Conditions people have reported — lighting out, a path blocked. Reports expire on their own. Shows what has been reported near you. Submitting one is not available yet." actionText="View reports" onAction={() => setView('hazardReports')} />
            <FeatureInfo icon={<IconUsers size={32} color="#0891b2" />} title="Nearby Volunteers" description="Planned. No volunteer network exists and nobody is notified." />
            <FeatureInfo icon={<IconCar size={32} color="#0891b2" />} title="Impact Detection" description="Detects a large impact and opens the SOS screen. It cannot tell a crash from a dropped phone, and it alerts nobody. Enable in Settings." />
          </>
        );
    }
  }

  return (
    <Container>
      <Header>
        <BackButton onPress={view === 'main' ? onClose : () => setView('main')}>
          <IconArrowLeft size={24} color="#1f2937" />
        </BackButton>
        <Title>Community Hub</Title>
      </Header>
      
      <ScrollContainer>
        <DemoBanner>
          Safe Walk and Nearby Volunteers are not connected to anybody — no
          volunteer network exists. Hazard reports near you are real data from
          the server; submitting one is not available yet.
        </DemoBanner>
        {renderContent()}
      </ScrollContainer>
      
      <CloseButton onPress={onClose}>
        <ButtonText>{view === 'main' ? 'Got It' : 'Close'}</ButtonText>
      </CloseButton>
    </Container>
  );
};

export default CommunitySafetyScreen;