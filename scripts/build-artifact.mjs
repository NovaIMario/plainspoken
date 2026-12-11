// Builds the claude.ai artifact version of the site into dist/artifact/.
//
// An artifact page is a body fragment: claude.ai wraps it in its own
// <html>/<head>/<body>, sets its own Content-Security-Policy and supplies the
// row of share and comment controls, which <claude-header> takes in. The
// scripts and stylesheet are published next to it as separate files.

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'artifact');
const html = readFileSync(join(root, 'index.html'), 'utf8');

function pick(re, what) {
  const m = re.exec(html);
  if (!m) throw new Error(`index.html: couldn't find ${what}`);
  return m;
}

const title = pick(/<title>[\s\S]*?<\/title>/, 'the title')[0];
const links = [...html.matchAll(/<link rel="(?:preconnect|stylesheet)"[^>]*>/g)].map((m) => m[0]);
if (!links.some((l) => l.includes('style.css'))) throw new Error('index.html: no style.css link');
let body = pick(/<body>([\s\S]*)<\/body>/, 'the body')[1].trim();

const masthead = /<header class="masthead">([\s\S]*?)<\/header><!--\/masthead-->/;
if (!masthead.test(body)) throw new Error('index.html: no masthead to swap');
body = body.replace(masthead, '<claude-header class="masthead">$1</claude-header>');

// On claude.ai the AI engine is Claude, on the viewer's own account.
const names = /(<[^>]*\bdata-ai-name\b[^>]*>)Gemini(?=<)/g;
if ((body.match(names) ?? []).length < 3) throw new Error('index.html: expected 3 data-ai-name labels');
body = body.replace(names, '$1Claude');
const privacy = /<p data-ai-privacy>[\s\S]*?<\/p>/;
if (!privacy.test(body)) throw new Error('index.html: no data-ai-privacy note');
body = body.replace(
  privacy,
  '<p data-ai-privacy>The built-in engine runs on this page, so your text stays in your browser. The Claude engine sends your text to Claude to rewrite it.</p>',
);

const page = [
  title,
  // The side gutters use max(16px, env(safe-area-inset-*)), so the page can run edge to edge.
  '<meta name="claude:viewport-fit-sides" content="cover">',
  ...links,
  body,
  '<script type="module" src="js/app.js"></script>',
  '',
].join('\n');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), page);
cpSync(join(root, 'style.css'), join(out, 'style.css'));
cpSync(join(root, 'js'), join(out, 'js'), { recursive: true });
console.log(`Built ${join('dist', 'artifact')} (${page.length.toLocaleString()} characters of page)`);
