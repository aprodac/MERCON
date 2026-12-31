import React, { useMemo, useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  ScrollView, ActivityIndicator, RefreshControl, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  ArrowLeft, Building2, CheckCircle2, ChevronRight, ChevronLeft, Wallet, ArrowRight,
} from 'lucide-react-native';
import { useCurrentTrip } from '../hooks/use-current-trip';
import { useScheduledTrips } from '../hooks/use-scheduled-trips';
import { useDriverCharges } from '../hooks/use-driver-charges';
import { stopLabel, getTripChargeValue, type DriverChargeMonth, type MobileTrip } from '@mercon/mobile-shared/lib/trips';
import { useLanguage, formatCurrency, LanguageMode } from '@mercon/mobile-shared/lib/language-context';
import { fileOrigin } from '@mercon/mobile-shared/lib/api';
import { formatDay, formatDayTime, formatMonth, formatTime } from '@mercon/mobile-shared/lib/dates';
import { flipInRTL } from '@mercon/mobile-shared/lib/rtl';
import { brandText } from '@mercon/mobile-shared/lib/brand';


const formatDateTime = (iso?: string | null): string => formatDayTime(iso);

function formatRelativeDate(iso?: string | null, lang: LanguageMode = 'en'): string {
  if (!iso) return lang === 'ur' ? 'شیڈول شدہ' : 'Scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return lang === 'ur' ? 'شیڈول شدہ' : 'Scheduled';
  const now = new Date();
  const diffDays = Math.round((d.getTime() - now.getTime()) / (1000 * 3600 * 24));
  if (diffDays === 0) return lang === 'ur' ? 'آج' : 'Today';
  // The trip's real time (this used to say "09:00 AM" whatever the time was).
  const time = formatTime(d);
  if (diffDays === 1) return lang === 'ur' ? `کل، ${time}` : `Tomorrow, ${time}`;
  if (diffDays > 1 && diffDays <= 7) return lang === 'ur' ? `${diffDays} دنوں میں` : `In ${diffDays} days`;
  return formatDay(d);
}

function isValidUri(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length < 7) return false;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('data:')
  );
}

function resolveLogoUrl(rawLogo?: string | null): string | null {
  if (!rawLogo || typeof rawLogo !== 'string') return null;
  const trimmed = rawLogo.trim();
  if (!trimmed) return null;
  let fullUrl = trimmed;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('file://') && !trimmed.startsWith('data:')) {
    const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    fullUrl = `${fileOrigin()}${cleanPath}`;
  }
  return isValidUri(fullUrl) ? fullUrl : null;
}

const ChargeRowItem = ({
  item,
  isUpcoming,
  onPress,
  t,
  language,
}: {
  item: MobileTrip;
  isUpcoming: boolean;
  onPress: () => void;
  t: any;
  language: LanguageMode;
}) => {
  const [imgError, setImgError] = useState(false);
  const pickup = item.stops?.find((s) => s.stop_type === 'Pickup');
  const dropoff = item.stops?.find((s) => s.stop_type === 'Dropoff');
  const fromCity = stopLabel(pickup) ?? brandText('Mercon Hub');
  const toCity = stopLabel(dropoff) ?? 'Destination';
  const dateSource = item.actual_end ?? item.planned_end ?? item.actual_start ?? item.planned_start ?? null;

  const rawLogo = item.customer?.logo_url || null;
  const logoUrl = resolveLogoUrl(rawLogo);
  const showLogo = logoUrl && !imgError;

  const chargeVal = getTripChargeValue(item);
  const chargeText = formatCurrency(chargeVal, language);
  // ref_id already carries its prefix ("TRP-0002"); adding another showed "TRP-TRP-0002".
  const displayId = item.ref_id ?? `TRP-${item.id.slice(0, 8)}`;

  return (
    <TouchableOpacity style={styles.rowWrapper} activeOpacity={0.85} onPress={onPress}>
      {/* Company Logo */}
      {showLogo ? (
        <View style={styles.rowLogoBoxClean}>
          <Image
            source={{ uri: logoUrl! }}
            style={styles.rowLogoImgClean}
            resizeMode="contain"
            fadeDuration={0}
            onError={() => setImgError(true)}
          />
        </View>
      ) : (
        <View style={styles.rowLogoBoxFallback}>
          <Building2 size={20} color="#FA634E" strokeWidth={2} />
        </View>
      )}

      {/* Main Details Column */}
      <View style={styles.rowContentCol}>
        <Text style={styles.rowCompanyName} numberOfLines={1}>
          {item.customer?.name ?? brandText('Mercon Logistics')}
        </Text>

        {/* Route */}
        <View style={styles.rowRouteLine}>
          <Text style={styles.rowCityText} numberOfLines={1}>{fromCity}</Text>
          {language === 'ur' ? (
            <ArrowLeft size={14} color="#FA634E" strokeWidth={2.5} style={styles.rowArrow} />
          ) : (
            <ArrowRight size={14} color="#FA634E" strokeWidth={2.5} style={styles.rowArrow} />
          )}
          <Text style={styles.rowCityText} numberOfLines={1}>{toCity}</Text>
        </View>

        {/* Trip ID & Date */}
        <View style={styles.rowMetaLine}>
          <Text style={[styles.rowMetaText, { writingDirection: 'ltr' }]}>{displayId}</Text>
          <Text style={styles.rowMetaDot}>·</Text>
          <Text style={[styles.rowMetaText, isUpcoming && styles.rowMetaTextUpcoming]}>
            {isUpcoming ? formatRelativeDate(dateSource, language) : formatDateTime(dateSource)}
          </Text>
        </View>
      </View>

      {/* Right Column: Driver Charge & Chevron */}
      <View style={styles.rowRightCol}>
        <Text style={[styles.rowChargeAmount, isUpcoming ? styles.rowChargeUpcoming : styles.rowChargeEarned, { writingDirection: 'ltr' }]}>
          {chargeText}
        </Text>
        {language === 'ur' ? (
          <ChevronLeft size={16} color="#9898A4" strokeWidth={2} />
        ) : (
          <ChevronRight size={16} color="#9898A4" strokeWidth={2} />
        )}
      </View>
    </TouchableOpacity>
  );
};

/** A finished trip in a month: the day, customer, route and what it paid. */
const MonthTripRow = ({ item, onPress, t, language }: { item: DriverChargeMonth['items'][number]; onPress?: () => void; t: any; language: LanguageMode }) => (
  <TouchableOpacity style={styles.rowWrapper} activeOpacity={0.85} onPress={onPress} disabled={!onPress}>
    <View style={styles.dayBox}>
      <Text style={styles.dayNum}>{Number(item.day.slice(8))}</Text>
      <Text style={styles.dayMonth}>{formatMonth(item.day.slice(0, 7), true).split(' ')[0]}</Text>
    </View>
    <View style={styles.rowContentCol}>
      <Text style={styles.rowCompanyName} numberOfLines={1}>{item.customer}</Text>
      <Text style={styles.rowLane} numberOfLines={2}>{item.lane}</Text>
      <Text style={styles.rowMetaText}>{item.ref_id ?? ''}{item.role === 'co_driver' ? ` · ${t('label_co_driver', 'Co-driver')}` : ''}</Text>
    </View>
    <Text style={[styles.rowChargeAmount, styles.rowChargeEarned, { writingDirection: 'ltr' }]}>{formatCurrency(item.amount, language)}</Text>
  </TouchableOpacity>
);

/** What the driver earned, one month at a time (Mercon office, 31 Dec), then the trips still to come. */
const DriverChargesScreen = () => {
  const router = useRouter();
  const { t, language } = useLanguage();

  const { trip: currentTrip, refetch: refetchCurrent } = useCurrentTrip();
  const { trips: scheduledList, refetch: refetchScheduled, refetchIfStale: refreshScheduledIfStale } = useScheduledTrips();
  const { months, loading, refreshing, error, refetch: refetchCharges, refetchIfStale: refreshChargesIfStale } = useDriverCharges();
  const [picked, setPicked] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      refetchCurrent();
      refreshScheduledIfStale();
      refreshChargesIfStale();
    }, [refetchCurrent, refreshScheduledIfStale, refreshChargesIfStale])
  );

  // Newest first; the first one is always this month.
  const month = months.find((m) => m.month === picked) ?? months[0];
  const isThisMonth = !!month && month === months[0];

  // Upcoming trips (scheduled, and the one being driven)
  const upcomingTrips = useMemo(() => {
    const done = ['Completed', 'Cancelled', 'Invoiced'];
    const map = new Map<string, MobileTrip>();
    for (const x of [...scheduledList, ...(currentTrip ? [currentTrip] : [])]) if (!done.includes(x.status)) map.set(x.id, x);
    return Array.from(map.values());
  }, [scheduledList, currentTrip]);

  const onRefresh = () => {
    void refetchCurrent();
    void refetchScheduled();
    void refetchCharges();
  };

  const openTrip = (tripId: string) => {
    router.push({ pathname: '/trip/details', params: { tripId } } as any);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#EEF1F6" />

      <View style={styles.topHeaderBar}>
        <TouchableOpacity style={styles.backBtn} activeOpacity={0.8} onPress={() => router.back()}>
          <ArrowLeft size={22} color="#3E3C3D" strokeWidth={2.2} style={flipInRTL} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>{t('title_driver_charges', 'Driver Charges')}</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FA634E" />}
      >
        {!month ? (
          <View style={[styles.listContainerCard, styles.emptyRowBox]}>
            {loading ? <ActivityIndicator color="#FA634E" /> : (
              <>
                <Text style={styles.emptyRowTitle}>{t('err_charges_load', 'Could not load your charges.')}</Text>
                {error ? <Text style={styles.emptyRowSub}>{error}</Text> : null}
                <TouchableOpacity onPress={onRefresh} style={styles.viewAllBtn}><Text style={styles.viewAllText}>{t('action_retry', 'Try again')}</Text></TouchableOpacity>
              </>
            )}
          </View>
        ) : (
          <>
            {/* Every month with its total: tap one to open it */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.monthStrip} contentContainerStyle={styles.monthStripContent}>
              {months.map((m) => {
                const on = m.month === month.month;
                return (
                  <TouchableOpacity
                    key={m.month}
                    style={[styles.monthChip, on && styles.monthChipOn]}
                    activeOpacity={0.85}
                    onPress={() => setPicked(m.month)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.monthChipName, on && styles.monthChipTextOn]}>{formatMonth(m.month, true)}</Text>
                    <Text style={[styles.monthChipTotal, on && styles.monthChipTextOn, { writingDirection: 'ltr' }]}>{Math.round(m.earned).toLocaleString('en-US')}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.summaryCardOrange}>
              <View style={styles.watermarkIconBox} pointerEvents="none">
                <Wallet size={150} color="#FFFFFF" fill="rgba(255, 255, 255, 0.35)" opacity={0.3} strokeWidth={2.4} />
              </View>
              <Text style={styles.totalLabelOrange}>{formatMonth(month.month)}</Text>
              <Text style={[styles.totalAmountOrange, { writingDirection: 'ltr' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {formatCurrency(month.earned, language)}
              </Text>
              <Text style={styles.totalTripsOrange}>{month.trips} {month.trips === 1 ? t('label_trip', 'Trip').toLowerCase() : t('label_trips_count', 'trips')}</Text>
            </View>

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('title_trips_in_month', 'Trips in this month')}</Text>
            </View>
            <View style={styles.listContainerCard}>
              {month.items.length === 0 ? (
                <View style={styles.emptyRowBox}>
                  <View style={[styles.emptyIconCircle, { backgroundColor: '#DCFCE7' }]}>
                    <CheckCircle2 size={26} color="#15803D" strokeWidth={2} />
                  </View>
                  <Text style={styles.emptyRowTitle}>{t('title_no_charges_month', 'No finished trips yet')}</Text>
                  <Text style={styles.emptyRowSub}>{t('msg_no_charges_month', 'Trips you finish in this month appear here.')}</Text>
                </View>
              ) : (
                month.items.map((item, idx) => (
                  <React.Fragment key={`${item.trip_id}-${item.role}`}>
                    {idx > 0 && <View style={styles.rowDivider} />}
                    {/* The app opens only the driver's own trips, not ones they were co-driver on */}
                    <MonthTripRow item={item} onPress={item.role === 'driver' ? () => openTrip(item.trip_id) : undefined} t={t} language={language} />
                  </React.Fragment>
                ))
              )}
            </View>
          </>
        )}

        {/* Still to come: only beside this month */}
        {(isThisMonth || !month) && upcomingTrips.length > 0 ? (
          <>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('title_upcoming_driver_charges', 'Upcoming Driver Charges')}</Text>
              <TouchableOpacity onPress={() => router.push('/trips?tab=Scheduled')} activeOpacity={0.8} style={styles.viewAllBtn}>
                <Text style={styles.viewAllText}>{t('action_view_all', 'View All')} {language === 'ur' ? '←' : '→'}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.listContainerCard}>
              {upcomingTrips.slice(0, 5).map((trip, idx) => (
                <React.Fragment key={trip.id}>
                  {idx > 0 && <View style={styles.rowDivider} />}
                  <ChargeRowItem item={trip} isUpcoming onPress={() => openTrip(trip.id)} t={t} language={language} />
                </React.Fragment>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#EEF1F6',
  },
  topHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 14,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '700',
    color: '#3E3C3D',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 140, // clears the floating bottom nav
    gap: 24,
    paddingTop: 8,
  },

  /* 1. Summary Card (Orange Surface with White Sub-container) */
  summaryCardOrange: {
    backgroundColor: '#FA634E',
    borderRadius: 22,
    padding: 20,
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#FA634E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 4,
  },
  watermarkIconBox: {
    position: 'absolute',
    right: -15,
    bottom: -20,
    transform: [{ rotate: '-10deg' }],
  },
  totalLabelOrange: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  totalAmountOrange: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 4,
    marginBottom: 16,
    writingDirection: 'ltr',
  },

  totalTripsOrange: { fontSize: 14, fontWeight: '600', color: '#FFFFFF', marginTop: 4 },
  monthStrip: { marginHorizontal: -20, flexGrow: 0 },
  monthStripContent: { paddingHorizontal: 20, gap: 10 },
  monthChip: { backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, minWidth: 92, borderWidth: 1.5, borderColor: '#E2E8F0' },
  monthChipOn: { backgroundColor: '#3E3C3D', borderColor: '#3E3C3D' },
  monthChipName: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  monthChipTotal: { fontSize: 17, fontWeight: '800', color: '#3E3C3D', marginTop: 2 },
  monthChipTextOn: { color: '#FFFFFF' },
  dayBox: { width: 44, height: 46, borderRadius: 12, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  dayNum: { fontSize: 17, fontWeight: '800', color: '#3E3C3D', lineHeight: 20 },
  dayMonth: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  rowLane: { fontSize: 13, fontWeight: '600', color: '#57534E', marginTop: 2, marginBottom: 2 },

  /* Section Header */
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: -12,
  },
  // The title wraps and "View All" keeps its width, so large phone text and
  // Urdu+English labels no longer push "View All" off the screen.
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#3E3C3D',
    flexShrink: 1,
  },
  viewAllBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
    flexShrink: 0,
  },
  viewAllText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FA634E',
  },

  /* List Container Card Surface */
  listContainerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  rowWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#EEF1F6',
    marginHorizontal: 16,
  },
  rowLogoBoxClean: {
    width: 42,
    height: 42,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLogoImgClean: {
    width: 42,
    height: 42,
    borderRadius: 8,
  },
  rowLogoBoxFallback: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFF0ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowContentCol: {
    flex: 1,
  },
  rowCompanyName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#3E3C3D',
  },
  rowRouteLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  rowCityText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3E3C3D',
    flexShrink: 1,
  },
  rowArrow: {
    marginHorizontal: 1,
  },
  rowMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  rowMetaText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#9898A4',
  },
  rowMetaTextUpcoming: {
    color: '#FA634E',
    fontWeight: '600',
  },
  rowMetaDot: {
    fontSize: 12,
    color: '#9898A4',
  },
  rowRightCol: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 8,
  },
  rowChargeAmount: {
    fontSize: 16,
    fontWeight: '700',
    writingDirection: 'ltr',
  },
  rowChargeEarned: {
    color: '#15803D',
  },
  rowChargeUpcoming: {
    color: '#FA634E',
  },

  /* Empty Row States */
  emptyRowBox: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFF0ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyRowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#3E3C3D',
  },
  emptyRowSub: {
    fontSize: 12.5,
    color: '#9898A4',
    marginTop: 3,
    textAlign: 'center',
  },
});

export default DriverChargesScreen;
