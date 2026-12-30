// esbuild supplies one audited, classic script at build time. There are no
// runtime module imports, relative URLs, network lookups or script loaders.
declare const __SPOTCHECK_RUNTIME__: string;

export function embedReview(html: string): string {
  if (!html.trim()) throw Error('Choose a nonempty HTML report.');
  if (/<script\b[^>]*\bdata-(?:spotcheck|glance)-embed\b/i.test(html))
    throw Error('This copy already includes a reviewer. Use the original report.');
  if (/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy\b/i.test(html))
    throw Error(
      'This file includes a security policy. Keep it intact and use the Chrome extension or integrate SpotCheck during the original build.'
    );
  const code = __SPOTCHECK_RUNTIME__;
  if (/<\/script/i.test(code)) throw Error('Cannot safely embed this build.');
  const inline = '\n<script data-spotcheck-embed="1">' + code + '</script>\n';
  // Splice once. Re-serializing a DOM can change embedded data, scientific
  // value markers, source hashes and the existing presentation runtime.
  // Keep offsets in the original string. Lowercasing the entire report
  // can change its UTF-16 length for languages such as Turkish.
  const tail = /<\/body\s*>\s*(?:<\/html\s*>)?\s*$|<\/html\s*>\s*$/i.exec(html);
  const i = tail?.index ?? html.length;
  return html.slice(0, i) + inline + html.slice(i);
}
