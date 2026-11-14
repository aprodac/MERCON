/**
 * The customer's logo (the one set on the customer in the office), so the driver
 * sees whose load it is at a glance (Lazin, 14 Nov #9571). Falls back to the
 * first letter of the name when there is no logo or it fails to load.
 */
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';

export function CustomerLogo({ name, logoUrl, size = 36 }: { name?: string | null; logoUrl?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const uri = resolveMediaUrl(logoUrl);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return (
      <View style={[styles.logoBox, box]}>
        <Image source={{ uri }} style={styles.logoImg} resizeMode="contain" onError={() => setFailed(true)} accessibilityLabel={name ? `${name} logo` : 'Customer logo'} />
      </View>
    );
  }
  return (
    <View style={[styles.letterBox, box]}>
      <Text style={[styles.letter, { fontSize: Math.round(size * 0.44) }]}>{(name || 'M').trim()[0]?.toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logoBox: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  logoImg: { width: '82%', height: '82%' },
  letterBox: { backgroundColor: '#1D4ED8', alignItems: 'center', justifyContent: 'center' },
  letter: { color: '#FFFFFF', fontWeight: '800' },
});
