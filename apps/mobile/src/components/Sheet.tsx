import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../lib/i18n';
import { useReduceMotion, useResponsive } from '../lib/motion';
import { colors, radius, space } from '../lib/theme';
import { IconButton, Text } from './ui';

/**
 * Bottom sheet: dimmed backdrop fades in, the panel springs up from the bottom. On tablets it floats as a centred
 * card. Tap outside or the close button to dismiss. Keyboard-aware.
 */
export function Sheet({ visible, onClose, title, children, footer }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const r = useResponsive();
  const reduce = useReduceMotion();
  const [mounted, setMounted] = useState(visible);
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      if (reduce) v.setValue(1);
      else Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 4 }).start();
    } else if (mounted) {
      if (reduce) {
        v.setValue(0);
        setMounted(false);
      } else Animated.timing(v, { toValue: 0, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduce]);

  if (!mounted) return null;
  const floating = r.isTablet;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      <Animated.View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', opacity: v }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: floating ? 'center' : 'flex-end', alignItems: 'center' }} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: floating ? 520 : undefined,
            maxHeight: '92%',
            backgroundColor: colors.white,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            borderBottomLeftRadius: floating ? radius.xl : 0,
            borderBottomRightRadius: floating ? radius.xl : 0,
            paddingBottom: floating ? space(5) : insets.bottom + space(4),
            opacity: floating ? v : 1,
            transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [floating ? 40 : 600, 0] }) }],
          }}
        >
          {!floating ? <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.surface3, marginTop: 8 }} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(2), gap: space(3) }}>
            <Text variant="h2" style={{ flex: 1 }} accessibilityRole="header">
              {title}
            </Text>
            <IconButton icon="close" onPress={onClose} label={t('common.close')} bg={colors.surface2} size={36} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(2) }} bounces={false}>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: space(5), paddingTop: space(3) }}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
