/** Can the office still correct this trip? Shared by the trip corrections and by the truck of a finished trip. */
import { Prisma } from '@prisma/client';

export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
export const refuse = (status: number, code: string, message: string): never => { throw new Refused(status, code, message); };

/** Refuses a trip whose bill is already made: invoiced, cancelled, or a line on a live invoice. */
export async function checkOpen(tx: Prisma.TransactionClient, trip: { id: string; status: string; invoiceId: string | null }) {
  if (trip.status === 'Invoiced' || trip.status === 'Cancelled') {
    refuse(409, 'TRIP_CLOSED', `This trip is ${trip.status.toLowerCase()}, so it can no longer be changed.`);
  }
  const billed = trip.invoiceId
    || await tx.invoiceLine.findFirst({ where: { tripId: trip.id, invoice: { status: { not: 'Void' } } }, select: { id: true } });
  if (billed) refuse(409, 'TRIP_ON_INVOICE', 'This trip is already on an invoice. Take it off the invoice first.');
}
