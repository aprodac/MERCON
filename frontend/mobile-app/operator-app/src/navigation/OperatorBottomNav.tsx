/**
 * Operator App Bottom Navigation
 * Dark floating pill, 4 items + centre FAB (white circle, orange plus, orange border)
 * Items: Home | Trips | [FAB] | Drivers | Profile
 * (Drivers is back in place of Ledger since 8 Dec — TestFlight 6 Dec: "remove the ledger option
 * and make it drivers instead", monthly and extra sets replaced the ledger workflow. The ledger
 * page stays reachable from the Trips screen.)
 * The active item is marked by an orange capsule behind its icon.
 */
import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { House, Truck, User, Users, Plus, type LucideIcon } from 'lucide-react-native';
import { TourPart } from '@/features/help/tourParts';
import { Colors, Spacing, Radius, Shadows } from '@mercon/mobile-shared/theme/tokens';

export type OperatorTab = 'Home' | 'Trips' | 'Drivers' | 'Profile';

interface OperatorBottomNavProps {
  activeTab?: OperatorTab | string;
  onTabPress?: (tab: OperatorTab) => void;
  onFabPress?: () => void;
}

const DEFAULT_FAB_ROUTE = '/create-trip';

const LEFT_TABS:  { label: 'Home' | 'Trips'; Icon: LucideIcon }[]   = [{ label: 'Home', Icon: House }, { label: 'Trips', Icon: Truck }];
const RIGHT_TABS: { label: 'Drivers' | 'Profile'; Icon: LucideIcon }[] = [{ label: 'Drivers', Icon: Users }, { label: 'Profile', Icon: User }];

const INACTIVE = 'rgba(238, 241, 246, 0.65)'; // Light Cool Gray (#EEF1F6) matching web dashboard sidebar text

export function OperatorBottomNav({ activeTab: explicitActive, onTabPress, onFabPress }: OperatorBottomNavProps = {}) {
  const router = useRouter();
  const pathname = usePathname();

  // Capsule settles in when the active tab changes. Start fully visible (1) so the
  // first paint doesn't flash or hide the capsule before the entrance animation.
  const anim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    anim.setValue(0.95);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 9, tension: 120 }).start();
  }, [pathname, explicitActive, anim]);

  const capsuleStyle = {
    opacity: anim,
    transform: [{ scale: anim.interpolate({ inputRange: [0.95, 1], outputRange: [0.96, 1] }) }],
  };

  const renderTab = ({ label, Icon }: { label: OperatorTab; Icon: LucideIcon }) => {
    const route = label === 'Home' ? '/' : label === 'Trips' ? '/trips' : label === 'Drivers' ? '/drivers' : '/profile';
    const active = explicitActive
      ? explicitActive === label
      : route === '/' ? pathname === '/' : pathname.startsWith(route);

    const handlePress = () => {
      if (onTabPress) {
        onTabPress(label);
      } else if (!active) {
        router.navigate(route as any);
      }
    };

    return (
      <TouchableOpacity key={label} onPress={handlePress} activeOpacity={0.7} style={styles.tab}
        accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }}>
        {active ? (
          <Animated.View style={[styles.capsule, capsuleStyle]}>
            <Icon size={20} color={Colors.white} strokeWidth={2.4} />
          </Animated.View>
        ) : (
          <View style={styles.iconSlot}><Icon size={22} color={INACTIVE} strokeWidth={2} /></View>
        )}
        {/* Every icon says what it is (UI/UX plan phase 4: "a truck, a book — what are they?"). */}
        <Text style={[styles.label, active && styles.labelOn]} numberOfLines={1}>{label}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <>
      <View style={styles.wrapper}>
        <View style={styles.pill}>
          {LEFT_TABS.map(renderTab)}

          {/* FAB */}
          <TourPart name="new-trip" style={styles.fabSlot}>
            <TouchableOpacity
              onPress={onFabPress ?? (() => router.push(DEFAULT_FAB_ROUTE as any))}
              activeOpacity={0.85}
              style={styles.fab}
              accessibilityRole="button"
              accessibilityLabel="Create a trip"
            >
              <Plus size={26} color={Colors.primary} strokeWidth={2.8} />
            </TouchableOpacity>
          </TourPart>

          {RIGHT_TABS.map(renderTab)}
        </View>
      </View>
    </>
  );
}


const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: Spacing.base,
    paddingTop: Spacing.sm,
    paddingBottom: 0,
    marginBottom: -Spacing.sm, // sit low, close to the screen edge
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.charcoal, // #3E3C3D Dark Charcoal matching web sidebar
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    borderWidth: 1,
    borderColor: 'rgba(238, 241, 246, 0.15)', // border-white/10 equivalent
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 54,
    gap: 3,
  },
  capsule: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary, // #FA634E Coral Red accent (flat, no glow)
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.base,
    height: 30,
  },
  iconSlot: { height: 30, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 10.5, fontWeight: '600', color: INACTIVE, letterSpacing: 0.2 },
  labelOn: { color: Colors.white, fontWeight: '800' },
  fabSlot: { flex: 1, alignItems: 'center' },
  fab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    // White with an orange plus and ring, so it never reads as the active tab's orange capsule.
    backgroundColor: Colors.white,
    borderWidth: 2.5,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
