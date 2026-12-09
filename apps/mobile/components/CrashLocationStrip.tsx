import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import styled from 'styled-components/native';

const Strip = styled(TouchableOpacity)`margin: 8px 16px; padding: 12px 16px; min-height: 48px; justify-content: center; border-radius: 12px; border-width: 2px; border-color: #1F7A64; background-color: #E8F6F2;`;
const Line = styled(Text)`font-size: 15px; font-weight: 700; color: #1F7A64;`;
const Sub = styled(Text)`font-size: 13px; color: #1F7A64; margin-top: 2px;`;

/**
 * Shown for as long as location is being read for crash detection (invariant 4). It says what it is for and that nothing leaves the phone, and one tap turns crash detection off.
 * Nothing renders when it is not in use.
 */
export default function CrashLocationStrip({ watching, onTurnOff }: { watching: boolean; onTurnOff: () => void }) {
  if (!watching) return null;
  return (
    <Strip onPress={onTurnOff} accessibilityRole="button" accessibilityLiveRegion="polite" accessibilityLabel="Your location is being used for crash detection. It stays on this phone. Double tap to turn crash detection off">
      <Line>Location is on for crash detection</Line>
      <Sub>It stays on this phone and is not sent anywhere. Tap to turn crash detection off.</Sub>
    </Strip>
  );
}
