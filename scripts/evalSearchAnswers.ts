/**
 * Live eval of the home-page search answer on reworded newcomer questions.
 * Calls the real model, so it is not part of the unit tests:
 *
 *   ANTHROPIC_API_KEY=... npx tsx scripts/evalSearchAnswers.ts [tuned|held-out|all]
 *
 * For each question it reports whether the knowledge search found the FAQ
 * entry that answers it, and whether the answer was given from the knowledge
 * base and cited that entry. No database: the live schedule and backblasts
 * are left out, the FAQ does not need them.
 *
 * EVAL_MODEL=<model id> runs the same requests on another model (to compare
 * before changing CLAUDE_TASKS.siteSearch). EVAL_ANSWERS=1 prints each answer.
 * It spends real money from the account's monthly limit: the summary line
 * says how much.
 *
 * The second summary line scores how readable the answers are to a man who
 * has never been: their length, and the F3 words they use without explaining
 * (tests/fixtures/insiderTerms.ts). A word the question itself used does not
 * count. Citing the right entry was 55 of 55 before the FAQ was reworded in
 * plain language (2026-12-26); this line is what that rewrite moved.
 */
import { getAssistantPersona } from '../data/f3Knowledge';
import { estimateCostUsd } from '../src/lib/ai/usageLog';
import { callClaude } from '../src/lib/claude';
import { CLAUDE_TASKS, type ClaudeEffort } from '../src/lib/constants/aiModels';
import {
  ANSWER_DEADLINE_MS,
  ANSWER_MAX_RETRIES,
  MAX_ANSWER_SOURCES,
  buildSearchAnswerRequest,
  directAnswer,
  parseSearchAnswer,
} from '../src/lib/search/answer';
import { searchKnowledge } from '../src/lib/search/searchKnowledge';
import { getFaqDocs } from '../src/lib/search/staticCorpus';
import { untaughtInsiderTerms, wordCount } from '../tests/fixtures/insiderTerms';
import { HELD_OUT_PARAPHRASES, TUNED_PARAPHRASES, type Paraphrase } from '../tests/fixtures/searchParaphrases';

const TODAY = 'Thursday, December 24, 2026';
const CONCURRENCY = 4;
const MODEL = process.env.EVAL_MODEL?.trim() || CLAUDE_TASKS.siteSearch.model;
const EFFORT = (process.env.EVAL_EFFORT?.trim() || CLAUDE_TASKS.siteSearch.effort) as ClaudeEffort;
const SHOW_ANSWERS = process.env.EVAL_ANSWERS === '1';

interface Row {
  question: string;
  found: boolean;
  basis: string;
  cited: boolean;
  ids: string[];
  cost: number;
  ms: number;
  answer: string;
}

async function evalOne([question, answeredBy]: Paraphrase): Promise<Row> {
  const { hits, docFor } = await searchKnowledge(question, { limit: MAX_ANSWER_SOURCES, loadLive: async () => [] });
  const found = hits.some((h) => answeredBy.includes(h.id));
  const top = hits[0];
  const topDoc = top ? docFor(top.id) : undefined;
  const direct = top && topDoc ? directAnswer(top, topDoc, question) : null;
  if (direct) {
    const cited = direct.sourceIds.some((id) => answeredBy.includes(id));
    return { question, found, basis: 'direct', cited, ids: direct.sourceIds, cost: 0, ms: 0, answer: direct.answer };
  }
  const docs = hits.map((h) => docFor(h.id)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  const faq = getFaqDocs();
  const request = buildSearchAnswerRequest({ query: question, docs, persona: getAssistantPersona(), today: TODAY, faq });
  const t0 = Date.now();
  const result = await callClaude(
    { ...request, model: MODEL, output_config: { ...request.output_config, effort: EFFORT } },
    { deadlineMs: ANSWER_DEADLINE_MS, maxRetries: ANSWER_MAX_RETRIES },
  );
  const ms = Date.now() - t0;
  const answer = parseSearchAnswer(result.text, docs, faq);
  return {
    question,
    found,
    basis: answer.basis,
    cited: answer.basis === 'knowledge' && answer.sourceIds.some((id) => answeredBy.includes(id)),
    ids: answer.sourceIds,
    cost: estimateCostUsd(result.model, result.usage),
    ms,
    answer: answer.answer,
  };
}

async function run(name: string, set: Paraphrase[]) {
  const rows: Row[] = new Array(set.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < set.length) {
        const i = next++;
        try {
          rows[i] = await evalOne(set[i]);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          rows[i] = { question: set[i][0], found: false, basis: `error: ${message}`, cited: false, ids: [], cost: 0, ms: 0, answer: '' };
        }
      }
    }),
  );
  console.log(`\n== ${name} ==`);
  for (const r of rows) {
    const mark = r.cited ? 'OK  ' : 'MISS';
    console.log(`${mark} found=${r.found ? 'y' : 'n'} ${r.basis.padEnd(9)} ${r.question.padEnd(54)} ${r.ids.slice(0, 2).join(', ')}`);
    if (SHOW_ANSWERS && r.answer) console.log(`       ${r.answer.replace(/\s+/g, ' ')}`);
  }
  const answered = rows.filter((r) => r.answer);
  const insider = answered.map((r) => untaughtInsiderTerms(r.answer, r.question));
  const words = answered.map((r) => wordCount(r.answer));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const tally = new Map<string, number>();
  for (const terms of insider) for (const t of terms) tally.set(t, (tally.get(t) ?? 0) + 1);
  const worst = [...tally]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t, n]) => `${t} ${n}`)
    .join(', ');
  const n = rows.length;
  const found = rows.filter((r) => r.found).length;
  const cited = rows.filter((r) => r.cited).length;
  const cost = rows.reduce((sum, r) => sum + r.cost, 0);
  const timed = rows.filter((r) => r.ms > 0).map((r) => r.ms).sort((a, b) => a - b);
  const median = timed.length ? timed[Math.floor(timed.length / 2)] : 0;
  const errors = rows.filter((r) => r.basis.startsWith('error')).length;
  console.log(
    `${name}: model ${MODEL} (${EFFORT}); search found it ${found}/${n}; answered from the knowledge base citing it ${cited}/${n}; ` +
      `errors ${errors}; median ${(median / 1000).toFixed(1)}s; cost $${cost.toFixed(3)}`,
  );
  console.log(
    `${name} readability: ${mean(words).toFixed(0)} words an answer; ` +
      `${insider.filter((t) => t.length === 0).length}/${answered.length} answers use no unexplained F3 word; ` +
      `${mean(insider.map((t) => t.length)).toFixed(1)} such words an answer${worst ? ` (${worst})` : ''}`,
  );
}

async function main() {
  const which = process.argv[2] ?? 'all';
  if (which === 'tuned' || which === 'all') await run('tuned', TUNED_PARAPHRASES);
  if (which === 'held-out' || which === 'all') await run('held-out', HELD_OUT_PARAPHRASES);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
