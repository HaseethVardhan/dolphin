import { useRouter } from 'expo-router';

import { AuthScreen } from '@/components/auth-screen';
import { PageTitle } from '@/components/page-title';
import { Button } from '@/components/ui/button';

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <AuthScreen title="This page does not exist" detail="The link may be old or mistyped.">
      <PageTitle>Page not found · Dolphin</PageTitle>
      <Button
        title="Go to Dolphin"
        variant="primary"
        size="field"
        onPress={() => router.replace('/')}
      />
    </AuthScreen>
  );
}
