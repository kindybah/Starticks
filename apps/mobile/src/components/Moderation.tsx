import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import { REPORT_REASONS, type ReportInput, type ReportReason } from '@starticks/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { setOrganizerBlocked } from '../lib/blocks';
import { tr, useT } from '../lib/i18n';
import { haptic } from '../lib/motion';
import { colors, fonts, radius, space } from '../lib/theme';
import { Sheet } from './Sheet';
import { Button, Field, Ionicons, Notice, Text, type IconName } from './ui';

/*
 * Report + block controls for user-generated content (App Store guideline 1.2): a "•••" options sheet with
 * "Report …" and "Block / Unblock {organizer}", and the report form (reason, optional details, reference on success).
 */

/**
 * Destructive confirm: the native Alert on iOS / Android. React Native Web's Alert does nothing, so the web preview
 * falls back to the browser's confirm().
 */
export function confirmDestructive(title: string, body: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const c = (globalThis as { confirm?: (m: string) => boolean }).confirm;
    return Promise.resolve(c ? c(`${title}\n\n${body}`) : true);
  }
  return new Promise((resolve) =>
    Alert.alert(
      title,
      body,
      [
        { text: tr('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

/** Asks to confirm, then blocks the organizer. Resolves true once blocked. Throws if the request fails. */
export async function confirmAndBlock(organizerId: string, organizerName: string) {
  const ok = await confirmDestructive(tr('block.title', { name: organizerName }), tr('block.body'), tr('block.confirm'));
  if (!ok) return false;
  await setOrganizerBlocked(organizerId, true);
  haptic.success();
  return true;
}

function MenuItem({ icon, label, hint, danger, onPress }: { icon: IconName; label: string; hint?: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 64, paddingVertical: space(3), opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: danger ? colors.dangerSoft : colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.black} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyBold" color={danger ? colors.danger : colors.ink}>
          {label}
        </Text>
        {hint ? (
          <Text variant="small" color={colors.ink3}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
    </Pressable>
  );
}

function ReasonRow({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        minHeight: 52,
        paddingHorizontal: space(4),
        borderRadius: radius.md,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.black : colors.line,
        backgroundColor: selected ? colors.surface2 : colors.white,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: selected ? colors.black : colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
        {selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.black }} /> : null}
      </View>
      <Text variant="bodyBold" style={{ flex: 1, fontFamily: selected ? fonts.bold : fonts.semibold }}>
        {label}
      </Text>
    </Pressable>
  );
}

export type ReportTarget = { targetType: ReportInput['targetType']; targetId: string; /** "Report event", "Report review"… */ label: string };
export type BlockTarget = { organizerId: string; organizerName: string; blocked: boolean };

/**
 * Options sheet ("menu": report + block / unblock) or straight to the report form ("report", e.g. a review's Report
 * link). Signed out, every action opens the sign-in sheet instead.
 */
export function ModerationSheet({
  visible,
  onClose,
  start = 'menu',
  report,
  block,
  onBlockChange,
}: {
  visible: boolean;
  onClose: () => void;
  start?: 'menu' | 'report';
  report: ReportTarget;
  block?: BlockTarget;
  /** Called after a successful block (true) or unblock (false). */
  onBlockChange?: (blocked: boolean) => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const [step, setStep] = useState<'menu' | 'report' | 'done'>(start);
  const [reason, setReason] = useState<ReportReason>();
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [ref, setRef] = useState('');

  // Fresh form every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setStep(start);
    setReason(undefined);
    setDetails('');
    setError(undefined);
    setRef('');
  }, [visible, start]);

  const needLogin = () => {
    onClose();
    router.push('/login');
  };

  const send = async () => {
    if (!user) return needLogin();
    if (!reason) return setError(t('report.pickReason'));
    setBusy(true);
    setError(undefined);
    try {
      const res = await api.report({ targetType: report.targetType, targetId: report.targetId, reason, details: details.trim() || undefined, app: 'mobile' });
      haptic.success();
      setRef(res.ref);
      setStep('done');
    } catch (e) {
      haptic.error();
      setError(e instanceof Error && e.message ? e.message : t('report.failed'));
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    if (!user) return needLogin();
    if (!block) return;
    setError(undefined);
    try {
      if (block.blocked) {
        await setOrganizerBlocked(block.organizerId, false);
        haptic.tap();
        onClose();
        onBlockChange?.(false);
      } else if (await confirmAndBlock(block.organizerId, block.organizerName)) {
        onClose();
        onBlockChange?.(true);
      }
    } catch (e) {
      haptic.error();
      setError(e instanceof Error && e.message ? e.message : t('block.failed'));
    }
  };

  const title = step === 'menu' ? t('mod.title') : step === 'report' ? report.label : t('report.sentTitle');
  const footer =
    step === 'report' ? (
      <Button title={t('report.send')} kind="primary" size="lg" icon="flag" loading={busy} disabled={!reason} onPress={send} />
    ) : step === 'done' ? (
      <Button title={t('report.done')} kind="primary" size="lg" onPress={onClose} />
    ) : undefined;

  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={footer}>
      {step === 'menu' ? (
        <View style={{ paddingTop: space(1) }}>
          <MenuItem icon="flag-outline" label={report.label} hint={t('report.menuHint')} onPress={() => (user ? setStep('report') : needLogin())} />
          {block ? (
            <>
              <View style={{ height: 1, backgroundColor: colors.line }} />
              <MenuItem
                icon={block.blocked ? 'checkmark-circle-outline' : 'ban-outline'}
                label={block.blocked ? t('block.unblockName', { name: block.organizerName }) : t('block.blockName', { name: block.organizerName })}
                hint={block.blocked ? t('block.unblockHint') : t('block.blockHint')}
                danger={!block.blocked}
                onPress={toggleBlock}
              />
            </>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
        </View>
      ) : step === 'report' ? (
        <View style={{ gap: space(3), paddingTop: space(1) }}>
          <Text variant="smallBold" color={colors.ink2}>
            {t('report.why')}
          </Text>
          <View accessibilityRole="radiogroup" style={{ gap: space(2) }}>
            {REPORT_REASONS.map((r) => (
              <ReasonRow
                key={r.id}
                label={t(`report.reason.${r.id}`)}
                selected={reason === r.id}
                onPress={() => {
                  haptic.tap();
                  setReason(r.id);
                  setError(undefined);
                }}
              />
            ))}
          </View>
          <View style={{ marginTop: space(2) }}>
            <Field
              label={t('report.details')}
              value={details}
              onChangeText={setDetails}
              placeholder={t('report.detailsPlaceholder')}
              multiline
              maxLength={1000}
              style={{ minHeight: 96, paddingTop: 13, textAlignVertical: 'top' }}
            />
          </View>
          {error ? <Notice tone="error">{error}</Notice> : null}
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: space(3), paddingVertical: space(4) }} accessibilityLiveRegion="polite">
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark" size={32} color={colors.success} />
          </View>
          <Text variant="h3" style={{ textAlign: 'center' }}>
            {t('report.thanks')}
          </Text>
          {ref ? (
            <Text variant="small" color={colors.ink3} selectable style={{ textAlign: 'center' }}>
              {t('report.ref', { ref })}
            </Text>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
