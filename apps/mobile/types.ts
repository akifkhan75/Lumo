// Shared domain types live in @lumo/types and are re-exported here so that
// mobile code can keep importing from a single local module. They were
// previously duplicated verbatim in this file (KI-6): two copies of the same
// contract that the compiler had no way to keep in step, so the client and the
// server could drift apart silently.
//
// Only types that are genuinely mobile-specific — the navigation parameter
// lists — are declared here.
import type { DetectionRecord } from '@lumo/types';
export * from '@lumo/types';

import type { UserSettings } from '@lumo/types';

export type RootStackParamList = {
  Boot: undefined;
  Auth: undefined;
  Dashboard: { onLogout: () => void; };
  Settings: { onLogout: () => void; currentSettings: UserSettings; onSave: (settings: UserSettings) => Promise<void>; };
  CommunitySafety: undefined;
  Journey: { kind?: 'walk_home' | 'date' | 'ride' | 'travel' | 'outdoor' | 'custom' } | undefined;
  FakeCall: undefined;
  // Takes no callback: reporting a hazard needs a real position and Lumo
  // cannot read one yet, so the screen explains that instead of submitting.
  ReportHazard: undefined;
  SafetyAssistant: undefined;
  // Settings are optional: Emergency is reachable signed out and before the
  // settings fetch finishes, and must open either way.
  JoinContact: { token?: string } | undefined;
  ContactAlert: { attemptId: string; title: string; body: string; responded: boolean };
  Practice: { settings?: UserSettings } | undefined;
  TraceRecorder: undefined;
  Safeword: undefined;
  History: undefined;
  Alarm: undefined;
  ProfileSharing: { settings?: UserSettings } | undefined;
  CancelPin: undefined;
  ContactReview: undefined;
  IncidentTimeline: { id: string };
  Emergency: { settings?: UserSettings; trigger?: 'manual' | 'shake' | 'voice' | 'safeword' | 'crash' | 'fall'; detection?: DetectionRecord; resume?: boolean; incidentId?: string } | undefined;
};

export type SettingsStackParamList = {
    SettingsRoot: { onLogout: () => void; currentSettings: UserSettings; onSave: (settings: UserSettings) => Promise<void>; };
    ProfileSettings: { currentSettings: UserSettings; onSave: (settings: UserSettings) => Promise<void>; };
    ContactSettings: { currentSettings: UserSettings; onSave: (settings: UserSettings) => Promise<void>; };
    AlertSettings: { currentSettings: UserSettings; onSave: (settings: UserSettings) => Promise<void>; };
    ContactRole: { token?: string } | undefined;
};
