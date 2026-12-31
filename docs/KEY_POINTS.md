# Key points for a particular reader

A useful key point is a place where the reader’s judgment could change what happens next. In a report about shorter review times, a statistician might decide which comparison is fair. A team lead might decide whether to shift work. They need different passages, explanations and questions from the same report.

**SpotCheck 0.1.0** reads prepared annotations from HTML. **Mycelium integration** is a proposed authoring step. The report-writing agent can use the optional reader brief while it has access to the evidence. Browsing the prepared points works offline, requires no model and sends nothing to an AI.

## Try it

Open the review-enabled HTML and choose **Review**, or activate the Chrome extension on the original annotated report. Use one reviewer at a time. **Key points** appears when the document has eligible annotations.

Choose a reader view if available. Start **Key points** and step through the report. The panel explains the highlighted passage, why it matters and what decision it raises. Type, dictate or react to comment on that passage. Moving through the points alone leaves no feedback. Exit to resume ordinary hover review. **E** remains available for explanations independently.

## Try an existing report before integrating Mycelium

Give the report-writing agent the original HTML, this guide and the private web package. Include an optional reader brief in your message, using only information the agent is authorized to see. For a first run, ask it to do the following.

> Prepare a separate SpotCheck review copy for me using the instructions below. My decision is [decision]. I already know [background]. The part I am least sure about is [uncertainty]. Use only the supplied report and evidence. Return an annotated HTML copy and a review-enabled HTML copy. Leave the original unchanged and keep my brief out of both files. Tell me which decisions you picked and what evidence supports each summary.

Leave any bracketed sentence out if it does not apply. If the agent can only produce annotated HTML, open `SpotCheck-Static.html` from the kit and convert that copy locally. For the Chrome extension, use the annotated copy directly.

## Prompt for the report-writing agent

Supply the final report, its evidence and, optionally, a private sentence describing the reader’s role, what they already know and the decision they face. For example, “I manage the review queue. I need to decide how to assign the next five jobs. I understand medians but have no data about rework.”

> Identify the smallest set of passages where this reader's judgment could materially change the interpretation, recommendation or next action. If no reader brief is available, use the report's stated purpose and prepare a general view. Never invent a reader's beliefs.
>
> For each candidate, name two plausible judgments and what would change under each. Prefer a consequential unresolved assumption, an unexpected result, a competing interpretation or a tradeoff the reader can resolve. Check whether the report already settles the issue. Drop redundant questions and points whose answers change nothing. Use ordinary term explanations for vocabulary alone.
>
> Choose three to five stops at most per view, fewer or none when warranted. For each, select the narrowest existing passage with a stable ID. Give it a short title. Explain the relevant fact or reasoning in one or two plain sentences first. State why it matters for the decision, then ask one specific, neutral question the reader can answer. Separate measured results from assumptions. Verify each statement against the final evidence and keep unresolved limitations in the visible report.
>
> Return the target ID, title, summary, why, question, optional public audience label and supporting evidence IDs to the renderer. Keep private context, candidate judgments and evidence IDs in the authoring workspace. Do not quote or expose the reader brief. Omit any point that would reveal it.

A useful check for “high entropy” is whether two reasonable answers would lead to meaningfully different actions. A striking result alone might warrant an explanation yet need no decision. No numerical uncertainty score is required.

## HTML contract

Attach attributes to an existing reviewable block such as a paragraph, figure or table, or wrap a precise phrase in a span within a paragraph. Preserve the visible words and existing value bindings. One key point per element. Never nest key points. Regular term explanations may occur inside a point.

| Attribute | Content | Maximum UTF-16 units |
| --- | --- | ---: |
| `data-spotcheck-key-point` | Required short title | 100 |
| `data-spotcheck-summary` | Required plain-language explanation | 500 |
| `data-spotcheck-why` | Optional relevance to the decision | 350 |
| `data-spotcheck-question` | Optional question for the reader | 240 |
| `data-spotcheck-for` | Optional public reader label | 60 |

```html
<p id="proposal"
   data-spotcheck-key-point="Can the faster team take more work?"
   data-spotcheck-summary="Team A handled four reviews at eight minutes each. We have no data on waiting time or corrections."
   data-spotcheck-why="A shorter review can still mean a longer wait or more rework."
   data-spotcheck-question="What would you measure before making this assignment permanent?"
   data-spotcheck-for="Team lead">We propose giving Team A four of every five reviews from now on.</p>
```

SpotCheck displays up to 50 eligible points in document order. Omit the audience attribute for a point shared by every view. Reserve **General** for this shared view. The general view contains only shared points and is the default when available. A named view adds its own points. Use identical spelling for a given label throughout.

**Every recipient can inspect every attribute.** A reader selector is a display preference. Give readers separate copies when judgments, labels or recommendations are sensitive, or when different readers need different guidance on the exact same passage. Keep raw profiles out of every copy.

## Generator checks

1. Stage a copy of the finished report. Resolve each ID exactly once. Reject hidden or ignored targets, nested points, empty required fields and overlong values. Set attributes as plain text with HTML escaping applied once. Preserve the original report and embed SpotCheck only once.
2. Track the passage and supporting evidence in the authoring workspace. Recheck or remove the point if the text, values, assumptions or reader goal change. Verify numbers against the source independently of visible-text checks.
3. Open the review copy offline. In the sample, the general view covers the measured change and the draft conclusion. The statistician’s middle stop highlights the table. The team lead’s middle stop highlights the assignment proposal. Switch views and confirm each prompt matches its passage.
4. Flag a point and inspect **Copy review**. Check the exact quote and the reader's comment. The question, role, prepared summary and private brief should never become automatic feedback. Exit and check **E** on both dotted terms in the first sentence. Remove all key-point attributes and confirm ordinary review still works.
