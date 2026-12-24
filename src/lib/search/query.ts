import { MAX_SEARCH_QUERY_LENGTH } from '@/lib/constants/searchSources';

/**
 * Normalizes what people type, phone keyboards included: smart quotes,
 * odd spaces and dashes, zero-width characters. Capped at
 * MAX_SEARCH_QUERY_LENGTH.
 */
export function cleanQuery(input: string): string {
  return input
    .replace(/[‘’‚‛′‵]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[–—―]/g, '-')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_QUERY_LENGTH);
}

const QUESTION_PREFIXES = [
  'tell me what is an ', 'tell me what is a ', 'tell me what is the ', 'tell me what is ',
  "tell me what's an ", "tell me what's a ", "tell me what's the ", "tell me what's ",
  'tell me about the ', 'tell me about a ', 'tell me about an ', 'tell me about ',
  'can you tell me what is ', 'can you tell me about ',
  'what is an ', 'what is a ', 'what is the ', 'what is ',
  "what's an ", "what's a ", "what's the ", "what's ",
  'whats an ', 'whats a ', 'whats the ', 'whats ',
  'define the ', 'define a ', 'define an ', 'define ',
  'explain the ', 'explain a ', 'explain an ', 'explain ',
  'how do i ', 'how do you ', 'how does ', 'how to ',
  'what are ', 'who is ', 'who are ',
];

/** "What is a Merkin?" -> "merkin": the term a question is asking about. */
export function extractCoreTerm(query: string): string {
  let term = cleanQuery(query).toLowerCase();
  for (const prefix of QUESTION_PREFIXES) {
    if (term.startsWith(prefix)) {
      term = term.slice(prefix.length);
      break;
    }
  }
  return term
    .replace(/[?.,!]+$/, '')
    .replace(/^(a |an |the )/, '')
    .trim();
}
