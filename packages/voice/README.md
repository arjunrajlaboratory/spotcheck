# SpotCheck voice

Private TypeScript controller for US English dictation in a compatible browser. Integrate it with explicit consent and visible recording, cancel and disconnect controls.

```ts
import { SpeechController } from '@arjunrajlaboratory/spotcheck-voice';
const speech = new SpeechController();
// In the enable handler, after checking support and choosing an available engine
if (speech.supported && (await speech.localStatus()) === 'available') {
  await speech.connect('local');
}
// On the first keydown (ignore key repeats)
if (speech.ready) speech.start((text, final, error) => {
  // Render an editable draft. Keep partial results on error.
}, ['Mycelium']);
// On keyup, call speech.finish(). Use speech.cancel() for Esc.
// Release the microphone with speech.release() when the session ends.
```

The normal finish path leaves a 300 ms tail, then waits up to five seconds for the recognizer. Disconnect on teardown. Browser mode may send audio to its transcription provider. Never silently fall back to browser mode when local recognition was requested.

[Voice test plan](https://github.com/arjunrajlaboratory/spotcheck/blob/main/docs/VOICE_TESTS.md)
