/**
 * Lists and reports saved from the web dashboard. The page sends the rows it is showing; they come
 * back as a PDF on the company's letterhead. Nothing is read from the database but the letterhead,
 * and these files are never stamped: the stamp is for documents built from our own records.
 */
import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { loadCompanyLetterhead, pdfHeaders } from '../services/companyLetterhead';
import { localImage } from '../services/letterheadKit';
import { renderTablePdf } from '../services/tablePdf';

const cell = z.union([z.string().max(4000), z.number(), z.null()]);
const tableBody = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().max(600).nullish(),
  filename: z.string().max(200).optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  columns: z.array(z.object({ label: z.string().max(200), kind: z.enum(['text', 'money', 'number', 'date']).optional(), align: z.enum(['left', 'center', 'right']).optional() })).min(1).max(40),
  rows: z.array(z.object({ cells: z.array(cell).max(40), style: z.enum(['section', 'total', 'strong']).optional(), span: z.number().int().min(1).max(40).optional() })).max(10000, 'Too many rows for a PDF. Narrow the dates or use Excel'),
});

/** POST /exports/table-pdf */
export const exportTablePdf = async (req: Request, res: Response) => {
  try {
    const parsed = tableBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const { company, timezone } = await loadCompanyLetterhead();
    const { filename, ...table } = parsed.data;
    pdfHeaders(res, (filename ?? table.title).replace(/\.pdf$/i, ''));
    await renderTablePdf({ ...table, company, timezone }, res);
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to build an export PDF');
    if (!res.headersSent) res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the PDF' } });
    else res.end();
  }
};

/** GET /exports/letterhead — the header artwork and company name for the top of an Excel export. */
export const getExportLetterhead = async (_req: Request, res: Response) => {
  try {
    const { company } = await loadCompanyLetterhead();
    const file = localImage(company.headerUrl);
    const png = file && path.extname(file).toLowerCase() === '.png' ? await fs.promises.readFile(file) : null;
    res.json({
      success: true,
      data: {
        name: company.nameEn,
        vat_number: company.vatNumber,
        cr_number: company.crNumber,
        // Width and height are in the PNG's own header
        header: png ? { base64: png.toString('base64'), width: png.readUInt32BE(16), height: png.readUInt32BE(20) } : null,
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to load the letterhead');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load the letterhead' } });
  }
};
