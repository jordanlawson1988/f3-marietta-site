/**
 * Newcomer questions worded the way people type them, not the way the FAQ
 * titles them. Each lists the FAQ entries that answer it.
 *
 * TUNED: content aliases were written with these in view, so the unit test
 * holds retrieval to them.
 * HELD_OUT: never used to tune anything. Only the live eval
 * (scripts/evalSearchAnswers.ts) reads them, which is what makes its score an
 * honest measure. Do not add aliases to make these pass.
 */
export type Paraphrase = [question: string, answeredBy: string[]];

export const TUNED_PARAPHRASES: Paraphrase[] = [
  ['do I have to pay anything', ['faq:how-much-does-it-cost']],
  ['are ladies allowed', ['faq:is-f3-for-women-too']],
  ['what clothes do I need', ['faq:what-should-i-wear']],
  ['do you cancel for bad weather', ['faq:what-if-its-raining']],
  ['can my buddy tag along', ['faq:can-i-bring-a-friend']],
  ['how can I lead a session', ['faq:how-do-i-become-a-q']],
  ['do I have to be a Christian', ['faq:is-it-a-religious-group', 'faq:will-i-be-forced-to-pray']],
  ['I have a torn meniscus', ['faq:what-if-i-have-an-injury']],
  ["I'm overweight and haven't exercised in years", ['faq:im-out-of-shape-should-i-wait']],
  ['what time does it end', ['faq:how-long-is-a-workout']],
  ['can my teenage son come', ['faq:how-old-do-i-have-to-be']],
  ['is there a registration form', ['faq:do-i-need-to-sign-up']],
  ['what do I do when I show up the first day', ['faq:what-happens-at-my-first-workout']],
  ['who runs the Marietta group', ['faq:who-is-the-nantan', 'faq:who-is-in-charge']],
  ['do you grab coffee afterwards', ['faq:what-is-coffeeteria']],
  ['why do you guys meet before sunrise', ['faq:why-is-it-so-early']],
  ["I'm slow, will I get left behind", ['faq:what-if-i-cant-keep-up']],
  ['is this some kind of weird club', ['faq:is-f3-a-cult']],
  ['where do you meet', ['faq:how-do-i-find-a-workout', 'page:workouts']],
  ['do I need my own weights', ['faq:what-if-i-dont-have-a-cinder-block', 'faq:do-i-need-to-bring-anything']],
  ["what's with the nicknames", ['faq:what-is-an-f3-name']],
  ['I overslept and will arrive ten minutes after the start', ['faq:what-if-im-late']],
  ['is it all jogging', ['faq:is-it-only-for-runners']],
  ['do I have to speak at the end', ['faq:do-i-have-to-talk-in-the-circle']],
  ['how many people usually attend', ['faq:how-many-guys-show-up']],
  ['are you open on Christmas', ['faq:do-you-meet-on-holidays']],
  ["can I head out before it's over", ['faq:can-i-leave-early-if-i-need-to']],
  ['how do I launch a new location', ['faq:how-do-i-start-my-own-ao']],
  ["what do the three F's mean", ['faq:what-does-f3-stand-for', 'faq:what-is-the-second-f', 'faq:what-is-the-third-f']],
  ["what's the workout summary post called", ['faq:what-is-a-backblast']],
];

export const HELD_OUT_PARAPHRASES: Paraphrase[] = [
  ['my wife wants to try it, is that ok', ['faq:is-f3-for-women-too']],
  ['is there a membership fee', ['faq:how-much-does-it-cost']],
  ['what footwear works best', ['faq:what-should-i-wear']],
  ['thunderstorm tomorrow morning, still on?', ['faq:what-if-its-raining']],
  ['I want to bring my neighbor', ['faq:can-i-bring-a-friend']],
  ["I haven't worked out since college", ['faq:im-out-of-shape-should-i-wait', 'faq:what-if-i-cant-keep-up']],
  ['my shoulder is messed up', ['faq:what-if-i-have-an-injury']],
  ["I'm an atheist, will I feel out of place", ['faq:is-it-a-religious-group', 'faq:will-i-be-forced-to-pray']],
  ['running five minutes behind, should I still show', ['faq:what-if-im-late']],
  ['is 16 too young', ['faq:how-old-do-i-have-to-be']],
  ['do I have to RSVP', ['faq:do-i-need-to-sign-up']],
  ['who do I contact with questions', ['faq:is-there-a-leader-i-can-talk-to', 'faq:who-is-the-nantan', 'faq:who-is-in-charge']],
  ['why 5:30 in the morning', ['faq:why-is-it-so-early']],
  ["I can't run a mile", ['faq:what-if-i-cant-keep-up', 'faq:is-it-only-for-runners', 'faq:im-out-of-shape-should-i-wait']],
  ['is this a pyramid scheme or something', ['faq:is-f3-a-cult']],
  ['do I have to use a nickname', ['faq:what-is-an-f3-name']],
  ["what's the prayer circle at the end", ['faq:what-is-the-circle-of-trust', 'faq:will-i-be-forced-to-pray']],
  ['how big are the groups', ['faq:how-many-guys-show-up']],
  ['is there a workout on Thanksgiving', ['faq:do-you-meet-on-holidays']],
  ['need to duck out at 6 for work', ['faq:can-i-leave-early-if-i-need-to']],
  ['I want to open a site in my neighborhood', ['faq:how-do-i-start-my-own-ao']],
  ['do I need the app or the chat group', ['faq:do-i-need-to-join-slack']],
  ['is it a competition', ['faq:is-it-competitive']],
  ["what's the cinder block for", ['faq:what-is-a-coupon', 'faq:what-if-i-dont-have-a-cinder-block']],
  ['can I just watch the first time', ['faq:what-happens-at-my-first-workout', 'faq:what-if-i-cant-keep-up', 'faq:im-out-of-shape-should-i-wait']],
];
