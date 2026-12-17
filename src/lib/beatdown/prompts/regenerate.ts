import type { BeatdownDraft } from '@/types/beatdown';
import { buildUserPrompt, type UserPromptArgs } from '@/lib/beatdown/prompts/user';

/**
 * The regenerate prompt in two parts: `base` is the full generate prompt
 * (stable across regenerations of one draft, so it can be cached) and `tail`
 * is the current draft plus the instruction (changes every time). Sent in
 * this order, they read exactly as the single prompt did.
 */
export interface RegeneratePromptParts {
  base: string;
  tail: string;
}

export function buildRegeneratePrompt(
  args: UserPromptArgs,
  current: BeatdownDraft,
  section: 'warmup' | 'thang' | 'cot'
): RegeneratePromptParts {
  const base = buildUserPrompt(args);
  const tail = `

[CURRENT DRAFT — preserve everything except ${section}]
Title: ${current.title}
Header: ${JSON.stringify(current.sections.header)}
Warm-up: ${JSON.stringify(current.sections.warmup)}
The Thang: ${JSON.stringify(current.sections.thang)}
COT: ${JSON.stringify(current.sections.cot)}

Regenerate ONLY the "${section}" section. Output JSON in this exact shape:
${section === 'cot'
      ? `{ "talking_points": ["string"], "notes": "string" }`
      : section === 'thang'
        ? `{ "format_note": "string", "items": [{ "exercise":"string","reps":"string","note":"string","source":"string" }] }`
        : `{ "items": [{ "exercise":"string","reps":"string","note":"string","source":"string" }] }`}

Output JSON only.`;
  return { base, tail };
}
