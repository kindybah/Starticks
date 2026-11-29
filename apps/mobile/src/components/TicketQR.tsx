import QRCode from 'react-native-qrcode-svg';
import { View } from 'react-native';
import { formatMoney, type Ticket } from '@starticks/shared';
import { colors, fonts, radius, space } from '../lib/theme';
import { Badge, Text } from './ui';

/** Groups a ticket code for reading aloud at the door: ABCD-EFGH-JK. */
export function groupCode(code: string) {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/** A single scannable ticket: big QR, grouped ticket ID, holder and tier. */
export function TicketQR({ ticket, currency, index, total }: { ticket: Ticket; currency: string; index: number; total: number }) {
  const used = !!ticket.checkedInAt;
  return (
    <View
      accessible
      accessibilityLabel={`Ticket ${index + 1} of ${total}, ${ticket.tierName}, code ${ticket.code}${used ? ', already checked in' : ''}`}
      style={{ backgroundColor: colors.white, borderRadius: radius.xl, padding: space(5), alignItems: 'center', gap: space(3), borderWidth: 1, borderColor: colors.line }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', alignItems: 'center' }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Ticket {index + 1} of {total}
        </Text>
        <Badge label={used ? 'Checked in' : 'Valid'} tone={used ? 'neutral' : 'success'} />
      </View>
      <View style={{ padding: space(3), backgroundColor: colors.white, borderRadius: radius.md, opacity: used ? 0.35 : 1 }}>
        <QRCode value={ticket.code} size={220} color={colors.black} backgroundColor={colors.white} ecl="M" />
      </View>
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
