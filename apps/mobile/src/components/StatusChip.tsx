import { View } from 'react-native';
import type { SupportTicket } from '@starticks/shared';
import { useT } from '../lib/i18n';
import { STATUS } from '../lib/support';
import { colors, fonts, radius } from '../lib/theme';
import { Text } from './ui';

export function StatusChip({ status }: { status: SupportTicket['status'] }) {
  useT(); // re-render on language change
  const s = STATUS[status];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 9, borderRadius: radius.pill, backgroundColor: s.bg, alignSelf: 'flex-start' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.dot }} />
      <Text variant="caption" color={s.fg} style={{ fontFamily: fonts.bold }}>
        {s.label}
      </Text>
    </View>
  );
}

