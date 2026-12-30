// Separate extension-origin module for the audio rendering thread. The output
// stays silent. Only input samples are sent to the owning side panel.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;
class Capture extends AudioWorkletProcessor {
  private running = true;
  constructor() {
    super();
    this.port.onmessage = () => {
      this.running = false;
    };
  }
  process(inputs: Float32Array[][]) {
    if (!this.running) return false;
    const input = inputs[0]?.[0];
    if (input) this.port.postMessage(input);
    return true;
  }
}
registerProcessor('spotcheck-pcm', Capture);
export {};
