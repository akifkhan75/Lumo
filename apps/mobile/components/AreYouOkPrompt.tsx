import React, { useEffect, useRef, useState } from 'react';
import { Modal, Text, TouchableOpacity, Vibration, View } from 'react-native';
import styled from 'styled-components/native';

/** How long the person has to answer before the existing cancellable emergency countdown opens. */
export const ASK_SECONDS = 15;

const Backdrop = styled(View)`flex: 1; background-color: rgba(15, 23, 42, 0.92); justify-content: center; padding: 24px;`;
const Card = styled(View)`background-color: #ffffff; border-radius: 20px; padding: 24px;`;
const Title = styled(Text)`font-size: 28px; font-weight: 800; color: #041623; text-align: center;`;
const Body = styled(Text)`font-size: 17px; color: #0A2030; text-align: center; margin-top: 12px;`;
const Seconds = styled(Text)`font-size: 48px; font-weight: 800; color: #b91c1c; text-align: center; margin-top: 12px;`;
const Ok = styled(TouchableOpacity)`margin-top: 20px; min-height: 64px; border-radius: 16px; background-color: #166534; align-items: center; justify-content: center;`;
const Help = styled(TouchableOpacity)`margin-top: 12px; min-height: 64px; border-radius: 16px; background-color: #b91c1c; align-items: center; justify-content: center;`;
const BtnText = styled(Text)`font-size: 20px; font-weight: 800; color: #ffffff;`;

/**
 * "Are you OK?" (DET-4, AI_SAFETY_SPEC section 7). Shown when the motion detector found a candidate it can only ASK about (a fall, or an impact with no vehicle speed).
 * It is a question, not an alert: nobody is told anything while it is up. Three ways out, none needing precision:
 *   "I'm OK"        closes it (the person is fine);
 *   "I need help"   opens the emergency countdown now;
 *   no answer       opens the emergency countdown when the time runs out. A person who cannot answer must not be left unanswered.
 * The countdown it opens is still cancellable, so a person who simply was not looking can still stop it.
 * Visible, vibrates, and announces itself and the time left every 5 seconds to a screen reader. Not a sound: none is played (KI-152).
 */
export default function AreYouOkPrompt({ visible, onOk, onHelp, onTimeout, seconds = ASK_SECONDS, heard = 'motion' }: { visible: boolean; onOk: () => void; onHelp: () => void; onTimeout: () => void; seconds?: number; heard?: 'motion' | 'voice' }) {
  const [left, setLeft] = useState(seconds);
  const timeoutRef = useRef(onTimeout);
  timeoutRef.current = onTimeout;

  useEffect(() => {
    if (!visible) return undefined;
    setLeft(seconds);
    Vibration.vibrate([0, 400, 200, 400]);
    let remaining = seconds;
    const h = setInterval(() => {
      remaining -= 1;
      setLeft(remaining);
      if (remaining <= 0) {
        clearInterval(h);
        timeoutRef.current();
      }
    }, 1000);
    return () => { clearInterval(h); Vibration.cancel(); };
  }, [visible, seconds]);

  const announced = Math.max(0, Math.ceil(left / 5) * 5);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onOk} statusBarTranslucent>
      <Backdrop>
        <Card accessibilityViewIsModal>
          <Title accessibilityRole="header">Are you OK?</Title>
          <Body accessibilityLiveRegion="polite">{`${heard === 'voice' ? 'We heard something that may be a call for help.' : 'We noticed a hard impact or fall.'} If you do not answer in about ${announced} seconds, a countdown starts to alert your contacts.`}</Body>
          <Seconds accessibilityElementsHidden importantForAccessibility="no">{Math.max(0, left)}</Seconds>
          <Ok onPress={onOk} accessibilityRole="button" accessibilityLabel="I am OK. Close this and do not alert anyone"><BtnText>I'm OK</BtnText></Ok>
          <Help onPress={onHelp} accessibilityRole="button" accessibilityLabel="I need help. Start the alert countdown now"><BtnText>I need help</BtnText></Help>
        </Card>
      </Backdrop>
    </Modal>
  );
}
