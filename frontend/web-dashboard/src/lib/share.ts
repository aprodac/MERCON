/** Outbound share links (WhatsApp, email) — built in one place so every screen encodes them the same way. */

export function whatsAppLink(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? '').replace(/[^0-9]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function mailtoLink(subject: string, body: string, to = ''): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
