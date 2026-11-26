import React from 'react';
import { MoreHorizontal, Plus, Scale } from 'lucide-react-native';
import { AppTopBar, type TopBarAction } from '@/components/AppTopBar';

/** The page's top bar: the shared AppTopBar with the rate finder, add and ⋯ (More: export, manage) buttons. */
export function QuotationsHeader({ onAddPress, onFinderPress, onMorePress }: { onAddPress?: () => void; onFinderPress?: () => void; onMorePress?: () => void }) {
  const actions: TopBarAction[] = [];
  if (onFinderPress) actions.push({ icon: Scale, label: 'Rate finder', onPress: onFinderPress });
  if (onAddPress) actions.push({ icon: Plus, label: 'New quotation', onPress: onAddPress });
  if (onMorePress) actions.push({ icon: MoreHorizontal, label: 'More', onPress: onMorePress });
  return <AppTopBar title="Quotations" actions={actions} />;
}
