/**
 * Operator Drivers screen. Composes the drivers feature's hooks + components
 * only — no direct API calls and no business logic live here.
 *
 * Select several: "Select" beside the search, or long-press a driver. Selecting
 * loads every driver at once (no pages), so "All" ticks every driver the search and
 * status filter match across the whole fleet; the bar above
 * the tab bar sets their status (Available / Offline / Inactive) or deletes them.
 * Drivers on a trip keep their status and are never deleted (the API skips them).
 *
 * The bottom tab bar isn't rendered by this screen: it's mounted once, above
 * the route stack, in src/app/_layout.tsx (`<OperatorBottomNav />`).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, FlatList, Linking, RefreshControl, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Power, Trash2, Users, X } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

import { ListSearch, listPage } from '@/components/ListSearch';
import { EmptyState, ErrorState } from '@mercon/mobile-shared/ui';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { SELECTING_LIST_PADDING, SelectionBar, SelectToggle, useSelection } from '@/components/Selection';
import { driversApi } from '../api/driversApi';
import { driverFullName } from '../services/driversService';
import { niceName } from '../../trips/create/components/ui';

import {
  DriverCard,
  DriverPagination,
  DriversHeader,
  DriverStatsSection,
  SkeletonDriverCard,
} from '../components';
import { useDriverFilters, useDriverSearch, useDrivers } from '../hooks';
import type { DriverListItem, DriverStatus } from '../types';
import { fleetPhoneKey, fleetPhoneStatus } from '../phone/driverPhone';
import { PHONE_GROUP_LABEL, PhoneSummary, phoneGroupOf, type PhoneGroup } from '../phone/PhoneSummary';

export default function DriversScreen() {
  const router = useRouter();
  const [page, setPage] = useState(1);

  const { query, debouncedQuery, setQuery } = useDriverSearch();
  const { status, setStatus } = useDriverFilters();
  // A tapped number on the phone summary ("Not installed") lists just those drivers.
  const [phoneGroup, setPhoneGroup] = useState<PhoneGroup | null>(null);
  // While selecting, the list holds every driver (not one page) so "All" means the whole fleet.
  const [wide, setWide] = useState(false);

  // Reset to page 1 whenever search query or status filter changes
  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, status]);

  const {
    drivers,
    total,
    page: currentPage,
    totalPages,
    loading,
    error,
    refresh,
    isRefreshing,
    isFetching,
    hasNextPage,
    hasPrevPage,
  } = useDrivers({ search: debouncedQuery, status, sort: 'name', page, all: phoneGroup != null || wide });

  // Every driver's phone (the driver app): ready / check / not ready, refreshed every minute.
  const phones = useQuery({ queryKey: fleetPhoneKey, queryFn: fleetPhoneStatus, refetchInterval: 60_000, staleTime: 30_000 });
  const phoneOf = useMemo(() => new Map((phones.data ?? []).map((p) => [p.driverId, p])), [phones.data]);
  // The phone group is a filter over every driver (loaded in one go), not one page.
  const listed = useMemo(
    () => (phoneGroup ? drivers.filter((d) => { const p = phoneOf.get(d.id); return p ? phoneGroupOf(p) === phoneGroup : false; }) : drivers),
    [drivers, phoneGroup, phoneOf],
  );
  const isFiltered = Boolean(debouncedQuery || status || phoneGroup);

  const openDriver = (driver: DriverListItem) => {
    router.push({ pathname: '/driver-details', params: { id: driver.id } });
  };

  /* ── Select several ── */
  const queryClient = useQueryClient();
  const visibleIds = useMemo(() => listed.map((d) => d.id), [listed]);
  const selection = useSelection(visibleIds);
  const sel = {
    ...selection,
    start: (firstId?: string) => { setWide(true); selection.start(firstId); },
    stop: () => { setWide(false); selection.stop(); },
  };
  const [busy, setBusy] = useState(false);
  const pickedDrivers = useMemo(() => { const on = new Set(sel.ids); return listed.filter((d) => on.has(d.id)); }, [sel.ids, listed]);
  const plural = (n: number) => `${n} ${n === 1 ? 'driver' : 'drivers'}`;
  const namesOf = (ds: DriverListItem[]) => {
    const names = ds.map((d) => niceName(driverFullName(d)));
    return `${names.slice(0, 6).join(', ')}${names.length > 6 ? ` +${names.length - 6} more` : ''}`;
  };
  const afterBulk = async () => {
    sel.stop();
    await queryClient.invalidateQueries({ queryKey: ['drivers'] });
  };
  const STATUS_CHOICES: { status: DriverStatus; label: string }[] = [
    { status: 'Available', label: 'Available' },
    { status: 'OffDuty', label: 'Offline' },
    { status: 'Inactive', label: 'Inactive' },
  ];
  const setStatusPicked = async (status: DriverStatus) => {
    // A driver on a trip stays "On trip" — the trip itself moves them.
    const ds = pickedDrivers.filter((d) => d.status !== 'OnTrip' && d.status !== status);
    if (!ds.length) { await afterBulk(); return; }
    setBusy(true);
    try {
      await driversApi.bulkStatus(ds.map((d) => d.id), status);
      await afterBulk();
    } catch (e) {
      Alert.alert('Status not changed', getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const statusPicked = () => {
    const onTrip = pickedDrivers.filter((d) => d.status === 'OnTrip').length;
    Alert.alert(
      `Set status of ${plural(pickedDrivers.length - onTrip)}`,
      onTrip ? `${plural(onTrip)} on a trip keep${onTrip === 1 ? 's' : ''} "On trip".` : namesOf(pickedDrivers),
      [
        ...STATUS_CHOICES.map((c) => ({ text: c.label, onPress: () => setStatusPicked(c.status) })),
        { text: 'Back', style: 'cancel' as const },
      ],
    );
  };
  const deletePicked = () => {
    const ds = pickedDrivers;
    const onTrip = ds.filter((d) => d.status === 'OnTrip' || d.activeTrip).length;
    Alert.alert(
      `Delete ${plural(ds.length)}?`,
      `${namesOf(ds)}\n\nThey can no longer sign in to the driver app and leave the lists. Admins can restore them from the Recycle bin.${onTrip ? `\n\n${plural(onTrip)} on a trip ${onTrip === 1 ? 'is' : 'are'} skipped.` : ''}`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive', onPress: async () => {
            setBusy(true);
            try {
              const message = await driversApi.bulkDelete(ds.map((d) => d.id));
              if (/skipped/i.test(message)) Alert.alert('Done', message);
              await afterBulk();
            } catch (e) {
              Alert.alert('Not deleted', getApiErrorMessage(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={listPage.page} edges={['top']}>
      <DriversHeader onAddPress={() => router.push('/driver-edit')} />

      {error ? (
        <ErrorState message={error} onRetry={() => refresh()} className="flex-1" />
      ) : (
        <FlatList
          data={listed}
          keyExtractor={(item) => item.id}
          extraData={sel.ids}
          contentContainerStyle={[listPage.list, sel.selecting && { paddingBottom: SELECTING_LIST_PADDING }]}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={Colors.primary} />}
          ListHeaderComponent={
            <View style={listPage.header}>
              <DriverStatsSection status={status} onSelect={setStatus} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ListSearch
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search name or phone"
                    loading={isFetching && !isRefreshing}
                  />
                </View>
                {listed.length ? <SelectToggle selecting={sel.selecting} onPress={() => (sel.selecting ? sel.stop() : sel.start())} tall /> : null}
              </View>
              {!loading ? <PhoneSummary shown={phoneGroup ? listed.length : total} filtered={isFiltered} rows={phones.data} group={phoneGroup} onGroup={setPhoneGroup} /> : null}
              {phoneGroup ? (
                <TouchableOpacity
                  onPress={() => setPhoneGroup(null)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#3E3C3D' }}
                  accessibilityRole="button"
                  accessibilityLabel="Show all drivers"
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>{PHONE_GROUP_LABEL[phoneGroup]} · {listed.length}</Text>
                  <X size={13} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <DriverCard
              driver={item}
              phone={phones.data ? phoneOf.get(item.id) ?? null : undefined}
              selected={sel.selecting ? sel.has(item.id) : undefined}
              onView={sel.selecting ? (d) => sel.toggle(d.id) : openDriver}
              onLongPress={(d) => (sel.selecting ? sel.toggle(d.id) : sel.start(d.id))}
              onCall={(d) => d.phone && Linking.openURL(`tel:${d.phone}`).catch(() => {})}
              onTrack={(d) => d.activeTrip && router.push({ pathname: '/trip-details', params: { id: d.activeTrip.id } })}
            />
          )}
          ListEmptyComponent={
            loading ? (
              <View className="gap-3.5">
                <SkeletonDriverCard />
                <SkeletonDriverCard />
                <SkeletonDriverCard />
              </View>
            ) : isFiltered ? (
              <EmptyState
                title={debouncedQuery ? `No drivers match "${debouncedQuery}"` : 'No matching drivers'}
                subtitle="Try a different search or clear a filter."
                Icon={Users}
                className="mt-8"
              />
            ) : (
              <EmptyState
                title="No drivers registered"
                subtitle="No driver records have been added to the fleet yet."
                Icon={Users}
                className="mt-8"
              />
            )
          }
          ListFooterComponent={phoneGroup || wide ? null : (
            <DriverPagination
              currentCount={drivers.length}
              totalCount={total}
              page={currentPage}
              totalPages={totalPages}
              hasPrevPage={hasPrevPage}
              hasNextPage={hasNextPage}
              isFetching={isFetching}
              onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
              onNextPage={() => setPage((p) => Math.min(totalPages, p + 1))}
            />
          )}
        />
      )}

      <SelectionBar
        selection={sel}
        total={listed.length}
        noun={['driver', 'drivers']}
        busy={busy}
        actions={[
          { key: 'status', label: 'Status', Icon: Power, onPress: statusPicked },
          { key: 'delete', label: 'Delete', Icon: Trash2, onPress: deletePicked, danger: true },
        ]}
      />
    </SafeAreaView>
  );
}
