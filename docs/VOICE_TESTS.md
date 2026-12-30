# Live dictation checks for SpotCheck

This is a manual test plan. Use real mouse and keyboard input, a real microphone and the synthetic article. The automated tests use simulated recognition, tracks and timers. They can catch lifecycle bugs but cannot measure speech accuracy, device latency or Chrome’s actual permission prompts.

For a short smoke test, run V1, V3, V5 and V8. For a release, run the full plan on both surfaces. Mark unavailable cases **Blocked** and record why. Only mark a case **Pass** after observing the expected result.

## Prepare two independent runs

Use a disposable Chrome profile, a quiet room and harmless test phrases. Keep other people’s voices, private reports and real identifiers out of the test. Use the same input device, distance and speaking pace across runs. Leave system-wide microphone permissions and other sites’ settings alone.

From the repository root, install and build once. The optional third command creates a separate web review copy. Choose another output name if that file already exists.

```sh
npm ci
npm run build
node packages/web/bin/spotcheck-embed.mjs examples/stress-test.html examples/voice-review.html
python3 -m http.server 8765 --bind 127.0.0.1 --directory examples
```

| Run | Open | Start and configure |
| --- | --- | --- |
| Extension | [Bare fixture](http://127.0.0.1:8765/stress-test.html) | At `chrome://extensions`, use **Developer mode → Load unpacked** and choose `apps/chrome/dist`. Click the SpotCheck toolbar icon on the bare fixture. Reconfigure under **⋯ → Voice settings**. |
| Embedded web reviewer | [Review copy](http://127.0.0.1:8765/voice-review.html) | Close the extension panel first. Choose **Review** on the page. To change options, click **Voice ready** to disconnect, then **Enable voice**. |

Use one reviewer at a time. Pick a paragraph with two sentences. Call its second sentence **A** and a different paragraph **B**. Write down both opening phrases. Click outside input fields before testing Space. Begin with **Click a passage to talk** and **Review transcripts before saving** unchecked.

For live tests choose **Chrome on device · Live** in the extension or **On-device dictation** on the web when available. Allow a US English language pack download only if desired. **Chrome default** in the extension and **Browser default** on the web may send audio to the browser’s transcription provider. Run that branch only if you agree to that processing. Never switch engines to work around a local-only requirement.

## Permissions and isolation

| Case | Action | Pass condition |
| --- | --- | --- |
| V1 · First use | Open the reviewer, hover and type a test note with **N**. Then choose **Enable voice**, select the engine and confirm. In the extension’s setup window choose **Allow microphone** if prompted. Grant access. | Opening and typing make no mic request. Voice setup reaches **Voice ready**. The extension asks under its own identity. The embedded copy asks for the local site. Neither asks for camera access. |
| V2 · Denial | In a fresh test profile or after resetting just the relevant permission, deny access. Dismiss setup, type and save a note. Retry after granting that origin access. | Denial produces guidance, no recording and no blank comment. Typing works. Retry reaches **Voice ready** without reinstalling SpotCheck. |
| V3 · Reuse | Speak five separate notes on A and B, waiting for **Voice ready** between notes. Say “purple umbrella” between two notes, at least one second after the first finishes. | The active session reuses permission. There is no prompt per note, no extra card and no “purple umbrella” in either transcript. A browser mic indicator may persist while the input is connected and muted. |
| V4 · Revocation | With voice ready, revoke only the test site’s or test extension’s microphone permission using Chrome’s controls, if available. Reload if Chrome requests it. Try another note. | Permission loss prevents further capture until reauthorized. No silent reconnection, stray note or endless retry. If Chrome ended the input during speech, check any remaining partial text before saving. |

## V5 · Reproduce clipped final words

Point at A. Hold **Space**, wait for **Mic live**, speak naturally, and release on the last syllable. Repeat each sentence twice with immediate release and twice with a one-second pause before release. Alternate the two timings. This produces six immediate trials and six controls per engine.

| Read aloud | Score the ending |
| --- | --- |
| “Please move this sentence to the next paragraph.” | next paragraph |
| “The blue marker belongs in the bottom left.” | bottom left |
| “Keep the heading and delete the final word.” | final word |

For each trial, compare the **saved** text with what you said. Ignore punctuation and capitalization. Record missing or substituted final words separately from mistakes earlier in the sentence. Check that just one note appears on A. If the result stays editable, log a draft before saving or canceling it.

For the two live engines, a normal release allows about **300 ms** for the last sound, then mutes input while waiting up to **five seconds** for final text. **Finishing…** may flash briefly. In a responsive foreground tab, investigate any run still stuck after six seconds. An incomplete transcript should remain editable. Silence should never create an empty card.

A complete result retains both ending words in all 12 trials. Report each miss. If immediate release loses endings more often than the delayed control, rerun on the same device and engine. This comparison helps distinguish release timing from general recognition quality.

## Finalization and adversarial input

| Case | Action | Pass condition |
| --- | --- | --- |
| V6 · Draft | Turn on **Review transcripts before saving**. Dictate “Please change green to blue.” Edit “blue” to “orange” and save. Repeat and cancel. | No card appears before **Save**. Exactly one edited card remains. Cancellation adds nothing. Turn the option off again. |
| V7 · Target lock | Start on A, move onto B while speaking, then release. Repeat with **Shift + Space** over A. Finally drag across three words and use Space. | The three quotes identify A, its entire paragraph, then the chosen words. The pointer can move during speech. A click releases a pinned selection. **Copy review** preserves each quote and its own comment. Inspect in a local text editor. |
| V8 · Cancel | While speaking, press **Esc** before releasing Space. Repeat with Esc immediately after release during **Finishing…**. Wait six seconds each time. | Live speech stops immediately. No late card, stale text in the next note or extra comment appears. If the note had already saved before Esc, repeat while still finishing. |
| V9 · Rapid holds | Tap Space silently. Then hold it through key repeat while saying “Only one note.” Release and immediately tap again while finishing. Try **K**, **X** and **S** while talking. | No blank, duplicate or quick-action cards. The second press during finalization leaves the first transcript intact. A fresh hold works when ready. |
| V10 · Competing gestures | Enable **Click a passage to talk**. Click A, wait for **Listening**, press and release Space, move to B and click to stop. Then try a fast double-click, a drag, a link, and typing spaces in a text field. | A owns the single note. Space neither starts a second session nor ends the click session. Selection, navigation and text entry keep their normal behavior and do not start recording. |
| V11 · Focus and tabs | During a Space hold, switch to a different app and release there. Repeat using click mode and **Dictate**. Then switch to another tab during a hold and return. | Focus loss stops capture promptly. A final result may finish on the original target. No words spoken in the other app or tab enter a note, and nothing starts automatically on return. Re-enable if disconnected. |
| V12 · Teardown | While recording, choose **Pause**. Resume. Repeat by closing the extension panel or leaving the web page. | Capture ends. Resume or reopening requires deliberate voice activation. Space retains its usual behavior while paused. Copy any notes you need before leaving the page. |

## Engine and device checks

- **V13 · Technical vocabulary.** In Chrome’s local live mode, say “Label the control image with chromatin and SOX10.” Run three times. In the extension, add `chromatin, SOX10` under **Technical terms** and repeat. An application embedding the web package can pass `terms: ['chromatin', 'SOX10']` to `enableReview`. The stock web panel has no vocabulary field. Record exact spellings and the number correct before and after. Hints are model-dependent. An unsupported hint should leave a usable retry or typed fallback.
- **V14 · Offline.** With the English pack installed and the page loaded, repeat V5 once on an isolated test machine without internet access. Keep localhost available. Expect local recognition to work or explain its unavailability without choosing a remote service. If testing browser default, accept a valid result or a clear network error with no invented card. Reconnect and retry. A web page’s offline simulator alone cannot establish whether a browser speech service uses the network.
- **V15 · Lost input.** If a spare removable test microphone is available, disconnect it while dictating. Observe the warning and whether any partial text is editable. Reconnect and enable voice again. Pass if capture stops, partial words never silently become a completed note, and the next recording works. Skip this test on shared equipment.
- **V16 · Stuck recording.** With live dictation in the extension, use **Dictate** and leave the foreground tab focused. With a stopwatch, read harmless text continuously for up to 90 seconds without pressing **Stop**. The shared controller requests an immediate stop at 90 seconds, with up to five further seconds for finalization. Verify live capture ends and the UI settles. A recognizer that ends earlier leaves watchdog coverage **Blocked** in this live run. If capture persists, press Esc, disconnect and log a failure. The fake-clock test checks the exact timer independently.

## V17 · Moonshine in the Chrome extension

1. Start a new session. Confirm that a live Chrome engine is selected initially. Choose **Moonshine · On device**. Enable voice and wait for **Voice ready**. Check that there is no language pack prompt or vocabulary field for this engine.
2. Hold Space over A and say “Move this to the next paragraph.” The meter and timer should move while you speak. Release on the last syllable. Expect **Transcribing on device…**, followed by one complete comment. Immediately after **Voice ready**, repeat over B with a different sentence. Alternate for five notes without reloading. Confirm that the passage, text and ending match on every note. Repeat V5 for the timing comparison. Moonshine allows up to 45 seconds for local inference.
3. Repeat V6–V12. Also read continuously using **Dictate** for 30 seconds. Check for an automatic stop at 28 seconds, one result, and no text leaking into a fresh note. A silent input with zero signal should show an error and create no card.
4. With the installed extension and fixture already loaded, repeat two notes offline. Disconnect voice. In a separate throwaway copy of the extension, omit the decoder file in `local-v1/moonshine/onnx` and enable Moonshine. Expect a setup error and a usable text field. No other engine should start. Return to the complete installation.
5. Under **⋯ → Voice settings**, choose a live engine you are comfortable using. Confirm that interim words can appear again, and that no Moonshine timer or late result survives the switch.

For a separate offline model check after building, run `node tests/moonshine-smoke.mjs /path/to/sample.wav "expected words"` with a non-sensitive 16 kHz mono PCM16 WAV clip. This runs the packaged worker twice with local files and prints the results in the terminal. The optional second argument is a case-insensitive regular expression. This check bypasses the microphone and Chrome UI.

## Record results and clean up

Use one row per trial. Keep the log local and omit real document text, audio and account information.

| Case / trial | Build, Chrome, OS, input | Surface / engine | Target / gesture | Release timing | Observed ending or error | Card count change / draft | Ready after | Pass, Fail or Blocked |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V5 / 1 | | | A / Space | Immediate | | | | |

For each failure, record the smallest sequence that reproduced it and how often it occurred. Flag unexpected capture, a wrong target or a comment saved after cancellation immediately. Keep recognition errors and interaction failures separate.

Choose **Voice ready** to disconnect, then **Pause**. Close the test tabs, restore any test-only permissions you changed and stop the local server with **Ctrl+C**. Confirm no SpotCheck input remains active.

For automated coverage run `npm test` from the repository root. The voice unit tests exercise simulated permissions, recognition events, mute timing and the watchdog. The panel tests exercise synthetic UI events. Passing these tests leaves the live-device checks above outstanding.
