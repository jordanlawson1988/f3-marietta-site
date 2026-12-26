import type { SearchDoc } from '@/lib/search/types';

/**
 * The public pages a question can land on. Titles and text follow each
 * page's own metadata; keywords are the words people use for it.
 */
export const SITE_PAGES: Omit<SearchDoc, 'kind'>[] = [
  {
    id: 'page:workouts',
    title: 'Workouts',
    text: 'Where and when F3 Marietta works out, with maps. Free, outdoors, rain or shine.',
    url: '/workouts',
    keywords: ['schedule', 'times', 'locations', 'AO', 'find a workout', 'near me'],
  },
  {
    id: 'page:new-here',
    title: 'New Here',
    text: 'Your first F3 Marietta workout, step by step: when to arrive, what to bring, what FNG means, how the workout runs from the warm-up to the closing circle, and how you get your F3 name.',
    url: '/new-here',
    keywords: ['FNG', 'friendly new guy', 'first timer', 'first workout', 'beginner', 'start', 'what to expect', 'warm-up', 'thang', 'COT'],
  },
  {
    id: 'page:backblasts',
    title: 'Backblasts',
    text: 'A backblast is the report written after each workout: who led it, who came and what they did.',
    url: '/backblasts',
    keywords: ['recaps', 'reports', 'workout history'],
  },
  {
    id: 'page:beatdown-builder',
    title: 'AI Beatdown Builder',
    text: 'Generate F3-format beatdowns grounded in F3 Marietta backblasts and the Exicon. Customize, save, and share.',
    url: '/beatdown-builder',
    keywords: ['plan a workout', 'Q', 'generate', 'beatdown ideas'],
  },
  {
    id: 'page:stats',
    title: 'Stats',
    text: 'F3 Marietta numbers: posts, PAX, Qs, FNGs and AO attendance.',
    url: '/stats',
    keywords: ['leaderboard', 'attendance', 'numbers', 'streaks'],
  },
  {
    id: 'page:glossary',
    title: 'F3 Terms',
    text: 'The words and exercise names used at F3 workouts: the F3 Lexicon and Exicon, plus a few of our own.',
    url: '/glossary',
    keywords: ['dictionary', 'definitions', 'exercises', 'slang', 'lexicon', 'exicon', 'glossary'],
  },
  {
    id: 'page:faq',
    title: 'FAQ',
    text: 'What men ask before a first F3 Marietta workout: cost, fitness level, what to bring and what happens.',
    url: '/faq',
    keywords: ['questions', 'answers'],
  },
  {
    id: 'page:about',
    title: 'About F3 Marietta',
    text: 'What F3 is, its mission, the three Fs (fitness, fellowship, faith) and the history of F3 Marietta.',
    url: '/about',
    keywords: ['history', 'mission', 'leadership', 'nantan', 'second F', '2nd F', 'fellowship', 'coffeeteria'],
  },
  {
    id: 'page:contact',
    title: 'Contact',
    text: 'Email F3 Marietta with a question about a first workout, a media request, or to start a workout location near you.',
    url: '/contact',
    keywords: ['email', 'reach out', 'start an AO', 'talk to someone'],
  },
  {
    id: 'page:flyer',
    title: 'Workout Flyer',
    text: "A printable schedule of F3 Marietta's workouts.",
    url: '/flyer',
    keywords: ['print', 'printable', 'handout'],
  },
];
