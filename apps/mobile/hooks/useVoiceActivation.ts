import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeModules } from 'react-native';
import { voiceBus } from '../services/voiceBus';
import { PROVISIONAL_SPEECH_THRESHOLDS, decideSignals, speechSignals, type SignalDecision, type SignalKind } from '@lumo/safety-domain';

// The matching moved to @lumo/safety-domain (speech.ts, docs/specs/SPEECH_TRIGGERS.md) so it is pure, tested, and judged by the same decision engine as the crash detector.
// This hook only runs the platform recogniser and hands it the transcript alternatives. It is still string matching over a transcript, NOT a wake-word model: UNVALIDATED (KI-154).
const RESTART_DELAY_MS = 500;

const COOLDOWN_MS = 15_000;

export const useVoiceActivation = (
    onDecision: (decision: SignalDecision) => void,
    enabled: boolean,
    /** The person's own safeword, held on the phone only. Null/undefined: none set. */
    safeword?: string | null,
    /** How many times in the last day the person has said "I'm OK" to each trigger. */
    getCancellations?: () => Partial<Record<SignalKind, number>>,
) => {
    const [isListening, setIsListening] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Held in a ref so a change of callback identity does not tear down and
    // restart the recognizer. The caller's onActivate is rebuilt whenever user
    // settings change, and destroying the recognizer on every settings save
    // left a window with no hands-free trigger at all.
    const onDecisionRef = useRef(onDecision);
    onDecisionRef.current = onDecision;
    const safewordRef = useRef(safeword);
    safewordRef.current = safeword;
    const cancellationsRef = useRef(getCancellations);
    cancellationsRef.current = getCancellations;
    const quietUntilRef = useRef(0);

    const clearError = useCallback(() => setError(null), []);

    useEffect(() => {
        // Voice module is only available in custom dev clients / native builds, not standard Expo Go
        const isVoiceAvailable = !!NativeModules.Voice;
        if (!isVoiceAvailable) {
            if (enabled) {
                console.log('Voice activation is not supported in Expo Go (requires a custom development build).');
            }
            setIsListening(false);
            return;
        }

        let Voice: any;
        try {
            Voice = require('@react-native-voice/voice').default;
        } catch (e: any) {
            if (enabled) {
                setError('Voice recognition module failed to load: ' + e?.message);
            }
            return;
        }

        if (!Voice) return;

        // Guards every async continuation below: once the effect is cleaned up,
        // nothing may restart the recognizer or write state.
        let disposed = false;
        let restartTimer: ReturnType<typeof setTimeout> | null = null;

        const onSpeechResults = (e: any) => {
            // Every alternative the recogniser returns, best first: a coined wake word is often ranked second or third. The pure matcher
            // turns them into signals and the decision engine decides; a confident-looking transcript is not, by itself, a reason to alert anyone.
            const alternatives: string[] = Array.isArray(e?.value) ? e.value.filter((v: unknown) => typeof v === 'string') : [];
            if (alternatives.length === 0) return;
            voiceBus.publish(alternatives);
            // The safeword test screen is open: it may listen, and NOTHING may be raised, so saying the word to try it cannot start a real emergency.
            if (voiceBus.isSuspended()) return;
            const now = Date.now();
            if (now < quietUntilRef.current) return;
            const decision = decideSignals({
                signals: speechSignals(alternatives, { safeword: safewordRef.current, at: now, context: { sessionActive: false, isNight: false } }),
                thresholds: PROVISIONAL_SPEECH_THRESHOLDS,
                regionId: 'any',
                enabled: { wake_word: true, distress_phrase: true, safeword: true },
                cancellationsLastDay: cancellationsRef.current?.(),
                now,
            });
            if (decision.action !== 'CONFIRM' && decision.action !== 'COUNTDOWN' && decision.action !== 'ESCALATE_NOW') return;
            quietUntilRef.current = now + COOLDOWN_MS;
            onDecisionRef.current(decision);
        };

        const onSpeechError = (e: any) => {
            if (disposed) return;
            setError(e.error?.message || 'An unknown voice error occurred');
            setIsListening(false);
        };

        const onSpeechEnd = () => {
            if (disposed) return;
            setIsListening(false);
            if (enabled) {
                restartTimer = setTimeout(startListening, RESTART_DELAY_MS);
            }
        };

        Voice.onSpeechResults = onSpeechResults;
        Voice.onSpeechError = onSpeechError;
        Voice.onSpeechEnd = onSpeechEnd;
        Voice.onSpeechStart = () => {
            if (!disposed) setIsListening(true);
        };

        const startListening = async () => {
            if (disposed || !enabled) return;
            try {
                await Voice.start('en-US');
                if (disposed) return;
                voiceBus.setListening(true);
                setIsListening(true);
                setError(null);
            } catch (e: any) {
                if (!disposed) setError(e.toString());
            }
        };

        const stopListening = async () => {
            try {
                await Voice.stop();
                await Voice.destroy();
                if (!disposed) setIsListening(false);
            } catch (e: any) {
                console.error('Error stopping voice recognition:', e);
            }
        };

        if (enabled) {
            startListening();
        } else {
            // Turning the feature off clears any stale failure. Without this the
            // error outlives the feature and the UI keeps reporting a fault for
            // something that is no longer running.
            setError(null);
            stopListening();
        }

        return () => {
            disposed = true;
            voiceBus.setListening(false);
            if (restartTimer) clearTimeout(restartTimer);
            try {
                Voice.destroy().then(Voice.removeAllListeners).catch((e: any) => console.error("Error destroying voice listener", e));
            } catch (e) {
                // ignore
            }
        };
    }, [enabled]);

    return { isListening, error, clearError };
};
