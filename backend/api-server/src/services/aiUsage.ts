/**
 * What every Gemini call costs, for Settings → AI usage. One row per call in
 * ai_usage, written after the call answered (a failed call isn't billed).
 *
 * Prices are Google's list prices per 1 million tokens, in USD, for the paid
 * tier. Update PRICES when Google changes them — past rows keep the cost they
 * were saved with. The migration that created ai_usage priced the history the
 * same way (keep the two in step).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';

export type AiFeature = 'screenshot_read' | 'document_ocr' | 'receipt_read';
export type AiSource = 'upload' | 'auto_fill' | 'read_button' | 'document_import' | 'bulk_ocr';

/** Who / what a Gemini call is for — passed by the caller, saved on its usage row. */
export interface AiUsageMeta {
  feature: AiFeature;
  source?: AiSource;
  tripId?: string | null;
  documentId?: string | null;
  userId?: string | null;
}

/** USD per 1M tokens: [input, output]. First match wins (most specific first). */
export const PRICES: { match: RegExp; input: number; output: number }[] = [
  { match: /pro/i, input: 1.25, output: 10 },
  { match: /2\.5-flash-lite/i, input: 0.1, output: 0.4 },
  { match: /2\.0-flash-lite|1\.5-flash/i, input: 0.075, output: 0.3 },
  { match: /2\.0-flash/i, input: 0.1, output: 0.4 },
  // gemini-2.5-flash, gemini-flash-latest and anything unknown: priced as 2.5 Flash.
  { match: /.*/, input: 0.3, output: 2.5 },
];

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICES.find((x) => x.match.test(model)) ?? PRICES[PRICES.length - 1];
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

const isUuid = (s?: string | null) => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** Save one call's usage. Never throws — a failed write must not fail the read. */
export async function recordAiUsage(meta: AiUsageMeta, usage: { model: string; promptTokens: number; outputTokens: number }): Promise<void> {
  try {
    await prisma.aiUsage.create({
      data: {
        feature: meta.feature,
        source: meta.source ?? null,
        model: usage.model,
        input_tokens: usage.promptTokens,
        output_tokens: usage.outputTokens,
        cost_usd: new Prisma.Decimal(costUsd(usage.model, usage.promptTokens, usage.outputTokens).toFixed(6)),
        tripId: isUuid(meta.tripId) ? meta.tripId : null,
        documentId: isUuid(meta.documentId) ? meta.documentId : null,
        userId: isUuid(meta.userId) ? meta.userId : null,
      },
    });
  } catch (err) {
    logger.warn({ err: (err as Error)?.message, feature: meta.feature }, 'ai usage not recorded');
  }
}
