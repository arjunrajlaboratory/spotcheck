# SpotCheck for HTML

*Review at the speed of thought.*

Private, self-contained ESM package with TypeScript declarations and a CLI. Install the local web tarball. The core and speech runtime are included.

```ts
import { enableReview } from '@arjunrajlaboratory/spotcheck';
const handle = enableReview({ root: document.querySelector('main') ?? document.body });
```

Call this once after mounting. Repeating the call for the same root returns its existing handle. Use `handle.getReview()` for a detached snapshot, `handle.toMarkdown()` for text, `handle.pause()` and `handle.resume()` to yield shortcuts, and `handle.destroy()` to release resources before unmounting. The optional `onChange` receives snapshots. The host decides whether to save them. The `initialNotes` option seeds the first page. `terms`, `reviewTranscripts` and `clickToTalk` configure dictation preferences. Voice always requires activation.

To generate one offline-capable file from a trusted, self-contained HTML report, run `./node_modules/.bin/spotcheck-embed report.html` or call `embedReview(html)` from `@arjunrajlaboratory/spotcheck/embed`. Open the generated file and click Review. Export notes separately before closing. Existing scripts still run when the report is opened. Browser speech services can require a network connection.

[Setup and testing](https://github.com/arjunrajlaboratory/spotcheck)
