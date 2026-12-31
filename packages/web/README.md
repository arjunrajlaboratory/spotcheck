# SpotCheck for HTML

*Review at the speed of thought.*

Private, self-contained ESM package with TypeScript declarations and a CLI. Install the local web tarball. The core and speech runtime are included.

```ts
import { enableReview } from '@arjunrajlaboratory/spotcheck';
const handle = enableReview({ root: document.querySelector('main') ?? document.body });
```

Call this once after mounting. Repeating the call for the same root returns its existing handle. Use `handle.getReview()` for a detached snapshot, `handle.toMarkdown()` for text, `handle.pause()` and `handle.resume()` to yield shortcuts, and `handle.destroy()` to release resources before unmounting. The optional `onChange` receives snapshots. The host decides whether to save them. The `initialNotes` option seeds the first page. `terms`, `reviewTranscripts` and `clickToTalk` configure dictation preferences. Voice always requires activation.

To generate one offline-capable file from a trusted, self-contained HTML report, run `./node_modules/.bin/spotcheck-embed report.html` or call `embedReview(html)` from `@arjunrajlaboratory/spotcheck/embed`. Open the generated file and click Review. Export notes separately before closing. Existing scripts still run when the report is opened. Browser speech services can require a network connection.

## React while reading

Point to a sentence or figure, tap a passage on a touchscreen, or drag to select a phrase. Use a reaction button or press **F** (Feels off), **D** (Disagree), **S** (Evidence), **A** (Develop), **K** (Keep), or **X** (Cut). Each creates an editable note immediately. Its optional `reaction` field stores the lowercase key. **Edit** lets you add detail by typing or dictating. A **Feels off** note asks the agent to investigate and leave the passage intact until you decide.

**E** or **Explain** opens a reading aid for the passage. Closing it clears its thread and resumes review. It adds no comment. Where the browser provides an on-device model, you can ask follow-up questions locally. Otherwise **Copy for AI** prepares the passage, available context and question for you to paste into an assistant. Check the copied text before sharing sensitive material.

Report authors can include an immediate plain-text explanation that also works offline. Add the attribute to the paragraph or figure before embedding the reviewer.

```html
<p data-spotcheck-explanation="The reduction is 4 minutes out of the original 12, or one third.">
  Review time fell from 12 minutes to 8.
</p>
```

[Setup and testing](https://github.com/arjunrajlaboratory/spotcheck)
