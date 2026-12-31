/** The things on screen a walkthrough can point at. A screen names them; the walkthrough measures them. */
import React, { useContext, useEffect, useRef } from 'react';
import { View, type ViewProps } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';

export interface Rect { x: number; y: number; width: number; height: number }
interface Entry { name: string; ref: React.RefObject<View | null>; focused: () => boolean }
const entries = new Set<Entry>();

/** Put the ref on a View. A page under the one on screen has the same names, so only the focused one counts. */
export function useTourPart(name: string) {
  const ref = useRef<View>(null);
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    const entry: Entry = { name, ref, focused: () => navigation?.isFocused() ?? true };
    entries.add(entry);
    return () => { entries.delete(entry); };
  }, [name, navigation]);
  return ref;
}

export function TourPart({ name, ...props }: ViewProps & { name: string }) {
  return <View ref={useTourPart(name)} collapsable={false} {...props} />;
}

const measure = (view: View | null) => new Promise<Rect | null>((done) => {
  if (!view) return done(null);
  // A view that has gone never answers.
  const timer = setTimeout(() => done(null), 300);
  view.measureInWindow((x, y, width, height) => { clearTimeout(timer); done(width > 0 && height > 0 ? { x, y, width, height } : null); });
});

/** Where a part is inside `root` (a full-screen view), or null when it isn't there or is scrolled away. */
export async function findPart(name: string, root: View | null): Promise<Rect | null> {
  const screen = await measure(root);
  if (!screen) return null;
  for (const entry of [...entries]) {
    if (entry.name !== name || !entry.focused()) continue;
    const r = await measure(entry.ref.current);
    if (!r) continue;
    const y = r.y - screen.y;
    if (y < 0 || y > screen.height - 60) continue;
    return { x: r.x - screen.x, y, width: r.width, height: Math.min(r.height, screen.height - y) };
  }
  return null;
}
