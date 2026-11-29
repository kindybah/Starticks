import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { AuthForm } from '../src/components/AuthForm';
import { space } from '../src/lib/theme';

export default function LoginSheet() {
  return (
    <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: space(2) }} keyboardShouldPersistTaps="handled">
      <AuthForm onDone={() => router.back()} />
    </ScrollView>
  );
}
