/**
 * "Remove stop" on a running trip, reached or not (a stop the driver added twice — TestFlight
 * 22 Dec, TRP-0578). One rule and one question for the Stops tab, Check times and Edit trip.
 */
import { Alert } from 'react-native';
import { canRemoveStop, usesTripLog } from '@mercon/shared-types';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { invalidateOperatorTrips, operatorService, type OperatorTripDetail } from '../../../lib/operator';
import { dutyOf, sortedStops, stopName, type Stop } from './tripDetailsModel';

export const stopRemovable = (trip: OperatorTripDetail, stopId: string): boolean =>
  usesTripLog(trip) && canRemoveStop({ status: trip.status, stops: sortedStops(trip) }, stopId, !!dutyOf(trip));

export const stopHasPhotos = (trip: OperatorTripDetail, stopId: string): boolean =>
  (trip.documents ?? []).some((d) => (d.ai_extracted_json as { stop_id?: string } | null)?.stop_id === stopId);

export function askRemoveStop(trip: OperatorTripDetail, st: Stop, onRemoved: () => void) {
  const name = stopName(st, sortedStops(trip).findIndex((x) => x.id === st.id));
  if (stopHasPhotos(trip, st.id)) {
    Alert.alert('This stop has a photo', `Open the photo at ${name} and move it to the right stop or delete it. Then the stop can be removed.`);
    return;
  }
  const timed = !!(st.actual_arrival || st.actual_departure);
  Alert.alert(`Remove ${name}?`, `The stop${timed ? ' and its times are' : ' is'} taken off this trip, for the customer too. The other stops stay as they are.`, [
    { text: 'Keep', style: 'cancel' },
    {
      text: 'Remove stop', style: 'destructive', onPress: async () => {
        try {
          await operatorService.removeTripStop(trip.id, st.id);
          invalidateOperatorTrips();
          onRemoved();
        } catch (e) {
          Alert.alert('Could not remove the stop', getApiErrorMessage(e));
        }
      },
    },
  ]);
}
