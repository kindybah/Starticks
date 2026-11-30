import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Markdown } from '../../src/components/Markdown';
import { Badge, Button, Divider, ErrorState, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { FadeIn, PopIn, PressableScale, haptic, useResponsive } from '../../src/lib/motion';
import { categoryName } from '../../src/lib/support';
import { colors, radius, space } from '../../src/lib/theme';

function Vote({ icon, label, onPress, active }: { icon: 'thumbs-up' | 'thumbs-down'; label: string; onPress: () => void; active?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.92}
      hapticOnPress="tap"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flex: 1, height: 48, borderRadius: radius.md, borderWidth: 1, borderColor: active ? colors.black : colors.line, backgroundColor: active ? colors.black : colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
    >
      <Ionicons name={`${icon}${active ? '' : '-outline'}` as 'thumbs-up'} size={18} color={active ? colors.yellow : colors.black} />
      <Text variant="smallBold" color={active ? colors.white : colors.black}>
        {label}
      </Text>
    </PressableScale>
  );
}

export default function HelpArticleScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user } = useAuth();
  const res = useAsync(() => api.helpArticle(slug!), [slug]);
  const [vote, setVote] = useState<boolean | null>(null);

  const send = (helpful: boolean) => {
    if (!res.data || vote !== null) return;
    setVote(helpful);
    if (helpful) haptic.success();
    api.helpFeedback(res.data.id, helpful).catch(() => {});
  };

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      {res.loading && !res.data ? (
        <View style={{ padding: r.gutter, gap: space(3), width: '100%', maxWidth: r.readable, alignSelf: 'center' }}>
          <Skeleton h={22} w={120} r={11} />
          <Skeleton h={32} w="85%" />
          <Skeleton h={16} />
          <Skeleton h={16} />
          <Skeleton h={16} w="70%" />
        </View>
      ) : res.error || !res.data ? (
        <ErrorState message={res.error?.message ?? 'Article not found'} onRetry={res.reload} />
      ) : (
        <ScrollView style={{ backgroundColor: colors.white }} contentContainerStyle={{ padding: r.gutter, paddingBottom: insets.bottom + space(10), width: '100%', maxWidth: r.readable, alignSelf: 'center', gap: space(5) }}>
          <FadeIn style={{ gap: space(3) }}>
            <Badge label={categoryName(res.data.category)} tone="teal" />
            <Text variant="h1" accessibilityRole="header">
              {res.data.title}
            </Text>
            <Text variant="caption" color={colors.ink3}>
              Updated {new Date(res.data.updatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
            </Text>
          </FadeIn>
          <FadeIn index={1}>
            <Markdown source={res.data.body} />
          </FadeIn>

          <Divider style={{ marginTop: space(4) }} />
          <View style={{ gap: space(3) }}>
            <Text variant="h3">Was this helpful?</Text>
            {vote === null ? (
              <View style={{ flexDirection: 'row', gap: space(3) }}>
                <Vote icon="thumbs-up" label="Yes" onPress={() => send(true)} />
                <Vote icon="thumbs-down" label="No" onPress={() => send(false)} />
              </View>
            ) : (
              <PopIn>
                <View accessibilityLiveRegion="polite" style={{ padding: space(4), borderRadius: radius.lg, backgroundColor: vote ? colors.successSoft : colors.yellowSoft, gap: space(3) }}>
                  <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
                    <Ionicons name={vote ? 'checkmark-circle' : 'chatbubble-ellipses'} size={20} color={vote ? colors.success : colors.black} />
                    <Text variant="bodyBold" style={{ flex: 1 }}>
                      {vote ? 'Thanks for letting us know.' : 'Sorry about that. Our team can help.'}
                    </Text>
                  </View>
                  {!vote ? (
                    <Button title="Contact support" icon="chatbubbles-outline" kind="primary" onPress={() => router.push(user ? '/support/new' : '/login')} style={{ alignSelf: 'flex-start' }} />
                  ) : null}
                </View>
              </PopIn>
            )}
          </View>

          <View style={{ padding: space(4), borderRadius: radius.lg, backgroundColor: colors.surface2, flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
            <Ionicons name="help-buoy-outline" size={22} color={colors.black} />
            <Text variant="small" color={colors.ink2} style={{ flex: 1 }}>
              Still stuck? Send us a message and we’ll get back to you.
            </Text>
            <Button title="Message us" size="sm" kind="secondary" onPress={() => router.push(user ? '/support/new' : '/login')} />
          </View>
        </ScrollView>
      )}
    </>
  );
}
