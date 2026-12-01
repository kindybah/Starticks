import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { Alert, Animated, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { OrganizerRating, PublicEvent, PublicOrganizer, RatingList } from '@starticks/shared';
import { Avatar, FollowButton, RatingBreakdown, StarInput, Stars, VerifiedBadge } from '../../src/components/community';
import { EventCard } from '../../src/components/EventCard';
import { ModerationSheet, type ReportTarget } from '../../src/components/Moderation';
import { Sheet } from '../../src/components/Sheet';
import { Button, Cover, Divider, EmptyState, ErrorState, Field, IconButton, Ionicons, Notice, Skeleton, Text, type IconName } from '../../src/components/ui';
import { api, API_URL } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { featureMessage, useFeatures } from '../../src/lib/features';
import { setOrganizerBlocked, useBlocks } from '../../src/lib/blocks';
import { useAsync } from '../../src/lib/hooks';
import { currentLocale, useT } from '../../src/lib/i18n';
import { useLikes } from '../../src/lib/likes';
import { FadeIn, PressableScale, haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const SITE = API_URL.replace(/\/api$/, '');

type Page = { organizer: PublicOrganizer; upcoming: PublicEvent[]; past: PublicEvent[] };

const since = (iso: string) => new Date(iso).toLocaleDateString(currentLocale(), { month: 'short', year: 'numeric' });
const reviewDate = (iso: string) => new Date(iso).toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric', year: 'numeric' });

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }} accessible accessibilityLabel={`${value} ${label}`}>
      <Text variant="h3">{value}</Text>
      <Text variant="caption" color={colors.ink3}>
        {label}
      </Text>
    </View>
  );
}

function SocialChip({ icon, label, url }: { icon: IconName; label: string; url: string }) {
  return (
    <PressableScale
      onPress={() => WebBrowser.openBrowserAsync(url).catch(() => {})}
      accessibilityRole="link"
      accessibilityLabel={label}
      hapticOnPress="tap"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.surface2 }}
    >
      <Ionicons name={icon} size={15} color={colors.black} />
      <Text variant="smallBold">{label}</Text>
    </PressableScale>
  );
}

function socials(o: PublicOrganizer) {
  const out: { icon: IconName; label: string; url: string }[] = [];
  const handle = (s: string) => s.replace(/^@/, '').replace(/^https?:\/\/[^/]+\//, '');
  if (o.website) out.push({ icon: 'globe-outline', label: o.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), url: o.website });
  if (o.instagram) out.push({ icon: 'logo-instagram', label: `@${handle(o.instagram)}`, url: `https://instagram.com/${handle(o.instagram)}` });
  if (o.tiktok) out.push({ icon: 'logo-tiktok', label: `@${handle(o.tiktok)}`, url: `https://tiktok.com/@${handle(o.tiktok)}` });
  if (o.x) out.push({ icon: 'logo-twitter', label: `@${handle(o.x)}`, url: `https://x.com/${handle(o.x)}` });
  if (o.facebook) out.push({ icon: 'logo-facebook', label: 'Facebook', url: /^https?:/.test(o.facebook) ? o.facebook : `https://facebook.com/${handle(o.facebook)}` });
  return out;
}

function Review({ r, mine, organizerName, onEdit, onDelete, onReport }: { r: OrganizerRating; mine: boolean; organizerName: string; onEdit?: () => void; onDelete: () => void; onReport?: () => void }) {
  const t = useT();
  return (
    <View style={{ gap: space(2), paddingVertical: space(4) }}>
      <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
        <Avatar uri={r.userAvatarUrl} name={r.userName} size={40} bg={mine ? colors.yellow : colors.surface3} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Text variant="bodyBold" numberOfLines={1} style={{ flexShrink: 1 }}>
              {mine ? t('support.you') : r.userName}
            </Text>
            {mine ? (
              <View style={{ paddingHorizontal: 8, height: 20, borderRadius: 10, backgroundColor: colors.yellowSoft, justifyContent: 'center' }}>
                <Text variant="caption" style={{ fontFamily: fonts.bold }}>
                  {t('org.yourReview')}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Stars value={r.stars} size={13} />
            <Text variant="caption" color={colors.ink3}>
              {reviewDate(r.updatedAt)}
            </Text>
          </View>
        </View>
        {!mine && onReport ? (
          <PressableScale
            onPress={onReport}
            accessibilityRole="button"
            accessibilityLabel={t('report.reviewA11y', { name: r.userName })}
            hitSlop={8}
            hapticOnPress="tap"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.surface2 }}
          >
            <Ionicons name="flag-outline" size={13} color={colors.ink3} />
            <Text variant="caption" color={colors.ink3} style={{ fontFamily: fonts.semibold }}>
              {t('report.reviewShort')}
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {r.eventTitle ? (
        <Text variant="caption" color={colors.ink3}>
          {t('org.wentTo', { title: r.eventTitle })}
        </Text>
      ) : null}
      {r.comment ? <Text color={colors.ink2}>{r.comment}</Text> : null}
      {r.reply ? (
        <View style={{ marginTop: space(1), padding: space(3), borderRadius: radius.md, backgroundColor: colors.surface2, borderLeftWidth: 3, borderLeftColor: colors.teal, gap: 4 }}>
          <Text variant="smallBold">{t('org.replyFrom', { name: organizerName })}</Text>
          <Text variant="small" color={colors.ink2}>
            {r.reply.body}
          </Text>
        </View>
      ) : null}
      {mine ? (
        <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(1) }}>
          {onEdit ? <Button title={t('org.edit')} icon="create-outline" kind="secondary" size="sm" onPress={onEdit} /> : null}
          <Button title={t('delete.delete')} icon="trash-outline" kind="ghost" size="sm" onPress={onDelete} />
        </View>
      ) : null}
    </View>
  );
}

function PageSkeleton({ H }: { H: number }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <Skeleton h={H} r={0} />
      <View style={{ padding: space(5), gap: space(3) }}>
        <Skeleton h={72} w={72} r={20} style={{ marginTop: -56 }} />
        <Skeleton h={26} w="60%" />
        <Skeleton h={14} w="40%" />
        <Skeleton h={48} />
      </View>
    </View>
  );
}

export default function OrganizerPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const reduce = useReduceMotion();
  const likes = useLikes();
  const t = useT();
  const { user } = useAuth();
  // Admins can pause new ratings and reviews; existing reviews stay visible (and your own can still be deleted).
  const { reviews: reviewsOn } = useFeatures();
  const page = useAsync<Page>(() => api.organizerPage(id!), [id, user?.id]);
  const reviews = useAsync<RatingList>(() => api.ratings(id!), [id]);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [sheet, setSheet] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [rateErr, setRateErr] = useState<string>();
  const [rating, setRating] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const blocks = useBlocks();
  const [menu, setMenu] = useState(false);
  const [reportReview, setReportReview] = useState<ReportTarget>();
  const [unblocking, setUnblocking] = useState(false);

  const H = Math.round(r.isTablet ? 300 : Math.min(r.width * 0.62, 260));
  const barH = insets.top + 56;

  if (page.loading && !page.data) return <PageSkeleton H={H} />;
  if (page.error || !page.data)
    return (
      <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.white }}>
        <View style={{ padding: space(4) }}>
          <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label={t('common.back')} bg={colors.surface2} />
        </View>
        <ErrorState message={page.error?.message ?? t('org.notFound')} onRetry={page.reload} />
      </View>
    );

  const { organizer: o, upcoming, past } = page.data;
  const mine = o.viewer?.myRating;
  const summary = reviews.data?.summary ?? o.rating;
  const items = (reviews.data?.items ?? []).filter((x) => x.userId !== user?.id);
  const pad = r.gutter;
  // One column width for every section so edges line up on tablets.
  const readable = { width: '100%' as const, maxWidth: r.readable, alignSelf: 'center' as const };
  const content = readable;
  const cols = r.width >= 680 ? 2 : 1;
  const cardW = cols > 1 ? (Math.min(r.width, r.readable) - pad * 2 - space(4) * (cols - 1)) / cols : undefined;

  const setViewer = (patch: Partial<NonNullable<PublicOrganizer['viewer']>>, followers?: number) =>
    page.setData((d) => (d ? { ...d, organizer: { ...d.organizer, followers: followers ?? d.organizer.followers, viewer: { following: false, canRate: false, ...d.organizer.viewer, ...patch } } } : d));

  const openRate = () => {
    if (!user) return router.push('/login');
    setStars(mine?.stars ?? 0);
    setComment(mine?.comment ?? '');
    setRateErr(undefined);
    setSheet(true);
  };
  const submitRating = async () => {
    if (!stars) return setRateErr(t('org.pickStars'));
    setRating(true);
    setRateErr(undefined);
    try {
      const res = await api.rate(o.id, { stars, comment: comment.trim() || undefined });
      haptic.success();
      setSheet(false);
      setViewer({ myRating: res.rating });
      reviews.setData((d) => ({ summary: res.summary, items: [res.rating, ...(d?.items ?? []).filter((x) => x.userId !== res.rating.userId)] }));
    } catch (e) {
      haptic.error();
      setRateErr(featureMessage(e) ?? (e instanceof Error ? e.message : t('org.saveRatingFailed')));
    } finally {
      setRating(false);
    }
  };
  const deleteRating = () => {
    const go = async () => {
      try {
        const res = await api.deleteRating(o.id);
        haptic.tap();
        setSheet(false);
        setViewer({ myRating: undefined });
        reviews.setData((d) => ({ summary: res.summary, items: (d?.items ?? []).filter((x) => x.userId !== user?.id) }));
      } catch (e) {
        setRateErr(featureMessage(e) ?? (e instanceof Error ? e.message : t('org.deleteReviewFailed')));
      }
    };
    if (Platform.OS === 'web') return void go();
    Alert.alert(t('org.deleteReviewTitle'), t('org.deleteReviewBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('delete.delete'), style: 'destructive', onPress: () => void go() },
    ]);
  };
  const share = () => Share.share({ message: `${t('event.shareOn', { title: o.name })} ${SITE}/o/${o.id}` }).catch(() => {});
  const blocked = !!blocks.data?.some((b) => b.id === o.id);
  const unblock = async () => {
    setUnblocking(true);
    try {
      await setOrganizerBlocked(o.id, false);
      haptic.tap();
    } catch {
      haptic.error();
    } finally {
      setUnblocking(false);
    }
  };
  const openReviewReport = (x: OrganizerRating) => {
    if (!user) return router.push('/login');
    setReportReview({ targetType: 'review', targetId: `${o.id}:${x.userId}`, label: t('report.review') });
  };

  const coverStyle = reduce
    ? undefined
    : {
        transform: [
          { translateY: scrollY.interpolate({ inputRange: [-H, 0, H], outputRange: [-H / 2, 0, H * 0.5], extrapolateRight: 'clamp' as const }) },
          { scale: scrollY.interpolate({ inputRange: [-H, 0, 1], outputRange: [2, 1, 1] }) },
        ],
      };
  const fadeStart = H - barH - 40;
  const barOpacity = scrollY.interpolate({ inputRange: [fadeStart, fadeStart + 60], outputRange: [0, 1], extrapolate: 'clamp' });
  const sl = socials(o);

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: H, backgroundColor: colors.black }, coverStyle]}>
        <Cover uri={o.coverUrl} seed={o.id} radius={0} ratio={r.width / H} style={{ width: '100%', height: H }} />
        <LinearGradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.35)']} style={StyleSheet.absoluteFill} pointerEvents="none" />
      </Animated.View>

      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + space(10) }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <View style={{ height: H }} />
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, marginTop: -space(6) }}>
          {/* Identity */}
          <View style={[{ paddingHorizontal: pad, gap: space(3) }, readable]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -space(10) }}>
              <FadeIn from={8}>
                <View style={{ padding: 4, borderRadius: 26, backgroundColor: colors.white }}>
                  <Avatar uri={o.logoUrl} name={o.name} size={r.isTablet ? 104 : 84} square bg={colors.black} fg={colors.yellow} />
                </View>
              </FadeIn>
              <FollowButton organizerId={o.id} following={!!o.viewer?.following} onChange={(f, n) => setViewer({ following: f }, n ?? Math.max(0, o.followers + (f ? 1 : -1)))} />
            </View>
            <FadeIn index={1} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' }}>
                <Text variant="h1" accessibilityRole="header" style={r.isTablet ? { fontSize: 32, lineHeight: 38 } : undefined}>
                  {o.name}
                </Text>
                {o.verified ? <VerifiedBadge size={22} /> : null}
              </View>
              <Text variant="small" color={colors.ink3}>
                {[o.city, t('org.since', { date: since(o.memberSince) })].filter(Boolean).join(' · ')}
              </Text>
            </FadeIn>

            <FadeIn index={2}>
              <View style={{ flexDirection: 'row', paddingVertical: space(4), borderRadius: radius.lg, backgroundColor: colors.surface2, marginTop: space(1) }}>
                <Stat value={o.followers.toLocaleString(currentLocale())} label={t('org.followersLabel', { count: o.followers })} />
                <View style={{ width: 1, backgroundColor: colors.line }} />
                <Stat value={summary.count ? `${summary.average.toFixed(1)} ★` : t('org.new')} label={summary.count ? t('org.ratings', { count: summary.count }) : t('org.noRatings')} />
                <View style={{ width: 1, backgroundColor: colors.line }} />
                <Stat value={String(o.eventsHosted)} label={t('org.eventsHosted')} />
              </View>
            </FadeIn>

            {blocked ? (
              <View accessibilityRole="summary" style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3), paddingLeft: space(4), borderRadius: radius.lg, backgroundColor: colors.dangerSoft }}>
                <Ionicons name="ban-outline" size={20} color={colors.danger} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="smallBold" color={colors.danger}>
                    {t('block.banner')}
                  </Text>
                  <Text variant="caption" color={colors.ink2}>
                    {t('block.bannerBody')}
                  </Text>
                </View>
                <Button title={t('block.unblock')} accessibilityLabel={t('block.unblockA11y', { name: o.name })} kind="secondary" size="sm" loading={unblocking} onPress={unblock} />
              </View>
            ) : null}

            {o.verified ? (
              <FadeIn index={3}>
                <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
                  <Ionicons name="shield-checkmark" size={16} color={colors.tealInk} />
                  <Text variant="small" color={colors.tealInk} style={{ fontFamily: fonts.semibold, flex: 1 }}>
                    {t('org.verifiedNote')}
                  </Text>
                </View>
              </FadeIn>
            ) : null}

            {o.bio ? (
              <FadeIn index={3}>
                <Text color={colors.ink2} style={{ marginTop: space(1) }}>
                  {o.bio}
                </Text>
              </FadeIn>
            ) : null}
            {sl.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                {sl.map((s) => (
                  <SocialChip key={s.url} {...s} />
                ))}
              </View>
            ) : null}
          </View>

          {/* Upcoming */}
          <View style={[{ marginTop: space(8), paddingHorizontal: pad }, content]}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space(3) }}>
              <Text variant="h2">{t('org.upcomingEvents')}</Text>
              {upcoming.length ? (
                <Text variant="smallBold" color={colors.ink3}>
                  {upcoming.length}
                </Text>
              ) : null}
            </View>
            {upcoming.length && cols === 1 ? (
              // Phones: a swipeable row keeps ratings and reviews close to the top.
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -pad }} contentContainerStyle={{ gap: space(4), paddingHorizontal: pad }} decelerationRate="fast" snapToInterval={Math.min(300, r.width * 0.78) + space(4)}>
                {upcoming.map((e, i) => (
                  <FadeIn key={e.id} index={i} from={0}>
                    <EventCard event={e} width={Math.min(300, r.width * 0.78)} liked={likes.ids.has(e.id)} onToggleLike={() => likes.toggle(e.id)} />
                  </FadeIn>
                ))}
              </ScrollView>
            ) : upcoming.length ? (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space(6), columnGap: space(4) }}>
                  {(showAll ? upcoming : upcoming.slice(0, cols * 2)).map((e, i) => (
                    <FadeIn key={e.id} index={i} style={{ width: cardW }}>
                      <EventCard event={e} liked={likes.ids.has(e.id)} onToggleLike={() => likes.toggle(e.id)} />
                    </FadeIn>
                  ))}
                </View>
                {!showAll && upcoming.length > cols * 2 ? (
                  <Button title={t('org.showAll', { count: upcoming.length })} kind="secondary" icon="chevron-down" onPress={() => setShowAll(true)} style={{ alignSelf: 'center', marginTop: space(5) }} />
                ) : null}
              </>
            ) : (
              <View style={{ padding: space(5), borderRadius: radius.lg, backgroundColor: colors.surface2, gap: space(1) }}>
                <Text variant="bodyBold">{t('org.nothingOnSale')}</Text>
                <Text variant="small" color={colors.ink3}>
                  {o.viewer?.following ? t('org.willNotify') : t('org.followToHear')}
                </Text>
              </View>
            )}
          </View>

          {/* Ratings */}
          <View style={[{ marginTop: space(8), paddingHorizontal: pad }, readable]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space(4) }}>
              <Text variant="h2">{t('org.ratingsReviews')}</Text>
            </View>
            <RatingBreakdown summary={summary} />
            {o.viewer?.canRate && !reviewsOn ? (
              <View style={{ marginTop: space(5) }}>
                <Notice tone="warning">{t('feature.reviewsOff')}</Notice>
              </View>
            ) : null}
            {o.viewer?.canRate && reviewsOn ? (
              <View style={{ marginTop: space(5), padding: space(4), borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyBold">{mine ? t('org.thanksReview') : t('org.wentToOne')}</Text>
                  <Text variant="small" color={colors.ink3}>
                    {mine ? t('org.changeAnyTime') : t('org.ratingHelps')}
                  </Text>
                </View>
                <Button title={mine ? t('org.edit') : t('org.rate')} icon={mine ? 'create-outline' : 'star'} kind={mine ? 'secondary' : 'accent'} size="sm" onPress={openRate} />
              </View>
            ) : null}

            <View style={{ marginTop: space(3) }}>
              {mine ? <Review r={mine} mine organizerName={o.name} onEdit={reviewsOn ? openRate : undefined} onDelete={deleteRating} /> : null}
              {items.map((x, i) => (
                <View key={x.userId}>
                  {i > 0 || mine ? <Divider /> : null}
                  <Review r={x} mine={false} organizerName={o.name} onEdit={() => {}} onDelete={() => {}} onReport={() => openReviewReport(x)} />
                </View>
              ))}
              {!mine && !items.length && !reviews.loading ? <EmptyState icon="star-outline" title={t('org.noReviews')} body={t('org.noReviewsBody')} /> : null}
            </View>
          </View>

          {/* Past */}
          {past.length ? (
            <View style={{ marginTop: space(8) }}>
              <Text variant="h2" style={[{ paddingHorizontal: pad, marginBottom: space(3) }, content]}>
                {t('org.pastEvents')}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(4), paddingHorizontal: pad + Math.max(0, (r.width - r.readable) / 2) }}>
                {past.map((e, i) => (
                  <FadeIn key={e.id} index={i} from={0} style={{ opacity: 0.92 }}>
                    <EventCard event={e} width={r.isTablet ? 280 : 230} />
                  </FadeIn>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Animated.ScrollView>

      {/* Top bar: transparent over the cover, solid with the name once scrolled. */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: barH }} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: barOpacity }]} pointerEvents="none" />
        <View style={{ position: 'absolute', top: insets.top + 8, left: space(4), right: space(4), flexDirection: 'row', alignItems: 'center', gap: space(3) }} pointerEvents="box-none">
          <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label={t('common.back')} />
          <Animated.View style={{ flex: 1, opacity: barOpacity, flexDirection: 'row', alignItems: 'center', gap: 6 }} pointerEvents="none">
            <Text variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
              {o.name}
            </Text>
            {o.verified ? <VerifiedBadge size={16} /> : null}
          </Animated.View>
          <IconButton icon="share-outline" onPress={share} label={t('org.share')} />
          <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} label={t('mod.more')} />
        </View>
      </View>

      <ModerationSheet
        visible={menu}
        onClose={() => setMenu(false)}
        report={{ targetType: 'organizer', targetId: o.id, label: t('report.organizer') }}
        block={{ organizerId: o.id, organizerName: o.name, blocked }}
      />
      <ModerationSheet visible={!!reportReview} onClose={() => setReportReview(undefined)} start="report" report={reportReview ?? { targetType: 'review', targetId: '', label: t('report.review') }} />

      <Sheet
        visible={sheet}
        onClose={() => setSheet(false)}
        title={mine ? t('org.editReview') : t('org.rateName', { name: o.name })}
        footer={
          <View style={{ gap: space(2) }}>
            <Button title={mine ? t('org.saveReview') : t('org.postReview')} kind="accent" size="lg" loading={rating} onPress={submitRating} />
            {mine ? <Button title={t('org.deleteReview')} kind="ghost" icon="trash-outline" onPress={deleteRating} /> : null}
          </View>
        }
      >
        <View style={{ gap: space(5), paddingTop: space(2) }}>
          <StarInput value={stars} onChange={(n) => (setStars(n), setRateErr(undefined))} />
          <Field label={t('org.comment')} value={comment} onChangeText={setComment} placeholder={t('org.commentPlaceholder')} multiline maxLength={1000} style={{ minHeight: 110, paddingTop: 13, textAlignVertical: 'top' }} hint={t('org.commentHint', { name: o.name })} />
          {rateErr ? <Notice tone="error">{rateErr}</Notice> : null}
        </View>
      </Sheet>
    </View>
  );
}
