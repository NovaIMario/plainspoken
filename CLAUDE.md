# Plainspoken: notes for Claude

Rewrites text that sounds like a chatbot into plain writing, and shows the habits it found. Live: https://novaimario.github.io/plainspoken/

## Commands
| Do | Command |
|---|---|
| test | `node --test` |
| artifact version | `npm run build:artifact` |
| run it locally | `python -m http.server 8000` |

## Where to start reading
- `README.md`, "The built-in engine", "The Gemini engine" and "Files".

## Going live
Push to `main`: GitHub Actions runs the tests, then publishes the site to GitHub Pages.

## Watch out
- Plain ES modules with no build step and no dependencies. They don't load from `file://`: use a local server, and
  reload without the cache (Ctrl+Shift+R) after an edit.
- AI calls use the visitor's own key and cost them money: only after a press, no double calls, show the price.
- Models and prices are in `js/gemini.js`. Look them up again before changing them.
- Keep the numbers in `README.md` true: measure again when you change what they describe.
- Never commit keys, passwords or `.env` files.
