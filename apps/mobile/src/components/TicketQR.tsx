import QRCode from 'react-native-qrcode-svg';
import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { useReduceMotion, useResponsive } from '../lib/motion';
import { formatMoney, type Ticket } from '@starticks/shared';
import { colors, fonts, radius, space } from '../lib/theme';
import { Badge, Text } from './ui';

/** Groups a ticket code for reading aloud at the door: ABCD-EFGH-JK. */
export function groupCode(code: string) {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/** A single scannable ticket: big QR, grouped ticket ID, holder and tier. */
/** Wipes a cover off the QR from top to bottom with a teal scan line, then settles (instant under reduced motion). */
function QRReveal({ size, delay, children }: { size: number; delay: number; children: React.ReactNode }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return v.setValue(1);
    const a = Animated.timing(v, { toValue: 1, duration: 750, delay, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, delay, reduce]);
  const y = v.interpolate({ inputRange: [0, 1], outputRange: [0, size + 8] });
  return (
    <View style={{ width: size, height: size, overflow: 'hidden' }}>
      {children}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: size, backgroundColor: colors.white, transform: [{ translateY: y }] }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 3, backgroundColor: colors.teal, borderRadius: 2 }} />
      </Animated.View>
    </View>
  );
}

export function TicketQR({ ticket, currency, index, total, voided }: { ticket: Ticket; currency: string; index: number; total: number; voided?: boolean }) {
  const used = !!ticket.checkedInAt;
  const r = useResponsive();
  const qr = Math.min(r.isSmall ? 190 : 220, r.width - 120);
  return (
    <View
      accessible
      accessibilityLabel={`Ticket ${index + 1} of ${total}, ${ticket.tierName}, code ${ticket.code}${voided ? ', refunded, not valid' : used ? ', already checked in' : ''}`}
      style={{ backgroundColor: colors.white, borderRadius: radius.xl, padding: space(5), alignItems: 'center', gap: space(3), borderWidth: 1, borderColor: colors.line }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', alignItems: 'center' }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Ticket {index + 1} of {total}
        </Text>
        <Badge label={voided ? 'Refunded' : used ? 'Checked in' : 'Valid'} tone={voided ? 'danger' : used ? 'neutral' : 'success'} />
      </View>
      <View style={{ padding: space(3), backgroundColor: colors.white, borderRadius: radius.md, opacity: used || voided ? 0.3 : 1 }}>
        <QRReveal size={qr} delay={200 + index * 160}>
          <QRCode value={ticket.code} size={qr} color={colors.black} backgroundColor={colors.white} ecl="M" />
        </QRReveal>
      </View>
      {voided ? (
        <Text variant="smallBold" color={colors.danger}>
          This ticket was refunded and is no longer valid.
        </Text>
      ) : null}
      <Text style={{ fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: 2 }} selectable>
        {groupCode(ticket.code)}
      </Text>
      <View style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', paddingTop: space(3), borderTopWidth: 1, borderTopColor: colors.line, borderStyle: 'dashed' }}>
        <View style={{ flex: 1 }}>
          <Text variant="caption" color={colors.ink3}>
            Holder
          </Text>
          <Text variant="smallBold" numberOfLines={1}>
            {ticket.holderName}
          </Text>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Text variant="caption" color={colors.ink3}>
            {ticket.tierName}
          </Text>
          <Text variant="smallBold">{formatMoney(ticket.price, currency)}</Text>
        </View>
      </View>
    </View>
  );
}
