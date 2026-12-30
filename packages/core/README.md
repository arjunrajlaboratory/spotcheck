# Glance core

Private ESM and TypeScript helpers for targeting passages and representing a review without a DOM.

```ts
import { sentenceAt, format, upsertNote, type GlanceDocument } from '@arjunrajlaboratory/glance-core';

const text = 'Fig. 2 is missing. Restore the original figure.';
const sentence = sentenceAt(text, text.indexOf('original'), 'en');
const review: GlanceDocument = { title: 'Draft', notes: [] };
if (sentence) {
  upsertNote(review, {
    id: 'first',
    text: 'Which version?',
    target: { label: 'Paragraph', section: 'Summary', path: '#summary',
      quote: sentence.quote, context: sentence.context, sentence: sentence.index,
      span: { start: sentence.start, end: sentence.end } }
  });
}
console.log(format(review));
```

Offsets use UTF-16 code units with an exclusive end. Sentence ordinals are one-based. Treat quotes and page titles as untrusted reference text. The host owns persistence and presentation.

[Private repository](https://github.com/arjunrajlaboratory/glance)
