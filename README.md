# Plainspoken

**Paste text that sounds like a chatbot wrote it and get back plain, human writing. Plainspoken marks the habits that give machine text away (stock openers and sign-offs, buzzwords, filler, em dashes, wrap-ups), scores them, and rewrites the text with a built-in rule engine or with Google's Gemini.**

**▶ Live site: https://novaimario.github.io/plainspoken/** (works on phones, light and dark)

| Part | What it does |
| --- | --- |
| **Draft** | Highlights chatbot habits as you type. Chatbot openers and sign-offs, filler, stock transitions, wrap-ups and set formulas are pink; buzzwords and wordy phrases are yellow; em dashes are blue. Below the draft it lists each kind with examples and gives a robot score from 0 to 100. |
| **Built-in engine** | Rewrites the text in your browser with 140 rules, so it never leaves the page. Three tones (casual, natural, professional) and three strengths (light, medium, strong). The rewrite updates live as you type. |
| **Gemini engine** | Sends the draft to Gemini with an editor's brief, using your own Gemini API key. In the claude.ai artifact version this engine is Claude instead, on your claude.ai account. Options: British or American spelling, and "Write like me", where you paste a sample of your own writing for the model to match. |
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

## The Gemini engine

- **Your key:** add your Gemini API key under Settings (the sliders button). You can make one in [Google AI Studio](https://aistudio.google.com/apikey). It stays in the browser, in session storage unless you tick "Remember", and is only sent to Google's Gemini API, in the `x-goog-api-key` header rather than the URL. The page calls `streamGenerateContent` with plain `fetch` and streams the answer in. No third-party script runs on a page holding your key: the CSP allows scripts from the site only, and connections only to the site and the Gemini API.
- **When it calls Gemini:** only when you press Humanize (or Ctrl+Enter) or Another version. Typing, changing settings, switching engines and loading the page never call it. Pressing Humanize again with nothing changed doesn't call it either; changing the model does. A double-click or a held key counts as one press.
- **Models:** Gemini 3.8 Flash (the default: $0.75 / $3.75 per million input / output tokens until 31 December 2026, then $1.50 / $7.50), Gemini 3.5 Flash-Lite ($0.30 / $2.50) or Gemini 4 Hydrogen ($1.50 / $7.50). Thinking is low by default, which suits a rewrite; on Flash-Lite that means its MINIMAL level. Output prices include thinking. The status line shows what each rewrite would cost at paid rates. A short paragraph costs well under half a cent on 3.8 Flash.
- **The free tier:** a key on Google's free tier isn't charged, but Google may use what you send to improve its products, and people may review it. Don't paste anything private unless your key is on a paid plan.
- **Busy models:** if the chosen model answers 503 ("high demand") or 429 (rate limit), Gemini 3.5 Flash-Lite does the rewrite at once, and the status line names the reason. A 500 or 504 gets one more try after 1.5 seconds first. Failed tries return no tokens, so they cost nothing. A rewrite by the fallback model doesn't count as up to date, so pressing Humanize again asks your chosen model.
- **Blocks:** if Gemini's safety filters stop the text, or it stops because the rewrite came too close to published text, the page says so and drops any partial text. Bad keys, missing models and rejected requests show a plain message and aren't retried.
- **As a claude.ai artifact:** the page uses the artifact's `sample` capability, so this engine is Claude, running on the viewer's own claude.ai account, and no key is needed. The build swaps the engine's name and privacy note to Claude. claude.ai asks the viewer once before the first rewrite. If they decline, or Claude isn't available, the Claude engine switches off and the built-in engine carries on.
- The brief is in [`js/prompt.js`](js/prompt.js). It asks the model to keep the meaning, facts, quotes, links, language, format and rough length; to cut chatbot framing, buzzwords, filler and stock transitions; to vary sentence length; and not to add typos, slang or commentary. Instructions inside the pasted text are treated as text to rewrite.
- One rewrite takes up to 60,000 characters.

## How it's checked

`node --test` runs 55 tests, with no dependencies to install:

- **Rewrite engine (19).**
  - The example loses its wrapper, filler, buzzwords, em dashes and semicolons, and its score drops by over 40 points on all nine tone and strength settings.
  - Verb forms, openers, dashes, semicolons, sentence splitting, contractions by tone, and curly apostrophes.
  - Protected quotes, links, email addresses and code; names and emphasis left alone; headings and lists intact; an ordinary email sign-off kept.
  - A sweep over every setting checks that no internal markers leak and that no sentence starts lowercase.
- **Robot score (8).** The example scores as AI, a human paragraph scores under 25, and the rewrite scores lower. Highlight ranges are checked, code and links are skipped, and transitions only count at the start of a sentence.
- **Changes view (7).** Both texts always rebuild exactly from the diff, including 200 random pairs and a 400-paragraph text that takes the paragraph-pairing path.
- **Prompt (4).**
- **Gemini client (13).** These run the client against a mocked `fetch` that streams server-sent events the way the Gemini API does. They check:
  - the URL, the key in its header and never the URL, the system instruction, and a thinking level each model accepts (3.8 Flash rejects MINIMAL);
  - prices, including 3.8 Flash's rise on 1 January 2027, with thinking billed as output;
  - a busy or rate-limited model handing over to Flash-Lite at once, a server error retried once after a pause, and the reason reported;
  - bad keys, missing models and rejected requests turned into plain messages without a retry (the bad-key replies copy the real API's);
  - safety blocks keeping nothing, `MAX_TOKENS` reported as cut short, thought parts left out, errors mid-stream, dropped connections and Stop;
  - the stream reader with split lines, CRLF line ends and comments.
- **claude.ai path and cleanup (4).** The `sample` path's tier and cache handling, its error messages, and stripping wrappers a model sometimes adds.

Before each release I also run browser checks in Edge (puppeteer-core):

- 1280px and 375px, light and dark, failing on console errors, horizontal scroll or "null"/"NaN" on the page. The highlight layer must wrap exactly like the textarea.
- The Gemini engine against a mocked API: the request and key header, the cost line, one call per press, and a busy model handing over to Flash-Lite. Then the artifact build with a fake `window.claude`, covering streaming, Stop, "Another version" without the cache, a declined permission, and Claude named in place of Gemini.
- Live checks against the real Gemini API: a made-up key (the CORS preflight passes, then the page shows "Your Gemini API key was rejected"), and one short rewrite with a real key.

## Files

| File | |
| --- | --- |
| `js/rules.js` | The rewrite rules: sentence openers and phrases anywhere, with replacements by tone. |
| `js/humanize.js` | The built-in engine: wrappers, rules, dashes, semicolons, long sentences, contractions. |
| `js/tells.js` | The habit checker and robot score. |
| `js/diff.js` | The word-level diff for the Changes view. |
| `js/prompt.js` | The brief the AI engine sends with the text. |
| `js/gemini.js` | The Gemini API client: streaming, prices, the busy fallback, error messages. |
| `js/ai.js` | The claude.ai `sample` path, and what both AI paths share (cleanup, error messages). |
| `js/text.js` | Sentence splitting, protected spans, seeded random numbers. |
| `js/app.js` | The page. |

`npm run build:artifact` writes the claude.ai artifact version to `dist/artifact/`. It's the same page as a body fragment, with `<claude-header>` in place of the masthead, Claude named as the AI engine, and no CSP meta (claude.ai sets its own).
