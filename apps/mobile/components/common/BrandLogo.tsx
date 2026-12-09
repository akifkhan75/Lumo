import React from 'react';
import { Image } from 'react-native';
import styled from 'styled-components/native';

/**
 * The Lumo logo (docs/gtm/BRANDING.md). `tone="dark"` is for a dark background (ink, the splash, the onboarding panel): the teal mark with a white wordmark. `light` is for white.
 * It is an image with the name "Lumo" for a screen reader; pass `decorative` when the name is already spoken next to it, so it is not announced twice.
 */
const MARK = { light: require('../../assets/brand/mark.png'), dark: require('../../assets/brand/mark-on-dark.png') };
const LOCKUP = { light: require('../../assets/brand/lockup.png'), dark: require('../../assets/brand/lockup-on-dark.png') };
/** The lockup's width over its height (the vector's viewBox is 594 by 232). */
export const LOCKUP_ASPECT = 594 / 232;

const Logo = styled(Image)<{ w: number; h: number }>`
  width: ${(p: { w: number }) => p.w}px;
  height: ${(p: { h: number }) => p.h}px;
`;

export interface BrandLogoProps {
  readonly variant?: 'mark' | 'lockup';
  readonly tone?: 'light' | 'dark';
  /** Height in points. The mark is drawn on a square canvas, so it is `height` wide too. */
  readonly height?: number;
  readonly decorative?: boolean;
}

export default function BrandLogo({ variant = 'lockup', tone = 'light', height = 40, decorative = false }: BrandLogoProps) {
  const lockup = variant === 'lockup';
  const width = lockup ? Math.round(height * LOCKUP_ASPECT) : height;
  return (
    <Logo
      source={(lockup ? LOCKUP : MARK)[tone]}
      w={width}
      h={height}
      resizeMode="contain"
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : 'Lumo'}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    />
  );
}
