/**
 * A customer's own Excel formats ("report templates" on the server): upload their sheet, the
 * server reads it and suggests which of our fields fills each of their columns, the operator
 * checks it and saves; later every run fills their file with real data. Same endpoints as the
 * web's Customer → Excel exports (backend reportTemplateController).
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { ReportSource, TemplateLayout } from '@mercon/shared-types';

export interface SheetGrid { rows: string[][]; firstRow: number; headerFill: (string | null)[] }

export interface InspectedColumn { colIndex: number; headerText: string; sampleValue: string; suggestedField: string | null; isFormula?: boolean; sameText?: string }
export interface InspectedSheet {
  sheetName: string; headerRowIdx: number; dataStartRow: number; dataEndRow: number; bandSize: number;
  columns: InspectedColumn[]; grid?: SheetGrid;
}
export interface Inspection { allSheets: string[]; bestSheet: InspectedSheet | null }

export interface SavedFormat {
  id: string;
  name: string;
  source: ReportSource;
  customerId: string | null;
  customer: { name: string } | null;
  /** Line-type filter (legacy column name); null = every line type. */
  rate_category: string | null;
  original_filename: string;
  file_size: number;
  layout: TemplateLayout;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A file picked on the phone (expo-document-picker asset). */
export interface PickedFile { uri: string; name: string; size?: number | null; /** Web build only: the browser's File. */ webFile?: Blob }

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90_000 };
// A phone sends { uri, name, type }; a browser (the web build) needs the File itself.
const filePart = (f: PickedFile) => f.webFile ?? ({ uri: f.uri, name: /\.xls[xm]$/i.test(f.name) ? f.name : `${f.name}.xlsx`, type: XLSX } as any);

/** The server's own words when it has them ("Only .xlsx or .xlsm workbook files are allowed"). */
export function formatError(e: any, fallback: string): string {
  return e?.response?.data?.error?.message || (e?.message?.includes('Network') ? 'No connection — try again' : '') || fallback;
}

export const formatsApi = {
  async list(): Promise<SavedFormat[]> {
    const { data } = await api.get('/report-templates');
    return (data?.data ?? []) as SavedFormat[];
  },
  async get(id: string): Promise<SavedFormat> {
    const { data } = await api.get(`/report-templates/${id}`);
    return data.data as SavedFormat;
  },
  /** The top of a saved format's own file, and each column's sample value. */
  async sample(id: string): Promise<{ grid: SheetGrid | null; samples: Record<string, string>; allSheets: string[] }> {
    const { data } = await api.get(`/report-templates/${id}/sample`, { timeout: 60_000 });
    return data.data;
  },
  async inspect(file: PickedFile, source: ReportSource): Promise<Inspection> {
    const form = new FormData();
    form.append('file', filePart(file));
    const { data } = await api.post('/report-templates/inspect', form, { ...MULTIPART, params: { source } });
    return data.data as Inspection;
  },
  async create(p: { file: PickedFile; name: string; customerId: string; source: ReportSource; lineType: string | null; layout: TemplateLayout }): Promise<SavedFormat> {
    const form = new FormData();
    form.append('file', filePart(p.file));
    form.append('name', p.name);
    form.append('customerId', p.customerId);
    form.append('source', p.source);
    if (p.lineType) form.append('rate_category', p.lineType);
    form.append('layout', JSON.stringify(p.layout));
    const { data } = await api.post('/report-templates', form, MULTIPART);
    return data.data as SavedFormat;
  },
  async update(id: string, p: { file?: PickedFile | null; name?: string; lineType?: string | null; layout?: TemplateLayout }): Promise<SavedFormat> {
    const form = new FormData();
    if (p.file) form.append('file', filePart(p.file));
    if (p.name !== undefined) form.append('name', p.name);
    if (p.lineType !== undefined) form.append('rate_category', p.lineType ?? '');
    if (p.layout !== undefined) form.append('layout', JSON.stringify(p.layout));
    const { data } = await api.patch(`/report-templates/${id}`, form, MULTIPART);
    return data.data as SavedFormat;
  },
  async remove(id: string): Promise<void> {
    await api.delete(`/report-templates/${id}`);
  },
};

/** Opens Files / iCloud / Drive for an .xlsx. null when the operator backs out. */
export async function pickExcel(): Promise<PickedFile | null> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DocumentPicker = require('expo-document-picker');
  const res = await DocumentPicker.getDocumentAsync({
    type: [XLSX, 'application/vnd.ms-excel.sheet.macroEnabled.12', 'application/octet-stream'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name ?? 'sheet.xlsx', size: a.size ?? null, webFile: a.file ?? undefined };
}
