/**
 * "On the way to pickup / delivery": where the driver is going and the
 * "I've arrived" button. No map, route, distance or directions: Mercon's
 * office asked for them to go (31 Dec) because most stops are only pinned to a
 * city, so following them led drivers to the wrong place. The phone's GPS still
 * goes to the office — DriverLiveTracking sends it, not this screen.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StatusBar, Alert, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Building2, MapPin, Siren } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { DelayReportModal } from '../components/DelayReportModal';
import { TripProgressStepper } from '../components/TripProgressStepper';
import { DelayButton } from '../components/DelayButton';
import { useCurrentTrip } from '../hooks/use-current-trip';
import { driverWorkflowState, driverIsReturnLoading } from '../utils/driverWorkflow';
import { tripService, stopAddress, stopLabel, isRoundTrip, resolveAuthoritativeActiveStop, getLegEndpoints } from '@mercon/mobile-shared/lib/trips';

import { targetFromWorkflowState } from '../utils/routeParser';
import { pendingStopFromWorkflow } from '@mercon/shared-types';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { useLanguage } from '@mercon/mobile-shared/lib/language-context';
import { flipInRTL } from '@mercon/mobile-shared/lib/rtl';

const LiveNavigationScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const { trip, loading, error, refetch } = useCurrentTrip();
  // Open on the trip as the server has it now: a copy cached before the office
  // undid a step sent the driver to the delivery of a trip taken back to "Not started".
  useEffect(() => {
    void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [arriving, setArriving] = useState(false);
  const [delayModalVisible, setDelayModalVisible] = useState(false);
  const hasArrivedRef = useRef(false);

  // Same state Home and the pickup/delivery screens use. The raw state can be a
  // stale round-1 one (ARRIVED_AT_PICKUP) on a round trip's return leg, which
  // sent the driver back to the round-1 origin.
  const ws = driverWorkflowState(trip);
  const isRound = isRoundTrip(trip);
  const isReturnPickup = driverIsReturnLoading(trip);

  const authActive = React.useMemo(() => {
    return resolveAuthoritativeActiveStop(trip);
  }, [trip]);

  // Determine if heading to pickup or delivery directly from workflow state
  const isHeadingToPickup = ws === 'ASSIGNED' || ws === 'GOING_TO_PICKUP' || ws === 'ARRIVED_AT_PICKUP' || isReturnPickup;

  // Leg comes from the driver's workflow state. The stop records can't be
  // trusted for this on their own: intermediate stops completed before
  // their arrival/departure were stamped look "not yet visited", which made
  // the return leg resolve as leg 0 (wrong destination, and the arrival
  // photo filed under the outbound delivery).
  const wsTarget = targetFromWorkflowState(ws, isRound);
  const legIndex = wsTarget.kind === 'completed' ? authActive.currentLegIndex : wsTarget.leg;

  const legEndpoints = React.useMemo(() => {
    return getLegEndpoints(trip, legIndex as 0 | 1);
  }, [trip, legIndex]);
  const pickupStop = legEndpoints.loading;
  const dropoffStop = legEndpoints.delivery;


  // LiveNavigationScreen (the arrival image page) is strictly for Loading (Pickup) and Delivery (Dropoff).
  // Intermediate stops must NEVER show this arrival image page — they go directly to /trip/stop.
  //
  // Decided by the workflow state alone. It used to also treat any stop
  // record without actual_departure as "still pending", but intermediate
  // stops were never stamped, so finishing the last stop (→ IN_TRANSIT)
  // bounced the driver straight back to stop #1 — the stop ↔ navigate loop.
  const pendingStop = pendingStopFromWorkflow(ws, trip);

  // The trip was cancelled or given to another driver: the server now says
  // there is no current trip. Go home instead of a map of placeholders
  // ("Pickup Location, Pickup Point, Saudi Arabia") — seen on a real phone
  // after "Change driver". Only on a clean answer, never on a network error.
  useEffect(() => {
    if (!loading && !error && !trip) router.replace('/' as any);
  }, [loading, error, trip]);

  useEffect(() => {
    if (loading || !trip || !pendingStop) return;
    router.replace({
      pathname: '/trip/stop',
      params: { legIndex: String(pendingStop.leg), stopIndex: String(pendingStop.stopIndex) },
    } as any);
  }, [loading, trip, pendingStop?.leg, pendingStop?.stopIndex]);

  // 3. For LiveNavigationScreen, the active destination is strictly pickupStop or dropoffStop
  const activeStop = React.useMemo(() => {
    return isHeadingToPickup ? pickupStop : dropoffStop;
  }, [isHeadingToPickup, pickupStop, dropoffStop]);

  /**
   * "I've arrived": always a deliberate tap — no photo, and no GPS auto-arrival
   * (a GPS jump near the site must not move the driver on). The arrival time
   * is stamped server-side by the status change. On EXTERNAL_APP trips the
   * operator confirms the real arrival time from the loading/delivery
   * screenshot, which shows both arrive and departure times.
   */
  const goToStop = async () => {
    if (!trip || hasArrivedRef.current) return;

    hasArrivedRef.current = true;
    setArriving(true);
    try {
      if (isHeadingToPickup) {
        await tripService.updateStatus(trip.id, 'Loading', isReturnPickup ? 'RETURN_LOADING' : 'ARRIVED_AT_PICKUP');
        router.replace('/trip/pickup' as any);
      } else {
        const isReturnFinal = isRound && (legIndex === 1 || ws === 'IN_TRANSIT_RETURN');
        const nextState = isReturnFinal ? 'ARRIVED_AT_FINAL_DELIVERY' : 'ARRIVED_AT_DELIVERY';
        await tripService.updateStatus(trip.id, 'InTransit', nextState);
        router.replace('/trip/delivery' as any);
      }
    } catch (e) {
      hasArrivedRef.current = false;
      setArriving(false);
      Alert.alert('Could not update', getApiErrorMessage(e));
    }
  };

  if (loading && !trip) {
    return (
      <SafeAreaView style={[styles.container, styles.centerBox]}>
        <ActivityIndicator color={Colors.primary} />
      </SafeAreaView>
    );
  }

  if (pendingStop) {
    return (
      <View style={[styles.container, styles.centerBox]}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  const main = isHeadingToPickup ? '#FA634E' : '#10B981';
  const place = stopLabel(activeStop, isHeadingToPickup ? t('label_pickup_point', 'Pickup Point') : t('label_delivery_point', 'Delivery Point'));
  const address = stopAddress(activeStop);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor="#EEF1F6" />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* The step, and the whole trip */}
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <TouchableOpacity style={styles.backBtn} activeOpacity={0.8} onPress={() => router.back()} accessibilityLabel="Back">
              <ArrowLeft size={20} color="#3E3C3D" strokeWidth={2.2} style={flipInRTL} />
            </TouchableOpacity>
            <View style={styles.headerText}>
              <Text style={styles.stepTag} numberOfLines={1}>{trip?.ref_id ? `${trip.ref_id} · ` : ''}{t('label_current_step', 'CURRENT STEP')}</Text>
              <Text style={styles.stepTitle} numberOfLines={2}>
                {isHeadingToPickup ? t('msg_en_route_pickup', 'On the way to pickup') : t('msg_en_route_delivery', 'On the way to delivery')}
              </Text>
            </View>
            <DelayButton onPress={() => setDelayModalVisible(true)} />
          </View>
          <View style={styles.divider} />
          <TripProgressStepper trip={trip} target={targetFromWorkflowState(ws, isRound)} />
        </View>

        {/* Where to */}
        <View style={styles.card}>
          <View style={styles.placeRow}>
            <View style={[styles.placeIcon, { backgroundColor: main }]}>
              <MapPin size={24} color="#FFFFFF" strokeWidth={2.2} />
            </View>
            <View style={styles.placeText}>
              <Text style={styles.placeLabel}>{isHeadingToPickup ? t('label_picking_up_at', 'PICKING UP AT') : t('label_delivering_to', 'DELIVERING TO')}</Text>
              <Text style={styles.placeName}>{place}</Text>
              {address && address !== place ? <Text style={styles.placeAddress}>{address}</Text> : null}
            </View>
          </View>
          {trip?.customer?.name ? (
            <View style={styles.customerRow}>
              <Building2 size={18} color="#64748B" strokeWidth={2} />
              <Text style={styles.customerName} numberOfLines={2}>{trip.customer.name}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
        <TouchableOpacity
          style={[styles.arrivedBtn, { backgroundColor: main }, arriving && { opacity: 0.6 }]}
          activeOpacity={0.88}
          onPress={() => goToStop()}
          disabled={arriving}
        >
          <Text style={styles.arrivedText} numberOfLines={2}>
            {arriving
              ? t('msg_updating_state', 'Updating State…')
              : isHeadingToPickup
              ? t('action_arrived_pickup', "I'VE ARRIVED AT PICKUP")
              : t('action_arrived_delivery', "I'VE ARRIVED AT DELIVERY")}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.sosBtn} activeOpacity={0.85} accessibilityLabel="Emergency SOS" onPress={() => router.push('/trip/emergency')}>
          <Siren size={20} color="#DC2626" strokeWidth={2.4} />
          <Text style={styles.sosText}>SOS</Text>
        </TouchableOpacity>
      </View>

      <DelayReportModal
        visible={delayModalVisible}
        tripId={trip?.id ?? null}
        onClose={() => setDelayModalVisible(false)}
        onSuccess={() => refetch()}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#EEF1F6' },
  centerBox: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 16 },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 24, padding: 16,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 12, elevation: 2,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  stepTag: { fontSize: 11, fontWeight: '700', color: '#64748B', letterSpacing: 0.5 },
  stepTitle: { fontSize: 17, fontWeight: '800', color: '#1E293B', marginTop: 1 },
  divider: { height: 1, backgroundColor: '#F1F5F9', marginVertical: 14 },
  placeRow: { flexDirection: 'row', gap: 14 },
  placeIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  placeText: { flex: 1 },
  placeLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: '#64748B' },
  placeName: { fontSize: 24, fontWeight: '800', color: '#1E293B', marginTop: 2 },
  placeAddress: { fontSize: 15, color: '#64748B', marginTop: 4, lineHeight: 21 },
  customerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  customerName: { flex: 1, fontSize: 15, fontWeight: '600', color: '#3E3C3D' },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  arrivedBtn: { flex: 1, minHeight: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  arrivedText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  sosBtn: { width: 68, minHeight: 60, borderRadius: 18, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center', gap: 2 },
  sosText: { color: '#DC2626', fontSize: 13, fontWeight: '800' },
});

export default LiveNavigationScreen;
