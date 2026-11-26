/**
 * First screen of the shared Linaul apps: "Which company do you work for?"
 * The person types the code their company gave them, sees the company's name and
 * logo to confirm, and continues to sign in. Shown again only after "Change company".
 */
import React, { useState } from 'react';
import {
  Image, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, Building2, Check } from 'lucide-react-native';
import { Colors, Radius, Spacing } from '../theme/tokens';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { BRAND } from '../lib/brand';
import { CompanyLookupError, lookupCompany, type Company } from '../lib/company';

export default function CompanyCodeScreen({ onChosen }: { onChosen: (c: Company) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Company | null>(null);
  const [saving, setSaving] = useState(false);

  const check = async () => {
    setBusy(true); setError(null);
    try { setFound(await lookupCompany(code)); }
    catch (e) { setError(e instanceof CompanyLookupError ? e.message : 'Could not check the code. Try again.'); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!found) return;
    setSaving(true);
    try { await onChosen(found); } finally { setSaving(false); }
  };

  const ready = /^[A-Z0-9]{3,12}$/.test(code);
  const accent = found?.primary_color && /^#[0-9a-fA-F]{6}$/.test(found.primary_color) ? found.primary_color : Colors.primary;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <Image source={BRAND.logo} style={s.logo} resizeMode="contain" />
          {!found ? (
            <View style={s.block}>
              <Text style={s.title}>Your company</Text>
              <Text style={s.sub}>Type the company code your company gave you. You do this once on this phone.</Text>
              <Input
                label="Company code"
                value={code}
                onChangeText={(v) => { setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(null); }}
                placeholder="e.g. MMT"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                state={error ? 'error' : 'default'}
                errorText={error ?? undefined}
                iconLeft={<Building2 size={18} color={Colors.gray500} />}
                inputProps={{ returnKeyType: 'go', onSubmitEditing: () => ready && !busy && check(), testID: 'company-code' }}
              />
              <Button label="Continue" onPress={check} loading={busy} disabled={!ready} fullWidth iconRight={<ArrowRight size={18} color="#FFFFFF" />} />
              <Text style={s.help}>No code? Ask your manager or the office.</Text>
            </View>
          ) : (
            <View style={s.block}>
              <Text style={s.title}>Is this your company?</Text>
              <View style={[s.card, { borderColor: accent }]}>
                {found.logo_url
                  ? <Image source={{ uri: found.logo_url }} style={s.companyLogo} resizeMode="contain" />
                  : <View style={[s.initials, { backgroundColor: accent }]}><Text style={s.initialsText}>{found.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'}</Text></View>}
                <View style={s.flex}>
                  <Text style={s.companyName} numberOfLines={2}>{found.name}</Text>
                  <Text style={s.companyCode}>Code {found.code}</Text>
                </View>
              </View>
              <Button label="Yes, continue" onPress={confirm} loading={saving} fullWidth iconLeft={<Check size={18} color="#FFFFFF" />} />
              <TouchableOpacity onPress={() => { setFound(null); setCode(''); }} accessibilityRole="button" style={s.linkBtn}>
                <Text style={s.link}>No, type another code</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: Spacing.xl, gap: Spacing.xl },
  logo: { width: 160, height: 56, alignSelf: 'center' },
  block: { gap: Spacing.base },
  title: { fontSize: 26, fontWeight: '800', color: Colors.gray900, letterSpacing: -0.3 },
  sub: { fontSize: 15, lineHeight: 21, color: Colors.gray500 },
  help: { fontSize: 13, color: Colors.gray500, textAlign: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 2, borderRadius: Radius.lg, padding: Spacing.base, backgroundColor: Colors.gray50 },
  companyLogo: { width: 56, height: 56, borderRadius: Radius.md, backgroundColor: '#FFFFFF' },
  initials: { width: 56, height: 56, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  initialsText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  companyName: { fontSize: 18, fontWeight: '700', color: Colors.gray900 },
  companyCode: { fontSize: 13, color: Colors.gray500, marginTop: 2 },
  linkBtn: { alignSelf: 'center', padding: Spacing.sm },
  link: { fontSize: 14, fontWeight: '600', color: Colors.primary },
});
