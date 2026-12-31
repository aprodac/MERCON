/** Route: /trip/navigate — where the driver is going, and "I've arrived" (no map). */
import LiveNavigationScreen from '@/screens/LiveNavigationScreen';
import { TripLogRedirect } from '@/components/TripLogRedirect';

export default function NavigateRoute() {
  return <TripLogRedirect><LiveNavigationScreen /></TripLogRedirect>;
}
