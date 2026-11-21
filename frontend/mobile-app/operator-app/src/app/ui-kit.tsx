/** Route: /ui-kit — the design system on one page, development builds only. */
import React from 'react';
import { Redirect } from 'expo-router';
import UiKitScreen from '@/features/uikit/UiKitScreen';

export default function UiKitRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <UiKitScreen />;
}
