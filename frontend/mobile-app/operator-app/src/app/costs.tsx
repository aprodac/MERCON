/** Route: /costs — merged into Expenses (owner, 25 Nov: one spending page). Old links land there. */
import { Redirect } from 'expo-router';

export default function CostsRoute() {
  return <Redirect href="/expenses" />;
}
