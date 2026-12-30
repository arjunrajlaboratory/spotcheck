import type { GlanceTarget, GlanceNote } from '@arjunrajlaboratory/glance-core';

export type CommandKey = 'spaceUp' | 'spaceDown' | 'escape' | 's' | 'k' | 'x' | 'm' | 'n';
export type PageMessage =
  | { type: 'hello'; title: string; url: string }
  | { type: 'target'; target: GlanceTarget | null }
  | { type: 'positions'; tops: Record<string, number>; height: number }
  | { type: 'key'; key: CommandKey; target: GlanceTarget | null; immediate?: boolean }
  | { type: 'move'; target: GlanceTarget }
  | { type: 'missing' }
  | { type: 'sourceText'; scope: string; text: string; truncated: boolean }
  | { type: 'startClick'; target: GlanceTarget }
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
  | { type: 'notes'; notes: Pick<GlanceNote, 'id' | 'target'>[] }
  | { type: 'jump'; target: GlanceTarget }
  | { type: 'scope'; wide: boolean }
  | { type: 'paragraphKey'; down: boolean; immediate?: boolean }
  | { type: 'release' }
  | { type: 'readText' }
  | { type: 'step'; delta: number };
