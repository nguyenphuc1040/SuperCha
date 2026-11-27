import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });

DOMPurify.addHook('beforeSanitizeAttributes', (node) => {
  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src') ?? '';
    if (/^(?:file:|[a-z]:[\\/]|\/)/i.test(src)) {
      node.setAttribute('data-local-image', src);
      node.removeAttribute('src');
    }
  }
});
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noreferrer'); }
});

const cache = new Map();

/** Markdown → sanitized HTML, with a header bar (language + copy) on code blocks. */
export function renderMarkdown(src) {
  if (cache.has(src)) return cache.get(src);
  let html = DOMPurify.sanitize(marked.parse(src ?? ''));
  html = html.replace(/<pre><code(?: class="language-([\w+-]+)")?>/g, (_m, lang) =>
    `<pre class="code"><div class="code-head"><span>${lang ?? 'code'}</span><button class="copy-code" type="button">Sao chép</button></div><code>`);
  if (cache.size > 500) cache.clear();
  cache.set(src, html);
  return html;
}

/** Delegated click handler for the copy buttons inside rendered markdown. */
export function handleCopyClick(e) {
  const btn = e.target.closest?.('.copy-code');
  if (!btn) return;
  const code = btn.closest('pre')?.querySelector('code')?.innerText ?? '';
  navigator.clipboard.writeText(code);
  btn.textContent = 'Đã chép';
  setTimeout(() => { btn.textContent = 'Sao chép'; }, 1200);
}
