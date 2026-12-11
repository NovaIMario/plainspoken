# Plainspoken

**Paste text that sounds like a chatbot wrote it and get back plain, human writing. Plainspoken marks the habits that give machine text away (stock openers and sign-offs, buzzwords, filler, em dashes, wrap-ups), scores them, and rewrites the text with a built-in rule engine or with Claude.**

**▶ Live site: https://novaimario.github.io/plainspoken/** (works on phones, light and dark)

| Part | What it does |
| --- | --- |
| **Draft** | Highlights chatbot habits as you type. Chatbot openers and sign-offs, filler, stock transitions, wrap-ups and set formulas are pink; buzzwords and wordy phrases are yellow; em dashes are blue. Below the draft it lists each kind with examples and gives a robot score from 0 to 100. |
| **Built-in engine** | Rewrites the text in your browser with 140 rules, so it never leaves the page. Three tones (casual, natural, professional) and three strengths (light, medium, strong). The rewrite updates live as you type. |
| **Claude engine** | Sends the draft to Claude with an editor's brief. On this site it uses your own Claude API key. As a claude.ai artifact it runs on your claude.ai account instead. Options: British or American spelling, and "Write like me", where you paste a sample of your own writing for Claude to match. |
| **Changes** | Shows the rewrite as an edit: cuts struck through in red, additions in blue. |

## The built-in engine

- **Cuts** chatbot framing ("Certainly! Here's a short piece on…:", "I hope this helps!", "Let me know if you'd like any changes", "As an AI…"), throat-clearing ("It is important to note that", "Needless to say", "In today's fast-paced digital landscape,") and stock transitions (Moreover, Furthermore, In conclusion). Which transitions it swaps or drops depends on tone and strength.
- **Swaps** buzzwords for plain words (leverage → use, delve → dig, seamless → smooth, a myriad of → plenty of, utilize → use) and keeps verb forms right (utilized → used, navigating the complexities of → dealing with). It fixes "a" and "an" in front of the new word.
- **Punctuation.** Em dashes become commas, full stops, colons or parentheses depending on what's around them. A lone semicolon between two full sentences becomes a full stop. On Strong, very long sentences split at a joining "and", "but" or "so".
- **Contractions** follow the tone: casual uses them everywhere, natural most of the time, and professional only shortens negatives such as "do not".
- **Leaves alone** quotations, links, email addresses, code, Markdown headings and list markers, capitalised names ("Crucial Labs"), all-caps emphasis and phrases where a buzzword has its literal meaning ("foster parents", "vital signs").
- The same text always gives the same rewrite. "Another version" picks other wording. Choices are seeded per sentence, so editing one sentence doesn't reshuffle the rest.

## The robot score

It counts the habits per 100 words, weighted by kind (chatbot phrases count most, intensifiers least). It then adds a little when every sentence is about the same length or when there are no contractions where a person would use them. 0–24 reads human, 25–49 mostly natural, 50–74 some robotic habits, 75–100 sounds like AI. Code, links and email addresses are skipped, and texts under 25 words aren't scored.

It is a style check, not an AI detector. Plenty of people write this way, so it can't tell you who or what wrote a text, and it shouldn't be used to accuse anyone.

## The Claude engine

- **On this site:** add your API key under Settings (the sliders button). It stays in the browser, in session storage unless you tick "Remember", and is only sent to api.anthropic.com. The page calls the Messages API from the browser with the official Anthropic TypeScript SDK (`@anthropic-ai/sdk` 1.14.0, loaded from jsDelivr) and streams the answer in.
- **When it calls Claude:** only when you press Humanize (or Ctrl+Enter) or Another version. Typing, changing settings, switching engines and loading the page never call it. Pressing Humanize again with nothing changed doesn't call it either; changing the model does. A double-click or a held key counts as one press.
- **Models:** Claude Opus 5.5 (the default, $4 / $20 per million input / output tokens), Claude Sonnet 5.5 ($2 / $10) or Claude Haiku 5.5 ($0.10 / $0.50). Effort is low by default, which suits a rewrite. The status line shows what each rewrite cost.
- **Refusal fallback:** Opus and Sonnet requests send `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, so if the model declines a text the API retries it on another Claude model. Haiku 5.5 has no server-side fallback. If the answer still ends in a refusal, the page says so and drops any partial text.
- **As a claude.ai artifact:** the page uses the artifact's `sample` capability, so Claude runs on the viewer's own claude.ai account and no key is needed. claude.ai asks the viewer once before the first rewrite. If they decline, or Claude isn't available, the Claude engine switches off and the built-in engine carries on.
- The brief is in [`js/prompt.js`](js/prompt.js). It asks Claude to keep the meaning, facts, quotes, links, language, format and rough length; to cut chatbot framing, buzzwords, filler and stock transitions; to vary sentence length; and not to add typos, slang or commentary. Instructions inside the pasted text are treated as text to rewrite.
- One rewrite takes up to 60,000 characters.

## How it's checked

`node --test` runs 50 tests:

- **Rewrite engine (19).**
  - The example loses its wrapper, filler, buzzwords, em dashes and semicolons, and its score drops by over 40 points on all nine tone and strength settings.
  - Verb forms, openers, dashes, semicolons, sentence splitting, contractions by tone, and curly apostrophes.
  - Protected quotes, links, email addresses and code; names and emphasis left alone; headings and lists intact; an ordinary email sign-off kept.
  - A sweep over every setting checks that no internal markers leak and that no sentence starts lowercase.
- **Robot score (8).** The example scores as AI, a human paragraph scores under 25, and the rewrite scores lower. Highlight ranges are checked, code and links are skipped, and transitions only count at the start of a sentence.
- **Changes view (7).** Both texts always rebuild exactly from the diff, including 200 random pairs and a 400-paragraph text that takes the paragraph-pairing path.
- **Claude prompt (4).**
- **Claude client (12).** These run the real SDK against a mocked `fetch` that streams server-sent events. They check:
  - the model, effort, fallbacks, beta header and browser-access header;
  - that Haiku gets no fallbacks;
  - text joined across a mid-answer fallback, a refusal throwing and keeping nothing, and `max_tokens` reported as cut short;
  - 401 and 400 errors turned into plain messages, and Stop;
  - the `sample` path's tier and cache handling.

Before each release I also run browser checks in Edge (puppeteer-core):

- 1280px and 375px, light and dark, failing on console errors, horizontal scroll or "null"/"NaN" on the page. The highlight layer must wrap exactly like the textarea.
- The Claude engine against a mocked API, and the artifact build with a fake `window.claude` covering streaming, Stop, "Another version" without the cache, and a declined permission.
- One check calls the real API with an invalid key, to prove the browser path works: CORS preflight, then a 401 shown as "Your API key was rejected".

## Files

| File | |
| --- | --- |
| `js/rules.js` | The rewrite rules: sentence openers and phrases anywhere, with replacements by tone. |
| `js/humanize.js` | The built-in engine: wrappers, rules, dashes, semicolons, long sentences, contractions. |
| `js/tells.js` | The habit checker and robot score. |
| `js/diff.js` | The word-level diff for the Changes view. |
| `js/prompt.js`, `js/claude.js` | The Claude brief, the API and `sample` paths, error messages. |
| `js/text.js` | Sentence splitting, protected spans, seeded random numbers. |
| `js/app.js` | The page. |

`npm run build:artifact` writes the claude.ai artifact version to `dist/artifact/`. It's the same page as a body fragment, with `<claude-header>` in place of the masthead and no CSP meta (claude.ai sets its own).
