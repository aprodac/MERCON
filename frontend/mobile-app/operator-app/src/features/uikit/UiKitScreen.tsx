/**
 * /ui-kit (development builds only): every design-system piece on one page, to review the look
 * and take screenshots (docs/OPERATOR_UI_UX_UPGRADE_PLAN.md, phase 1). Not linked from the app.
 */
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CircleCheckBig, ImageUp, Send, Truck, UserRound } from 'lucide-react-native';
import { AppTopBar } from '@/components/AppTopBar';
import { BottomBar, Button, Card, EmptyState, IconTile, ListRow, SectionLabel, Stat, StatusPill, color, gutter, tone, type, type Tone } from '@/ui';

const TONES = Object.keys(tone) as Tone[];

export default function UiKitScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }} edges={['top']}>
      <AppTopBar title="UI kit" subtitle="Design system · phase 1" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 160, gap: 16 }}>
        <SectionLabel title="Status pills" />
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <StatusPill label="On the road" tone="blue" />
            <StatusPill label="Late 40 min" tone="red" />
            <StatusPill label="Not started" tone="amber" />
            <StatusPill label="Delivered" tone="green" />
            <StatusPill label="Scheduled" tone="gray" />
            <StatusPill label="Round trip" tone="violet" dot={false} />
            <StatusPill label="Delayed" tone="red" solid />
            <StatusPill label="small" tone="sky" size="sm" />
          </View>
        </Card>

        <SectionLabel title="Tones" />
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {TONES.map((t) => (
              <View key={t} style={{ alignItems: 'center', gap: 4 }}>
                <IconTile icon={Truck} tone={t} />
                <Text style={type.caption}>{t}</Text>
              </View>
            ))}
          </View>
        </Card>

        <SectionLabel title="List rows" count={3} action="See all" onAction={() => {}} />
        <Card padded={false}>
          <ListRow first leading={<IconTile icon={UserRound} tone="blue" />} title="Shahbaz Khan" sub="DRA-6487 · JDL Express"
            trailing={<StatusPill label="On trip" tone="blue" size="sm" />} onPress={() => {}} />
          <ListRow leading={<IconTile icon={UserRound} tone="gray" />} title="Naseeb Ullah" sub="KSA-6102 · free since 14:20"
            trailing={<StatusPill label="Available" tone="green" size="sm" />} onPress={() => {}} />
          <ListRow leading={<IconTile icon={ImageUp} tone="amber" />} title="TRP-0126 · JDL" sub="2 screenshots to check · 54m"
            trailing={<StatusPill label="2 left" tone="amber" size="sm" />} onPress={() => {}} />
        </Card>

        <SectionLabel title="Summary" />
        <Card>
          <View style={{ flexDirection: 'row' }}>
            <Stat value={14} label="Drivers" />
            <Stat value={2} label="On trip" tone="blue" />
            <Stat value={1} label="Late" tone="red" />
            <Stat value={11} label="Free" tone="green" />
          </View>
        </Card>

        <SectionLabel title="Buttons" />
        <View style={{ gap: 10 }}>
          <Button label="Times are right · Save" onPress={() => {}} />
          <Button label="Save & send to JDL" kind="wa" icon={Send} onPress={() => {}} />
          <Button label="Create trip" kind="brand" onPress={() => {}} />
          <Button label="List" kind="secondary" onPress={() => {}} />
        </View>

        <SectionLabel title="Empty state" />
        <Card>
          <EmptyState icon={CircleCheckBig} tone="green" title="All checked" text="New screenshots show up here as drivers send them." />
        </Card>
      </ScrollView>
      <BottomBar note="✓ #3 saved · Load 23:08 · Muhayil" noteTone="green">
        <Button label="Check #4 · 1 left" onPress={() => {}} style={{ flex: 1 }} />
      </BottomBar>
    </SafeAreaView>
  );
}
