/**
 * What an SMS says. The honesty scanner covers this file (PLAT-9).
 *
 * Until incidents (1.8) and the web page (1.11) exist there is no live-location link and no
 * guidance to put here, so the only body is deliberately small. It says what the sender asked
 * Lumo to do and nothing about what will happen next; it never says help is coming.
 */
/** From here, a message says it is late: below it the delay is noise. Mirrors LATE_NOTICE_SECONDS in the incident service. */
const LATE_NOTICE_SECONDS = 120;

/**
 * "It was late": an alert that could not be sent when it was triggered (the phone had no signal) and was sent as soon as it could be.
 * The contact is told how old it is, so they weigh it as what it is. Empty for an ordinary alert. Never says help is coming.
 */
export function lateSentence(lateBySeconds: number): string {
  if (!Number.isFinite(lateBySeconds) || lateBySeconds < LATE_NOTICE_SECONDS) return '';
  const minutes = Math.round(lateBySeconds / 60);
  const how = minutes < 60 ? `${minutes} minutes` : minutes < 120 ? 'about an hour' : `about ${Math.round(minutes / 60)} hours`;
  return ` This alert was triggered about ${how} before it could be sent: their phone had no signal until now.`;
}

/**
 * Added to an alert raised under duress (the person was made to look as if they cancelled it). Guidance, not a claim: Lumo does not know what is
 * happening, only that the person gave the signal they set up for this. It says what NOT to do first, because a call or message to their phone can be seen.
 */
export const DURESS_LINE = 'They may be under pressure right now: do not call or text them, as it may put them at risk. If you can, contact emergency services.';
export const DURESS_SPOKEN = 'They may be under pressure right now. Please do not call or text them, as it may put them at risk. If you can, contact emergency services.';

/**
 * One verified sentence, only when the check-in was brought forward because the journey's positions kept moving away from its destination (RES-14). It reports what the
 * positions showed and for how long. It says nothing about why, and never "taken", "lost" or "wrong way": Lumo does not know. No coordinate is in it.
 */
export function deviationSentence(senderName: string, minutes: number | null): string {
  if (minutes === null) return '';
  return ` The positions Lumo has for ${senderName}'s journey had been moving away from where they were going for about ${Math.max(1, Math.round(minutes))} minutes.`;
}

/** What Lumo last heard from a phone whose battery was nearly empty (RES-15). Both are facts the server holds; neither is a guess. */
export interface QuietFact { readonly heardAt: number; readonly batteryPct: number }

/**
 * One verified sentence, only when the check-in was brought forward because the phone went quiet on a low battery. It states the last time Lumo
 * heard from the phone and the battery then. It never says the phone died, is off, or is offline: Lumo does not know that, only that it stopped hearing.
 */
export function quietSentence(senderName: string, q: QuietFact | null): string {
  if (!q) return '';
  return ` Lumo last heard from ${senderName}'s phone at ${utcClock(q.heardAt)}, when its battery was ${Math.round(q.batteryPct)}%.`;
}

/**
 * What a phone call SAYS. Spoken once, by a machine, to someone who may have been woken by it.
 * It names who asked and says nothing about what will happen; "answered" is never treated as
 * understood, and nothing here asks the listener to press anything (a call is not an acknowledgement).
 */
export function voiceScript(senderName: string, kind: AlertKind = 'sos', lateBySeconds = 0, quiet: QuietFact | null = null, duress = false, deviationMinutes: number | null = null): string {
  const what = baseLine(senderName, kind, 'voice');
  return `This is an automated call from Lumo. ${what}${lateSentence(lateBySeconds)}${quietSentence(senderName, quiet)}${deviationSentence(senderName, deviationMinutes)} ${duress ? DURESS_SPOKEN : 'Please check your messages or call them.'} This message is automated and cannot take a reply.`;
}

/** The push notification text. Ids and the sender's name only: it crosses third parties and shows on a lock screen. */
export function pushBody(senderName: string, kind: AlertKind = 'sos', lateBySeconds = 0, quiet: QuietFact | null = null, duress = false, deviationMinutes: number | null = null): string {
  const base = baseLine(senderName, kind, 'push');
  return `${base}${lateSentence(lateBySeconds)}${quietSentence(senderName, quiet)}${deviationSentence(senderName, deviationMinutes)}${duress ? ` ${DURESS_LINE}` : ''}`;
}

export interface AlertLocation {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyM: number;
  /** Epoch ms, by the device clock. */
  readonly capturedAt: number;
}

/** Past this age a position is "last known", never "where they are". Mirrors CURRENT_FIX_MAX_AGE_MS. */
const FRESH_MS = 5 * 60 * 1000;

const utcClock = (ms: number): string => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

/**
 * An SMS cannot update, so a position in one must say WHEN it was and how precise, and a stale one must
 * say it is not necessarily where they are now. It is a fact about the past, worded as one.
 */
export function locationLine(loc: AlertLocation, now: number): string {
  const ageMin = Math.max(0, Math.round((now - loc.capturedAt) / 60_000));
  const stale = now - loc.capturedAt > FRESH_MS;
  const where = `https://maps.google.com/?q=${loc.latitude},${loc.longitude}`;
  const how = `${utcClock(loc.capturedAt)}, about ${ageMin} min before this was sent, within ${Math.round(loc.accuracyM)} m`;
  return stale
    ? `Last known location (${how}; they may have moved): ${where}`
    : `Location (${how}): ${where}`;
}

/**
 * `detected_fall` and `detected_crash`: an AUTOMATIC trigger fired and was not cancelled. The person did not "ask" for anything, so the words must not say they did (docs/specs/DETECTION_RECORD.md).
 * They say what the phone detected, that it is a detector's guess, and that the person may be unable to respond: a contact weighs it as what it is.
 */
export type AlertKind = 'sos' | 'missed_check_in' | 'detected_fall' | 'detected_crash';

/** The first sentence of every alert, in every channel, so SMS, push and voice cannot drift apart. */
export function baseLine(senderName: string, kind: AlertKind, channel: 'sms' | 'push' | 'voice' = 'sms'): string {
  switch (kind) {
    case 'missed_check_in':
      return channel === 'sms' ? `${senderName} had a Lumo check-in due and has not answered it. They may have forgotten or have no signal.` : `${senderName} has not answered a Lumo check-in.`;
    case 'detected_fall':
      return `${senderName}'s phone detected what may be a fall, and the alert was not cancelled. It may be a false alarm, or they may be unable to respond.`;
    case 'detected_crash':
      return `${senderName}'s phone detected what may be a hard impact or crash, and the alert was not cancelled. It may be a false alarm, or they may be unable to respond.`;
    default:
      return `${senderName} asked Lumo to alert you.`;
  }
}

/**
 * A missed check-in is NOT someone asking for help: they had a check-in due and did not answer. The words say exactly that and no
 * more (they may simply have forgotten, or have no signal), so a contact weighs it as what it is.
 */
export function alertBody(senderName: string, location: AlertLocation | null = null, now: number = Date.now(), kind: AlertKind = 'sos', lateBySeconds = 0, quiet: QuietFact | null = null, duress = false, deviationMinutes: number | null = null): string {
  const base = baseLine(senderName, kind, 'sms');
  const where = location ? ` ${locationLine(location, now)}.` : ' Their location was not available.';
  return `${base}${lateSentence(lateBySeconds)}${quietSentence(senderName, quiet)}${deviationSentence(senderName, deviationMinutes)}${duress ? ` ${DURESS_LINE}` : ''}${where} This is an automated message and replies are not read.`;
}

/** Telling a contact it ended. Sent only to contacts whose alert actually went. */
export function resolvedBody(senderName: string): string {
  return `${senderName} ended the alert. You do not need to do anything. This is an automated message.`;
}
