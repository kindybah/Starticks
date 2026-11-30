import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SUPPORT_CATEGORIES, type HelpArticle } from '@starticks/shared';
import { Divider, ErrorState, IconButton, Ionicons, Skeleton, Text, type IconName } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { useT } from '../../src/lib/i18n';
import { FadeIn, PressableScale, useResponsive } from '../../src/lib/motion';
import { useRealtime } from '../../src/lib/realtime';
import { CATEGORY_ICON, categoryName } from '../../src/lib/support';
import { colors, fonts, radius, shadow, space } from '../../src/lib/theme';

function ArticleRow({ a }: { a: HelpArticle }) {
  return (
    <PressableScale
      onPress={() => router.push(`/help/${a.slug}`)}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={a.title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 52, paddingVertical: space(3) }}
    >
      <Ionicons name="document-text-outline" size={18} color={colors.ink3} />
      <Text variant="bodyBold" style={{ flex: 1 }}>
        {a.title}
      </Text>
      <Ionicons name="chevron-forward" size={16} color={colors.ink3} />
    </PressableScale>
  );
}

function Action({ icon, title, body, onPress, count, tone }: { icon: IconName; title: string; body: string; onPress: () => void; count?: number; tone: 'yellow' | 'teal' }) {
  const t = useT();
  return (
    <PressableScale
      onPress={onPress}
      hapticOnPress="tap"
      accessibilityRole="button"
      accessibilityLabel={count ? `${title}, ${t('account.unread', { count })}` : title}
      style={[{ flex: 1, padding: space(4), borderRadius: radius.lg, backgroundColor: colors.white, gap: space(2), minHeight: 112 }, shadow]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: tone === 'yellow' ? colors.yellow : colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={20} color={tone === 'yellow' ? colors.black : colors.tealInk} />
        </View>
        {count ? (
          <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14, color: colors.yellow }}>{count > 99 ? '99+' : count}</Text>
          </View>
        ) : null}
      </View>
      <Text variant="bodyBold">{title}</Text>
      <Text variant="caption" color={colors.ink3}>
        {body}
      </Text>
    </PressableScale>
  );
}

export default function HelpCentre() {
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user } = useAuth();
  const t = useT();
  const { supportUnread, refreshSupportUnread } = useRealtime();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  useEffect(() => refreshSupportUnread(), [refreshSupportUnread]);
  const res = useAsync(() => api.help({ audience: 'attendees', q: debounced || undefined }), [debounced]);

  const groups = useMemo(() => {
    const list = res.data ?? [];
    return SUPPORT_CATEGORIES.map((c) => ({ id: c.id, label: categoryName(c.id), items: list.filter((a) => a.category === c.id) })).filter((g) => g.items.length);
  }, [res.data, t]);

  const needLogin = (path: '/support' | '/support/new') => (user ? router.push(path) : router.push('/login'));
  const wide = r.width >= 680;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface2 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + space(10) }}>
        {/* Dark hero with search */}
        <View style={{ backgroundColor: colors.black, paddingTop: insets.top + space(2), paddingBottom: space(12), overflow: 'hidden' }}>
          <View style={{ position: 'absolute', right: -70, top: -60, width: 220, height: 220, borderRadius: 110, borderWidth: 30, borderColor: colors.yellow, opacity: 0.16 }} />
          <View style={{ position: 'absolute', right: 110, top: insets.top + 24, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.teal }} />
          <View style={{ width: '100%', maxWidth: r.readable, alignSelf: 'center', paddingHorizontal: r.gutter, gap: space(4) }}>
            <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/account'))} label={t('common.back')} bg="rgba(255,255,255,0.12)" color={colors.white} />
            <FadeIn style={{ gap: space(1) }}>
              <Text variant="eyebrow" color={colors.yellow}>
                {t('help.centre')}
              </Text>
              <Text variant="display" color={colors.white} accessibilityRole="header">
                {t('help.title')}
              </Text>
            </FadeIn>
            <FadeIn index={1}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), height: 52, borderRadius: radius.pill, backgroundColor: colors.white, paddingHorizontal: space(4) }}>
                <Ionicons name="search" size={19} color={colors.ink3} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder={t('help.search')}
                  placeholderTextColor="#9A9AA3"
                  returnKeyType="search"
                  accessibilityLabel={t('help.search')}
                  autoCorrect={false}
                  style={[{ flex: 1, fontFamily: fonts.medium, fontSize: 16, color: colors.ink, height: 52 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
                />
                {res.loading && debounced ? <ActivityIndicator size="small" color={colors.ink3} /> : null}
                {q ? <IconButton icon="close-circle" onPress={() => setQ('')} label={t('search.clear')} size={32} color={colors.ink3} /> : null}
              </View>
            </FadeIn>
          </View>
        </View>

        <View style={{ width: '100%', maxWidth: r.readable, alignSelf: 'center', paddingHorizontal: r.gutter, marginTop: -space(8), gap: space(6) }}>
          <FadeIn index={2} style={{ flexDirection: 'row', gap: space(3) }}>
            <Action icon="chatbubbles" title={t('support.myRequests')} body={t('help.repliesFromTeam')} count={supportUnread} onPress={() => needLogin('/support')} tone="yellow" />
            <Action icon="create-outline" title={t('help.contact')} body={t('help.replyWithinDay')} onPress={() => needLogin('/support/new')} tone="teal" />
          </FadeIn>

          {res.loading && !res.data ? (
            <View style={{ gap: space(3) }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} h={120} r={radius.lg} />
              ))}
            </View>
          ) : res.error && !res.data ? (
            <ErrorState message={res.error.message} onRetry={res.reload} />
          ) : groups.length === 0 ? (
            <View style={{ alignItems: 'center', gap: space(2), paddingVertical: space(8) }}>
              <Ionicons name="search-outline" size={28} color={colors.ink3} />
              <Text variant="h3">{t('help.noMatch', { q: debounced })}</Text>
              <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                {t('help.noMatchBody')}
              </Text>
            </View>
          ) : (
            <View style={{ flexDirection: wide ? 'row' : 'column', flexWrap: 'wrap', gap: space(4) }}>
              {groups.map((g, gi) => (
                <FadeIn key={g.id} index={gi + 3} style={{ width: wide ? (r.readable - r.gutter * 2 - space(4)) / 2 : '100%' }}>
                  <View style={{ backgroundColor: colors.white, borderRadius: radius.lg, paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(1) }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginBottom: space(1) }}>
                      <Ionicons name={CATEGORY_ICON[g.id]} size={18} color={colors.tealInk} />
                      <Text variant="h3" accessibilityRole="header">
                        {g.label}
                      </Text>
                    </View>
                    {g.items.map((a, i) => (
                      <View key={a.id}>
                        {i > 0 ? <Divider /> : null}
                        <ArticleRow a={a} />
                      </View>
                    ))}
                  </View>
                </FadeIn>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
