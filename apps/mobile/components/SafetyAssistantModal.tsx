import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import styled from 'styled-components/native';
import { useNavigation } from '@react-navigation/native';
import { IconArrowLeft, IconBot } from '../constants';
import { ChatMessage } from '../types';
import { safetyChat } from '../services/apiService';

const Container = styled(SafeAreaView)`
  flex: 1;
  background-color: #fff;
`;

const KAV = styled(KeyboardAvoidingView).attrs({
    behavior: Platform.OS === "ios" ? "padding" : "height"
})`
  flex: 1;
`;

const Header = styled(View)`
  flex-direction: row;
  align-items: center;
  gap: 16px;
  padding: 16px;
  border-bottom-width: 1px;
  border-bottom-color: #DDE6EB;
`;

const HeaderTitle = styled(Text)`
  font-size: 20px;
  font-weight: bold;
  color: #0A2030;
`;

const BackButton = styled(TouchableOpacity)`
  padding: 4px;
`;

const MessageList = styled(FlatList<ChatMessage>)`
  flex: 1;
  background-color: #F1F5F6;
  padding: 16px;
`;

const InputBar = styled(View)`
  flex-direction: row;
  align-items: center;
  padding: 8px;
  border-top-width: 1px;
  border-top-color: #DDE6EB;
  background-color: white;
  gap: 8px;
`;

const StyledInput = styled(TextInput)`
  flex: 1;
  background-color: #F1F5F6;
  border-radius: 9999px;
  padding: 12px 16px;
  font-size: 16px;
`;

const SendButton = styled(TouchableOpacity)`
  background-color: #1F7A64;
  padding: 12px;
  border-radius: 9999px;
  opacity: ${props => (props.disabled ? 0.5 : 1)};
`;

const MessageRow = styled(View)<{ role: 'user' | 'model' }>`
  flex-direction: row;
  align-items: flex-end;
  gap: 8px;
  margin-vertical: 4px;
  justify-content: ${props => props.role === 'user' ? 'flex-end' : 'flex-start'};
`;

const MessageBubble = styled(View)<{ role: 'user' | 'model' }>`
  padding: 12px;
  border-radius: 20px;
  max-width: 80%;
  background-color: ${props => props.role === 'user' ? '#1F7A64' : '#DDE6EB'};
  border-bottom-right-radius: ${props => props.role === 'user' ? 4 : 20}px;
  border-bottom-left-radius: ${props => props.role === 'model' ? 4 : 20}px;
`;

const MessageText = styled(Text)<{ role: 'user' | 'model' }>`
  font-size: 15px;
  color: ${props => props.role === 'user' ? 'white' : '#0A2030'};
`;

const TypingIndicatorContainer = styled(View)`
  padding: 12px;
  border-radius: 20px;
  background-color: #DDE6EB;
  align-self: flex-start;
  border-bottom-left-radius: 4px;
`;

const TypingIndicator: React.FC = () => (
    <TypingIndicatorContainer>
        <ActivityIndicator size="small" color="#5A6D7D" />
    </TypingIndicatorContainer>
);

const SafetyAssistantScreen = () => {
  const navigation = useNavigation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  useEffect(() => {
    setMessages([{ role: 'model', text: 'Hello! I am your personal safety assistant. Ask me for safety tips or advice. How can I help you today?' }]);
  }, []);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage: ChatMessage = { role: 'user', text: input };
    const currentInput = input;
    
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const history = messages.map(msg => ({
          role: msg.role,
          parts: [{ text: msg.text }]
      }));

      const res = await safetyChat(currentInput, history);
      setMessages(prev => [...prev, { role: 'model', text: res.response || 'Please stay safe and contact emergency services if in danger.' }]);
      setIsLoading(false);
    } catch (error) {
      console.error('Chat error:', error);
      setMessages(prev => [...prev, { role: 'model', text: 'Sorry, I am having trouble connecting. Please try again later.' }]);
      setIsLoading(false);
    }
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => (
    <MessageRow role={item.role}>
        {item.role === 'model' && <IconBot size={28} color="#5A6D7D" />}
        <MessageBubble role={item.role}>
            <MessageText role={item.role}>{item.text}</MessageText>
        </MessageBubble>
    </MessageRow>
  );

  return (
    <Container>
      <Header>
        <BackButton onPress={() => navigation.goBack()}>
          <IconArrowLeft size={24} color="#0A2030" />
        </BackButton>
        <IconBot size={28} color="#1F7A64"/>
        <HeaderTitle>Safety Assistant</HeaderTitle>
      </Header>
      
      <KAV>
        <MessageList
          ref={flatListRef}
          data={messages}
          renderItem={renderMessageItem}
          keyExtractor={(item, index) => index.toString()}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
          ListFooterComponent={isLoading ? <TypingIndicator /> : undefined}
        />

        <InputBar>
            <StyledInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask for safety advice..."
            editable={!isLoading}
            />
            <SendButton onPress={handleSend} disabled={isLoading || !input.trim()}>
                <IconArrowLeft size={24} color="white" style={{ transform: [{rotate: '180deg'}] }}/>
            </SendButton>
        </InputBar>
      </KAV>
    </Container>
  );
};

export default SafetyAssistantScreen;