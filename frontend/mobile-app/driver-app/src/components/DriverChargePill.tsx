import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ViewStyle, useWindowDimensions } from 'react-native';
import { Wallet, ChevronRight, ChevronLeft } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useDriverCharges } from '../hooks/use-driver-charges';
import { companyDayKey, formatMonth } from '@mercon/mobile-shared/lib/dates';
import { useLanguage } from '@mercon/mobile-shared/lib/language-context';

interface DriverChargePillProps {
  amount?: number;
  style?: ViewStyle;
}

function DriverChargePillContent({ amount, month, style }: { amount: number; month?: string; style?: ViewStyle }) {
  const router = useRouter();
  const { t, language, formatCurrency } = useLanguage();
  // Small phones: short month and no arrow, so the amount stays on one line.
  const small = useWindowDimensions().width < 360;
  // Named by month, so SAR 0 on the 1st doesn't look like lost money.
  const label = month
    ? t('label_month_charges', '{month} charges').replace('{month}', formatMonth(month, small).split(' ')[0])
    : t('label_driver_charge', 'Driver Charge');

  return (
    <TouchableOpacity
      style={[styles.driverChargePill, style]}
      activeOpacity={0.85}
      onPress={() => router.push('/driver-charges' as any)}
    >
      <View style={styles.walletIconCircle}>
        <Wallet size={15} color="#FA634E" strokeWidth={2.2} />
      </View>
      <View style={styles.chargeTextCol}>
        <Text style={[styles.chargeAmount, { writingDirection: 'ltr' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {formatCurrency(amount)}
        </Text>
        <Text style={styles.chargeLabel} numberOfLines={1}>{label}</Text>
      </View>
      {small ? null : language === 'ur' ? (
        <ChevronLeft size={14} color="#9898A4" strokeWidth={2.2} />
      ) : (
        <ChevronRight size={14} color="#9898A4" strokeWidth={2.2} />
      )}
    </TouchableOpacity>
  );
}

function DriverChargePillThisMonth({ style }: { style?: ViewStyle }) {
  // This month's total, the same number the charges page opens on.
  const { months } = useDriverCharges();
  const month = companyDayKey(new Date()).slice(0, 7);
  return <DriverChargePillContent amount={months.find((m) => m.month === month)?.earned ?? 0} month={month} style={style} />;
}

export function DriverChargePill({ amount, style }: DriverChargePillProps) {
  if (typeof amount === 'number') {
    return <DriverChargePillContent amount={amount} style={style} />;
  }
  return <DriverChargePillThisMonth style={style} />;
}

const styles = StyleSheet.create({
  driverChargePill: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#3E3C3D',
    borderRadius: 19,
    paddingHorizontal: 12,
    gap: 7,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  walletIconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFF0ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chargeTextCol: {
    justifyContent: 'center',
    flexShrink: 1,
  },
  chargeAmount: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
    lineHeight: 15,
  },
  chargeLabel: {
    fontSize: 9.5,
    color: '#D8D8DC',
    lineHeight: 11,
    fontWeight: '500',
  },
});
