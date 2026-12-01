import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../src/components/community';
import { Button, Divider, EmptyState, ErrorState, Notice, Skeleton, Text } from '../src/components/ui';
import { useAuth } from '../src/lib/auth';
import { setOrganizerBlocked, useBlocks, type BlockedOrganizer } from '../src/lib/blocks';
import { useT } from '../src/lib/i18n';
import { FadeIn, PressableScale, haptic, useResponsive } from '../src/lib/motion';
import { colors, radius, space } from '../src/lib/theme';

function BlockedRow({ o, index, onUnblock, busy }: { o: BlockedOrganizer; index: number; onUnblock: () => void; busy: boolean }) {
  const t = useT();
  return (
    <FadeIn index={index}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3) }}>
        <PressableScale
          onPress={() => router.push(`/o/${o.id}`)}
          scaleTo={0.98}
          accessibilityRole="link"
          accessibilityLabel={o.name}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 52 }}
        >
          <Avatar uri={o.logoUrl} name={o.name} size={48} square bg={colors.black} fg={colors.yellow} />
          <Text variant="bodyBold" numberOfLines={2} style={{ flex: 1 }}>
            {o.name}
          </Text>
        </PressableScale>
        <Button title={t('block.unblock')} accessibilityLabel={t('block.unblockA11y', { name: o.name })} kind="secondary" size="sm" loading={busy} onPress={onUnblock} />
      </View>
    </FadeIn>
  );
}

/** Account → Blocked organizers: everyone this person blocked, each with Unblock. */
export default function Blocked() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const t = useT();
  const r = useResponsive();
  const res = useBlocks();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  useFocusEffect(useCallback(() => void res.refresh(), [])); // eslint-disable-line react-hooks/exhaustive-deps

  const unblock = async (o: BlockedOrganizer) => {
    setBusy(o.id);
    setError(undefined);
    try {
      await setOrganizerBlocked(o.id, false);
      haptic.tap();
      res.setData((d) => d?.filter((x) => x.id !== o.id));
    } catch (e) {
      haptic.error();
      setError(e instanceof Error && e.message ? e.message : t('block.failed'));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('account.blocked') }} />
      {!user ? (
        <EmptyState icon="ban-outline" title={t('block.guestTitle')} action={<Button title={t('auth.login')} onPress={() => router.push('/login')} />} />
      ) : res.loading && !res.data ? (
        <View style={{ padding: r.gutter, gap: space(4) }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={56} r={radius.md} />
          ))}
        </View>
      ) : res.error && !res.data ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <FlatList
          data={res.data ?? []}
          keyExtractor={(o) => o.id}
          renderItem={({ item, index }) => <BlockedRow o={item} index={index} busy={busy === item.id} onUnblock={() => void unblock(item)} />}
          ItemSeparatorComponent={Divider}
          ListHeaderComponent={
            res.data?.length ? (
              <View style={{ gap: space(3), marginBottom: space(2) }}>
                <Text variant="small" color={colors.ink3}>
                  {t('block.intro')}
                </Text>
                {error ? <Notice tone="error">{error}</Notice> : null}
              </View>
            ) : undefined
          }
          refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
          contentContainerStyle={{ padding: r.gutter, paddingBottom: insets.bottom + space(8), flexGrow: 1, width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
          ListEmptyComponent={<EmptyState icon="ban-outline" title={t('block.emptyTitle')} body={t('block.emptyBody')} />}
          style={{ backgroundColor: colors.white }}
        />
      )}
    </>
  );
}
