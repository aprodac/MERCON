import type { FeedbackItem } from '@/services/feedbackService';

export const feedbackWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Came from TestFlight, and the tester has no MERCON login to read replies with. */
export const senderCannotReply = (f: Pick<FeedbackItem, 'external_id' | 'created_by_id'>) => !!f.external_id && !f.created_by_id;

/** Marked fixed, and the sender hasn't said yet whether it works. */
export const waitsForSender = (f: Pick<FeedbackItem, 'status' | 'confirmed_at'>) => f.status === 'Fixed' && !f.confirmed_at;
