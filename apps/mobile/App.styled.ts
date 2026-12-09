import { Text, TouchableOpacity, View } from 'react-native';
import styled from 'styled-components/native';


export const Container = styled(View)`
  flex: 1;
  background-color: #ffffff;
`;

export const LoadingContainer = styled(View)`
    flex: 1;
    justify-content: center;
    align-items: center;
`;

export const ErrorContainer = styled(View)`
    flex: 1;
    justify-content: center;
    align-items: center;
    padding: 32px;
`;

export const ErrorText = styled(Text)`
    color: red;
    text-align: center;
`;

export const MapViewContainer = styled(View)`
  flex: 1;
  background-color: #DDE6EB;
`;

export const Header = styled(View)`
    position: absolute;
    top: 40px;
    start: 16px;
    end: 16px;
    flex-direction: row;
    justify-content: space-between;
    align-items: flex-start;
    z-index: 10;
`;

// A real map is light and busy, unlike the old picture. Text on it sits on a dark
// backing so it keeps its contrast whatever tile is underneath.
export const HeaderTextContainer = styled(View)`
    flex: 1;
    margin-end: 8px;
    padding: 8px 12px;
    border-radius: 12px;
    background-color: rgba(4, 22, 35, 0.82);
`;

export const HelloRow = styled(View)`
    flex-direction: row;
    align-items: center;
    gap: 8px;
`;

export const HelloText = styled(Text)`
    font-size: 22px;
    font-weight: 700;
    color: #ffffff;
    text-shadow: 0px 1px 4px rgba(0, 0, 0, 0.7);
`;

export const LocationText = styled(Text)`
    font-size: 14px;
    color: #DCE6EA;
    margin-top: 4px;
    font-weight: 500;
    text-shadow: 0px 1px 3px rgba(0, 0, 0, 0.7);
`;


export const VoiceGuardText = styled(Text)`
    font-size: 12px;
    color: #17705A;
    font-weight: 600;
    margin-top: 4px;
    flex-direction: row;
    align-items: center;
`;

export const HeaderActions = styled(View)`
    flex-direction: row;
`;

export const ActionButton = styled(TouchableOpacity)`
    background-color: white;
    min-width: 48px;
    min-height: 48px;
    justify-content: center;
    align-items: center;
    padding: 8px;
    border-radius: 9999px;
    margin-start: 8px;
    shadow-color: #000;
    shadow-offset: 0px 2px;
    shadow-opacity: 0.25;
    shadow-radius: 3.84px;
    elevation: 5;
`;

export const BottomNavContainer = styled(View)`
    height: 96px;
    background-color: rgba(255, 255, 255, 0.9);
    flex-direction: row;
    justify-content: space-around;
    align-items: flex-start;
    padding-top: 16px;
    border-top-width: 1px;
    border-top-color: #DDE6EB;
`;

export const NavItemContainer = styled(TouchableOpacity)`
    align-items: center;
    width: 64px;
    min-height: 56px;
`;

export const NavItemLabel = styled(Text)`
    font-size: 12px;
    font-weight: 500;
    color: #44586A;
    text-align: center;
    margin-top: 2px;
`;

export const SOSButtonContainer = styled(View)`
    position: relative;
    top: -40px;
`;

export const SOSButton = styled(TouchableOpacity)`
    width: 80px;
    height: 80px;
    background-color: #dc2626;
    border-radius: 40px;
    justify-content: center;
    align-items: center;
    shadow-color: #000;
    shadow-offset: 0px 4px;
    shadow-opacity: 0.30;
    shadow-radius: 4.65px;
    elevation: 8;
    border-width: 4px;
    border-color: white;
`;

export const SOSText = styled(Text)`
    font-size: 12px;
    font-weight: bold;
    color: white;
`;

export const SafetyAssistantButton = styled(TouchableOpacity)`
    position: absolute;
    bottom: 112px; /* Above BottomNav */
    end: 16px;
    width: 64px;
    height: 64px;
    border-radius: 32px;
    background-color: #1F7A64; /* indigo-600 */
    justify-content: center;
    align-items: center;
    shadow-color: #000;
    shadow-offset: 0px 4px;
    shadow-opacity: 0.30;
    shadow-radius: 4.65px;
    elevation: 8;
    z-index: 20;
`;


// Sits between the map and the bottom bar, in the thumb's reach, so a retry is
// one-handed. It is in normal flow rather than overlaid so it can never cover
// the SOS button.
export const SettingsStatusStrip = styled(View)`
    background-color: #fef3c7;
    border-top-width: 1px;
    border-top-color: #d97706;
    padding: 12px 16px;
    gap: 8px;
`;

export const SettingsStatusText = styled(Text)`
    color: #78350f;
    font-size: 14px;
`;

export const SettingsStatusRow = styled(View)`
    flex-direction: row;
    align-items: center;
    gap: 8px;
`;

export const RetryButton = styled(TouchableOpacity)`
    min-height: 44px;
    min-width: 44px;
    align-self: flex-start;
    justify-content: center;
    padding: 8px 16px;
    border-radius: 9999px;
    background-color: #78350f;
`;

export const RetryButtonText = styled(Text)`
    color: #ffffff;
    font-size: 16px;
    font-weight: bold;
`;

export const LocationAction = styled(TouchableOpacity)`
    min-height: 44px;
    min-width: 44px;
    align-self: flex-start;
    justify-content: center;
    padding: 8px 16px;
    margin-top: 6px;
    border-radius: 9999px;
    background-color: #1F7A64;
`;

export const LocationActionText = styled(Text)`
    color: #ffffff;
    font-size: 16px;
    font-weight: bold;
`;
