import type { SpotCheckTarget, SpotCheckNote } from '@arjunrajlaboratory/spotcheck-core';

import type { ReactionKey } from '@arjunrajlaboratory/spotcheck-core';
export type CommandKey = 'spaceUp' | 'spaceDown' | 'escape' | ReactionKey | 'e' | 'm' | 'n';
/** Transient reading aid. Never attach this to a comment or a speech draft. */
export interface InlineGuide {
  quote: string;
  context: string;
  guide: string;
}
// Prepared reading material stays separate from the comment and its anchor.
export interface KeyPoint {
  title: string;
  summary: string;
  why: string;
  question: string;
  audience: string;
}
export type PageMessage =
  | { type: 'points'; points: KeyPoint[]; current: number; revision: number }
  | { type: 'hello'; title: string; url: string }
  | { type: 'passageChanged' }
  | { type: 'target'; target: SpotCheckTarget | null; inline?: InlineGuide }
  | { type: 'positions'; tops: Record<string, number>; height: number }
  | { type: 'key'; key: CommandKey; target: SpotCheckTarget | null; immediate?: boolean }
  | { type: 'move'; target: SpotCheckTarget }
  | { type: 'missing' }
  | { type: 'sourceText'; scope: string; text: string; truncated: boolean }
  | { type: 'startClick'; target: SpotCheckTarget }
  | { type: 'stopClick'; immediate: boolean };
export type PanelMessage =
  | {
      type: 'state';
      locked: boolean;
      moving: boolean;
      voice: boolean;
      clickTalk?: boolean;
      clickLive?: boolean;
    }
  | { type: 'notes'; notes: Pick<SpotCheckNote, 'id' | 'target'>[] }
  | { type: 'point'; index: number; revision: number }
  | { type: 'jump'; target: SpotCheckTarget }
  | { type: 'scope'; wide: boolean }
  | { type: 'paragraphKey'; down: boolean; immediate?: boolean }
  | { type: 'release' }
  | { type: 'readText' }
  | { type: 'step'; delta: number };
