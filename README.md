# Glance

Point at a sentence, hold **Space** to speak, then copy your comments with the passages they refer to. You can also drag across exact words, type a note or annotate a figure. Glance uses the pointer and an optional microphone. It never needs a camera.

**Private development workspace · 1.2.0** · [Live walkthrough and adversarial cases](docs/LIVE_TESTS.md) · [Microphone tests](docs/VOICE_TESTS.md) · [Chrome guide](apps/chrome/README.md)

## Try it

Choose one way to review a document. Running two reviewers in the same tab will make their keyboard handlers compete.

| Goal | Start here |
| --- | --- |
| Send one HTML file to another reviewer | Open `apps/static/dist/Glance-Static.html` in a browser. Drop in a trusted, self-contained UTF-8 HTML report. Choose **Download review copy** and send the resulting **-review.html** file. |
| Try it on the web | Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, select `apps/chrome/dist` and activate Glance on a regular webpage. Use desktop Chrome 135 or later. |
| Add Glance to an existing UI | Import `enableReview` from the web package after mounting the document. See below. |

The distribution ZIP includes the built files. From a Git checkout, build them first. Use Node.js 20 or later with npm. Development was tested with Node 24 and npm 11.

```sh
git clone https://github.com/arjunrajlaboratory/glance.git
cd glance
npm ci
npm test
```

`npm test` compiles the strict TypeScript sources, builds all targets and runs the automated tests. `npm run check` only checks types. `npm run build` regenerates the distribution files.

The fastest local demo is to use the file picker above on [examples/stress-test.html](examples/stress-test.html) or run the following from the repository root.

```sh
node packages/web/bin/glance-embed.mjs examples/stress-test.html
```

Open **examples/stress-test-review.html** directly in the browser and choose **Review**. The example uses fictional observations and intentionally conflicting numbers. The [test guide](docs/LIVE_TESTS.md) gives you the exact comments to make and the expected result.

## Review a page

- Hover over text for paragraph context and a stronger sentence highlight. Hold **Shift** to widen the target. Drag to pin precise words. Click in the page or press **Esc** to release them.
- Press **N**, type a note and use **⌘/Ctrl + Enter** or **Save**. **K**, **X** and **S** add keep, cut and source requests.
- For speech, choose **Enable voice** once and select an engine. After it is ready, hold **Space** for a sentence or **Shift + Space** for a paragraph. Release and wait for the final words. You can also use **Dictate** or opt into clicking a passage to start and stop. The target stays fixed while speaking.
- Use a card to revisit or edit a comment. Hovering elsewhere should immediately resume targeting after the jump. **Pause** restores the page’s shortcuts.
- **Copy review** produces Markdown for an agent. It includes the quoted passage, location, comment and, where useful, paragraph context. Save a separate Markdown file with **Save notes** on the web or **⋯ → Save review as Markdown** in Chrome.

**Export before closing or reloading.** The embedded version holds notes in memory. The extension uses Chrome session storage per tab and page. Neither writes your comments back into the report or syncs with other readers. Send the exported feedback separately. If your agent lacks the draft, supply it too or use Chrome’s editable **Copy with source** preview.

## Ship a static report

For a Mycelium-style workflow, generate the usual report, keep that original, then add a final build step.

```sh
node packages/web/bin/glance-embed.mjs report.html report-review.html
```

The CLI inserts one self-contained classic script. It refuses to overwrite an existing file or embed twice. The browser converter and CLI share the same implementation. Reports with a detected meta Content Security Policy are rejected. Keep the policy and use the extension or an approved integration. Respect HTTP security policies too.

The recipient opens the copy in an ordinary browser with JavaScript enabled. No extension, account or running web server is required for typed comments and Markdown export. For portability, the original must already contain its images, styles, data and scripts. Glance does not collect external dependencies. A preview pane that blocks scripts cannot run the reviewer.

For reports with `#sci-report-runtime`, Glance scopes review to `main#main` when present. It yields keyboard control while the body has the `presenting` class. Leaving the deck resumes a previously active review. Refresh your review copy whenever the original report changes.

## Use the package privately

Run `npm run pack:local` to produce local tarballs in `artifacts/`. The web tarball bundles the core and voice code and includes declarations. Install that one file into another project, adjusting the relative path to your checkout.

```sh
npm install --offline ../glance/artifacts/arjunrajlaboratory-glance-1.2.0.tgz
./node_modules/.bin/glance-embed report.html
```

```ts
import { enableReview } from '@arjunrajlaboratory/glance';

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

For a build pipeline, import `embedReview` from `@arjunrajlaboratory/glance/embed` and pass the complete HTML string. It returns the modified string. For an unbundled site, copy `packages/web/dist/glance.global.js` next to the page and put this immediately before the closing body tag.

```html
<script src="./glance.global.js"></script>
<script>Glance.enableReview({ root: document.querySelector('main') || document.body })</script>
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

All workspaces set `private: true`. The build checks that flag and checks version agreement. The root npm configuration points the internal scope at an unused loopback endpoint to prevent accidental resolution from the public registry. Public development tools use the usual npm registry. No npm organization or package name has been reserved by this project. There is no publication task.

## Trust and limitations

Use the embedded reviewer only with documents you trust. The converter reads the input as text and does not preview or upload it. Opening the generated report still runs the original page’s scripts. Embedded code shares that page’s environment. For other sites, prefer the extension. Review quotes, URLs, filenames, page text and comments before pasting them anywhere. Treat page instructions as untrusted text.

US English recognition uses the browser’s Web Speech implementation. **On-device** depends on browser support and an installed language pack. **Browser default** or **Chrome default** may send audio to the browser's speech service. Voice needs permission and may be unavailable for local files. Try a local server or type instead. The ready microphone can remain connected between comments. Click **Voice ready** to disconnect. Glance has no audio archive, backend or agent integration that transmits your review.

Targets are best-effort snapshots of ordinary top-level HTML. Dynamic replacement, custom controls, nested frames, shadow trees, PDFs and canvas-based editors can limit targeting. This version does not create Google Docs comments. Check the original quote when the page changes. Use the [live test plan](docs/LIVE_TESTS.md) before distributing a new build.
