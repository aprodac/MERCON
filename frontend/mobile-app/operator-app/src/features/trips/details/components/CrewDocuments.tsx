/**
 * Trip details → "Driver & truck documents": the trip's driver's and truck's
 * papers, right on the trip, ready to look at and send.
 *
 * - Driver | Truck switch, each with its state at a glance (all valid,
 *   expiring, missing).
 * - A strip of document cards: photos show the photo itself, PDFs a paper
 *   with a PDF tag; coloured by state, with the date that matters.
 * - Tap a card: the in-app viewer (PDF / photo, swipe to the next document).
 *   A missing one opens that driver's / truck's folder to upload it.
 * - Send: the cards turn into a pick list (all ticked), then the files
 *   themselves go through the share sheet (WhatsApp). "One PDF" builds the
 *   existing document pack (with the trip on its details page).
 *
 * Data: GET /documents/owner-folder (one slot per document type, its current
 * document and every file in it — the web's per-owner folder).
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronRight, FileStack, FileText, Files, FolderOpen, Plus, Truck, X } from 'lucide-react-native';
import { api } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { DriverAvatar } from '../../../drivers/components/DriverAvatar';
import { WhatsAppIcon } from '../../../dashboard/components/VehicleCard';
import { DocumentPackSheet, type PackOwnerKind } from '../../../documents/DocumentPackSheet';
import { DocumentViewer, type ViewerDocument } from '../../../documents/DocumentViewer';
import { docKind } from '../../../documents/documentFiles';
import { shareDocumentFiles } from '../../../documents/shareDocuments';
import { initialsOf } from '../../create/components/ui';
import { Card, INK, MUTED } from './parts';

type Status = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'MISSING';

interface FolderSlot {
  documentType: { id: string; name: string; requirementStatus?: string; requiresExpiryDate?: boolean };
  document: {
    id: string;
    file_url: string | null;
    mime_type?: string | null;
    expiry_date: string | null;
    files?: { id: string; file_url: string; mime_type?: string | null }[];
  } | null;
  status: Status;
}

export interface CrewOwner { kind: PackOwnerKind; id: string; name: string; avatarUrl?: string | null }

interface Props {
  driver: CrewOwner | null;
  truck: CrewOwner | null;
  /** Printed on the "One PDF" details page and in the WhatsApp caption. */
  trip: { ref?: string | null; route?: string | null; date?: string | null };
}

/** One card: a document type and (when filed) its files. */
interface DocCard {
  key: string;
  name: string;
  state: 'valid' | 'expiring' | 'expired' | 'missing' | 'optional';
  when: string;
  files: { id: string; url: string; mime?: string | null }[];
}

const TONES = {
  valid: { fg: '#146C3C', bg: '#ECFDF3', edge: '#ABEFC6', label: 'Valid' },
  expiring: { fg: '#B45309', bg: '#FFF8EB', edge: '#FEDF89', label: 'Expiring' },
  expired: { fg: '#B42318', bg: '#FEF3F2', edge: '#FECDCA', label: 'Expired' },
  missing: { fg: '#B42318', bg: '#FFFFFF', edge: '#FDA29B', label: 'Missing' },
  optional: { fg: '#6B6B76', bg: '#FFFFFF', edge: '#D9D9DE', label: 'Not added' },
} as const;

const DAY = 86_400_000;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const daysTo = (iso: string) => Math.floor((new Date(iso).getTime() - Date.now()) / DAY);

function toCards(slots: FolderSlot[]): DocCard[] {
  const cards = slots.map((sl): DocCard => {
    const d = sl.document;
    const files = d ? (d.files?.length ? d.files.map((f) => ({ id: f.id, url: f.file_url, mime: f.mime_type })) : d.file_url ? [{ id: d.id, url: d.file_url, mime: d.mime_type }] : []) : [];
    // Its file is gone from the server (it would open to an error): not valid, upload it again.
    if (d && sl.status === 'MISSING') return { key: sl.documentType.id, name: sl.documentType.name, state: 'missing', when: 'Upload again', files: [] };
    if (!d) {
      const required = sl.documentType.requirementStatus === 'MANDATORY';
      return { key: sl.documentType.id, name: sl.documentType.name, state: required ? 'missing' : 'optional', when: required ? 'Tap to add' : 'Optional', files };
    }
    const exp = d.expiry_date;
    const days = exp ? daysTo(exp) : null;
    if (sl.status === 'EXPIRED') return { key: sl.documentType.id, name: sl.documentType.name, state: 'expired', when: days != null && days >= -60 ? `${-days} day${days === -1 ? '' : 's'} ago` : exp ? fmtDate(exp) : 'Expired', files };
    if (sl.status === 'EXPIRING_SOON') return { key: sl.documentType.id, name: sl.documentType.name, state: 'expiring', when: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`, files };
    return { key: sl.documentType.id, name: sl.documentType.name, state: 'valid', when: exp ? fmtDate(exp) : 'No expiry', files };
  });
  // What needs attention first, then the rest in Settings order.
  const rank = { expired: 0, missing: 1, expiring: 2, valid: 3, optional: 4 } as const;
  return cards.map((c, i) => ({ c, i })).sort((a, b) => rank[a.c.state] - rank[b.c.state] || a.i - b.i).map((x) => x.c);
}

/** The card's one status line, short enough for a narrow card ("Expired 12d ago", "In 11 days", "Missing"). */
function cardLine(c: DocCard): string {
  if (c.state === 'missing') return 'Missing';
  if (c.state === 'optional') return 'Optional';
  if (c.state === 'expired') return /ago$/.test(c.when) ? `Expired ${c.when.replace(/ days? ago$/, 'd ago')}` : 'Expired';
  return c.when;
}

/** Short enough for a half-width tab: "2 to fix" (the cards and the red line say which). */
function tabSummaryOf(cards: DocCard[]): { text: string; tone: keyof typeof TONES } {
  const bad = cards.filter((c) => c.state === 'expired' || c.state === 'missing').length;
  const soon = cards.filter((c) => c.state === 'expiring').length;
  if (bad) return { text: `${bad + soon} to fix`, tone: 'expired' };
  if (soon) return { text: `${soon} expiring`, tone: 'expiring' };
  return summaryOf(cards);
}

function summaryOf(cards: DocCard[]): { text: string; tone: keyof typeof TONES } {
  const n = (s: DocCard['state']) => cards.filter((c) => c.state === s).length;
  const expired = n('expired');
  const missing = n('missing');
  const expiring = n('expiring');
  const parts = [expired ? `${expired} expired` : null, missing ? `${missing} missing` : null, expiring ? `${expiring} expiring` : null].filter(Boolean);
  if (parts.length) return { text: parts.join(' · '), tone: expired || missing ? 'expired' : 'expiring' };
  const onFile = cards.filter((c) => c.files.length).length;
  return { text: onFile ? 'All in order' : 'No documents yet', tone: onFile ? 'valid' : 'optional' };
}

function useFolder(owner: CrewOwner | null) {
  return useQuery({
    queryKey: ['documents', 'owner-folder', owner?.kind, owner?.id],
    enabled: !!owner,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await api.get('/documents/owner-folder', { params: { ownerType: owner!.kind, ownerId: owner!.id } });
      return toCards((data?.data?.slots ?? []) as FolderSlot[]);
    },
  });
}

export function CrewDocuments({ driver, truck, trip }: Props) {
  const router = useRouter();
  const [which, setWhich] = useState<'driver' | 'truck'>(driver ? 'driver' : 'truck');
  const driverQ = useFolder(driver);
  const truckQ = useFolder(truck);
  const owner = which === 'driver' ? driver : truck;
  const q = which === 'driver' ? driverQ : truckQ;
  const cards = useMemo(() => q.data ?? [], [q.data]);

  /** null = looking; a set = picking which documents to send. */
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [sending, setSending] = useState(false);
  const [pack, setPack] = useState(false);
  const [viewer, setViewer] = useState<{ docs: ViewerDocument[]; index: number } | null>(null);
  const choosing = chosen !== null;
  const sendable = cards.filter((c) => c.files.length);

  if (!driver && !truck) return null;

  const switchTo = (w: 'driver' | 'truck') => { setWhich(w); setChosen(null); };
  const openFolder = () => owner && router.push({ pathname: '/documents', params: { kind: owner.kind, owner: owner.id } });

  const open = (card: DocCard) => {
    if (!owner) return;
    if (!card.files.length) { openFolder(); return; }
    const docs: ViewerDocument[] = [];
    let at = 0;
    for (const c of sendable) {
      if (c.key === card.key) at = docs.length;
      c.files.forEach((f, i) => docs.push({
        id: f.id,
        url: f.url,
        mime: f.mime,
        title: c.files.length > 1 ? `${c.name} · ${i + 1}/${c.files.length}` : c.name,
        subtitle: `${owner.name} · ${TONES[c.state].label}${c.state === 'valid' && c.when !== 'No expiry' ? ` until ${c.when}` : c.state !== 'valid' ? ` · ${c.when}` : ''}`,
      }));
    }
    setViewer({ docs, index: at });
  };

  const toggle = (key: string) => setChosen((prev) => {
    const next = new Set(prev ?? []);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const send = async () => {
    const picks = sendable.filter((c) => chosen?.has(c.key));
    if (!picks.length || sending || !owner) return;
    setSending(true);
    try {
      const caption = `${owner.name}${trip.ref ? ` · ${trip.ref}` : ''} — ${picks.map((c) => c.name).join(', ')}`;
      const res = await shareDocumentFiles(picks.flatMap((c) => c.files.map((f) => ({ id: f.id, url: f.url }))), caption);
      if (res.onlyFirst) Alert.alert('Sent the first document', 'This build can send one file at a time. Use "One PDF" to send them all together.');
      if (!res.dismissed) setChosen(null);
    } catch (e: any) {
      Alert.alert('Couldn’t send the documents', e?.message ?? 'Try again.');
    } finally {
      setSending(false);
    }
  };

  const tab = (w: 'driver' | 'truck', o: CrewOwner | null, data: DocCard[] | undefined, loading: boolean) => {
    const on = which === w;
    const sum = data ? tabSummaryOf(data) : null;
    const full = data ? summaryOf(data).text : '';
    return (
      <TouchableOpacity
        key={w}
        style={[s.tab, on && s.tabOn, !o && { opacity: 0.4 }]}
        disabled={!o}
        activeOpacity={0.8}
        onPress={() => switchTo(w)}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${w === 'driver' ? 'Driver' : 'Truck'} documents${full ? `, ${full}` : ''}`}
      >
        {w === 'driver'
          ? <DriverAvatar initials={initialsOf(o?.name ?? '?')} avatarUrl={o?.avatarUrl} size={30} />
          : <View style={s.truckDot}><Truck size={16} color={INK} strokeWidth={2} /></View>}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.tabName} numberOfLines={1}>{o?.name ?? (w === 'driver' ? 'No driver' : 'No truck')}</Text>
          {loading ? <Text style={s.tabSub}>Loading…</Text> : sum ? (
            <View style={s.tabState}>
              <View style={[s.dot, { backgroundColor: TONES[sum.tone].fg }]} />
              <Text style={[s.tabSub, { color: TONES[sum.tone].fg }]} numberOfLines={1}>{sum.text}</Text>
            </View>
          ) : <Text style={s.tabSub}> </Text>}
        </View>
      </TouchableOpacity>
    );
  };

  // The most urgent problem, said in words above the cards (an expired licence matters before the truck leaves).
  const urgent = cards.find((c) => c.state === 'expired' || c.state === 'missing') ?? cards.find((c) => c.state === 'expiring');

  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <View style={s.tabs}>
        {tab('driver', driver, driverQ.data, driverQ.isLoading)}
        {tab('truck', truck, truckQ.data, truckQ.isLoading)}
      </View>

      {urgent && !choosing ? (
        <TouchableOpacity style={[s.alert, { backgroundColor: TONES[urgent.state].bg }]} activeOpacity={0.8} onPress={() => open(urgent)}>
          <AlertTriangle size={15} color={TONES[urgent.state].fg} strokeWidth={2.4} />
          <Text style={[s.alertText, { color: TONES[urgent.state].fg }]} numberOfLines={1}>
            {urgent.name} {urgent.state === 'missing' ? 'is missing' : urgent.state === 'expired' ? `expired ${urgent.when.toLowerCase()}` : `expires ${urgent.when.toLowerCase()}`}
          </Text>
          <ChevronRight size={15} color={TONES[urgent.state].fg} />
        </TouchableOpacity>
      ) : null}

      {choosing ? <Text style={s.hint}>Pick what to send — {chosen?.size ?? 0} selected</Text> : null}

      {q.isLoading ? (
        <View style={s.loading}><ActivityIndicator color={INK} /></View>
      ) : q.error ? (
        <TouchableOpacity style={s.loading} onPress={() => q.refetch()}><Text style={s.muted}>Couldn’t load the documents. Tap to try again.</Text></TouchableOpacity>
      ) : cards.length === 0 ? (
        <View style={s.loading}><Text style={s.muted}>No document types are set up for {which === 'driver' ? 'drivers' : 'trucks'}.</Text></View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
          {cards.map((c) => {
            const tone = TONES[c.state];
            const canPick = c.files.length > 0;
            const on = !!chosen?.has(c.key);
            const first = c.files[0];
            const isImage = !!first && docKind(first.url, first.mime) === 'image';
            const thumb = isImage ? resolveMediaUrl(first.url) : null;
            return (
              <TouchableOpacity
                key={c.key}
                style={[s.card, { borderColor: choosing && on ? '#25D366' : tone.edge }, !first && s.cardEmpty, choosing && !canPick && { opacity: 0.35 }, choosing && on && s.cardOn]}
                activeOpacity={0.8}
                disabled={choosing && !canPick}
                onPress={() => (choosing ? toggle(c.key) : open(c))}
                accessibilityRole={choosing ? 'checkbox' : 'button'}
                accessibilityState={choosing ? { checked: on } : undefined}
                accessibilityLabel={`${c.name}, ${tone.label}, ${c.when}`}
              >
                {/* The preview: the photo itself, or a paper with a PDF tag */}
                <View style={[s.preview, { backgroundColor: first ? '#F4F4F6' : tone.bg }]}>
                  {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : first ? (
                    <View style={s.paper}>
                      <View style={[s.paperLine, { width: '70%', backgroundColor: '#C9CBD3' }]} />
                      <View style={s.paperLine} />
                      <View style={s.paperLine} />
                      <View style={[s.paperLine, { width: '55%' }]} />
                      <View style={s.pdfTag}><Text style={s.pdfTagText}>PDF</Text></View>
                    </View>
                  ) : (
                    <View style={[s.addCircle, { borderColor: tone.fg }]}><Plus size={18} color={tone.fg} strokeWidth={2.6} /></View>
                  )}
                  {c.files.length > 1 ? <View style={s.pages}><Files size={11} color="#FFFFFF" /><Text style={s.pagesText}>{c.files.length}</Text></View> : null}
                  {choosing && canPick ? (
                    <View style={[s.tick, on && s.tickOn]}>{on ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}</View>
                  ) : null}
                </View>
                <View style={s.cardBody}>
                  <Text style={s.cardName} numberOfLines={2}>{c.name}</Text>
                  <View style={s.cardState}>
                    <View style={[s.dot, { backgroundColor: tone.fg }]} />
                    <Text style={[s.cardWhen, { color: c.state === 'valid' ? MUTED : tone.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{cardLine(c)}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Actions: send the files, one PDF, the whole folder */}
      <View style={s.actions}>
        {choosing ? (
          <>
            <TouchableOpacity style={s.ghost} onPress={() => setChosen(null)} activeOpacity={0.8} accessibilityLabel="Cancel sending">
              <X size={17} color={INK} strokeWidth={2.4} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.send, (!chosen?.size || sending) && { opacity: 0.5 }]} disabled={!chosen?.size || sending} onPress={send} activeOpacity={0.85}>
              {sending ? <ActivityIndicator color="#FFFFFF" /> : <WhatsAppIcon size={18} color="#FFFFFF" />}
              <Text style={s.sendText}>{sending ? 'Getting the files…' : `Send ${chosen?.size ?? 0} on WhatsApp`}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[s.send, !sendable.length && { opacity: 0.45 }]}
              disabled={!sendable.length}
              onPress={() => setChosen(new Set(sendable.map((c) => c.key)))}
              activeOpacity={0.85}
            >
              <WhatsAppIcon size={18} color="#FFFFFF" />
              <Text style={s.sendText}>Send</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.soft, !sendable.length && { opacity: 0.45 }]} disabled={!sendable.length} onPress={() => setPack(true)} activeOpacity={0.8}>
              <FileStack size={16} color={INK} strokeWidth={2.1} />
              <Text style={s.softText}>One PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.soft} onPress={openFolder} activeOpacity={0.8} accessibilityLabel="Open the whole folder">
              <FolderOpen size={16} color={INK} strokeWidth={2.1} />
              <Text style={s.softText}>Folder</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      <DocumentViewer
        docs={viewer?.docs ?? null}
        startIndex={viewer?.index ?? 0}
        onClose={() => setViewer(null)}
        extraAction={{ label: 'Folder', icon: FileText, onPress: () => { setViewer(null); setTimeout(openFolder, 350); } }}
      />
      {pack && owner ? (
        <DocumentPackSheet visible onClose={() => setPack(false)} kind={owner.kind} ownerId={owner.id} ownerName={owner.name} trip={trip} />
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 6, padding: 6, backgroundColor: '#F4F4F6' },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 13 },
  tabOn: { backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  truckDot: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#E9EBF0', alignItems: 'center', justifyContent: 'center' },
  tabName: { fontSize: 14, fontWeight: '700', color: INK },
  tabState: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  tabSub: { fontSize: 12, fontWeight: '600', color: MUTED },
  dot: { width: 7, height: 7, borderRadius: 4 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 7, marginHorizontal: 12, marginTop: 12, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 11 },
  alertText: { flex: 1, fontSize: 13, fontWeight: '700' },
  hint: { fontSize: 13, color: MUTED, marginHorizontal: 14, marginTop: 12 },
  loading: { height: 150, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  muted: { fontSize: 13, color: MUTED, textAlign: 'center' },
  strip: { gap: 10, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 },
  card: { width: 128, borderWidth: 1, borderRadius: 14, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  cardEmpty: { borderStyle: 'dashed' },
  cardOn: { borderWidth: 2 },
  preview: { height: 92, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  paper: { width: 58, height: 74, borderRadius: 4, backgroundColor: '#FFFFFF', padding: 8, gap: 5, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2, transform: [{ rotate: '-3deg' }] },
  paperLine: { height: 4, borderRadius: 2, backgroundColor: '#E4E5EA', width: '100%' },
  pdfTag: { position: 'absolute', bottom: 6, right: -8, backgroundColor: '#D92D20', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1.5 },
  pdfTagText: { fontSize: 9.5, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.4 },
  addCircle: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  pages: { position: 'absolute', top: 6, left: 6, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(17,17,20,0.65)', borderRadius: 8, paddingHorizontal: 5, paddingVertical: 2 },
  pagesText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  tick: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: 'rgba(17,17,20,0.25)', alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: '#25D366', borderColor: '#25D366' },
  cardBody: { padding: 9, gap: 4 },
  cardName: { fontSize: 13, fontWeight: '700', color: INK, lineHeight: 16, minHeight: 32 },
  cardState: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardWhen: { flex: 1, fontSize: 11.5, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8, padding: 12 },
  send: { flex: 1.4, height: 44, borderRadius: 13, backgroundColor: '#1FAF57', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  sendText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  soft: { flex: 1, height: 44, borderRadius: 13, backgroundColor: '#F4F4F5', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  softText: { fontSize: 14, fontWeight: '600', color: INK },
  ghost: { width: 44, height: 44, borderRadius: 13, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' },
});
