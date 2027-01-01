import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { companyFilePrefix, companyName, companyShort, driverApp, getCompany, importTemplate, setCompany } from '../company';

const settings = (o: object) => ({ appName: 'Ops', companyLegalName: 'Al Rayyan Logistics Co.', logoUrl: null, primaryColor: '#0F766E', ...o }) as never;
const FILES: [string, string][] = ['Customers', 'Drivers', 'Vehicles', 'Locations', 'SurchargeFees', 'RateCards'].map((n) => [`MERCON_${n}_Import_Template.xlsx`, `${n}_Import_Template.xlsx`]);

describe('whose dashboard this is', () => {
  beforeEach(() => localStorage.clear());

  it('keeps Mercon on Mercon’s server', () => {
    setCompany(settings({ is_mercon: true, companyLegalName: 'MERCON Operations Ltd.' }));
    expect(companyShort()).toBe('MERCON');
    expect(driverApp()).toBe('MERCON Driver app');
    expect(importTemplate(...FILES[0])).toBe('/templates/MERCON_Customers_Import_Template.xlsx');
  });

  it('shows another company’s own name everywhere', () => {
    setCompany(settings({ is_mercon: false }));
    expect(getCompany()).toMatchObject({ mercon: false, color: '#0F766E' });
    expect([companyName(), companyShort(), companyFilePrefix(), driverApp()].join(' ')).not.toMatch(/mercon/i);
    expect(companyShort()).toBe('Al Rayyan Logistics');
  });

  it('has a blank import file for every template', () => {
    setCompany(settings({ is_mercon: false }));
    for (const f of FILES) expect(existsSync(resolve(process.cwd(), 'public' + importTemplate(...f))), f[1]).toBe(true);
  });

  // public/ is downloadable without signing in: these once held real customers' prices and addresses
  it('keeps real customers out of the import files', async () => {
    const XLSX = await import('xlsx');
    const dir = resolve(process.cwd(), 'public/templates');
    for (const f of ['MERCON_RateCards_Import_Template.xlsx', 'MERCON_Canonical_Locations_IMPORT.xlsx', 'standard/RateCards_Import_Template.xlsx', 'standard/Customer_Locations_Import_Template.xlsx']) {
      const wb = XLSX.read(readFileSync(resolve(dir, f)));
      expect(wb.SheetNames.length, f).toBe(1);
      expect(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false }).length, f).toBe(1);
    }
    expect(readdirSync(dir).filter((f) => /quotations/i.test(f))).toEqual([]);
  });
});
