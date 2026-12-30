#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { embedReview } from '../dist/embed.js';

const [source, output, ...rest] = process.argv.slice(2);
if (!source || rest.length || !/\.html?$/i.test(source) || (output && !/\.html?$/i.test(output))) {
  console.error('Usage: spotcheck-embed report.html [review-copy.html]');
  process.exitCode = 2;
} else {
  const copy = output || source.replace(/\.html?$/i, '-review.html');
  try {
    const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await readFile(source)
    );
    await writeFile(copy, embedReview(html), { flag: 'wx' });
    console.log('Created ' + copy);
  } catch (err) {
    console.error(err.code === 'EEXIST' ? 'The output exists. Choose a new filename.' : err.message);
    process.exitCode = 1;
  }
}
