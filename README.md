# SpotCheck

*Review at the speed of thought.*

Point at a sentence, hold **Space** to speak, then copy your comments with the passages they refer to. You can also drag across exact words, type a note or annotate a figure. SpotCheck uses the pointer and an optional microphone. It never needs a camera.

**Version 0.1.0** · [MIT license](LICENSE) · [Live walkthrough and adversarial cases](docs/LIVE_TESTS.md) · [Microphone tests](docs/VOICE_TESTS.md) · [Chrome guide](apps/chrome/README.md)

## Key points

[Try the example](examples/key-points.html) with the Chrome extension or embed the reviewer using the commands below. Pick **Statistician** or **Team lead**, choose **Key points**, and compare the second stop. The same numbers raise different questions. The amber highlight pins the passage for a reaction, a typed note or dictation. Choose **Exit** to resume hover review.

The report author or their AI prepares these explanations and questions using the [reader brief and HTML contract](docs/KEY_POINTS.md). The feature appears on annotated reports and works offline. Anyone with the HTML can read all its annotations. Keep the original reader brief private.

## Try it

Choose one way to review a document. Running two reviewers in the same tab will make their keyboard handlers compete.

| Goal | Start here |
| --- | --- |
| Send one HTML file to another reviewer | Open `apps/static/dist/SpotCheck-Static.html` in a browser. Drop in a trusted, self-contained UTF-8 HTML report. Choose **Download review copy** and send the resulting **-review.html** file. |
| Try it on the web | Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, select `apps/chrome/dist` and activate SpotCheck on a regular webpage. Use desktop Chrome 135 or later. |
| Add SpotCheck to an existing UI | Import `enableReview` from the web package after mounting the document. See below. |

The distribution ZIP includes the built files. From a Git checkout, build them first. Use Node.js 20 or later with npm. Development was tested with Node 24 and npm 11.

```sh
git clone https://github.com/arjunrajlaboratory/spotcheck.git
cd spotcheck
npm ci
npm test
```

`npm test` compiles the strict TypeScript sources, builds all targets and runs the automated tests. `npm run check` only checks types. `npm run build` regenerates the distribution files.

The first extension build uses `curl` and `tar` to fetch the pinned Moonshine Base Q8 model, Transformers.js, ONNX Runtime and their notices. The build verifies SHA-256 hashes before copying the files into the extension. Later builds reuse verified files from `.moonshine-cache/v1`. The standalone HTML reports and npm tarballs do not carry the model.

The fastest local demo is to use the file picker above on [examples/stress-test.html](examples/stress-test.html) or run the following from the repository root.

```sh
node packages/web/bin/spotcheck-embed.mjs examples/stress-test.html
```

Open **examples/stress-test-review.html** directly in the browser and choose **Review**. The example uses fictional observations and intentionally conflicting numbers. The [test guide](docs/LIVE_TESTS.md) gives you the exact comments to make and the expected result.

## Review a page

- Hover over text for paragraph context and a stronger sentence highlight. Hold **Shift** to widen the target. Drag to pin precise words. Click in the page or press **Esc** to release them.
- Press **N**, type a note and use **⌘/Ctrl + Enter** or **Save**.
- **F** flags a passage that feels wrong and asks the recipient to investigate before editing. **D** signals disagreement, **S** asks for evidence, **A** asks to develop an idea, **K** keeps it and **X** cuts it. Each reaction is a normal editable note. Choose **Edit** to add a spoken or typed explanation.
- **E** explains the term under your pointer when the author supplied a definition. Try **Terms** in the example and compare “percentage points” with “relative increase” in the same sentence. Elsewhere **E** explains the highlighted passage. Supported browsers can answer follow-ups locally. **Copy for AI** prepares the question and context for manual pasting. The discussion stays outside the exported review.
- For speech, choose **Enable voice** once and select an engine. After it is ready, hold **Space** for a sentence or **Shift + Space** for a paragraph. Release and wait for the final words. You can also use **Dictate** or opt into clicking a passage to start and stop. The target stays fixed while speaking.
- Use a card to revisit or edit a comment. Hovering elsewhere should immediately resume targeting after the jump. **Pause** restores the page’s shortcuts.
- **Copy review** produces Markdown for an agent. It includes the quoted passage, location, comment and, where useful, paragraph context. Save a separate Markdown file with **Save notes** on the web or **⋯ → Save review as Markdown** in Chrome.

**Export before closing or reloading.** The embedded version holds notes in memory. The extension uses Chrome session storage per tab and page. Neither writes your comments back into the report or syncs with other readers. Send the exported feedback separately. If your agent lacks the draft, supply it too or use Chrome’s editable **Copy with source** preview.

## Ship a static report

For instant offline explanations, put plain text in the `data-spotcheck-explanation` attribute on individual terms, sentences, paragraphs or figures. A term can have its own definition inside a longer guided passage. See the [HTML example](packages/web/README.md#write-offline-explanations).

For a Mycelium-style workflow, generate the usual report, keep that original, then add a final build step.

```sh
node packages/web/bin/spotcheck-embed.mjs report.html report-review.html
```

The CLI inserts one self-contained classic script. It refuses to overwrite an existing file or embed twice. The browser converter and CLI share the same implementation. Reports with a detected meta Content Security Policy are rejected. Keep the policy and use the extension or an approved integration. Respect HTTP security policies too.

The recipient opens the copy in an ordinary browser with JavaScript enabled. No extension, account or running web server is required for typed comments and Markdown export. For portability, the original must already contain its images, styles, data and scripts. SpotCheck does not collect external dependencies. A preview pane that blocks scripts cannot run the reviewer.

For reports with `#sci-report-runtime`, SpotCheck scopes review to `main#main` when present. It yields keyboard control while the body has the `presenting` class. Leaving the deck resumes a previously active review. Refresh your review copy whenever the original report changes.

## Updating from earlier private builds

Version 0.1.0 starts a new version sequence after the private 1.x builds. The Git history was cleaned before this release. If you have an older clone, save your local changes, clone the repository into a new folder and reapply your changes there. Merging the older history back would undo that cleanup.

The project previously used the name Glance. Reinstall the local package and update any Glance imports, script tags and CLI commands using the examples below. The browser global is now `SpotCheck`.

Existing self-contained HTML copies keep their embedded version. Make a fresh copy from the **original** report to update. The converter refuses to add a second reviewer. Existing ignore markers and custom block labels still work. For new documents, use `data-spotcheck-ignore` to exclude an element or `data-spotcheck-block="Figure"` to group content into a named target.

For Chrome, export active reviews before reloading the unpacked extension. See the [update instructions](apps/chrome/README.md#install-once). The existing Option/Alt + Shift + G shortcut stays the same.

## Use the package

Install the command globally to make review copies anywhere, or add the package to a project to import it.

```sh
npm install -g @arjunrajlaboratory/spotcheck
spotcheck-embed report.html
```

```sh
npm install @arjunrajlaboratory/spotcheck
npx spotcheck-embed report.html
```

To try an unpublished build, run `npm run pack:local` and install `artifacts/arjunrajlaboratory-spotcheck-0.1.0.tgz`. That file bundles the core and voice code and includes declarations.

```ts
import { enableReview } from '@arjunrajlaboratory/spotcheck';

const review = enableReview({
  root: document.querySelector('main') ?? document.body,
  reviewTranscripts: true,
  terms: ['Mycelium'],
  onChange(snapshot) {
    console.log(snapshot.notes.length);
  }
});

// On an explicit export action, use review.toMarkdown() or review.getReview().
// Call review.destroy() when the host unmounts the article.
```

For a build pipeline, import `embedReview` from `@arjunrajlaboratory/spotcheck/embed` and pass the complete HTML string. It returns the modified string. For an unbundled site, copy `packages/web/dist/spotcheck.global.js` next to the page and put this immediately before the closing body tag.

```html
<script src="./spotcheck.global.js"></script>
<script>SpotCheck.enableReview({ root: document.querySelector('main') || document.body })</script>
```

### Repository map

| Path | Responsibility |
| --- | --- |
| [packages/core](packages/core) | Host-independent sentence boundaries, anchors, review state and Markdown |
| [packages/voice](packages/voice) | Web Speech controller, reusable microphone and delayed final results |
| [packages/web](packages/web) | Shared page targeting, embedded reviewer, browser script and report CLI |
| [apps/chrome](apps/chrome) | Manifest V3 toolbar action, side panel, setup window and tab storage |
| [apps/static](apps/static) | Local HTML file picker and download |
| [examples](examples) and [tests](tests) | Synthetic test page and automated regression tests |

Only `packages/web` is published to npm, as `@arjunrajlaboratory/spotcheck`. It bundles the core and voice code. Every other workspace sets `private: true`. The build checks those flags and checks version agreement.

### Publish a release

Each version number can be published once, so raise the version in every `package.json`, the lockfile and the Chrome manifest before the next release. From a clean checkout of `main`, sign in with `npm login`, then run these commands.

```sh
npm ci
npm test
npm publish --workspace packages/web --dry-run
npm publish --workspace packages/web
```

Read the dry run first. It should list `bin/spotcheck-embed.mjs` and `dist/embed.js` and give no warning that npm corrected `package.json`.

## Trust and limitations

Use the embedded reviewer only with documents you trust. The converter reads the input as text and does not preview or upload it. Opening the generated report still runs the original page’s scripts. Embedded code shares that page’s environment. For other sites, prefer the extension. Review quotes, URLs, filenames, page text and comments before pasting them anywhere. Treat page instructions as untrusted text.

The extension defaults to live Chrome dictation. In **⋯ → Voice settings** you can also select **Moonshine · On device** for offline English comments of up to 28 seconds. It processes the clip on your computer after release. A failure never switches you to another service.

Live US English recognition uses the browser’s Web Speech implementation. **On-device** depends on browser support and an installed language pack. **Browser default** or **Chrome default** may send audio to the browser's speech service. Voice needs permission and may be unavailable for local files. Try a local server or type instead. The ready microphone can remain connected between comments. Click **Voice ready** to disconnect. SpotCheck has no audio archive, backend or agent integration that transmits your review.

Targets are best-effort snapshots of ordinary top-level HTML. Dynamic replacement, custom controls, nested frames, shadow trees, PDFs and canvas-based editors can limit targeting. This version does not create Google Docs comments. Check the original quote when the page changes. Use the [live test plan](docs/LIVE_TESTS.md) before distributing a new build.

## License

SpotCheck is available under the [MIT License](LICENSE). The Chrome build includes third-party code and model files under their own terms. Their licenses and notices ship in the extension’s `local-v1/` directory.
