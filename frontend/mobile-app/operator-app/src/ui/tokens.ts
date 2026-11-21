/**
 * Operator app design tokens — the one place for colour, tone, radius, spacing and type.
 * Modelled on Trip details, the screen with the best balance (owner, 21 Nov). Before this,
 * 31 files each defined their own INK / MUTED and two status palettes disagreed
 * (docs/OPERATOR_UI_UX_UPGRADE_PLAN.md). New code imports from '@/ui'; old constants are
 * moved over screen by screen.
 */
import { Colors } from '@mercon/mobile-shared/theme/tokens';

export const color = {
  /** Text and the primary (dark) button — brand charcoal. */
  ink: '#3E3C3D',
  /** Secondary text. */
  muted: '#6B6B76',
  /** Hints, placeholders, disabled icons. */
  faint: '#9898A4',
  /** Card borders and dividers. */
  line: '#E9E9EC',
  /** Hairlines inside a card (rows). */
  hair: '#F1F1F3',
  /** Page background. */
  page: '#F6F6F7',
  /** Cards, sheets. */
  surface: '#FFFFFF',
  /** Quiet fill: fact tiles, secondary buttons, skeletons. */
  fill: '#F1F1F3',
  /** Brand orange — the one accent (the + button, live markers, links to act on). */
  brand: Colors.primary,
  /** WhatsApp sends. */
  wa: '#1A9E55',
  waLight: '#E3F7EA',
  waInk: '#0F6B37',
} as const;

/** One tone palette for every pill, chip, dot and tinted icon: bg (soft fill), fg (text), dot (solid). */
export type Tone = 'red' | 'amber' | 'green' | 'blue' | 'gray' | 'violet' | 'sky';
export const tone: Record<Tone, { bg: string; fg: string; dot: string }> = {
  red: { bg: '#FDEDEB', fg: '#912018', dot: '#D92D20' },
  amber: { bg: '#FFF6E5', fg: '#8A5200', dot: '#D98E04' },
  green: { bg: '#E8F5EE', fg: '#146C3C', dot: '#1F9D55' },
  blue: { bg: '#E7EEFC', fg: '#2449A8', dot: '#2F5FD0' },
  gray: { bg: '#F1F1F3', fg: '#52525B', dot: '#9898A4' },
  violet: { bg: '#F0EBFC', fg: '#5B34B0', dot: '#7651D6' },
  sky: { bg: '#E6F4FB', fg: '#0B5F86', dot: '#0E87C0' },
};

export const radius = { card: 16, hero: 22, control: 12, chip: 999, tile: 12 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
/** Page side padding — every screen. */
export const gutter = 16;

export const type = {
  title: { fontSize: 20, fontWeight: '700' as const, color: color.ink, letterSpacing: -0.3 },
  heading: { fontSize: 15.5, fontWeight: '800' as const, color: color.ink },
  body: { fontSize: 14, fontWeight: '500' as const, color: color.ink },
  strong: { fontSize: 14, fontWeight: '700' as const, color: color.ink },
  sub: { fontSize: 13, fontWeight: '500' as const, color: color.muted },
  caption: { fontSize: 12, fontWeight: '600' as const, color: color.muted },
  section: { fontSize: 12, fontWeight: '700' as const, color: color.muted, letterSpacing: 0.6, textTransform: 'uppercase' as const },
  number: { fontVariant: ['tabular-nums' as const] },
};
