// Microphone capture for Gemini Live, run on the audio thread (loaded by src/audio.ts).
// Box-filters the microphone down to 16 kHz, converts to Int16, and posts ~32 ms
// chunks with their RMS level so the UI can animate. A file (not a blob: URL),
// so the Content-Security-Policy doesn't need to allow blob: scripts.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.sum = 0; this.count = 0; this.phase = 0;
    this.chunk = new Int16Array(512); this.length = 0; this.energy = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i]; this.count++; this.phase += 1;
      if (this.phase >= this.ratio) {
        const sample = Math.max(-1, Math.min(1, this.sum / this.count));
        this.sum = 0; this.count = 0; this.phase -= this.ratio;
        this.energy += sample * sample;
        this.chunk[this.length++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        if (this.length === this.chunk.length) {
          const rms = Math.sqrt(this.energy / this.length);
          this.port.postMessage({ pcm: this.chunk.buffer, rms }, [this.chunk.buffer]);
          this.chunk = new Int16Array(512); this.length = 0; this.energy = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
