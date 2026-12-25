import type { SearchDoc } from '@/lib/search/types';

/**
 * The public pages a question can land on. Titles and text follow each
 * page's own metadata; keywords are the words people use for it.
 */
export const SITE_PAGES: Omit<SearchDoc, 'kind'>[] = [
  {
    id: 'page:workouts',
    title: 'Workouts',
    text: 'All F3 Marietta AOs and workout times, with locations and maps. Rain or shine, free of charge.',
    url: '/workouts',
    keywords: ['schedule', 'times', 'locations', 'AO', 'find a workout', 'near me'],
  },
  {
    id: 'page:new-here',
    title: 'New Here',
    text: 'How to post at your first F3 Marietta workout: when to arrive, what to bring, what happens.',
    url: '/new-here',
    keywords: ['FNG', 'first workout', 'beginner', 'start'],
  },
  {
    id: 'page:what-to-expect',
    title: 'What to Expect',
    text: 'The first whistle: minute-by-minute of an F3 Marietta workout, from the warm-up to the Circle of Trust.',
    url: '/what-to-expect',
    keywords: ['first workout', 'warm-up', 'thang', 'COT'],
  },
  {
    id: 'page:fng',
    title: 'FNGs',
    text: 'What FNG means and how to post for the first time.',
    url: '/fng',
    keywords: ['friendly new guy', 'first timer'],
  },
  {
    id: 'page:backblasts',
    title: 'Backblasts',
    text: 'Reports from the gloom. Every workout leaves a record: the Q, the PAX and what they did.',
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
    title: 'F3 Terms: Lexicon and Exicon',
    text: 'F3 Lexicon and Exicon: terms, exercises, abbreviations and inside jokes used across F3 Nation and F3 Marietta.',
    url: '/glossary',
    keywords: ['dictionary', 'definitions', 'exercises', 'slang'],
  },
  {
    id: 'page:faq',
    title: 'FAQ',
    text: 'Frequently asked questions about F3 Marietta workouts, culture, and how to get started.',
    url: '/faq',
    keywords: ['questions', 'answers'],
  },
  {
    id: 'page:about',
    title: 'About F3 Marietta',
    text: 'F3 Marietta history, mission, leadership, and the men in the gloom.',
    url: '/about',
    keywords: ['history', 'mission', 'leadership', 'nantan'],
  },
  {
    id: 'page:community',
    title: 'Community',
    text: 'Fellowship, the 2nd F: coffee after the workout, lunches and time together.',
    url: '/community',
    keywords: ['second F', '2nd F', 'fellowship', 'coffeeteria'],
  },
  {
    id: 'page:contact',
    title: 'Contact',
    text: 'Reach F3 Marietta leadership for FNG questions, media inquiries, or AO plant interest.',
    url: '/contact',
    keywords: ['email', 'reach out', 'start an AO', 'talk to someone'],
  },
  {
    id: 'page:flyer',
    title: 'Workout Flyer',
    text: 'Printable schedule of every active F3 Marietta AO. Free. Outdoor. Peer-led.',
    url: '/flyer',
    keywords: ['print', 'printable', 'handout'],
  },
];
