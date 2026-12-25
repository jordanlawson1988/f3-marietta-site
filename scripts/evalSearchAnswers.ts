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
 */
import { getAssistantPersona } from '../data/f3Knowledge';
import { callClaude } from '../src/lib/claude';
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
import { HELD_OUT_PARAPHRASES, TUNED_PARAPHRASES, type Paraphrase } from '../tests/fixtures/searchParaphrases';

const TODAY = 'Thursday, December 24, 2026';
const CONCURRENCY = 4;

interface Row {
  question: string;
  found: boolean;
  basis: string;
  cited: boolean;
  ids: string[];
  cost: number;
}

async function evalOne([question, answeredBy]: Paraphrase): Promise<Row> {
  const { hits, docFor } = await searchKnowledge(question, { limit: MAX_ANSWER_SOURCES, loadLive: async () => [] });
  const found = hits.some((h) => answeredBy.includes(h.id));
  const top = hits[0];
  const topDoc = top ? docFor(top.id) : undefined;
  const direct = top && topDoc ? directAnswer(top, topDoc, question) : null;
  if (direct) {
    const cited = direct.sourceIds.some((id) => answeredBy.includes(id));
    return { question, found, basis: 'direct', cited, ids: direct.sourceIds, cost: 0 };
  }
  const docs = hits.map((h) => docFor(h.id)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  const faq = getFaqDocs();
  const result = await callClaude(
    buildSearchAnswerRequest({ query: question, docs, persona: getAssistantPersona(), today: TODAY, faq }),
    { deadlineMs: ANSWER_DEADLINE_MS, maxRetries: ANSWER_MAX_RETRIES },
  );
  const answer = parseSearchAnswer(result.text, docs, faq);
  const u = result.usage;
  const cost =
    ((u.input_tokens ?? 0) * 2 +
      (u.cache_creation_input_tokens ?? 0) * 2.5 +
      (u.cache_read_input_tokens ?? 0) * 0.1 +
      (u.output_tokens ?? 0) * 10) /
    1e6;
  return {
    question,
    found,
    basis: answer.basis,
    cited: answer.basis === 'knowledge' && answer.sourceIds.some((id) => answeredBy.includes(id)),
    ids: answer.sourceIds,
    cost,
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
          rows[i] = { question: set[i][0], found: false, basis: `error: ${message}`, cited: false, ids: [], cost: 0 };
        }
      }
    }),
  );
  console.log(`\n== ${name} ==`);
  for (const r of rows) {
    const mark = r.cited ? 'OK  ' : 'MISS';
    console.log(`${mark} found=${r.found ? 'y' : 'n'} ${r.basis.padEnd(9)} ${r.question.padEnd(54)} ${r.ids.slice(0, 2).join(', ')}`);
  }
  const n = rows.length;
  const found = rows.filter((r) => r.found).length;
  const cited = rows.filter((r) => r.cited).length;
  const cost = rows.reduce((sum, r) => sum + r.cost, 0);
  console.log(`${name}: search found it ${found}/${n}; answered from the knowledge base citing it ${cited}/${n}; cost $${cost.toFixed(3)}`);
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
