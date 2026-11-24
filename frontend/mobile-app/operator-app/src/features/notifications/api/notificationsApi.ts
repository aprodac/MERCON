/**
 * Notifications API layer — the signed-in operator's in-app notifications,
 * same endpoints the web dashboard uses (Admin/Operator only):
 *   GET   /notifications          → 50 most recent, newest first
 *   PATCH /notifications/:id/read → mark one as read
 * plus the faces and tags each row shows (driver photo, customer logo, trip
 * no., date, route, round trip or one-way):
 *   GET   /operator-inbox/cards?trips=…&drivers=…
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { AppNotification } from '@mercon/mobile-shared/lib/notifications';

/** One trip as the Notifications rows show it (backend services/tripCards.ts). */
export interface TripCard {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: string | null;
  actual_start: string | null;
  actual_end: string | null;
  from: string | null;
  to: string | null;
  back: string | null;
  round: boolean;
  duty_hours: number | null;
  stops: number;
  third_party: boolean;
  carrier_name: string | null;
  plate: string | null;
  /** Billed on the monthly contract, else an extra trip (absent from older servers). */
  monthly?: boolean;
  /** Truck size it was quoted for ("10 TON"). */
  size?: string | null;
  customer: { id: string; name: string; logo_url: string | null } | null;
  driver: { id: string; name: string; avatar_url: string | null; phone: string | null } | null;
}

export interface DriverCard {
  id: string;
  ref_id: string | null;
  name: string;
  avatar_url: string | null;
  phone: string | null;
}

export const notificationsApi = {
  async list(): Promise<AppNotification[]> {
    const { data } = await api.get('/notifications');
    return (data.data ?? []) as AppNotification[];
  },

  async cards(tripIds: string[], driverIds: string[]): Promise<{ trips: TripCard[]; drivers: DriverCard[] }> {
    const { data } = await api.get('/operator-inbox/cards', {
      params: { trips: tripIds.join(','), drivers: driverIds.join(',') },
    });
    return { trips: data.data?.trips ?? [], drivers: data.data?.drivers ?? [] };
  },

  async markRead(id: string): Promise<void> {
    await api.patch(`/notifications/${id}/read`);
  },
};
