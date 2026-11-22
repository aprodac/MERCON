import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, SafeAreaView, Pressable, I18nManager } from 'react-native';
import { reloadAppAsync } from 'expo';
import { Globe, Check, X } from 'lucide-react-native';
import { safeSecureStore as SecureStore } from './secure-store';
import { TRANSLATIONS, LanguageMode, TranslationItem } from './translations';
import { Colors, Radius, Spacing, Typography, Shadows } from '../theme/tokens';
import { brandText } from './brand';

export type { LanguageMode };

const LANGUAGE_KEY = 'mercon_user_language';
const RTL_RELOAD_KEY = 'mercon_rtl_reload_at';

/**
 * Right-to-left layout for the languages an app asks for (the driver app:
 * Urdu). React Native only changes direction after a restart, so the app
 * reloads itself once when the direction must change — at most once a minute,
 * so a phone that refuses right-to-left can never loop. Apps that pass no
 * list keep whatever direction the phone gives them.
 */
async function applyLayoutDirection(mode: LanguageMode, rtlLanguages?: LanguageMode[]): Promise<void> {
  if (!rtlLanguages) return;
  const wantRTL = rtlLanguages.includes(mode);
  if (I18nManager.isRTL === wantRTL) return;
  I18nManager.allowRTL(wantRTL);
  I18nManager.forceRTL(wantRTL);
  try {
    const last = Number(await SecureStore.getItemAsync(RTL_RELOAD_KEY)) || 0;
    if (Date.now() - last < 60_000) return;
    await SecureStore.setItemAsync(RTL_RELOAD_KEY, String(Date.now()));
    await reloadAppAsync(wantRTL ? 'Switching to right-to-left for Urdu' : 'Switching to left-to-right');
  } catch (err) {
    console.warn('Could not reload to change layout direction:', err);
  }
}

/** True when the current layout is right-to-left (the driver app in Urdu). */
export function isRTLLayout(): boolean {
  return I18nManager.isRTL;
}

interface LanguageContextType {
  language: LanguageMode;
  setLanguage: (mode: LanguageMode) => Promise<void>;
  t: (key: string, fallback?: string) => string;
  /** Inline text that isn't in the translation table: English and Urdu given at the call site. */
  tr: (en: string, ur: string) => string;
  /** For input placeholders: one line, so bilingual mode shows the Urdu only. */
  tp: (key: string, fallback?: string) => string;
  formatCurrency: (amount: number | string | null | undefined) => string;
  isLanguageModalOpen: boolean;
  openLanguageModal: () => void;
  closeLanguageModal: () => void;
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'en',
  setLanguage: async () => {},
  t: (key: string, fallback?: string) => fallback || key,
  tp: (key: string, fallback?: string) => fallback || key,
  tr: (en: string) => en,
  formatCurrency: (amount: number | string | null | undefined) => formatCurrency(amount, 'en'),
  isLanguageModalOpen: false,
  openLanguageModal: () => {},
  closeLanguageModal: () => {},
});

let currentAppLanguage: LanguageMode = 'en';

export function getCurrentLanguage(): LanguageMode {
  return currentAppLanguage;
}

const STATUS_BADGE_MAP: Record<string, { en: string; ur: string }> = {
  ASSIGNED: { en: 'Assigned', ur: 'تفویض کردہ' },
  GOING_TO_PICKUP: { en: 'Going to Pickup', ur: 'پک اپ کے راستے میں' },
  ARRIVED_AT_PICKUP: { en: 'At Pickup', ur: 'پک اپ پر' },
  LOADING: { en: 'Loading', ur: 'لوڈنگ' },
  IN_TRANSIT: { en: 'In Transit', ur: 'راستے میں' },
  ARRIVED_AT_DELIVERY: { en: 'At Delivery', ur: 'ڈلیوری پر' },
  DELIVERY_VERIFICATION: { en: 'Delivery Verification', ur: 'ڈلیوری تصدیق' },
  FIRST_DELIVERY_COMPLETED: { en: 'At Return Loading', ur: 'واپسی لوڈنگ پر' },
  RETURN_LOADING: { en: 'Return Loading', ur: 'واپسی لوڈنگ' },
  IN_TRANSIT_RETURN: { en: 'Return Transit', ur: 'واپسی راستے میں' },
  ARRIVED_AT_FINAL_DELIVERY: { en: 'At Return Delivery', ur: 'واپسی ڈلیوری پر' },
  FINAL_DELIVERY_VERIFICATION: { en: 'Final Delivery Verification', ur: 'حتمی ڈلیوری تصدیق' },
  REVIEW_COMPLETE: { en: 'Completed', ur: 'مکمل' },
  DRIVER_REPORTED_DELAY: { en: 'Delayed', ur: 'تاخیر' },
  Draft: { en: 'Scheduled', ur: 'شیڈول شدہ' },
  Dispatched: { en: 'Scheduled', ur: 'شیڈول شدہ' },
  Scheduled: { en: 'Scheduled', ur: 'شیڈول شدہ' },
  AtPickup: { en: 'At Pickup', ur: 'پک اپ پر' },
  Loading: { en: 'Loading', ur: 'لوڈنگ' },
  InTransit: { en: 'In Transit', ur: 'راستے میں' },
  Delayed: { en: 'Delayed', ur: 'تاخیر' },
  Emergency: { en: 'Emergency', ur: 'ہنگامی صورتحال' },
  AtDelivery: { en: 'At Delivery', ur: 'ڈلیوری پر' },
  Completed: { en: 'Completed', ur: 'مکمل' },
  Cancelled: { en: 'Cancelled', ur: 'منسوخ' },
  // Driver and truck statuses (Personal Information, Vehicle page)
  Available: { en: 'Available', ur: 'دستیاب' },
  OnTrip: { en: 'On Trip', ur: 'ٹرپ پر' },
  ON_TRIP: { en: 'On Trip', ur: 'ٹرپ پر' },
  OffDuty: { en: 'Off Duty', ur: 'ڈیوٹی ختم' },
  OFF_DUTY: { en: 'Off Duty', ur: 'ڈیوٹی ختم' },
  Inactive: { en: 'Inactive', ur: 'غیر فعال' },
  Maintenance: { en: 'Maintenance', ur: 'مرمت میں' },
};

/** Short labels ("ٹرپس / Trips") stay on one line; longer text stacks. */
const BILINGUAL_INLINE_MAX = 30;

/**
 * "اردو / English" on one line, always in that order. A line that starts with
 * Urdu is laid out right-to-left as a whole, which flips the English half to the
 * front and scatters the slash ("/ Homeہوم"). The leading left-to-right mark pins
 * the line to left-to-right; the Urdu inside it still reads right-to-left, and
 * the right-to-left mark after it keeps its trailing punctuation (،) with it.
 * Longer text goes on two lines instead (Urdu, then English).
 */
export function bilingual(ur: string, en: string): string {
  // Sentences don't fit side by side on a phone — stack them, Urdu first.
  if (ur.length + en.length > BILINGUAL_INLINE_MAX) return `${ur}\n${en}`;
  return `\u200E${ur}\u200F / ${en}`;
}


export function getLocalizedStatus(rawStatus?: string | null, mode?: LanguageMode): string {
  if (!rawStatus) return '';
  const item = STATUS_BADGE_MAP[rawStatus] || STATUS_BADGE_MAP[rawStatus.toUpperCase()] || STATUS_BADGE_MAP[rawStatus.replace(/\s+/g, '_').toUpperCase()];
  if (!item) {
    return rawStatus.replace(/_/g, ' ');
  }
  const targetMode = mode || currentAppLanguage;
  if (targetMode === 'ur') return item.ur;
  if (targetMode === 'ur-en') return bilingual(item.ur, item.en);
  return item.en;
}

export function formatCurrency(amount: number | string | null | undefined, mode?: LanguageMode): string {
  if (amount == null || amount === '') return '—';
  const num = typeof amount === 'number' ? amount : parseFloat(String(amount));
  if (Number.isNaN(num)) return '—';
  const numStr = num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const targetMode = mode || currentAppLanguage;
  // Urdu spelling of riyal (ی), not the Arabic ريال.
  if (targetMode === 'ur') {
    return `${numStr} ریال`;
  }
  return `SAR ${numStr}`;
}

export function translate(key: string, fallback?: string, mode?: LanguageMode): string {
  const item: TranslationItem | undefined = TRANSLATIONS[key];
  if (!item) return brandText(fallback || key);
  const targetMode = mode || currentAppLanguage;
  if (targetMode === 'ur') return brandText(item.ur);
  if (targetMode === 'ur-en') return brandText(bilingual(item.ur, item.en));
  return brandText(item.en);
}

export const LanguageProvider = ({ children, rtlLanguages }: { children: ReactNode; rtlLanguages?: LanguageMode[] }) => {
  const [language, setLanguageState] = useState<LanguageMode>('en');
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    // Load stored language preference
    (async () => {
      try {
        const stored = await SecureStore.getItemAsync(LANGUAGE_KEY);
        let mode: LanguageMode = 'en';
        if (stored && (stored === 'en' || stored === 'ur' || stored === 'ur-en')) {
          mode = stored as LanguageMode;
          currentAppLanguage = mode;
          setLanguageState(mode);
        }
        await applyLayoutDirection(mode, rtlLanguages);
      } catch (err) {
        console.warn('Failed to load language setting:', err);
      }
    })();
  }, [rtlLanguages]);

  const setLanguage = async (mode: LanguageMode) => {
    currentAppLanguage = mode;
    setLanguageState(mode);
    try {
      await SecureStore.setItemAsync(LANGUAGE_KEY, mode);
    } catch (err) {
      console.warn('Failed to save language setting:', err);
    }
    await applyLayoutDirection(mode, rtlLanguages);
  };

  /**
   * Translates a given key based on current language mode.
   * Dynamic user data (names, IDs, plate numbers, dates) should NOT use t() or should be passed directly.
   */
  const t = (key: string, fallback?: string): string => {
    const item: TranslationItem | undefined = TRANSLATIONS[key];

    if (!item) {
      // If key is not found, fallback to provided fallback text or key
      return brandText(fallback || key);
    }

    if (language === 'en') {
      return brandText(item.en);
    } else if (language === 'ur') {
      return brandText(item.ur);
    } else if (language === 'ur-en') {
      // Format requested: "urdu and english both should come with urdu written/ english written"
      return brandText(bilingual(item.ur, item.en));
    }

    return brandText(item.en);
  };

  const tp = (key: string, fallback?: string): string => {
    const item: TranslationItem | undefined = TRANSLATIONS[key];
    if (!item) return brandText(fallback || key);
    return brandText(language === 'en' ? item.en : item.ur);
  };

  const tr = (en: string, ur: string): string => brandText(language === 'en' ? en : language === 'ur' ? ur : bilingual(ur, en));

  const openLanguageModal = () => setIsModalOpen(true);
  const closeLanguageModal = () => setIsModalOpen(false);

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        t,
        tp,
        tr,
        formatCurrency: (amount) => formatCurrency(amount, language),
        isLanguageModalOpen: isModalOpen,
        openLanguageModal,
        closeLanguageModal,
      }}
    >
      {children}

      {/* Global Language Selector Bottom Sheet */}
      <Modal
        visible={isModalOpen}
        transparent
        animationType="slide"
        onRequestClose={closeLanguageModal}
      >
        <Pressable style={styles.backdrop} onPress={closeLanguageModal}>
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            {/* Top Drag Handle */}
            <View style={styles.handleContainer}>
              <View style={styles.dragHandle} />
            </View>

            <View style={styles.header}>
              <View style={styles.headerTitleRow}>
                <Globe size={22} color="#FA634E" strokeWidth={2.2} />
                <Text style={styles.sheetTitle}>
                  {language === 'ur' ? 'زبان منتخب کریں' : language === 'ur-en' ? 'زبان منتخب کریں / Select Language' : 'Select Language'}
                </Text>
              </View>
              <TouchableOpacity onPress={closeLanguageModal} style={styles.closeBtn}>
                <X size={20} color="#6E6E80" strokeWidth={2} />
              </TouchableOpacity>
            </View>

            <Text style={styles.sheetDesc}>
              {language === 'ur'
                ? 'درخواست کے لیے اپنی پسندیدہ زبان منتخب کریں۔'
                : language === 'ur-en'
                ? 'درخواست کے لیے اپنی پسندیدہ زبان منتخب کریں۔ / Choose your preferred app language.'
                : 'Choose your preferred app language.'}
            </Text>

            <View style={styles.optionsList}>
              {/* Option 1: English */}
              <TouchableOpacity
                style={[styles.optionCard, language === 'en' && styles.optionCardActive]}
                activeOpacity={0.8}
                onPress={async () => {
                  await setLanguage('en');
                  closeLanguageModal();
                }}
              >
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionLabel, language === 'en' && styles.optionLabelActive]}>
                    English
                  </Text>
                  <Text style={styles.optionSub}>Standard English interface</Text>
                </View>
                {language === 'en' && <Check size={20} color="#FA634E" strokeWidth={2.5} />}
              </TouchableOpacity>

              {/* Option 2: Urdu */}
              <TouchableOpacity
                style={[styles.optionCard, language === 'ur' && styles.optionCardActive]}
                activeOpacity={0.8}
                onPress={async () => {
                  await setLanguage('ur');
                  closeLanguageModal();
                }}
              >
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionLabel, language === 'ur' && styles.optionLabelActive]}>
                    اردو (Urdu)
                  </Text>
                  <Text style={styles.optionSub}>مکمل اردو انٹرفیس</Text>
                </View>
                {language === 'ur' && <Check size={20} color="#FA634E" strokeWidth={2.5} />}
              </TouchableOpacity>

              {/* Option 3: Urdu / English (Bilingual) */}
              <TouchableOpacity
                style={[styles.optionCard, language === 'ur-en' && styles.optionCardActive]}
                activeOpacity={0.8}
                onPress={async () => {
                  await setLanguage('ur-en');
                  closeLanguageModal();
                }}
              >
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionLabel, language === 'ur-en' && styles.optionLabelActive]}>
                    اردو / English
                  </Text>
                  <Text style={styles.optionSub}>اردو اور انگریزی دو لسانی (Bilingual)</Text>
                </View>
                {language === 'ur-en' && <Check size={20} color="#FA634E" strokeWidth={2.5} />}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 36,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 10,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  dragHandle: {
    width: 38,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: '#D1D5DB',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#3E3C3D',
  },
  closeBtn: {
    padding: 6,
  },
  sheetDesc: {
    fontSize: 12.5,
    color: '#6E6E80',
    marginBottom: 16,
  },
  optionsList: {
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#EEF1F6',
  },
  optionCardActive: {
    backgroundColor: '#FFF0ED',
    borderColor: '#FA634E',
  },
  optionTextContainer: {
    flex: 1,
  },
  optionLabel: {
    fontSize: 15.5,
    fontWeight: '600',
    color: '#3E3C3D',
  },
  optionLabelActive: {
    color: '#FA634E',
    fontWeight: '800',
  },
  optionSub: {
    fontSize: 12,
    color: '#6E6E80',
    marginTop: 2,
  },
});
