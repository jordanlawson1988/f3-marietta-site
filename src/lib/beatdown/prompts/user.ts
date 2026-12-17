import type { GlossaryEntry } from '@/../data/f3Glossary';
import { USAGE_WINDOW_LABEL, type AoIntel, type BeatdownInputs, type UsageSummary } from '@/types/beatdown';
import type { AoBeatdownContext } from '@/lib/beatdown/aoContext';
import type { FamousBeatdown } from '@/lib/beatdown/loadFamousBeatdowns';

export interface UserPromptArgs {
  inputs: BeatdownInputs;
  aoContext: AoBeatdownContext | null;
  knowledgeContent: string | null;
  recentAtAo: { event_date: string | null; q_name: string | null; content_text: string | null }[];
  exiconSubset: GlossaryEntry[];
  famousBdLibrary: FamousBeatdown[];
  selectedFamousBd: FamousBeatdown | null;
  /** Per-AO analysis from the knowledge pipeline (marietta_bd_knowledge.per_ao_summary). */
  aoIntel: AoIntel | null;
  /** Exercise usage over the last six weeks plus the worth-a-try list. */
  usage: UsageSummary;
}

/** How many of the most-used exercises the prompt lists. The full list is in the UI. */
export const PROMPT_USAGE_TOP = 20;

export function buildUserPrompt(args: UserPromptArgs): string {
  const lines: string[] = [];

  if (args.knowledgeContent) {
    lines.push('[PINNED — F3 Marietta Knowledge]');
    lines.push(args.knowledgeContent);
    lines.push('');
  }

  if (args.aoIntel && args.inputs.ao_display_name) {
    lines.push(`[PINNED — AO Intel: ${args.inputs.ao_display_name} (AI analysis of the backblast archive)]`);
    pushList(lines, 'Top exercises historically', args.aoIntel.top_exercises);
    pushList(lines, 'Common formats', args.aoIntel.common_formats);
    pushList(lines, 'Crowd pleasers', args.aoIntel.crowd_pleasers ?? []);
    pushList(lines, 'Recent trends', args.aoIntel.recent_trends ?? []);
    if (args.aoIntel.voice_samples.length > 0) {
      lines.push('Voice samples (match this tone):');
      for (const v of args.aoIntel.voice_samples) lines.push(`- "${v}"`);
    }
    lines.push('');
  }

  if (args.aoContext && args.inputs.ao_display_name) {
    lines.push(`[PINNED — AO Context: ${args.inputs.ao_display_name}]`);
    pushList(lines, 'Terrain', args.aoContext.terrain);
    pushList(lines, 'Landmarks', args.aoContext.landmarks);
    pushList(lines, 'Typical stations', args.aoContext.typical_stations);
    pushList(lines, 'Available equipment', args.aoContext.available_equipment);
    pushList(lines, 'Unavailable equipment', args.aoContext.unavailable_equipment);
    pushList(lines, 'Typical formats', args.aoContext.typical_formats);
    pushList(lines, 'Constraints', args.aoContext.constraints);
    pushList(lines, 'Notes', args.aoContext.notes);
    lines.push('');
  }

  lines.push('[PINNED — Famous F3 Beatdowns Library]');
  for (const bd of args.famousBdLibrary) {
    lines.push(`- ${bd.title} (${bd.category}, ${bd.length_min}m, ${bd.focus}): ${bd.description}`);
  }
  lines.push('');

  lines.push('[PINNED — Local Exicon entries]');
  for (const e of args.exiconSubset) {
    lines.push(`- ${e.term}: ${(e.shortDescription || '').slice(0, 120)}`);
  }
  lines.push('');

  if (args.recentAtAo.length > 0 && args.inputs.ao_display_name) {
    lines.push(`[DYNAMIC — Last ${args.recentAtAo.length} backblasts at ${args.inputs.ao_display_name}]`);
    for (const r of args.recentAtAo) {
      const date = r.event_date || 'unknown date';
      const q = r.q_name || 'unknown Q';
      const excerpt = (r.content_text || '').slice(0, 400);
      lines.push(`(${date}, Q: ${q}) ${excerpt}`);
    }
    lines.push('');
  }

  pushUsageBlocks(lines, args.usage);

  if (args.selectedFamousBd) {
    lines.push(`[SELECTED FAMOUS BD — ${args.selectedFamousBd.title}]`);
    lines.push(args.selectedFamousBd.body);
    lines.push('');
  }

  lines.push('[Q INPUTS]');
  lines.push(`AO: ${args.inputs.ao_display_name || '— (no specific AO; build a generic / portable beatdown)'}`);
  lines.push(`Length: ${args.inputs.length_min} minutes (set sections.header.length_min to ${args.inputs.length_min}; pace exercise volume to fit this duration)`);
  lines.push(`Focus: ${args.inputs.focus}`);
  lines.push(`Theme: ${args.inputs.theme || '—'}`);
  lines.push(`Equipment: ${args.inputs.equipment.join(', ')}`);
  lines.push(`Inspired by: ${args.selectedFamousBd?.title || '—'}`);
  lines.push(`Q's notes: ${args.inputs.q_notes || '—'}`);
  lines.push('');
  lines.push('Generate a beatdown that fits these inputs. Output JSON only.');

  return lines.join('\n');
}

function pushList(lines: string[], label: string, values: string[]) {
  if (values.length === 0) return;
  lines.push(`${label}: ${values.join('; ')}`);
}

/**
 * Informational only. The usage list shows what the region has been doing and
 * the worth-a-try list names movements it has not; neither withholds anything.
 */
function pushUsageBlocks(lines: string[], usage: UsageSummary) {
  const top = usage.entries.slice(0, PROMPT_USAGE_TOP);
  const hasUsage = top.length > 0;
  const hasWorth = usage.worth_a_try.length > 0;
  if (!hasUsage && !hasWorth) return;

  const scopeText =
    usage.scope === 'ao' ? `at ${usage.scope_label}` : 'across F3 Marietta';
  const fallbackNote =
    usage.fell_back_to_region && usage.requested_ao
      ? ` (no backblasts at ${usage.requested_ao} in the ${USAGE_WINDOW_LABEL}, so this is region-wide)`
      : '';

  if (hasUsage) {
    lines.push(
      `[DYNAMIC — Exercise usage ${scopeText}, ${USAGE_WINDOW_LABEL} (${usage.backblasts} backblasts)${fallbackNote}]`,
    );
    for (const s of top) {
      lines.push(`- ${s.term} (${s.used} of ${usage.backblasts}${s.last_used ? `, last on ${s.last_used}` : ''})`);
    }
    lines.push('');
  }

  if (hasWorth) {
    lines.push(`[DYNAMIC — Not run in the ${USAGE_WINDOW_LABEL}, worth working in]`);
    for (const w of usage.worth_a_try) {
      lines.push(`- ${w.term}: ${w.description}`);
    }
    lines.push('');
  }

  lines.push(
    'Nothing is off limits: any exercise may be used, including the most-used ones. ' +
      'Favor variety rather than building the whole beatdown from the most-used movements. ' +
      'Work in one to three of the worth-a-try exercises where they fit the focus, equipment and AO. ' +
      'Warmup staples (SSH, mosey, stretches) are expected and do not count against variety.',
  );
  lines.push('');
}
