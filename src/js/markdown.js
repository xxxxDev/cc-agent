import MarkdownIt from 'markdown-it';

// Chinese, Japanese and Korean text has no spaces around bold. CommonMark takes a ** between a
// punctuation mark and a letter for an opening or closing one only by the space beside it, so
// `**注意：**文字` or `共**5%**左右` kept its asterisks. Next to such a character the rule for
// letters holds instead; text with none of them reads as before, and so do `_` and a single `*`,
// which is as often a wildcard or a times sign (`以*.js、*.ts 為例`).
const CJK = /[\p{Script=Han}\p{Script=Bopomofo}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
function cjkEmphasis(md) {
  const {isWhiteSpace, isPunctChar, isMdAsciiPunct} = md.utils;
  const space = c => isWhiteSpace(c.codePointAt(0));
  const mark = c => !CJK.test(c) && (isMdAsciiPunct(c.codePointAt(0)) || isPunctChar(c));
  // Whether a run of * can open (or, with the two sides swapped, close) emphasis.
  const opens = (outside, inside) => !space(inside) && (!mark(inside) || space(outside) || mark(outside) || CJK.test(outside));
  md.inline.State = class extends md.inline.State {
    scanDelims(start, canSplitWord) {
      const run = super.scanDelims(start, canSplitWord);
      if (this.src[start] !== '*' || run.length < 2) return run;
      const before = [...this.src.slice(Math.max(0, start - 2), start)].pop() || ' ';
      const after = [...this.src.slice(start + run.length, start + run.length + 2)][0] || ' ';
      if (!CJK.test(before) && !CJK.test(after)) return run;
      return {...run, can_open: opens(before, after), can_close: opens(after, before)};
    }
  };
}

// Model output is untrusted: raw HTML and remote image loading are disabled.
function configure() {
  const md = new MarkdownIt({html: false, linkify: true, breaks: true});
  md.disable('image');
  cjkEmphasis(md);
  // A wide table scrolls sideways in its own box rather than widening the bubble.
  // Not F7's `data-table` class: that is F7's list-style data table, with 48 px rows
  // and a small grey header, which is what markdown tables used to look like. A code
  // block scrolls by itself (ConversationPage.vue).
  md.renderer.rules.table_open=()=>'<div class="md-scroll"><table>';
  md.renderer.rules.table_close=()=>'</table></div>';

  // A code block wraps rather than scrolls, and carries its own copy button; the conversation page handles the click.
  for (const rule of ['fence', 'code_block']) {
    const render = md.renderer.rules[rule];
    md.renderer.rules[rule] = (tokens, idx, options, env, self) =>
      '<div class="md-code">' + render(tokens, idx, options, env, self)
      + '<button type="button" class="md-copy" aria-label="Copy" title="Copy"><i class="icon f7-icons">doc_on_doc</i></button></div>';
  }

  const defaultLink = md.renderer.rules.link_open || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
  // `external` lets Framework7 leave the click to the browser: otherwise it takes
  // every link for a page of the app, and a link in a reply opened nothing.
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrJoin('class', 'external');
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return defaultLink(tokens, idx, options, env, self);
  };
  return md;
}

const markdown = configure();

// What a person types is not necessarily markdown. `3 * 4 * 5` should not turn
// into italics, a Windows path should not lose its backslashes, and an indented
// line is indentation, not a code block. So the sent bubble keeps the syntax
// people actually reach for in chat (code, links, lists, quotes, line breaks)
// and renders emphasis and headings as the literal characters that were typed.
// Its fenced blocks get the same copy button, from configure().
const typed = configure().disable(['emphasis', 'heading', 'lheading', 'code']);

// Avoid reparsing unchanged bubbles.
const CACHE_MAX = 300;
const cache = new Map();
function renderCached(engine, prefix, text) {
  const src = String(text ?? '');
  const key = `${prefix}:${src}`;
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const html = engine.render(src);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, html);
  return html;
}

export function renderMarkdown(text) {
  return renderCached(markdown, 'm', text);
}
export function renderTypedMarkdown(text) {
  return renderCached(typed, 't', text);
}
