import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { getSocket } from '@/services/socket';
import { tripService, workflowStateStore, type MobileTrip } from '@mercon/mobile-shared/lib/trips';
import { notificationService, isNotificationsAvailable } from '@/services/notifications';
import { DelayReportModal } from './DelayReportModal';
import { stopTripTrackingFor } from '@/services/tripLocationTask';
import { queryClient } from '@mercon/mobile-shared/lib/query-client';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

let Notifications: typeof import('expo-notifications') | null = null;
try {
  Notifications = require('expo-notifications');
} catch {
  // Gracefully handled if native module is unavailable
}

/**
 * Global driver notification manager:
 * 1. Handles real-time Socket.io foreground prompts when AppState === 'active' for:
 *    - TripAssigned
 *    - TripStartingSoon
 *    - TripDelayPrompt (preserves existing DelayReportModal workflow)
 *    - TripCancelled
 *    - TripReassigned
 * 2. Unbinds notification listener in background/inactive to prevent duplicate alerts.
 *    Does NOT disconnect the shared socket singleton so live tracking is not disrupted.
 * 3. Handles background / cold-start push notification taps via expo-notifications
 *    (including getLastNotificationResponseAsync for cold starts), navigating to the existing
 *    trip details screen (/trip/details?tripId=...) with stale-trip guards.
 * 4. Resolves the active trip and safely triggers the existing DelayReportModal for delay prompts.
 */

// Cache handled notification response identifiers to prevent duplicate executions across remounts/cold starts
const handledResponseIds = new Set<string>();

export function DriverNotificationManager() {
  const router = useRouter();
  const { role, profile, isLoggedIn } = useAuth();
  const [delayModalVisible, setDelayModalVisible] = useState(false);
  const [activeTrip, setActiveTrip] = useState<MobileTrip | null>(null);
  const socketRef = useRef<any>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  /**
   * Safely opens the existing DelayReportModal for the active trip,
   * applying stale push protection (cancellation, reassignment, completion).
   */
  const handleOpenDelayWorkflow = async (expectedTripId?: string) => {
    try {
      const currentTrip = await tripService.getCurrent();

      if (!currentTrip || !currentTrip.id) {
        Alert.alert('Trip Unavailable', 'No active trip was found for your account.');
        return;
      }

      // Stale trip guards
      if (currentTrip.status === 'Cancelled') {
        Alert.alert('Trip Cancelled', 'This trip has been cancelled.');
        return;
      }

      if (currentTrip.status === 'Completed' || currentTrip.status === 'Invoiced') {
        Alert.alert('Trip Completed', 'This trip has already been completed.');
        return;
      }

      if (expectedTripId && currentTrip.id !== expectedTripId) {
        Alert.alert('Trip Reassigned', 'This trip is no longer active or assigned to you.');
        return;
      }

      setActiveTrip(currentTrip);
      setDelayModalVisible(true);
    } catch (err) {
      console.warn('[NotificationManager] Failed to resolve active trip:', err);
      haptics.error(); Alert.alert('Error', 'Could not load the active trip details. Please check your connection.');
    }
  };

  /**
   * Navigate to trip details screen.
   */
  const navigateToTripDetails = (targetTripId: string) => {
    router.push({ pathname: '/trip/details', params: { tripId: targetTripId } } as any);
  };

  /**
   * Present an in-app prompt when a delay notification arrives while the driver is in the app.
   */
  const handleForegroundDelayPrompt = (payload: any) => {
    const tripId = payload?.entity_id || payload?.metadata?.tripId;
    const notificationId = payload?.id;

    Alert.alert(
      'Trip Delay Detected',
      payload?.message || 'Your trip is delayed. Please report the reason for the delay.',
      [
        {
          text: 'Dismiss',
          style: 'cancel',
          onPress: () => {
            if (notificationId) {
              notificationService.markRead(notificationId).catch(() => {});
            }
          },
        },
        {
          text: 'Report Delay',
          onPress: () => {
            if (notificationId) {
              notificationService.markRead(notificationId).catch(() => {});
            }
            handleOpenDelayWorkflow(tripId);
          },
        },
      ]
    );
  };

  // 1. Socket.io Foreground Lifecycle (active only when app is foregrounded)
  useEffect(() => {
    if (!isLoggedIn || role !== 'Driver' || !profile?.id) {
      return;
    }

    const driverId = profile.id;
    let activeSocket: any = null;

    const connectAndListen = async () => {
      try {
        const socket = await getSocket();
        activeSocket = socket;
        socketRef.current = socket;

        const eventName = `driver:notification:${driverId}`;
        socket.off(eventName); // avoid duplicate listeners
        socket.on(eventName, (payload: any) => {
          haptics.notify();
          const notifId = payload?.id;
          const tripId = payload?.entity_id || payload?.metadata?.tripId;
          const eventType = (payload?.type || '').toString();

          if (eventType === 'TripDelayPrompt') {
            handleForegroundDelayPrompt(payload);
          } else if (eventType === 'TripAssigned') {
            // Refetching shows the "Got it" prompt (AcknowledgeTripsPrompt),
            // which replaces the old Dismiss / View Trip alert.
            queryClient.invalidateQueries();
            if (notifId) notificationService.markRead(notifId).catch(() => {});
          } else if (eventType === 'TripStartingSoon') {
            queryClient.invalidateQueries();
            Alert.alert(
              payload?.title || 'Trip Starting Soon',
              payload?.message || 'Your trip is starting soon. Open the app to prepare.',
              [
                {
                  text: 'Dismiss',
                  style: 'cancel',
                  onPress: () => {
                    if (notifId) notificationService.markRead(notifId).catch(() => {});
                  },
                },
                {
                  text: 'View Trip',
                  onPress: () => {
                    if (notifId) notificationService.markRead(notifId).catch(() => {});
                    if (tripId) navigateToTripDetails(tripId);
                  },
                },
              ]
            );
          } else if (eventType === 'TripCancelled') {
            void stopTripTrackingFor(tripId);
            queryClient.invalidateQueries();
            Alert.alert(
              payload?.title || 'Trip Cancelled',
              payload?.message || 'A trip has been cancelled.',
              [
                {
                  text: 'OK',
                  onPress: () => {
                    if (notifId) notificationService.markRead(notifId).catch(() => {});
                  },
                },
              ]
            );
          } else if (eventType === 'TripSteppedBack') {
            // The office took the trip back a step: whatever screen is open is now ahead of the
            // trip. Forget the step this phone saved (or "Not started" would come back as the old
            // step), refetch and go Home — it opens the right step from the trip's state. Quietly:
            // telling the driver it was undone only confuses them (TestFlight 31 Oct 17:25).
            void (async () => {
              if (tripId) await workflowStateStore.clearState(tripId);
              if (notifId) notificationService.markRead(notifId).catch(() => {});
              await queryClient.invalidateQueries();
              router.replace('/' as any);
            })();
          } else if (eventType === 'TripReassigned') {
            void stopTripTrackingFor(tripId);
            queryClient.invalidateQueries();
            Alert.alert(
              payload?.title || 'Trip Reassigned',
              payload?.message || 'A trip is no longer assigned to you.',
              [
                {
                  text: 'OK',
                  onPress: () => {
                    if (notifId) notificationService.markRead(notifId).catch(() => {});
                  },
                },
              ]
            );
          }
        });
      } catch (err) {
        console.warn('[NotificationManager] Socket connection error:', err);
      }
    };

    const cleanupSocket = () => {
      const socket = activeSocket || socketRef.current;
      if (socket) {
        const eventName = `driver:notification:${driverId}`;
        socket.off(eventName);
      }
    };

    if (AppState.currentState === 'active') {
      connectAndListen();
    }

    // iOS resumes as background → inactive → active, so the state just before
    // 'active' is 'inactive' there; remember the trip through background instead.
    let wasBackground = false;
    const appStateSub = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'background') wasBackground = true;
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        connectAndListen();
        // Alerts sent while away (new trip, cancelled, reassigned) only arrive
        // as pushes; refetch so the screen — and the "Got it" prompt — match
        // the office without a manual refresh.
        // Not after 'inactive' alone — system dialogs cause that.
        if (wasBackground) queryClient.invalidateQueries();
        wasBackground = false;
      } else if (nextAppState.match(/inactive|background/)) {
        cleanupSocket();
      }
      appStateRef.current = nextAppState;
    });

    return () => {
      cleanupSocket();
      appStateSub.remove();
    };
  }, [isLoggedIn, role, profile?.id]);

  // 2. Background / Cold-Start Push Notification Tap Handlers
  useEffect(() => {
    if (!isLoggedIn || role !== 'Driver') {
      return;
    }

    let isMounted = true;

    const processNotificationResponse = (response: any) => {
      const identifier = response?.notification?.request?.identifier;
      if (identifier) {
        if (handledResponseIds.has(identifier)) {
          return;
        }
        handledResponseIds.add(identifier);
      }

      const data = response?.notification?.request?.content?.data as any;
      const notifId = data?.notificationId;
      const tripId = data?.tripId || data?.entity_id;
      const eventType = (data?.type || data?.event || '').toString();

      if (notifId) {
        notificationService.markOpened(notifId).catch(() => {});
      }

      if (eventType === 'driver_leave') {
        router.push('/leave' as any);
      } else if (eventType === 'TripDelayPrompt') {
        handleOpenDelayWorkflow(tripId);
      } else if (eventType === 'TripAssigned' || eventType === 'TripStartingSoon') {
        queryClient.invalidateQueries();
        if (tripId) {
          navigateToTripDetails(tripId);
        }
      } else if (eventType === 'TripCancelled') {
        void stopTripTrackingFor(tripId);
        queryClient.invalidateQueries();
        Alert.alert('Trip Cancelled', 'This trip has been cancelled.');
      } else if (eventType === 'TripReassigned') {
        void stopTripTrackingFor(tripId);
        queryClient.invalidateQueries();
        Alert.alert('Trip Reassigned', 'This trip is no longer assigned to you.');
      } else if (eventType === 'TripSteppedBack') {
        void (async () => {
          if (tripId) await workflowStateStore.clearState(tripId);
          await queryClient.invalidateQueries();
          router.replace('/' as any);
        })();
      }
    };

    // A. Cold-start push response recovery:
    let responseSubscription: any = null;
    try {
      if (typeof Notifications?.getLastNotificationResponseAsync === 'function') {
        Notifications.getLastNotificationResponseAsync()
          .then((response) => {
            if (isMounted && response) {
              processNotificationResponse(response);
            }
          })
          .catch((err) => {
            console.warn('[NotificationManager] Error checking cold-start notification:', err);
          });
      }

      // B. Warm / background push notification response listener
      if (typeof Notifications?.addNotificationResponseReceivedListener === 'function') {
        responseSubscription = Notifications.addNotificationResponseReceivedListener(
          processNotificationResponse
        );
      }
    } catch (err) {
      console.warn('[NotificationManager] Notifications listeners unavailable in this environment:', err);
    }

    return () => {
      isMounted = false;
      if (responseSubscription && typeof responseSubscription.remove === 'function') {
        responseSubscription.remove();
      }
    };
  }, [isLoggedIn, role]);

  if (!isLoggedIn || role !== 'Driver') {
    return null;
  }

  return (
    <DelayReportModal
      visible={delayModalVisible}
      tripId={activeTrip?.id ?? null}
      onClose={() => {
        setDelayModalVisible(false);
      }}
      onSuccess={() => {
        setDelayModalVisible(false);
        queryClient.invalidateQueries();
      }}
    />
  );
}
