import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { z } from 'zod';
import { SeamMark } from '@/components/brand/SeamMark';
import { Button } from '@/components/ui/Button';
import { Field, Segmented } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/theme';

type Mode = 'signIn' | 'signUp';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Use at least 8 characters.'),
});

export default function Auth() {
  const t = useTheme();
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      const f = parsed.error.flatten().fieldErrors;
      setErrors({ email: f.email?.[0], password: f.password?.[0] });
      return;
    }
    setErrors({});
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'signIn') {
        await auth.signIn(parsed.data.email, parsed.data.password);
        router.back();
      } else {
        const r = await auth.signUp(parsed.data.email, parsed.data.password, name);
        if (r === 'signedIn') router.back();
        else setMessage('Check your email to confirm your account, then sign in.');
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const forgot = async (): Promise<void> => {
    if (!z.string().email().safeParse(email.trim()).success) {
      setErrors({ email: 'Enter your email first.' });
      return;
    }
    try {
      await auth.resetPassword(email);
      setMessage('If that email has an account, a reset link is on its way.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not send the reset email.');
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <View style={{ alignItems: 'center', marginVertical: 20 }}>
        <SeamMark size={72} decorative />
        <Text style={[t.type.title, { marginTop: 12 }]}>{mode === 'signIn' ? 'Welcome back' : 'Create your account'}</Text>
        <Text style={[t.type.small, { textAlign: 'center', marginTop: 4 }]}>Back up your video, sync devices and share with your coach.</Text>
      </View>
      <Segmented<Mode>
        label="Account"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'signIn', label: 'Sign in' },
          { value: 'signUp', label: 'Create account' },
        ]}
      />
      {mode === 'signUp' ? <Field label="Name" value={name} onChangeText={setName} autoComplete="name" maxLength={80} /> : null}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" error={errors.email} textContentType="emailAddress" />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
        textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
        error={errors.password}
        onSubmitEditing={submit}
      />
      {message ? (
        <Text accessibilityLiveRegion="assertive" style={[t.type.body, { marginBottom: 12 }]}>
          {message}
        </Text>
      ) : null}
      <Button label={mode === 'signIn' ? 'Sign in' : 'Create account'} size="lg" loading={busy} onPress={submit} />
      {mode === 'signIn' ? <Button label="Forgot password?" variant="ghost" onPress={forgot} style={{ marginTop: 8 }} /> : null}
    </Screen>
  );
}
