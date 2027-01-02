# SpotCheck for HTML

*Review at the speed of thought.*

Self-contained ESM package with TypeScript declarations and a CLI. Install it with `npm install @arjunrajlaboratory/spotcheck`. The core and speech runtime are included.

```ts
import { enableReview } from '@arjunrajlaboratory/spotcheck';
const handle = enableReview({ root: document.querySelector('main') ?? document.body });
```

Call this once after mounting. Repeating the call for the same root returns its existing handle. Use `handle.getReview()` for a detached snapshot, `handle.toMarkdown()` for text, `handle.pause()` and `handle.resume()` to yield shortcuts, and `handle.destroy()` to release resources before unmounting. The optional `onChange` receives snapshots. The host decides whether to save them. The `initialNotes` option seeds the first page. `terms`, `reviewTranscripts` and `clickToTalk` configure dictation preferences. Voice always requires activation.

To generate one offline-capable file from a trusted, self-contained HTML report, run `npx spotcheck-embed report.html` or call `embedReview(html)` from `@arjunrajlaboratory/spotcheck/embed`. Open the generated file and click Review. Export notes separately before closing. Existing scripts still run when the report is opened. Browser speech services can require a network connection.

## React while reading

Point to a sentence or figure, tap a passage on a touchscreen, or drag to select a phrase. Use a reaction button or press **F** (Feels off), **D** (Disagree), **S** (Evidence), **A** (Develop), **K** (Keep), or **X** (Cut). Each creates an editable note immediately. Its optional `reaction` field stores the lowercase key. **Edit** lets you add detail by typing or dictating. A **Feels off** note asks the agent to investigate and leave the passage intact until you decide.

**E** or **Explain** opens a reading aid for the passage. Closing it clears its thread and resumes review. It adds no comment. Where the browser provides an on-device model, you can ask follow-up questions locally. Otherwise **Copy for AI** prepares the passage, available context and question for you to paste into an assistant. Check the copied text before sharing sensitive material.

## Write offline explanations

Add `data-spotcheck-explanation` before embedding the reviewer. Use a paragraph or figure for the general explanation, then mark specific occurrences of terms with `span`, `dfn` or `abbr`. Two terms in the same sentence can have independent definitions.

```html
<p data-spotcheck-explanation="Both numbers describe a rise in survival from 60% to 75%.">
  Survival rose by 15
  <span data-spotcheck-explanation="Subtract the two rates. 75 minus 60 gives 15.">percentage points</span>,
  a <span data-spotcheck-explanation="Divide the 15-point gain by the starting rate of 60%.">relative increase</span> of 25%.
</p>
```

Point at a term and press **E** to see its guide and quote. The innermost explanation takes priority, so you can also wrap a whole sentence in a guided `span` and nest terms inside. Point elsewhere in the paragraph for the general guide. A pinned selection inside one term uses that term’s guide. Selecting across both terms in this example uses the paragraph guide. **F**, typed comments and dictation keep the usual review target.

SpotCheck rereads a changed passage before continuing review. An open explanation closes if its source changes. Reopen it with **E**. Selections survive a definition change if the quoted words still match. Excluding text affects live review and leaves previously saved comments intact.

Use plain text, escape HTML attribute values once and keep each explanation within 2,400 UTF-16 code units. Anyone with the HTML can read the guides. Leave private author notes out. Rebuild existing review copies from their original source to pick up the new behavior.

## Optional key points

Add `data-spotcheck-key-point` for a short title and `data-spotcheck-summary` for a simple explanation to a paragraph, table, figure or inline span. Optionally add `data-spotcheck-why`, `data-spotcheck-question` and a public reader label in `data-spotcheck-for`. Readers can step through the relevant passages and comment on each one. See the [authoring instructions](https://github.com/arjunrajlaboratory/spotcheck/blob/main/docs/KEY_POINTS.md). All reader views are visible in the HTML.

[Setup and testing](https://github.com/arjunrajlaboratory/spotcheck)
