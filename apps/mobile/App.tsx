import React, { useState, useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, AppState, Linking } from 'react-native';
import { NavigationContainer, createNavigationContainerRef, useIsFocused, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { createNativeStackNavigator, NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActionButton, BottomNavContainer, Container, Header, HeaderActions, HeaderTextContainer, HelloRow, HelloText, MapViewContainer, NavItemContainer, NavItemLabel, RetryButton, RetryButtonText, SafetyAssistantButton, SettingsStatusRow, SettingsStatusStrip, SettingsStatusText, SOSButton, SOSButtonContainer, SOSText, VoiceGuardText } from './App.styled';
import { useShakeDetector } from './hooks/useShakeDetector';
import { useVoiceActivation } from './hooks/useVoiceActivation';
import { useAccidentDetector } from './hooks/useAccidentDetector';
import { useFeatureFlags } from './hooks/useFeatureFlags';
import { ApiError } from '@lumo/api-client';
import * as apiService from './services/apiService';
import { IconSettings, IconShield, IconWalk, IconTimer, IconFakeCall, IconSOS, IconAlert, IconMic, IconBot } from './constants';
import { UserSettings, RootStackParamList, SettingsStackParamList } from './types';


// Screen Imports
import AuthScreen from './components/auth/AuthScreen';
import BootScreen from './components/BootScreen';
import EmergencyScreen from './components/EmergencyModal';
import PracticeScreen from './components/PracticeScreen';
import TraceRecorderScreen from './components/TraceRecorderScreen';
import { traceRecorderEnabled } from './services/devTools';
import SafewordScreen from './components/SafewordScreen';
import HistoryScreen from './components/HistoryScreen';
import IncidentTimelineScreen from './components/IncidentTimelineScreen';
import ProfileSharingScreen from './components/ProfileSharingScreen';
import AlarmScreen from './components/AlarmScreen';
import CancelPinScreen from './components/CancelPinScreen';
import ContactReviewScreen from './components/ContactReviewScreen';
import ReviewStrip from './components/ReviewStrip';
import { useContactReview } from './hooks/useContactReview';
import { primeCancelPin } from './services/cancelPin';
import FakeCallScreen from './components/FakeCallScreen';
import SettingsScreen from './components/settings/SettingsModal';
import ProfileSettingsScreen from './components/settings/ProfileSettings';
import ContactSettingsScreen from './components/settings/ContactSettings';
import AlertSettingsScreen from './components/settings/AlertSettings';
import JourneyScreen from './components/JourneyScreen';
import SharingStrip from './components/SharingStrip';
import { useSharingIndicator } from './hooks/useSharingIndicator';
import { useSafeword } from './hooks/useSafeword';
import { useCrashSpeed } from './hooks/useCrashSpeed';
import CrashLocationStrip from './components/CrashLocationStrip';
import BrandLogo from './components/common/BrandLogo';
import AreYouOkPrompt from './components/AreYouOkPrompt';
import { detectionRecord, type SignalDecision, type SignalKind } from '@lumo/safety-domain';
import type { DetectionRecord } from '@lumo/types';
import { countsLastDay, loadCancellations, recordCancellation, saveCancellations, type Cancellation } from './services/cancellations';
import ContactRoleScreen from './components/settings/ContactRole';
import ContactAlertScreen from './components/ContactAlert';
import { lastAlertTap, listenForAlerts, prepareNotifications, reportReceived } from './services/pushService';
import { inviteTokenFrom } from './services/inviteLink';
import CommunitySafetyScreen from './components/CommunitySafetyModal';
import ReportHazardScreen from './components/ReportHazardModal';
import SafetyAssistantScreen from './components/SafetyAssistantModal';
import MapSurface from './components/MapSurface';
import LocationStatus from './components/LocationStatus';
import { useLocation } from './hooks/useLocation';
import { useNearbyHazards } from './hooks/useNearbyHazards';


const DashboardScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Dashboard'>>();
  const { onLogout } = route.params;

  // Settings are NOT a precondition for anything on this screen. The SOS
  // control, the dialler and every navigation item render from the first frame;
  // settings only add the greeting, the profile and the hands-free triggers.
  // Gating the whole screen on this fetch meant a slow or failed request left
  // someone with a spinner or an error and no way to reach help (KI-27).
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const settings = await apiService.getSettings();
      setUserSettings(settings);
    } catch (err) {
      // Only the server explicitly rejecting the token ends the session. A
      // timeout, a dropped connection or a 5xx says nothing about the token, and
      // signing someone out because their signal dropped would put a login in
      // front of the one situation where they can least afford it.
      if (err instanceof ApiError && err.isUnauthorized) {
        onLogout();
        return;
      }
      setError("Couldn't load your settings.");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, [onLogout]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Works with or without settings. It used to return early when they had not
  // loaded, which made the button and every automatic trigger do nothing.
  const activate = useCallback((trigger: 'manual' | 'shake' | 'voice' | 'safeword' | 'crash' | 'fall', detection?: DetectionRecord) => {
    navigation.navigate('Emergency', { settings: userSettings ?? undefined, trigger, ...(detection ? { detection } : {}) });
  }, [userSettings, navigation]);
  const handleActivateEmergency = useCallback(() => activate('manual'), [activate]);
  const handleShake = useCallback(() => activate('shake'), [activate]);
  // The sequence detector (DET-4) has already judged this: a plain question for a fall or an impact with no vehicle speed (AreYouOkPrompt), the cancellable countdown for a crash at speed.
  // Nobody is alerted until that countdown runs out.
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ decision: SignalDecision; trigger: 'crash' | 'fall' | 'voice' } | null>(null);
  const askedKind = useRef<SignalKind>('fall');
  const cancellations = useRef<Cancellation[]>([]);
  useEffect(() => { loadCancellations().then(l => { cancellations.current = l; }); }, []);
  const answeredOk = useCallback(() => {
    setAsking(false);
    pending.current = null;
    cancellations.current = recordCancellation(cancellations.current, askedKind.current, Date.now());
    saveCancellations(cancellations.current);
  }, []);
  const [heard, setHeard] = useState<'motion' | 'voice'>('motion');
  const handleCrash = useCallback((decision?: SignalDecision) => {
    // COUNTDOWN: a crash at vehicle speed goes straight to the cancellable countdown. CONFIRM: ask first.
    if (decision?.action === 'CONFIRM') { askedKind.current = decision.basis.find(b => b.status === 'COUNTED')?.kind ?? 'fall'; pending.current = { decision, trigger: motionTrigger(decision) }; setHeard('motion'); setAsking(true); }
    else activate(decision ? motionTrigger(decision) : 'crash', decision ? detectionRecord(decision, false) : undefined);
  }, [activate]);
  // Voice goes through the same engine. Ask first when the transcript was only a weak match; otherwise the existing cancellable countdown
  // A safeword (ESCALATE_NOW) starts the emergency screen with the short deliberate-act countdown (3 s, cancellable), not the automatic 10 s.
  const handleVoice = useCallback((decision?: SignalDecision) => {
    if (decision?.action === 'CONFIRM') { askedKind.current = decision.basis.find(b => b.status === 'COUNTED')?.kind ?? 'wake_word'; pending.current = { decision, trigger: 'voice' }; setHeard('voice'); setAsking(true); }
    else activate(decision?.action === 'ESCALATE_NOW' ? 'safeword' : 'voice', decision ? detectionRecord(decision, false) : undefined);
  }, [activate]);
  // The person was ASKED and did not say they were OK (no answer, or "I need help"): the record says so.
  const startCrashCountdown = useCallback(() => {
    setAsking(false);
    const p = pending.current;
    pending.current = null;
    activate(p?.trigger ?? 'crash', p ? detectionRecord(p.decision, true) : undefined);
  }, [activate]);

  // Keep the emergency token fresh whenever the app opens signed in (PLAT-4), so an SOS never depends on the
  // login still being valid. A failure here is silent and not fatal. And an SOS that was in progress when the
  // app was last closed is shown again: the server dispatches it whether or not this app is ever reopened.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try { await apiService.mintEmergencyToken(); } catch { /* not fatal */ }
      try {
        const active = await apiService.loadActiveSos();
        if (!cancelled && active) navigation.navigate('Emergency', { resume: true });
      } catch { /* nothing to resume */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Alerts addressed to THIS phone as someone's contact (docs/specs/NOTIFICATIONS.md), and the app link a contact is sent.
  // A notification received or tapped here is reported as received; one that arrives while the app is closed cannot be.
  useEffect(() => {
    const open = (tap: { attemptId: string; title: string; body: string; responded: boolean }) => navigation.navigate('ContactAlert', tap);
    let stop: () => void = () => undefined;
    (async () => {
      try {
        await prepareNotifications();
        stop = listenForAlerts(open);
        const tap = await lastAlertTap(); // the alert the app was opened by
        if (tap) {
          reportReceived(tap.attemptId, 'delivered');
          if (tap.responded) reportReceived(tap.attemptId, 'acknowledged');
          open(tap);
        }
      } catch { /* alerts still arrive; the screen just does not open by itself */ }
    })();
    const claim = (url: string | null | undefined) => {
      const token = url && /^lumo:\/\/claim\//i.test(url) ? inviteTokenFrom(url) : null;
      if (token) navigation.navigate('JoinContact', { token });
    };
    Linking.getInitialURL().then(claim).catch(() => undefined);
    const sub = Linking.addEventListener('url', e => claim(e.url));
    return () => { stop(); sub.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveSettings = useCallback(async (newSettings: UserSettings) => {
    try {
        const updatedSettings = await apiService.updateSettings(newSettings);
        setUserSettings(updatedSettings);
    } catch (err) {
        Alert.alert("Error", "Failed to save settings. Please try again.");
        console.error(err);
    }
  }, []);

  const safeword = useSafeword();
  const sharing = useSharingIndicator(true);
  const review = useContactReview();

  // The person's own setting AND the server's switch (PLAT-6): a trigger Lumo has paused does nothing, whatever the setting says.
  const featureFlags = useFeatureFlags();
  const shakeEnabled = (userSettings?.security.shakeToSosEnabled ?? false) && featureFlags.shake_trigger;
  const voiceEnabled = (userSettings?.security.voiceActivationEnabled ?? false) && featureFlags.voice_trigger;
  const accidentEnabled = (userSettings?.security.accidentDetectionEnabled ?? false) && featureFlags.crash_trigger;

  useShakeDetector(handleShake, shakeEnabled);
  const { error: voiceError, isListening, clearError: clearVoiceError } = useVoiceActivation(handleVoice, voiceEnabled, safeword, () => countsLastDay(cancellations.current, Date.now()));
  const crashSpeed = useCrashSpeed(accidentEnabled);
  useAccidentDetector(handleCrash, accidentEnabled, crashSpeed.contextAt, () => countsLastDay(cancellations.current, Date.now())); // the decision is not needed: the countdown it opens is the question
  const turnOffCrashDetection = useCallback(() => {
    if (userSettings) handleSaveSettings({ ...userSettings, security: { ...userSettings.security, accidentDetectionEnabled: false } });
  }, [userSettings, handleSaveSettings]);

  // Read inside the effect below without making it a dependency. Saving
  // settings replaces this object, and an effect that both depends on it and
  // writes to it re-fires forever — previously one alert and one PUT per
  // render, indefinitely.
  const userSettingsRef = useRef(userSettings);
  userSettingsRef.current = userSettings;
  const handledVoiceErrorRef = useRef<string | null>(null);

  useEffect(() => {
      if (!voiceError) {
          handledVoiceErrorRef.current = null;
          return;
      }
      // One alert per distinct failure, never one per render.
      if (handledVoiceErrorRef.current === voiceError) return;
      handledVoiceErrorRef.current = voiceError;

      Alert.alert(
          "Voice activation stopped",
          `${voiceError}\n\nHands-free SOS is off. The SOS button and shake-to-SOS still work. You can re-enable voice in Settings.`
      );

      const current = userSettingsRef.current;
      if (current?.security.voiceActivationEnabled) {
          handleSaveSettings({
              ...current,
              security: { ...current.security, voiceActivationEnabled: false }
          });
      }
      clearVoiceError();
  }, [voiceError, handleSaveSettings, clearVoiceError]);

  // Position is read only while this screen is focused AND the app is in the
  // foreground (docs/specs/LOCATION.md). Nothing is uploaded or shared.
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  const location = useLocation(focused && appActive);
  const nearbyHazards = useNearbyHazards(location.fix, focused && appActive);

  // Back in the foreground: re-read the settings, quietly. Loading them is also what keeps this phone's offline copy of the contacts who agreed
  // in step with the server (a contact who withdraws must not stay addressable by the pre-filled text for longer than the phone has had no
  // signal). A failure changes nothing on screen: the last settings stay.
  const wasActive = useRef(appActive);
  useEffect(() => {
    if (appActive && !wasActive.current) apiService.getSettings().then(setUserSettings).catch(() => undefined);
    wasActive.current = appActive;
  }, [appActive]);

  return (
    <Container>
      <MapViewContainer>
         {/* Hazard reports are not drawn here. They carry real coordinates
             now and this is a JPEG, so there is no projection from one to the
             other — a pin placed on this image would be decoration. They are
             listed, with their age and confirmations, in the Community Hub. */}
         <MapSurface fix={location.fix} hazards={nearbyHazards} />
         <Header>
            <HeaderTextContainer>
                <HelloRow>
                    {/* The mark is decoration here: the greeting beside it is the text a screen reader needs. */}
                    <BrandLogo variant="mark" tone="dark" height={30} decorative />
                    <HelloText>{userSettings ? `Hello ${userSettings.personalInfo.fullName},` : 'Hello,'}</HelloText>
                </HelloRow>
<LocationStatus location={location} />
                {isListening && <VoiceGuardText><IconMic size={12} color="#17705A" /> Voice Guard Active</VoiceGuardText>}
            </HeaderTextContainer>
            <HeaderActions>
                <ActionButton onPress={() => navigation.navigate('ReportHazard')} accessibilityRole="button" accessibilityLabel="Report a condition of a place, like a light that is out">
                    <IconAlert size={24} color="#f97316" />
                </ActionButton>
                 <ActionButton
                    // Settings need the loaded settings to edit; without them there is nothing to open.
                    disabled={!userSettings}
                    accessibilityRole="button"
                    accessibilityLabel={userSettings ? 'Open settings, contacts and alerts' : 'Settings are not available until they have loaded'}
                    accessibilityState={{ disabled: !userSettings }}
                    onPress={() => userSettings && navigation.navigate('Settings', { onLogout: onLogout, currentSettings: userSettings, onSave: handleSaveSettings })}
                >
                    <IconSettings size={24} color="#44586A" />
                </ActionButton>
            </HeaderActions>
         </Header>
      </MapViewContainer>
      {!userSettings && (
        <SettingsStatusStrip>
          <SettingsStatusRow>
            {isLoading && <ActivityIndicator size="small" color="#78350f" />}
            <SettingsStatusText accessibilityLiveRegion="polite">
              {isLoading ? 'Loading your settings…' : (error ?? "Couldn't load your settings.")}
            </SettingsStatusText>
          </SettingsStatusRow>
          <SettingsStatusText>
            Shake, voice and crash triggers are off until your settings load.
            The SOS button still opens the emergency screen and phone dialler.
          </SettingsStatusText>
          {!isLoading && (
            <RetryButton
              onPress={fetchData}
              accessibilityRole="button"
              accessibilityLabel="Try loading your settings again"
            >
              <RetryButtonText>Try again</RetryButtonText>
            </RetryButton>
          )}
        </SettingsStatusStrip>
      )}
      <AreYouOkPrompt visible={asking} heard={heard} onOk={answeredOk} onHelp={startCrashCountdown} onTimeout={startCrashCountdown} />
      <CrashLocationStrip watching={crashSpeed.watching} onTurnOff={turnOffCrashDetection} />
      <SharingStrip count={sharing.count} onPress={() => navigation.navigate('Journey')} />
      <ReviewStrip count={review.needReview} onPress={() => navigation.navigate('ContactReview')} />
      <BottomNavContainer>
            <NavItemContainer onPress={() => navigation.navigate('CommunitySafety')} accessibilityRole="button" accessibilityLabel="Open community safety reports">
                <IconShield size={28} color="#44586A" />
                <NavItemLabel>Community</NavItemLabel>
            </NavItemContainer>
            <NavItemContainer onPress={() => navigation.navigate('Journey')} accessibilityRole="button" accessibilityLabel="Start or view a journey">
                <IconWalk size={28} color="#44586A" />
                <NavItemLabel>Journey</NavItemLabel>
            </NavItemContainer>
            <SOSButtonContainer>
                <SOSButton
                    onPress={handleActivateEmergency}
                    accessibilityRole="button"
                    accessibilityLabel="Emergency. Opens the emergency screen and phone dialler"
                >
                    <IconSOS size={32} color="white" />
                    <SOSText>SOS</SOSText>
                </SOSButton>
            </SOSButtonContainer>
            <NavItemContainer onPress={() => navigation.navigate('Journey', { kind: 'custom' })} accessibilityRole="button" accessibilityLabel="Start a check-in timer">
                <IconTimer size={28} color="#44586A" />
                <NavItemLabel>Check-In</NavItemLabel>
            </NavItemContainer>
            <NavItemContainer onPress={() => navigation.navigate('FakeCall')} accessibilityRole="button" accessibilityLabel="Start a fake call">
                <IconFakeCall size={28} color="#44586A" />
                <NavItemLabel>Fake Call</NavItemLabel>
            </NavItemContainer>
      </BottomNavContainer>
      <SafetyAssistantButton onPress={() => navigation.navigate('SafetyAssistant')} accessibilityRole="button" accessibilityLabel="Open the safety assistant">
          <IconBot size={32} color="white" />
      </SafetyAssistantButton>
    </Container>
  );
};


const SettingsStack = createNativeStackNavigator<SettingsStackParamList>();

const SettingsNavigator = ({ route }: { route: RouteProp<RootStackParamList, 'Settings'> }) => {
    const { onLogout, currentSettings, onSave } = route.params;
    return (
        <SettingsStack.Navigator screenOptions={{ headerShown: false }}>
            <SettingsStack.Screen 
                name="SettingsRoot" 
                component={SettingsScreen} 
                initialParams={{ onLogout, currentSettings, onSave }}
            />
            <SettingsStack.Screen 
                name="ProfileSettings" 
                component={ProfileSettingsScreen}
                initialParams={{ currentSettings, onSave }}
            />
            <SettingsStack.Screen 
                name="ContactSettings" 
                component={ContactSettingsScreen} 
                initialParams={{ currentSettings, onSave }}
            />
            <SettingsStack.Screen name="ContactRole" component={ContactRoleScreen} />
            <SettingsStack.Screen 
                name="AlertSettings" 
                component={AlertSettingsScreen}
                initialParams={{ currentSettings, onSave }}
            />
        </SettingsStack.Navigator>
    );
};

const MainStack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

type AuthState = 'restoring' | 'signedIn' | 'signedOut';

const motionTrigger = (d: SignalDecision): 'crash' | 'fall' => (d.basis.find(b => b.status === 'COUNTED')?.kind === 'fall' ? 'fall' : 'crash');

const App = () => {
    // The stored session is read once on launch (KI-4). Until that finishes the
    // app shows a boot screen that carries its own emergency control, and any
    // fault reading it means signed out, never a crash.
    const [authState, setAuthState] = useState<AuthState>('restoring');

    useEffect(() => {
        let cancelled = false;
        apiService
            .restoreSession()
            .then((restored) => { if (!cancelled) setAuthState(restored ? 'signedIn' : 'signedOut'); })
            .catch(() => { if (!cancelled) setAuthState('signedOut'); });
        return () => { cancelled = true; };
    }, []);

    // Whether a cancel PIN is set, known before any press: the emergency screen opens signed out and offline, and a press must not wait on the keystore.
    useEffect(() => { primeCancelPin(); }, []);

    const handleLogin = useCallback(() => setAuthState('signedIn'), []);
    // Stable identity: it is handed to screens through route params and read in
    // an effect dependency, so a new function each render would refetch forever.
    const handleLogout = useCallback(() => {
        // Clears the in-memory token and the stored one. Logout used to clear
        // neither, so the next launch restored a session the user had ended.
        // Not awaited: the in-memory token is cleared synchronously inside, and
        // the storage delete cannot reject (tokenStorage swallows its own faults).
        apiService.signOut();
        setAuthState('signedOut');
    }, []);

    // The emergency screen is registered outside the auth conditional, so it
    // survives the session changing underneath it — a stored session finishing
    // its restore, or a 401 landing — and the user is not moved off it. But the
    // screens that were beneath it are removed by that change, which leaves a
    // stack of one route: Close then has nowhere to go and silently does
    // nothing. Put the correct root back underneath, keeping them where they are.
    useEffect(() => {
        if (authState === 'restoring' || !navigationRef.isReady()) return;
        const state = navigationRef.getRootState();
        const only = state?.routes.length === 1 ? state.routes[0] : undefined;
        if (!only || only.name !== 'Emergency') return;
        const root = authState === 'signedIn'
            ? { name: 'Dashboard' as const, params: { onLogout: handleLogout } }
            : { name: 'Auth' as const };
        navigationRef.resetRoot({
            index: 1,
            routes: [root, { name: 'Emergency', key: only.key, params: only.params as RootStackParamList['Emergency'] }],
        });
    }, [authState, handleLogout]);

    return (
        <NavigationContainer ref={navigationRef}>
            <MainStack.Navigator screenOptions={{ headerShown: false }}>
                {authState === 'restoring' ? (
                    <MainStack.Screen name="Boot">
                        {props => <BootScreen onEmergency={() => props.navigation.navigate('Emergency')} />}
                    </MainStack.Screen>
                ) : authState === 'signedOut' ? (
                     <MainStack.Screen name="Auth">
                        {props => (
                            <AuthScreen
                                {...props}
                                onLoginSuccess={handleLogin}
                                onEmergency={() => props.navigation.navigate('Emergency')}
                            />
                        )}
                    </MainStack.Screen>
                ) : (
                    <>
                        <MainStack.Screen 
                            name="Dashboard"
                            component={DashboardScreen} 
                            initialParams={{ onLogout: handleLogout }}
                        />
                        <MainStack.Group screenOptions={{ presentation: 'modal' }}>
                            <MainStack.Screen name="Settings" component={SettingsNavigator} />
                            <MainStack.Screen name="CommunitySafety" component={CommunitySafetyScreen} />
                            <MainStack.Screen name="Journey" component={JourneyScreen} />
                            <MainStack.Screen name="Practice" component={PracticeScreen} />
                            <MainStack.Screen name="Safeword" component={SafewordScreen} />
                            {traceRecorderEnabled() && <MainStack.Screen name="TraceRecorder" component={TraceRecorderScreen} />}
                            <MainStack.Screen name="History" component={HistoryScreen} />
                            <MainStack.Screen name="IncidentTimeline" component={IncidentTimelineScreen} />
                            <MainStack.Screen name="ProfileSharing" component={ProfileSharingScreen} />
                            <MainStack.Screen name="CancelPin" component={CancelPinScreen} />
                            <MainStack.Screen name="ContactReview" component={ContactReviewScreen} />
                            <MainStack.Screen name="FakeCall" component={FakeCallScreen} />
                            <MainStack.Screen name="ReportHazard" component={ReportHazardScreen} />
                            <MainStack.Screen name="SafetyAssistant" component={SafetyAssistantScreen} />
                            <MainStack.Screen name="ContactAlert" component={ContactAlertScreen} />
                            <MainStack.Screen name="JoinContact" component={ContactRoleScreen} />
                        </MainStack.Group>
                    </>
                )}
                {/* Outside the auth conditional on purpose: the emergency screen
                    must exist whether or not anyone is signed in. */}
                <MainStack.Group screenOptions={{ presentation: 'fullScreenModal' }}>
                    <MainStack.Screen name="Emergency" component={EmergencyScreen} />
                    {/* Like Emergency, outside the auth conditional: the alarm needs no account and no network (RES-19). */}
                    <MainStack.Screen name="Alarm" component={AlarmScreen} />
                </MainStack.Group>
            </MainStack.Navigator>
        </NavigationContainer>
    );
};


export default App;