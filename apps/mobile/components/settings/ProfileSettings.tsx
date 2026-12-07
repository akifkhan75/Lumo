import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ScrollView, SafeAreaView } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { PersonalInfo, UserSettings } from '../../types';
import { IconUser, IconArrowLeft } from '../../constants';
import * as api from '../../services/apiService';
import { recheckText } from '../../services/profileCopy';

const Container = styled(SafeAreaView)`
  flex: 1;
  background-color: white;
`;

const Wrapper = styled(KeyboardAvoidingView).attrs({
    behavior: Platform.OS === "ios" ? "padding" : "height"
})`
  flex: 1;
`;

const InnerContainer = styled(ScrollView).attrs({
    contentContainerStyle: { flexGrow: 1, padding: 16 }
})``;

const Header = styled(View)`
  flex-direction: row;
  align-items: center;
  margin-bottom: 16px;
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

const Description = styled(Text)`
    color: #6b7280;
    margin: 16px 0;
`;

const InputContainer = styled(View)`
  border-bottom-width: 2px;
  border-color: #e5e7eb;
  margin-bottom: 24px;
  flex-direction: row;
  align-items: center;
  padding-bottom: 8px;
`;

const StyledInput = styled(TextInput)`
  flex: 1;
  font-size: 16px;
  padding-start: 12px;
  color: #1f2937;
`;

const Prompt = styled(View)`
  border-width: 2px;
  border-color: #111827;
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 16px;
`;
const PromptText = styled(Text)`font-size: 15px; font-weight: 600; color: #111827;`;
const PromptHelp = styled(Text)`font-size: 14px; color: #374151; margin-top: 6px;`;
const PromptButton = styled(TouchableOpacity)`min-height: 48px; justify-content: center; margin-top: 8px;`;
const PromptButtonText = styled(Text)`font-size: 16px; font-weight: bold; color: #1e3a8a;`;
const Confirmed = styled(Text)`font-size: 14px; color: #111827; margin-bottom: 12px;`;

const SubmitButton = styled(TouchableOpacity)`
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


const ProfileSettingsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { currentSettings, onSave } = route.params as { currentSettings: UserSettings; onSave: (settings: UserSettings) => void; };

  const [personalInfo, setPersonalInfo] = useState<PersonalInfo>(currentSettings.personalInfo);
  const [isSaving, setIsSaving] = useState(false);
  const onBack = () => navigation.goBack();
  const [enteredAt, setEnteredAt] = useState(currentSettings.medicalEnteredAt);
  const [confirmNote, setConfirmNote] = useState<string | null>(null);
  const prompts = [recheckText('Blood type', currentSettings.personalInfo.bloodType, enteredAt?.bloodType), recheckText('Allergies', currentSettings.personalInfo.allergies, enteredAt?.allergies)].filter((x): x is string => x !== null);

  // Only after the server has moved the dates does the prompt go. A failure leaves it asking.
  const confirm = async () => {
    setConfirmNote(null);
    try { const s = await api.confirmMedical(); setEnteredAt(s.medicalEnteredAt); setConfirmNote('Thanks. Marked as checked today.'); }
    catch { setConfirmNote("Couldn't save that. Try again."); }
  };

  const handleChange = (name: keyof PersonalInfo, value: string) => {
    setPersonalInfo({ ...personalInfo, [name]: value });
  };

  const handleSave = async () => {
    setIsSaving(true);
    await onSave({ ...currentSettings, personalInfo });
    setIsSaving(false);
    onBack();
  };

  return (
    <Container>
      <Wrapper>
        <InnerContainer>
            <Header>
                <BackButton onPress={onBack}>
                <IconArrowLeft size={24} color="#1f2937" />
                </BackButton>
                <Title>Update Profile</Title>
            </Header>
            <Description>This information can be crucial for first responders in an emergency.</Description>
            {prompts.length > 0 ? (
                <Prompt accessible accessibilityRole="alert">
                    <PromptText>{prompts.join('\n')}</PromptText>
                    <PromptHelp>If it has changed, update it below. If it hasn't, say so and this won't ask again for six months.</PromptHelp>
                    <PromptButton onPress={confirm} accessibilityRole="button" accessibilityLabel="It is still right. Marks your blood type and allergies as checked today">
                        <PromptButtonText>It's still right</PromptButtonText>
                    </PromptButton>
                </Prompt>
            ) : null}
            {confirmNote ? <Confirmed accessibilityLiveRegion="polite">{confirmNote}</Confirmed> : null}
            <InputContainer>
                <IconUser size={20} color="#9ca3af" />
                <StyledInput
                    placeholder="Full Name"
                    value={personalInfo.fullName}
                    onChangeText={(val) => handleChange('fullName', val)}
                />
            </InputContainer>
            <InputContainer>
                <IconUser size={20} color="#9ca3af" />
                <StyledInput
                    placeholder="Blood Type (e.g., O+)"
                    value={personalInfo.bloodType}
                    onChangeText={(val) => handleChange('bloodType', val)}
                />
            </InputContainer>
            <InputContainer>
                <IconUser size={20} color="#9ca3af" />
                <StyledInput
                    placeholder="Allergies"
                    value={personalInfo.allergies}
                    onChangeText={(val) => handleChange('allergies', val)}
                />
            </InputContainer>
            <View style={{flex: 1}}/>
            <SubmitButton onPress={handleSave} disabled={isSaving}>
                <ButtonText>{isSaving ? 'Saving...' : 'Save & Update'}</ButtonText>
            </SubmitButton>
        </InnerContainer>
      </Wrapper>
    </Container>
  );
};

export default ProfileSettingsScreen;