/**
 * "To do": everything on the fleet someone has to act on — the same items as
 * Home's Needs action list (useActionInbox), all of them here, in three
 * sections by urgency. Several items of one kind fold into one row that opens
 * a sheet, worst first. Chips narrow it to trips, photos, documents or money.
 * "Mark all read" hides what's shown for a while (hooks/useReadTodo).
 * Each row shows the driver's photo, the customer's logo and the trip's tags
 * (no., date, round trip / one-way, plate, route) instead of a sentence.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { CircleCheckBig, TriangleAlert } from 'lucide-react-native';
import type { ActionGroup, ActionIntent, ActionItem, ActionKind, Urgency } from '../../dashboard/actions/actionModel';
import { ActionRow, GroupRow, KindSheet, groupByKind } from '../../dashboard/actions/NeedsAction';
import { Chips, EmptyState, SectionLabel, SkeletonCard, p, tap, INK } from './parts';
import { useCards } from '../hooks/useCards';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

export type GroupFilter = 'all' | ActionGroup;

const GROUP_LABEL: Record<ActionGroup, string> = { trips: 'Trips', whatsapp: 'Photos', documents: 'Documents', money: 'Money' };

const SECTIONS: { urgency: Urgency; title: string }[] = [
  { urgency: 'now', title: 'Urgent' },
  // Not "Today": the items aren't from today, they need doing soon (TestFlight 7 Nov).
  { urgency: 'today', title: 'To do' },
  { urgency: 'watch', title: 'Can wait' },
];

export function TodoTab({ items, hidden = 0, onMarkRead, onShowRead, initialFilter = 'all', loading, liveError, onRetry, now, refreshing, onRefresh, onIntent, onOpenTrip }: {
  items: ActionItem[];
  /** How many are hidden as read. */
  hidden?: number;
  onMarkRead?: (items: ActionItem[]) => void;
  onShowRead?: () => void;
  /** Chip to start on, e.g. Home's "Photos to send" opens on Photos. */
  initialFilter?: GroupFilter;
  loading: boolean;
  liveError: boolean;
  onRetry: () => void;
  now: number;
  refreshing: boolean;
  onRefresh: () => void;
  onIntent: (intent: ActionIntent) => void;
  onOpenTrip: (tripId: string) => void;
}) {
  const [filter, setFilter] = useState<GroupFilter>(initialFilter);
  // A folded row's sheet shows that kind within its own section, so its count matches the row.
  const [sheet, setSheet] = useState<{ kind: ActionKind; urgency: Urgency } | null>(null);

  const chips = useMemo(() => {
    const count = (g: ActionGroup) => items.filter((i) => i.group === g).length;
    return [
      { value: 'all' as GroupFilter, label: 'All', count: items.length },
      ...(Object.keys(GROUP_LABEL) as ActionGroup[]).filter((g) => count(g) > 0).map((g) => ({ value: g as GroupFilter, label: GROUP_LABEL[g], count: count(g) })),
    ];
  }, [items]);
  // A filter whose items have all been handled falls back to All.
  const active = chips.some((c) => c.value === filter) ? filter : 'all';
  const shown = useMemo(() => (active === 'all' ? items : items.filter((i) => i.group === active)), [items, active]);
  const tripIds = useMemo(() => items.map((i) => i.tripId), [items]);
  const driverIds = useMemo(() => items.map((i) => i.driverId), [items]);
  const cards = useCards(tripIds, driverIds);

  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 120, gap: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
      >
        {items.length > 0 ? <Chips options={chips} value={active} onChange={setFilter} /> : null}
        {(onMarkRead && shown.some((i) => i.kind !== 'emergency')) || (hidden > 0 && onShowRead) ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: -8 }}>
            {hidden > 0 && onShowRead ? (
              <TouchableOpacity onPress={() => { tap(); onShowRead(); }} hitSlop={8} accessibilityRole="button">
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#5F5F6E' }}>{hidden} read · show again</Text>
              </TouchableOpacity>
            ) : <View />}
            {onMarkRead && shown.some((i) => i.kind !== 'emergency') ? (
              <TouchableOpacity onPress={() => { tap(); onMarkRead(shown); }} hitSlop={8} accessibilityRole="button">
                <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.primary }}>Mark all read</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <View style={{ paddingHorizontal: 16, gap: 20 }}>
          {liveError ? (
            <TouchableOpacity style={[p.card, { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 }]} onPress={() => { tap(); onRetry(); }} activeOpacity={0.7}>
              <TriangleAlert size={18} color="#B54708" />
              <Text style={{ flex: 1, fontSize: 14, color: INK }}>{"Couldn't load live trips. Some alerts may be missing."}</Text>
              <Text style={{ fontSize: 14, fontWeight: '600', color: INK }}>Retry</Text>
            </TouchableOpacity>
          ) : null}

          {loading && items.length === 0 ? (
            <SkeletonCard rows={4} />
          ) : shown.length === 0 ? (
            <EmptyState icon={CircleCheckBig} color="#16A34A" title="You're all caught up" text="Nothing needs you right now. New alerts show up here as they happen." />
          ) : (
            SECTIONS.map((sec) => {
              const list = shown.filter((i) => i.urgency === sec.urgency);
              if (list.length === 0) return null;
              const rows = groupByKind(list);
              return (
                <View key={sec.urgency}>
                  <SectionLabel title={sec.title} count={list.length} tone={sec.urgency === 'now' ? 'red' : undefined} />
                  <View style={p.card}>
                    {rows.map((r, i) =>
                      r.type === 'item' ? (
                        <ActionRow key={r.item.key} item={r.item} first={i === 0} now={now} cards={cards} onIntent={onIntent} onOpenTrip={onOpenTrip} onMarkRead={onMarkRead ? (it) => onMarkRead([it]) : undefined} />
                      ) : (
                        <GroupRow key={r.kind} kind={r.kind} items={r.items} first={i === 0} now={now} cards={cards} onPress={() => {
                          tap();
                          // Not recorded has its own screen, already grouped by driver: no sheet in between.
                          if (r.kind === 'not-recorded') onIntent({ type: 'notRecorded' });
                          else setSheet({ kind: r.kind, urgency: sec.urgency });
                        }} />
                      ),
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
      <KindSheet kind={sheet?.kind ?? null} items={sheet ? shown.filter((i) => i.urgency === sheet.urgency) : []} now={now} cards={cards} onClose={() => setSheet(null)} onIntent={onIntent} onOpenTrip={onOpenTrip} onMarkRead={onMarkRead ? (it) => onMarkRead([it]) : undefined} />
    </>
  );
}
