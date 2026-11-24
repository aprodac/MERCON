/** Route: /invoice-create — new invoice (?customer=…&trips=…), or ?id=… to edit a draft. */
import InvoiceFormScreen from '@/features/invoices/screens/InvoiceFormScreen';

export default function InvoiceCreateRoute() {
  return <InvoiceFormScreen />;
}
