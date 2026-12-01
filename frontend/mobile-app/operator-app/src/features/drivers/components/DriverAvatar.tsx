import React, { useCallback, useMemo, useState } from 'react';
import { Text, View, StyleSheet, type ImageSourcePropType, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { DriverStatusIndicator } from './DriverStatusIndicator';
import type { DriverDisplayStatus } from '../types';

export const DRIVER_AVATAR_SIZES = {
  xl: 46,
  lg: 40,
  md: 34,
  sm: 32,
  xs: 24,
} as const;

export interface DriverAvatarProps {
  initials: string;
  avatarUrl?: string | null;
  imageUri?: ImageSourcePropType;
  status?: DriverDisplayStatus;
  size?: number;
  style?: ViewStyle;
}

/** Helper to resolve avatar source string to ImageSourcePropType */
function resolveAvatarSource(avatarUrl?: string | null, imageUri?: ImageSourcePropType): ImageSourcePropType | null {
  if (imageUri) return imageUri;
  if (!avatarUrl || typeof avatarUrl !== 'string' || !avatarUrl.trim()) return null;

  const uri = resolveMediaUrl(avatarUrl);
  return uri ? { uri } : null;
}

/** Purely circular driver avatar component with image loading skeleton & status dot indicator. */
export function DriverAvatar({ initials, avatarUrl, imageUri, status, size = 40, style }: DriverAvatarProps) {
  const [hasError, setHasError] = useState(false);
  // Kept stable across renders: a new { uri } object makes the image start loading again.
  const resolved = useMemo(() => resolveAvatarSource(avatarUrl, imageUri), [avatarUrl, imageUri]);
  const source = !hasError ? resolved : null;
  // No hiding while it loads: expo-image is see-through until the photo is drawn, so the initials
  // underneath show until then. Hiding on onLoadStart and showing on onLoadEnd left faces stuck on
  // initials after a flash, as expo-image fires no end for a load it cancels and restarts
  // (owner video 1 Dec, Monthly sets: photo appears for a moment, then "MU" / "SU").
  const onFail = useCallback(() => setHasError(true), []);
  const halfSize = Math.round(size / 2);

  return (
    <View style={[styles.container, { width: size, height: size }, style]}>
      <View
        style={[
          styles.avatarFrame,
          {
            width: size,
            height: size,
            borderRadius: halfSize,
            backgroundColor: Colors.primary,
            borderColor: Colors.gray200,
          },
        ]}
      >
        {/* Initials always underneath, the photo on top once it arrives: a slow or failed photo
            (4G, 27 cards of faces) never leaves a blank pink circle (TestFlight 21 Nov). */}
        <Text style={[styles.initialsText, { fontSize: Math.round(size * 0.38) }]}>
          {initials}
        </Text>
        {source ? (
          <Image
            source={source}
            contentFit="cover"
            transition={150}
            onError={onFail}
            style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, borderRadius: halfSize }}
          />
        ) : null}
      </View>
      {status && (
        <View style={styles.statusContainer}>
          <DriverStatusIndicator status={status} size={Math.round(size * 0.28)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFrame: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  skeletonContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
  },
  initialsText: {
    fontWeight: '700',
    color: Colors.white,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  statusContainer: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    zIndex: 20,
  },
});
