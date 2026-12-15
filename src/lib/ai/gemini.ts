import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from '@google/genai';

/**
 * Primary + fallback chain for beatdown generation and knowledge analysis.
 * gemini-3.1-pro-preview is the strongest reasoning model available
 * (July 2026); gemini-3.5-flash is the GA flash-tier fallback; 2.5-flash is
 * the battle-tested last resort that ran this feature before the upgrade.
 */
export const GEMINI_MODEL = 'gemini-3.1-pro-preview';
export const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];

export type GeminiReasoning = 'minimal' | 'low' | 'medium' | 'high';

export interface ModelCallOptions {
  systemInstruction: string;
  reasoning: GeminiReasoning;
  maxOutputTokens: number;
  /**
   * Knobs applied ONLY to pre-Gemini-3 fallback models. Gemini 3.x rejects
   * thinkingBudget when thinkingLevel is set (400) and Google recommends
   * leaving temperature at the 1.0 default for 3.x, so these never reach a
   * 3.x request.
   */
  legacy?: { temperature?: number; topP?: number; thinkingBudget?: number };
}

let _gemini: GoogleGenAI | null = null;

export function getGemini(): GoogleGenAI {
  if (!_gemini) {
    const apiKey = process.env.GOOGLE_AI_API_KEY;
    if (!apiKey) throw new Error('GOOGLE_AI_API_KEY is not set');
    _gemini = new GoogleGenAI({ apiKey });
  }
  return _gemini;
}

export function isGemini3(model: string): boolean {
  const m = /^gemini-(\d+(?:\.\d+)?)/.exec(model);
  return m ? parseFloat(m[1]) >= 3 : false;
}

const THINKING_LEVELS: Record<GeminiReasoning, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

const LEGACY_THINKING_BUDGETS: Record<GeminiReasoning, number> = {
  minimal: 0,
  low: 256,
  medium: 512,
  high: 1024,
};

/** Synthesize a generateContent config appropriate for the model family. */
export function buildModelConfig(model: string, opts: ModelCallOptions): GenerateContentConfig {
  const base: GenerateContentConfig = {
    systemInstruction: opts.systemInstruction,
    maxOutputTokens: opts.maxOutputTokens,
    responseMimeType: 'application/json',
  };

  if (isGemini3(model)) {
    return {
      ...base,
      thinkingConfig: { thinkingLevel: THINKING_LEVELS[opts.reasoning] },
    };
  }

  return {
    ...base,
    thinkingConfig: {
      thinkingBudget: opts.legacy?.thinkingBudget ?? LEGACY_THINKING_BUDGETS[opts.reasoning],
    },
    ...(opts.legacy?.temperature !== undefined ? { temperature: opts.legacy.temperature } : {}),
    ...(opts.legacy?.topP !== undefined ? { topP: opts.legacy.topP } : {}),
  };
}

type GenerateContentResponse = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;

export async function generateGeminiContent(
  params: { models?: string[]; contents: string } & ModelCallOptions,
  options: { requestId?: string; logPrefix?: string } = {}
): Promise<{ response: GenerateContentResponse; model: string }> {
  const gemini = getGemini();
  const models = Array.from(new Set(params.models ?? [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS]));
  let lastError: unknown;

  for (const model of models) {
    const maxAttempts = model === models[0] ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await gemini.models.generateContent({
          model,
          contents: params.contents,
          config: buildModelConfig(model, params),
        });
        return { response, model };
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err)) throw err;
        if (options.logPrefix) {
          console.warn(`${options.logPrefix} transient Gemini error model=${model} attempt=${attempt}`, summarizeGeminiError(err));
        }
        if (attempt < maxAttempts) await sleep(500 * attempt);
      }
    }
  }

  throw lastError;
}

function geminiErrorStatus(err: unknown): number {
  return typeof err === 'object' && err !== null && 'status' in err
    ? Number((err as { status?: unknown }).status)
    : NaN;
}

/**
 * Stable, greppable tag for the billing/credits failure. Logged at error
 * level so it is easy to find in Vercel logs: filter on this exact string.
 */
export const GEMINI_BILLING_LOG_TAG = 'GEMINI_BILLING_BLOCKED';

/**
 * The Google AI Studio account has no prepayment credit left. This is a
 * billing problem the owner has to fix, not a rate limit: retrying or walking
 * the model fallback chain cannot help because every model shares the key.
 *
 * Google reports it as code 402 with status RESOURCE_EXHAUSTED, which is the
 * same status string a 429 rate limit carries, so classify on the depleted-
 * credits message and the numeric 402, never on RESOURCE_EXHAUSTED.
 */
export function isBillingGeminiError(err: unknown): boolean {
  // The message is checked first: it is unambiguous, so a 429 that carries it
  // is billing. A 429 without it is a plain rate limit and stays transient.
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/credits are depleted/i.test(message)) return true;
  return geminiErrorStatus(err) === 402;
}

export function isTransientGeminiError(err: unknown): boolean {
  if (isBillingGeminiError(err)) return false;
  const status = geminiErrorStatus(err);
  if ([429, 500, 502, 503, 504].includes(status)) return true;

  const message = err instanceof Error ? err.message : String(err);
  return /UNAVAILABLE|high demand|overloaded|rate limit|temporarily/i.test(message);
}

export function summarizeGeminiError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
