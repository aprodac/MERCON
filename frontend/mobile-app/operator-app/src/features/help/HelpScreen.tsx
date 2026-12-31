/** Route: /help: every guide and training video, with one search. */
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Search } from 'lucide-react-native';
import { EmptyState } from '@mercon/mobile-shared/ui';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { MODULE_STATE_KEY, allows, fetchModuleState } from '@mercon/mobile-shared/lib/modules';
import { AppTopBar } from '@/components/AppTopBar';
import { ListSearch, listPage } from '@/components/ListSearch';
import { ADMIN_ROUTES, ROUTE_GATES } from '@/navigation/routeGates';
import { C } from '../costs/formUi';
import { FirstSteps } from './FirstSteps';
import { AREAS, PAGE_GUIDES } from './guides';
import { openHelp } from './helpStore';
import { Heading, Tasks, VideoRow, h } from './helpUi';
import { useHelpVideos } from './useHelpVideos';

export default function HelpScreen() {
  const router = useRouter();
  const { role } = useAuth();
  const [query, setQuery] = useState('');
  const { videos, isRefetching, refetch } = useHelpVideos();
  const modules = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 5 * 60_000 });

  const guides = useMemo(() => Object.entries(PAGE_GUIDES)
    .filter(([route]) => (role === 'Admin' || !ADMIN_ROUTES.includes(route)) && allows(modules.data, ROUTE_GATES[route]))
    .map(([route, guide]) => ({ route, guide })), [role, modules.data]);

  const q = query.trim().toLowerCase();
  const has = (...text: (string | undefined)[]) => text.join(' ').toLowerCase().includes(q);
  const shownVideos = videos.filter((v) => !q || has(v.title, v.description, ...v.steps.map((x) => x.title)));
  // One task can stand on several pages (Create a trip): list it once.
  const tasks = q ? [...new Map(guides.flatMap(({ guide }) => (guide.tasks ?? []).filter((t) => has(t.title, guide.title)).map((t) => [t.title, t] as const))).values()] : [];
  const pages = guides.filter(({ guide }) => !guide.detail && (!q || has(guide.title, guide.about, ...(guide.words ?? []).flat())));
  const watched = videos.filter((v) => v.watched).length;

  return (
    <SafeAreaView style={listPage.page} edges={['top']}>
      <AppTopBar title="Help" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} hideBell />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} tintColor={C.brand} />}>
        <ListSearch value={query} onChangeText={setQuery} placeholder="What do you want to do?" />
        {q ? null : <FirstSteps />}
        {tasks.length ? <View><Heading>How to</Heading><Tasks key={q} tasks={tasks} /></View> : null}
        {shownVideos.length ? (
          <View>
            <Heading>{q ? 'Videos' : `Videos · ${watched} of ${videos.length} watched`}</Heading>
            <View style={{ gap: 8 }}>{shownVideos.map((v) => <VideoRow key={v.id} video={v} onPress={() => openHelp(v)} />)}</View>
          </View>
        ) : null}
        {AREAS.map((area) => {
          const rows = pages.filter((p) => p.guide.area === area);
          return rows.length ? (
            <View key={area}>
              <Heading>{area}</Heading>
              <View style={h.card}>
                {rows.map(({ route, guide }, i) => (
                  <TouchableOpacity key={route} style={[s.page, i > 0 && h.line]} accessibilityRole="button" accessibilityLabel={`${guide.title}. Open the page with its help`}
                    onPress={() => { router.push(route as never); setTimeout(() => openHelp(), 600); }}>
                    <View style={{ flex: 1, gap: 2 }}><Text style={h.rowText}>{guide.title}</Text><Text style={s.about}>{guide.about}</Text></View>
                    <ChevronRight size={18} color={C.faint} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null;
        })}
        {q && !tasks.length && !shownVideos.length && !pages.length ? <EmptyState Icon={Search} title="Nothing found" subtitle="Try another word, for example “trip” or “pay”." /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 60, gap: 22 },
  page: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  about: { fontSize: 13.5, lineHeight: 19, color: C.sub },
});
