import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { colors } from '../../src/lib/theme';

/**
 * Deep link target for starticks://checkout/complete?order=… (Stripe's return page bounces here).
 * The checkout screen underneath already handles the result, so just step back to it; on a cold start, open the order.
 */
export default function CheckoutReturn() {
  const { order } = useLocalSearchParams<{ order?: string }>();
  useEffect(() => {
    const t = setTimeout(() => {
      if (router.canGoBack()) router.back();
      else router.replace(order ? `/order/${order}` : '/tickets');
    }, 0);
    return () => clearTimeout(t);
  }, [order]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}>
      <ActivityIndicator color={colors.black} />
    </View>
  );
}
