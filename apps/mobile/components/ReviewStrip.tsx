import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import styled from 'styled-components/native';

const Strip = styled(TouchableOpacity)`margin: 8px 16px; padding: 12px 16px; min-height: 48px; justify-content: center; border-radius: 12px; border-width: 2px; border-color: #92400e; background-color: #fffbeb;`;
const Line = styled(Text)`font-size: 15px; font-weight: 700; color: #92400e;`;
const Sub = styled(Text)`font-size: 13px; color: #92400e; margin-top: 2px;`;

/**
 * A nudge on the dashboard when contacts are due to be confirmed (PRO-8): the person is asked to look at who can reach them, in front of what each receives. It names no
 * one (the dashboard can be seen over a shoulder) and does not go away until the question is answered. Nothing renders when nothing is due.
 */
export default function ReviewStrip({ count, onPress }: { count: number; onPress: () => void }) {
  if (count <= 0) return null;
  const what = count === 1 ? 'Check who can reach you' : `Check who can reach you (${count} to review)`;
  return (
    <Strip onPress={onPress} accessibilityRole="button" accessibilityLiveRegion="polite" accessibilityLabel={`${what}. Open to confirm your contacts are still right`}>
      <Line>{what}</Line>
      <Sub>It takes a minute. Your alerts keep working either way.</Sub>
    </Strip>
  );
}
