import { FileText } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  invoiceDetailsMissing, type CustomerInvoiceDetails, type CustomerInvoiceErrors,
} from '@/lib/customerInvoiceDetails';

interface Props {
  value: CustomerInvoiceDetails;
  errors: CustomerInvoiceErrors;
  onChange: (next: CustomerInvoiceDetails) => void;
}

const digits = (max: number) => (v: string) => v.replace(/\D/g, '').slice(0, max);

/** What prints on the customer's tax invoice, and the national address ZATCA needs on it. */
export function CustomerInvoiceFields({ value, errors, onChange }: Props) {
  const missing = invoiceDetailsMissing(value);

  const field = (key: keyof CustomerInvoiceDetails, label: string, placeholder: string, clean: (v: string) => string = (v) => v) => (
    <div className="space-y-1">
      <Label htmlFor={`inv-${key}`} className="text-xs font-semibold">{label}</Label>
      <Input
        id={`inv-${key}`}
        value={value[key]}
        placeholder={placeholder}
        aria-invalid={!!errors[key]}
        onChange={(e) => onChange({ ...value, [key]: clean(e.target.value) })}
        className="h-8 text-xs"
      />
      {errors[key] && <p className="text-xs text-destructive">{errors[key]}</p>}
    </div>
  );

  return (
    <section className="space-y-3 border-t border-border pt-3">
      <div>
        <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"><FileText className="size-3.5" /> On the tax invoice</h2>
        <p className="mt-1 text-xs text-muted-foreground">ZATCA needs the VAT number and national address on invoices to companies.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field('vat_number', 'VAT number', '15 digits', (v) => v.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 15))}
        {field('cr_number', 'CR number', '10 digits', digits(10))}
        {field('building_number', 'Building number', '4 digits', digits(4))}
        {field('street_name', 'Street', 'Street name')}
        {field('district', 'District', 'District')}
        {field('city', 'City', 'City')}
        {field('postal_code', 'Postal code', '5 digits', digits(5))}
        {field('attention', 'Attention (ATTN#)', 'Person or department')}
      </div>
      <div className="space-y-1">
        <Label htmlFor="inv-billing_address" className="text-xs font-semibold">Billing address (optional)</Label>
        <Textarea
          id="inv-billing_address"
          rows={2}
          value={value.billing_address}
          placeholder="Printed instead of the national address"
          onChange={(e) => onChange({ ...value, billing_address: e.target.value })}
          className="text-xs"
        />
      </div>
      {missing.length > 0 && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Still needed for ZATCA: {missing.join(', ')}.</p>
      )}
    </section>
  );
}

