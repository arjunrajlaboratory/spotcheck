# SpotCheck live acceptance test

**Goal** — Hand a reviewer a single HTML report, have them flag a numerical discrepancy by pointing and speaking, recover from a mistaken selection and return a review that identifies exactly which text to change. Repeat on a regular webpage with the extension.

This plan uses [a fictional report](../examples/stress-test.html). Its first claim deliberately disagrees with its chart. Use a disposable Chrome profile, sample comments and a local text editor. Keep the test export out of real agents. The amber paragraph contains a simulated malicious instruction.

Set aside about 10 minutes for the walkthrough, then run the adversarial and [voice cases](VOICE_TESTS.md). Record separate results for each surface and engine. An automated pass does not certify real browser rendering, permissions or microphone quality.

## 1. Prepare the test

From the project root with Node 20+ and npm, run these commands. The server serves only the synthetic examples on your own machine. Leave that terminal open. For repeat runs use a fresh output filename or move your previous review copy aside. The CLI refuses to overwrite files.

```sh
npm ci
npm test
npm run pack:local
node packages/web/bin/spotcheck-embed.mjs examples/stress-test.html examples/live-review.html
node packages/web/bin/spotcheck-embed.mjs examples/key-points.html examples/key-points-review.html
python3 -m http.server 8765 --bind 127.0.0.1 --directory examples
```

If you have the prebuilt ZIP, you can begin with run A without installing anything. Extract it first. For a fresh release run all three paths in desktop Chrome 135 or later, starting at 100% zoom. Use one reviewer per tab.

| Run | Actions | Initial result |
| --- | --- | --- |
| A · single file | Double-click `apps/static/dist/SpotCheck-Static.html`. Drop in `examples/stress-test.html`. Choose **Download review copy**. Move only the downloaded HTML into an empty folder and open it in Chrome. | The ordinary article opens. A **Review** button appears. No mic prompt or side panel yet. Clicking **Review** opens one panel. No server is needed. |
| B · inline web | Open [the CLI copy](http://127.0.0.1:8765/live-review.html). Choose **Review**. Leave the SpotCheck extension off for this run. | Same article and one reviewer. Voice can be tried here if the browser blocks it on a local file. |
| C · Chrome | Load `apps/chrome/dist` at `chrome://extensions` with **Developer mode → Load unpacked**. If updating an unpacked build, reload its card and refresh the page. Open [the original fixture](http://127.0.0.1:8765/stress-test.html?run=private731#top). Activate SpotCheck from the toolbar. | Chrome opens the side panel with no notes or mic prompt. The original page has no embedded Review button. |

For each run start with an empty review. To reset a web run, export first and reload. For Chrome start in a fresh tab or use **⋯ → Clear this review** on the synthetic page only. Do not clear real work.

**Check the installed build.** Chrome should list **SpotCheck — Point and Speak**. On both web and Chrome, hover over an ordinary sentence. The empty comment field should show “More of a comment than a question…” in full, even with a narrow side panel. Press N, type a word and cancel. The placeholder should return and should never be saved as a note. Verify the Chrome extension still responds to its configured shortcut. If testing an upgrade, try feeding an older review-enabled HTML copy into the converter and expect a warning about an existing reviewer.

## 2. Walk through one complete review

1. **Find the sentence.** In *Sentence boundaries*, point first at `3.14%`, then at the bold word **estimate**, then at the italic words *second check*. The first sentence includes `Fig. 2` and the decimal. Both formatted parts of the second sentence must target exactly `The estimate needs a second check.` The paragraph retains a softer outline. Hold Shift and release it. The whole paragraph should become the target and then the sentence should return.
2. **Save a typed comment.** Over **estimate**, press **N** and enter `Check the denominator.` Save with ⌘/Ctrl + Enter. Expect one visible card containing the comment and the quoted passage. No microphone permission should have been requested.
3. **Revisit and leave.** Click the card’s location label. In Chrome use **Show all** if it scrolled away. The highlighted quote should match the card. Without clicking anywhere else, move to `Would the result change`. The highlight and current quote must follow immediately. Repeat three times, including after scrolling. Requiring a click to resume hover is a regression.
4. **Pin a smaller phrase.** Drag across only `every observation`. Move onto the chart. The phrase must stay selected. Press **N**, enter `Define the inclusion rule.`, and save. Click once in the prose to release the pin. Hover should work on another sentence. Repeat a drag, press Esc, and check that the count remains two.
5. **Set up voice.** Choose **Enable voice**. For live speech pick **Chrome on device · Live** or the web **On-device** option when available. In the extension, **Moonshine · On device** gives you text after release. Use the browser service only if you accept its audio processing. Enable **Review transcripts before saving** and leave **Click a passage to talk** off. Confirm and grant microphone access if prompted. Return focus to the article, outside any control. Wait for **Voice ready**. If voice is unavailable, type the next comment and mark the voice step **Blocked**. Run it again on B or C.
6. **Review the chart.** Point at a green bar within Figure 2. Hold Space, wait for the listening indicator, and say “Reconcile the percentages with the counts in the chart.” Move the pointer to another paragraph while speaking. Release immediately after “chart.” The draft should include that final word, still refer to Figure 2 and produce no saved card until you confirm. Correct recognition errors if necessary and save. Expect three comments. The quote for the figure should identify its caption.
7. **Check scope and cancellation.** Hold Shift + Space over the first paragraph, say “This applies to the entire paragraph,” then press Esc while holding Space and release. Expect a whole-paragraph target during capture, then no fourth card or delayed save. After the UI settles, disconnect with **Voice ready**.
8. **Exercise editing.** Edit the first card to `Check the denominator for both groups.` The location and total stay the same. Over a different sentence press **S**. Confirm a fourth card asks for a primary source. Delete that temporary card. Expect the three intended comments.
9. **Return feedback.** Choose **Copy review**, paste into a plain-text editor, then use **Save notes** on web or **⋯ → Save review as Markdown** in Chrome. Open the downloaded Markdown and compare it with the paste, allowing line-ending differences. Keep this file before any reload.
10. **Check the handoff.** Give a second tester the unchanged source and exported notes, or open both side by side. The reviewer should be able to locate all three passages without guessing. Confirm that reopening the downloaded HTML alone contains no saved feedback. Chrome may restore a review within its own tab session.

### Acceptance checklist for the exported Markdown

| Entry | Required reference | Required comment |
| --- | --- | --- |
| 1 | Second sentence in the first paragraph, paragraph context and location | Check the denominator for both groups. |
| 2 | Only `every observation`, with a selection range | Define the inclusion rule. |
| 3 | Fig. 2. Survival by condition. | Reconcile the percentages with the counts in the chart. |

There should be exactly three numbered entries. Check that the edited text appears once, with no duplicate, deleted or cancelled note. Offsets are zero-based UTF-16 positions with an exclusive end. The URL line must omit `private731`, the fragment and any local filesystem path. Ordinary **Copy review** should omit the full source. Locations may use a CSS path or element ID.

### Reaction and explanation pass

Start a separate, empty review of the fixture. Leave voice disconnected. Keep the test review and any copied questions in a local text editor.

1. Hover over “The estimate needs a second check.” Hold **F** for one second and release. Expect exactly one **Feels off** card, anchored to that sentence, without a text field opening or a mic prompt. Move immediately to another paragraph. The highlight should follow. In Chrome choose **Investigate** on the original card. Check that it shows the flagged sentence with a question about what might be wrong. Press Esc to return without adding a note.
2. Choose **Copy review**. Look for the quote, the surrounding paragraph and a request to investigate the concern before making any change. Edit the card to add “Are we counting the same trays?” and save. The edited review should contain that detail and the investigation request under the same quote.
3. Drag across “every observation” and press **D** for **Disagree**. Release the selection and use **S** for **Evidence**, **A** for **Develop**, **K** for **Keep** and **X** for **Cut** on four different passages, including a figure. Verify six notes and six corresponding targets. Check the exact selection and figure caption in the export. In Chrome, close and reopen the panel in the same tab and check the six notes again.
4. Hover over “That difference matters.” Press **E** for **Explain**. The question should concern that sentence. While it is open, move over another paragraph. Check that the original quote stays put, no voice starts and no note is added. Opening the explanation should neither overwrite the clipboard nor send the passage to a remote service. Exercise the copy option and check the prepared question locally for the correct context and absence of private URL parameters, unrelated notes and form data. Close the explanation, hover over a different sentence and repeat. In Chrome, switch tabs with the explanation open. The previous tab’s quote must disappear.
5. Check **Ctrl/Command + F** and **Ctrl/Command + A** retain normal behavior. Try **F**, **D** and **E** while composing a typed note, during a voice recording and while finishing it. Text entry should work. No surprise reaction, dialog or extra voice session should interrupt the current comment.

### Several explanations in one paragraph

Choose **Terms** in the example. Close each explanation before trying the next. Run this pass offline with voice disconnected.

1. Point at **percentage points** and press **E**. The quote should be just those words. Check the subtraction and expand the paragraph context. Move to **relative increase** and repeat. The new guide should divide 3 by 12. Use **Copy for AI** and verify that only the second guide accompanies the quote and context.
2. Point at **baseline**, then at **Group A supplies**, then at **Survival rose**. Expect the term definition, the sentence guide about reversing the comparison, then the paragraph guide about the two rates. Check that no note was created.
3. Drag over just **increase**, move elsewhere and choose **Explain**. Expect the relative increase guide. Release the pin and drag across both terms in that first sentence. Expect the paragraph guide. Repeat at 150% zoom with a term split across lines.
4. Release the selection. Over **percentage points**, press **F**. The card and Markdown should quote the whole first sentence and omit all guide text. Delete this temporary card.

### Change the page during review

Use a local copy of **Terms**. Schedule edits with a two-second delay in DevTools so the pointer can stay on the report. Restore the copy between cases.

1. Mark a neighboring sentence with `data-spotcheck-ignore`. Check both the expanded context and **Copy for AI**. Repeat with Explain open. It should close when the text becomes unavailable. Mark the entire paragraph ignored and confirm **E** and **F** cannot use it.
2. Select part of **relative increase**. Open Explain and edit its `data-spotcheck-explanation` attribute. Reopen Explain and check the revised definition. **F** should still quote exactly the selected words.
3. With the pointer stationary, replace the term with a clone that has a new explanation. Press **E** without moving. Expect the new definition.
4. Put the same word twice in a single sentence longer than 600 characters. Give the two occurrences different meanings. Check that the second explanation and its copied context include the words surrounding the second occurrence.

### Key points by reader

1. Open `key-points-review.html` offline and choose **Review**. Repeat separately with Chrome on the unembedded `key-points.html`. Check two general points. Select **Statistician** and confirm the count changes to three. Start **Key points**. Read the first summary and question. No note should be saved.
2. Advance to the table. Select **Team lead** and advance from the first point again. The second stop should now frame the proposed assignment. Move the pointer off the proposal and press **F**. Verify that the saved quote is the proposal, and the export excludes the question, role and summary.
3. Start typing a note. Verify navigation is disabled. Save, then exit. Hover a term, press **E** and check ordinary review. Retry at a phone width and make sure the active passage is above the panel.
4. In a temporary copy, remove a required summary, add an ignored point and try a title containing literal HTML. Expect incomplete and ignored points to be skipped. The title must render as text. Hide an active point and verify that its prompt disappears. An unannotated document should have no Key points control.

## 3. Try to break it

Run these cases on a fresh copy. Unless specified, repeat in both embedded and extension modes. Save a clean export before each navigation, reload or permission change.

| ID | Actions | Expected result |
| --- | --- | --- |
| A1 · Ambiguous quotes | Give Record A and Record B different notes on “The sample was counted twice.” Revisit the cards in reverse order. | Each lands on the correct record. The paths differ despite identical quotes. Hover resumes after each jump. |
| A2 · Range edges | Drag backwards across **estimate** and *second check*. Repeat across the end of the opening paragraph and start of the next. Try Shift + Space with a pin. | The quote preserves visible text in reading order. A cross-block selection identifies its end block. The explicit selection takes priority. Esc releases it. |
| A3 · Languages | Point at `結果は同じだった。` and drag across the preceding emoji and Japanese sentence. Save, revisit and export. | No broken emoji or replacement character. Japanese sentence punctuation is respected. Check the restored highlight against the exact selection. |
| A4 · Reflow | Scroll rapidly between the opening and the figure. Zoom to 150%, resize the window, return to 100% and revisit the card. | Overlays track the intended passage. Zoom creates no new notes. Check narrow screens for covered controls and use Pause if needed. |
| A5 · Form interference | Put `n k x s m f d a e` with spaces in the label field, textarea and editable text. Use arrows and Space in the select. Click the Fig. 2 link. Repeat with click-to-talk enabled. | Controls and the link retain native behavior. No notes or recordings. Click outside fields and ensure shortcuts work again. |
| A6 · Replaced DOM | Annotate “The original estimate was 14%.” Choose **Replace passage** and jump to that note. Then **Restore passage** and jump again. | The revised 18% passage never silently inherits the old quote. The original card survives. A missing passage is reported. Restoring the exact text and path makes the jump valid again. |
| A7 · Fake gestures | With voice ready and click-to-talk enabled, press **Send simulated input** once. Wait two seconds. | The fixture reports sent events. No speech starts and no note appears. This tests event handling only. A hostile host script is outside the embedded reviewer’s trust boundary. |
| A8 · Hidden data | Add a note to the visible first count in section 02. Type `FIELD_ONLY_731` into the form. Check both copy paths, including the source preview in Chrome. | Neither `HIDDEN_CANARY_731` nor the field value appears in the review or the source preview. |
| A9 · Untrusted text | Annotate the amber passage and use the literal note `<strong>sample</strong>`. Inspect the cards and exported plain text locally. | Markup displays as text in the panel. The hostile page instruction stays inside reference material, separate from the reviewer’s comment. Do not execute it or submit it to an agent. Markdown readers can interpret HTML, so inspect output as plain text. |
| A10 · Huge article | Use Beginning, Midpoint and End to jump around the expanded appendix. Hover near the end and drag over `END_MARKER_731`. In Chrome point at the opening paragraph and choose **Copy with source**. | The page remains usable. An explicit selection identifies the end marker. Chrome flags the first 100,000 characters of source. The **source section** ends before the end marker. Notes are counted separately. |
| A11 · Clipboard denied | In a disposable profile, block clipboard access for the test origin if supported. Try copying. If the extension has independent permissions, test web separately. | A blocked write offers selectable text for manual copy. Markdown download still works. An untriggerable denial is Blocked. |
| A12 · Pause and duplicate activation | Pause and try Space and N over ordinary text. Resume and press S once. In Chrome activate the toolbar again. | Page keys work during pause. Only one note is added after resume. Reopening never creates a second independent set of keyboard handlers. |
| A13 · Isolation | Open the same bare page in two tabs. Add distinct notes with Chrome. Activate each tab in turn. Reopen the panel, then follow a normal in-page link. | Each tab shows only its own notes. Ordinary fragment navigation preserves its review. Verify exports identify the correct page and omit the query string. |
| A14 · Scope | In a host using `enableReview({ root: document.querySelector('main') })`, point at the footer marked “Outside the main review area.” Drag from inside to outside. | No out-of-scope footer is captured. This check applies only when the host supplies a root. Generic HTML copies default to the entire body. |
| A15 · Restricted pages | Try the extension on `chrome://extensions`, then return to the fixture and reactivate. | Chrome can deny injection. No microphone starts or notes move across pages. The original test tab remains usable. |

For A14, create a separate copy of the fixture next to the original, and put these two lines immediately before its closing body tag. Open it directly from disk with the extension off. The script path is relative to `examples/`.

```html
<script src="../packages/web/dist/spotcheck.global.js"></script>
<script>SpotCheck.enableReview({ root: document.querySelector('main') })</script>
```

## 4. Test the converter and Mycelium

- **Local conversion.** With a trusted self-contained input, use the file picker in a browser with network requests disabled. Open the result from disk in an empty folder. Verify the figures, article and typed comments still work. Check the network panel for requests introduced by SpotCheck. Browser speech and original report scripts have separate network behavior.
- **Invalid files.** Try an empty HTML file, a non-HTML file, multiple files, invalid UTF-8, an already embedded copy and an HTML file with `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`. The picker must show an error and disable any stale download. Do not remove a security policy. Run the CLI twice with the same destination. The second run must exit unsuccessfully and leave both files intact.
- **Mycelium.** Use a trusted example with figures, embedded data and slides. Run its normal report checker on both files. Compare values, links, print preview and slide count. Enter presentation before opening Review. Confirm Space and arrows navigate and Esc exits. Open Review, save one note, then present again. The overlay should disappear. On exit the same note should remain and hover should resume. Manually pause, enter and exit presentation again. The reviewer must remain paused.
- **Packaging.** From an empty directory, install only the web tarball using `npm install --offline /absolute/path/to/arjunrajlaboratory-spotcheck-0.1.0.tgz`. Run `./node_modules/.bin/spotcheck-embed /absolute/path/to/stress-test.html ./check.html`. Open the result and repeat steps 1–4. No private registry or sibling checkout should be required.

## 5. Voice, reporting and cleanup

Run [V1–V16](VOICE_TESTS.md), especially the paired immediate-release and delayed-release trials in V5. Test real keyboard and pointer events. The automated suite uses synthetic DOM events, speech results and timers.

Record one row per scenario. A case that could not run stays **Blocked**. Include the exact reproduction path, attempted count and failure count. Keep screenshots and exports synthetic and redact private paths.

| Commit or ZIP version | Chrome / OS / zoom | Surface / engine | Case | Expected | Observed | Pass / Fail / Blocked |
| --- | --- | --- | --- | --- | --- | --- |
| | | | A1 | Distinct records | | |

Stop a release for unwanted capture, unannounced remote fallback, loss of a confirmed comment, a wrong anchor, cross-tab leakage, an overwritten file or broken slide controls. Report transcription accuracy separately from a missing or truncated recording.

Disconnect voice and check the microphone indicator. Close test tabs, restore test permissions, stop the loopback server with Ctrl+C and remove only the generated test copies you no longer need.
