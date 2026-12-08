/**
 * Pick one or more customers to see only their trips (TestFlight 29 Oct: "filter
 * company wise"; 8 Nov: "select 2 companies and see combined trips"). Tap a company
 * to tick it, then Show. The Trips screen shows the choice as its scope chip, the
 * same as when opened from a customer's page.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput, FlatList, ActivityIndicator } from 'react-native';
import { Building2, Check, Search, X } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { useCustomers } from '../../customers/hooks';

type Company = { id: string; name: string };

export function CompanyFilterSheet({ visible, selected = [], onApply, onClose, title = 'Trips of companies' }: {
  visible: boolean;
  /** The sheet's heading (Customer links: "Links of customers"). */
  title?: string;
  /** The companies the list shows now (ticked when the sheet opens). */
  selected?: Company[];
  /** The ticked companies; an empty list means every company. */
  onApply: (customers: Company[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Company[]>(selected);
  useEffect(() => { if (visible) setPicked(selected); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (c: Company) => setPicked((p) => (p.some((x) => x.id === c.id) ? p.filter((x) => x.id !== c.id) : [...p, c]));
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const { customers, loading, fetchNextPage, hasNextPage, isFetchingNextPage } = useCustomers({ search, status: 'active' });

  return (
    <AppModal visible={visible} onClose={onClose} type="bottom-sheet" title={title} maxHeight="85%">
      <View style={s.searchBar}>
        <Search size={16} color={Colors.gray500} />
        <TextInput
          style={s.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search customers"
          placeholderTextColor={Colors.gray400}
          autoCorrect={false}
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
            <X size={16} color={Colors.gray500} />
          </TouchableOpacity>
        ) : null}
      </View>
      <FlatList
        data={customers}
        keyExtractor={(c) => c.id}
        style={{ maxHeight: 460 }}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => { if (hasNextPage && !isFetchingNextPage) fetchNextPage(); }}
        onEndReachedThreshold={0.4}
        renderItem={({ item }) => {
          const on = picked.some((x) => x.id === item.id);
          return (
            <TouchableOpacity style={s.row} onPress={() => toggle({ id: item.id, name: item.name })} activeOpacity={0.7}
              accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <View style={s.icon}>
                <Building2 size={15} color="#0C447C" />
              </View>
              <Text style={s.name} numberOfLines={1}>{item.name}</Text>
              <View style={[s.box, on && s.boxOn]}>{on ? <Check size={14} color={Colors.white} strokeWidth={3} /> : null}</View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          loading ? <ActivityIndicator style={{ paddingVertical: 20 }} color={Colors.gray500} /> : <Text style={s.empty}>No customer matches.</Text>
        }
        ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={{ paddingVertical: 10 }} color={Colors.gray500} /> : null}
      />
      <View style={s.footer}>
        {picked.length ? (
          <TouchableOpacity style={s.clear} onPress={() => setPicked([])} accessibilityRole="button">
            <Text style={s.clearText}>Clear</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={s.apply} onPress={() => onApply(picked)} accessibilityRole="button">
          <Text style={s.applyText} numberOfLines={1}>
            {picked.length === 0 ? 'Show all companies' : picked.length === 1 ? `Show ${picked[0].name}` : `Show ${picked.length} companies together`}
          </Text>
        </TouchableOpacity>
      </View>
    </AppModal>
  );
}

const s = StyleSheet.create({
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingHorizontal: 12, borderRadius: 12, backgroundColor: Colors.gray100, marginBottom: 6 },
  searchInput: { flex: 1, fontSize: 15, color: Colors.gray900 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.gray200 },
  icon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#E6F1FB', alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.gray900 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: Colors.gray300, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: '#0C447C', borderColor: '#0C447C' },
  footer: { flexDirection: 'row', gap: 10, paddingTop: 10, marginBottom: 6 },
  clear: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: Colors.gray300 },
  clearText: { fontSize: 15, fontWeight: '700', color: Colors.gray900 },
  apply: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray900, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12 },
  applyText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  empty: { textAlign: 'center', color: Colors.gray500, paddingVertical: 20 },
});
