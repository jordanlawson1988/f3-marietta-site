---
title: FAQ Overview
category: System
tags: [docs, structure]
---

### Purpose

Questions men ask about F3 Marietta, one per file. Each answer is shown on the
FAQ page, returned word for word by the home-page search when the question
matches, and read by both AI features. `tests/faqContent.test.ts` holds the
rules below.

### Writing an answer

- Answer in the first sentence, in words a man who has never been would use.
- No F3 shorthand (AO, PAX, Q, COT, "post") unless the entry is about that
  word or the sentence explains it: "The man leading that day is called the Q."
- 60 words at most. No clock times: start times come from the schedule.
- Name a page the way the menu does ("the Workouts page"). The FAQ page turns
  it into a link.

### File format

```md
---
title: Do I need to sign up?
category: Before you come
tags: [FNG]
aliases:
  - Registration
---

### Question
Do I need to sign up?

### Answer
No. There is no form and no membership.

### Related
- AO
```

- `category` is the group the question is listed under. The groups and their
  order are in `src/lib/constants/faqCategories.ts`.
- `aliases` are other words people use for the question. The search matches
  them.
- The file name is the link (`/faq#do-i-need-to-sign-up`), so keep it when you
  reword a question.
