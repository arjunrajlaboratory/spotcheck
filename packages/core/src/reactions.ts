// Short reactions stay readable on the page. Instructions travel with the
// Markdown so a flag is never mistaken for a request to rewrite a passage.
export const reactions = {
  f: {
    label: 'Feels off',
    text: 'Something feels wrong.',
    instruction:
      'Investigate before editing. Identify the most plausible concern, check it against the evidence, and explain your reasoning. If the passage holds up, say so. Leave the passage unchanged pending my decision.',
  },
  d: {
    label: 'Disagree',
    text: 'I disagree with this.',
    instruction:
      'Examine the claim and its assumptions. Give the strongest counterargument and propose a correction if warranted.',
  },
  s: {
    label: 'Evidence',
    text: 'Check the evidence and add a primary source.',
  },
  a: {
    label: 'Develop',
    text: 'This is interesting. Develop this idea further.',
  },
  k: { label: 'Keep', text: 'Keep this as written.' },
  x: { label: 'Cut', text: 'Cut this.' },
} as const;

export type ReactionKey = keyof typeof reactions;
export function isReactionKey(key: unknown): key is ReactionKey {
  return typeof key === 'string' && Object.hasOwn(reactions, key);
}
