/** Route: /fin-trip-profit — moved into the Profit page (its Trips tab); kept for old links. */
import { Redirect } from 'expo-router';

export default function FinTripProfitRoute() {
  return <Redirect href={{ pathname: '/profit', params: { tab: 'trips' } }} />;
}
