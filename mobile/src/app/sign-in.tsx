import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, Card, ErrorText, Field, Title } from '@/components/ui';
import { isConfigured, supabase } from '@/lib/supabase';
import { colors, space } from '@/lib/theme';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    setError(null);
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  async function verify() {
    setError(null);
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError(error.message);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'center', padding: space.md }}>
        <View style={{ gap: space.md }}>
          <Title>Duke</Title>
          <Body muted>Collect contributions for your event with one link.</Body>
          <Card>
            {!isConfigured && (
              <ErrorText>Supabase is not configured. Copy .env.example to .env and fill it in.</ErrorText>
            )}
            {!sent ? (
              <>
                <Field
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                />
                <ErrorText>{error}</ErrorText>
                <Button label="Email me a code" onPress={sendCode} busy={busy} disabled={!email.includes('@')} />
              </>
            ) : (
              <>
                <Body>We sent a code to {email.trim()}.</Body>
                <Field
                  label="Code"
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  placeholder="Enter the code"
                />
                <ErrorText>{error}</ErrorText>
                <Button label="Sign in" onPress={verify} busy={busy} disabled={code.trim().length < 6} />
                <Button
                  label="Use a different email"
                  variant="secondary"
                  onPress={() => {
                    setSent(false);
                    setCode('');
                    setError(null);
                  }}
                />
              </>
            )}
          </Card>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
