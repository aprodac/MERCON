/**
 * 3D emoji for Home's "Needs you" cards (owner, 15 Nov: "3D emoji or assets").
 * Microsoft Fluent Emoji, 3D style, MIT — bundled in assets/emoji3d (see its
 * LICENSE.md), so they show offline and never wait on a download.
 */
import type { ImageSourcePropType } from 'react-native';
import type { ActionKind } from '../actions/actionModel';

export const KIND_EMOJI: Record<ActionKind, ImageSourcePropType> = {
  emergency: require('../../../../assets/emoji3d/emergency.webp'),
  delayed: require('../../../../assets/emoji3d/delayed.webp'),
  'late-start': require('../../../../assets/emoji3d/late-start.webp'),
  unassigned: require('../../../../assets/emoji3d/unassigned.webp'),
  'gps-quiet': require('../../../../assets/emoji3d/gps-quiet.webp'),
  'partner-quiet': require('../../../../assets/emoji3d/partner-quiet.webp'),
  'gps-mismatch': require('../../../../assets/emoji3d/gps-mismatch.webp'),
  photos: require('../../../../assets/emoji3d/photos.webp'),
  'time-check': require('../../../../assets/emoji3d/time-check.webp'),
  expiry: require('../../../../assets/emoji3d/expiry.webp'),
  'overdue-invoice': require('../../../../assets/emoji3d/overdue-invoice.webp'),
};

export const ALL_CLEAR_EMOJI: ImageSourcePropType = require('../../../../assets/emoji3d/all-clear.webp');
