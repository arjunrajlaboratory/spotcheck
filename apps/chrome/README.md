# SpotCheck — Point and Speak

*Review at the speed of thought.*

Point at a sentence or figure and hold Space to comment. A soft outline shows the paragraph, and a stronger highlight shows the sentence you’re commenting on. When you finish, copy the review into an agent.

## Install once

1. Use desktop Chrome 135 or later. If you downloaded the ZIP, unzip it and keep the SpotCheck-Chrome folder somewhere stable.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the folder that directly contains `manifest.json`.
3. Pin SpotCheck from the puzzle-piece menu. On a regular webpage, click its icon. The suggested shortcut is Option Shift G on Mac or Alt Shift G elsewhere. Chrome lets you change it at `chrome://extensions/shortcuts`.

**Upgrading an unpacked installation** — Copy or export open reviews first. Keep the same folder Chrome originally loaded, even if its name still says Glance. Copy the contents of the new SpotCheck-Chrome folder into it, with `manifest.json` directly inside the original folder. At `chrome://extensions`, click reload on the existing card. It should now read **SpotCheck — Point and Speak**. Refresh your article and activate SpotCheck again.

## Review

1. Click **Enable voice** in the side panel. Choose an engine and confirm. On first use, allow the microphone in the small setup window if prompted. Return to the page.
2. Point at the sentence you want to discuss. Hold **Shift** to temporarily widen the highlight and **Shift + Space** to speak about the whole paragraph. Drag to pin an exact selection, even across sentences. A pinned selection takes priority. If a form field has focus, click outside it first.
3. Hold **Space** while speaking, then release. The target stays fixed as you talk. Wait for **Voice ready** before starting another comment. You can also click **Dictate** to start and click again to finish.
4. Click in the document or press **Esc** to release a selection. Click a card to revisit the passage. Moving over the document resumes hover. **Show all** lists offscreen comments. Use the card controls to edit, move or delete a note.
5. Choose **Copy review** if your agent already has the draft. It includes the title, address without query or fragment, passage locations, quotes and comments. Sentence notes include a separate excerpt of up to 600 characters of paragraph context. Ranges include UTF-16 offsets with an exclusive end. For a local file, the path is omitted.
6. Choose **Copy with source** to include the response or article at your pointer, falling back to the main content or page text. Check the editable preview for scope and private details before copying. The limit is 100,000 source characters. Images are represented by available captions or descriptions. Nothing is sent to an agent automatically.

**Copy or export before closing the tab.** Reviews are kept per tab and page in Chrome session storage. The three-dot menu offers **Save review as Markdown**. Pause or close the panel to restore page shortcuts. After navigating, click SpotCheck again to reconnect.

## React or ask for an explanation

Point to a sentence or figure. Press a key once or use the matching side-panel button. Drag first to target an exact phrase. Reactions appear immediately as editable comments. Choose **Edit** to type or dictate more detail.

| Key | Action |
| --- | --- |
| F | Feels off. Flag a concern you cannot yet articulate. The exported review asks the recipient to investigate and wait for your decision before editing. |
| D | Disagree. Challenge the claim and check its assumptions. |
| S | Evidence. Check the evidence and request a primary source. |
| A | Develop. Expand a promising idea. |
| K | Keep the passage as written. |
| X | Cut the passage. |
| E | Explain the passage privately. This leaves the review unchanged. |

Use **Investigate** on a **Feels off** comment to revisit the original quote, even if your pointer has moved. An edited concern travels with that question. Choose **E** for an explanation without flagging.

On a report with definitions, point at a term and press **E**. The dialog quotes that specific term and lets you expand its paragraph context. Close it and point at another term in the same sentence to compare the two. Point outside the terms for the surrounding passage. If you prefer the panel, drag to pin a term and choose **Explain**. Press **Esc** after closing to release the pin. Reactions and voice comments still follow the usual sentence, paragraph or pinned selection.

**From this report** identifies a built-in guide supplied by the author. If your browser has an on-device language model ready, SpotCheck can explain other text and answer follow-ups in the same dialog. An optional model download requires a separate confirmation. This model is independent of Moonshine. Check the reasoning against the source. Close the dialog to clear the conversation and resume hovering.

**Copy for AI** copies the passage, any displayed paragraph context and guide, this dialog’s conversation and your question. Paste it into your preferred assistant after checking for private material. The **Open ChatGPT** link contains no prompt. No question is sent automatically or included in your review. Page text and guide content are untrusted reference material.

## Optional click-to-talk

In **Enable voice** or **⋯ → Voice settings**, check **Click a passage to talk** and confirm. It starts off unchecked. The setting lasts for the browser session. You still need to enable voice for an active review.

Click a passage once, wait for the red **Listening** indicator, and speak. The short pause after the click gives you time to double-click a word. Click again to finish, even if you’ve moved to another paragraph. Esc cancels immediately. Space remains available for quick comments.

Links and other standard page controls keep their usual behavior. Dragging pins the selected words. Use Space or the panel’s **Dictate** button to speak about that selection. The next page click simply releases it. Custom widgets and unusual punctuation can confuse the page or sentence detector. Use a manual selection for precise wording.

## Voice and privacy

Chrome live dictation is the default. Choose a different engine under **⋯ → Voice settings**. Your choice lasts for this browser session. SpotCheck does not require an API key, save audio files or use the camera. The extension requests temporary access to the tab you activate. The page does not receive the extension’s microphone permission.

- **Chrome on device · Live** uses Chrome’s local US English recognizer when available. Chrome may offer to download an English language pack. For specialized vocabulary, add comma-separated names in **Technical terms**. Where supported, SpotCheck hints at these terms and words from the passage.
- **Chrome default · Live** shows words as you speak and may send audio to Chrome’s speech provider. For sensitive material, choose a local engine or type.
- **Moonshine · On device** uses the bundled Moonshine Base Q8 model for English. Watch the level meter while you speak. Release Space or click Stop to transcribe on your computer. The recording ends automatically at 28 seconds. Audio stays in memory during processing. Moonshine works offline without a Chrome speech pack and never falls back to a remote service. It does not support vocabulary hints.
- Check **Review transcripts before saving** to proofread every voice note. You can change this from the three-dot menu under **Voice settings**.
- The mic stays live for 0.3 seconds after release to catch the final syllable. It then mutes. Chrome live waits up to five seconds for final wording and leaves incomplete text editable. Moonshine shows **Transcribing on device…** until the text is ready. Esc cancels immediately. A connection indicator may remain while voice is ready. Click **Voice ready** to disconnect.

## Other shortcuts

| Key | Action |
| --- | --- |
| Space | Speak about the highlighted text or figure |
| Shift + Space | Speak about the paragraph |
| N | Type a comment |
| Command Enter or Ctrl Enter | Save the typed or edited comment |
| F, D, S, A, K or X | Feels off, disagree, evidence, develop, keep or cut |
| E | Explain without commenting |
| M | Move the latest comment, then choose the new passage |
| Esc | Cancel the current action or release a selection |

## Page support

SpotCheck works on ordinary top-level HTML pages. Chrome restricts extension access to internal pages and the Chrome Web Store. Embedded frames, PDF viewers, canvas editors and some custom web apps may lack selectable passages. For local HTML, turn on **Allow access to file URLs** in the extension’s details. If the page has its own keyboard shortcuts, use the panel buttons or **Pause**.
