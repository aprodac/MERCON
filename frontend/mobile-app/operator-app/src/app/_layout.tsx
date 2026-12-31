import '../global.css';

import { Stack, usePathname, useRouter } from 'expo-router';
export { ErrorBoundary } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';

import { AuthProvider, useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { CompanyGate } from '@mercon/mobile-shared/lib/company-context';
import { queryClient } from '@mercon/mobile-shared/lib/query-client';
import { loadCompanyTimeZone } from '@mercon/mobile-shared/lib/dates';
import { OperatorBottomNav } from '@/navigation/OperatorBottomNav';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LanguageProvider } from '@mercon/mobile-shared/lib/language-context';
import { ThemeProvider } from '@mercon/mobile-shared/lib/theme-context';
import { OPERATOR_APP_ROLES, signInOperator } from '@/lib/auth';
import { registerOperatorPush, unregisterOperatorPush } from '@/lib/push';
import { OperatorPushManager } from '@/components/OperatorPushManager';
import { HelpSheet } from '@/features/help/HelpSheet';
import { Walkthrough } from '@/features/help/Walkthrough';
import { BRAND } from '@mercon/mobile-shared/lib/brand';

SplashScreen.preventAutoHideAsync().catch(() => {});

const TAB_ROUTES = [
  '/', '/trips', '/ledger', '/drivers', '/vehicles', '/finance', '/invoices',
  '/more', '/profile', '/customers',
  '/quotations', '/third-party', '/maintenance',
  '/expenses', '/documents', '/notifications', '/user-management', '/push-log', '/links', '/feedback',
];

function RootNavigator() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const pathname = usePathname();

  // Photo time stamps show in the company's time zone; Riyadh until this answers.
  useEffect(() => {
    void loadCompanyTimeZone();
  }, []);

  // Trips a driver never recorded in the app come first: nothing else opens until they're settled.

  // Keep the native splash visible until the session is restored,
  // so the user never sees a flash of the wrong screen.
  useEffect(() => {
    if (!isLoading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isLoading]);

  // Auth guard: redirect unauthenticated sessions away from protected screens
  useEffect(() => {
    if (!isLoading && !isLoggedIn && pathname !== '/login') {
      router.replace('/login');
    }
  }, [isLoading, isLoggedIn, pathname, router]);

  if (isLoading) {
    return (
      <View style={styles.splashContainer}>
        <Image
          source={BRAND.markWebp}
          style={styles.splashLogo}
          resizeMode="contain"
        />
      </View>
    );
  }

  const showBottomNav = isLoggedIn && TAB_ROUTES.some((r) => pathname === r || pathname.startsWith(r + '/'));

  return (
    <View style={styles.container}>
      <OperatorPushManager />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F3F4F6' } }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="login" />
        <Stack.Screen name="trips" options={{ animation: 'none' }} />
        <Stack.Screen name="drivers" options={{ animation: 'none' }} />
        <Stack.Screen name="vehicles" options={{ animation: 'none' }} />
        <Stack.Screen name="finance" options={{ animation: 'none' }} />
        <Stack.Screen name="invoices" options={{ animation: 'none' }} />
        <Stack.Screen name="more" options={{ animation: 'none' }} />
        <Stack.Screen name="customers" options={{ animation: 'none' }} />
        <Stack.Screen name="trip-details" />
        <Stack.Screen name="create-trip" />
        <Stack.Screen name="quotations" options={{ animation: 'none' }} />
        <Stack.Screen name="third-party" options={{ animation: 'none' }} />
        <Stack.Screen name="maintenance" options={{ animation: 'none' }} />
        <Stack.Screen name="expenses" options={{ animation: 'none' }} />
        <Stack.Screen name="documents" options={{ animation: 'none' }} />
        <Stack.Screen name="notifications" options={{ animation: 'none' }} />
        <Stack.Screen name="fleet-map" />
        <Stack.Screen name="trip-live" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="needs-action" />
        <Stack.Screen name="driver-details" />
        <Stack.Screen name="driver-activity" />
        <Stack.Screen name="driver-edit" />
        <Stack.Screen name="vehicle-details" />
        <Stack.Screen name="vehicle-edit" />
        <Stack.Screen name="customer-details" />
        <Stack.Screen name="customer-edit" />
        <Stack.Screen name="user-management" options={{ animation: 'none' }} />
        <Stack.Screen name="push-log" options={{ animation: 'none' }} />
        <Stack.Screen name="links" options={{ animation: 'none' }} />
        <Stack.Screen name="link-details" />
        <Stack.Screen name="feedback" options={{ animation: 'none' }} />
        <Stack.Screen name="feedback-details" />
        <Stack.Screen name="help" />
        <Stack.Screen name="tracking-eta" />
        <Stack.Screen name="user-edit" />
        <Stack.Screen name="quotation-details" />
        <Stack.Screen name="quotation-edit" />
        <Stack.Screen name="rate-finder" />
        <Stack.Screen name="trip-edit" />
        <Stack.Screen name="third-party-details" />
        <Stack.Screen name="third-party-edit" />
        <Stack.Screen name="profile" options={{ animation: 'none' }} />
        <Stack.Screen name="expense-add" />
        <Stack.Screen name="expense-details" />
        <Stack.Screen name="invoice-create" />
        <Stack.Screen name="invoice-details" />
        <Stack.Screen name="zatca" />
        <Stack.Screen name="invoice-layout" />
      </Stack>

      {showBottomNav && (
        <View style={styles.floatingNavOverlay} pointerEvents="box-none">
          <OperatorBottomNav />
        </View>
      )}
      {isLoggedIn ? <><HelpSheet /><Walkthrough /></> : null}
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <CompanyGate>
        <AuthProvider
          signIn={signInOperator}
          allowedRoles={OPERATOR_APP_ROLES}
          onSessionStart={registerOperatorPush}
          onSignOut={unregisterOperatorPush}
        >
          <LanguageProvider>
            <ThemeProvider>
              <RootNavigator />
            </ThemeProvider>
          </LanguageProvider>
        </AuthProvider>
        </CompanyGate>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  splashContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogo: {
    width: 160,
    height: 160,
  },
  floatingNavOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
    zIndex: 9999,
  },
});
