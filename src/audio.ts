// Browser audio for the Live API: 16 kHz PCM16 microphone input and 24 kHz PCM16 playback.

const INPUT_RATE = 16_000;
const OUTPUT_RATE = 24_000;

// Runs on the audio thread. Box-filters the microphone down to 16 kHz, converts to
// Int16, and posts ~32 ms chunks with their RMS level so the UI can animate.
const WORKLET_SOURCE = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${INPUT_RATE};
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
`;

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(data: string): ArrayBuffer {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export const INPUT_MIME = `audio/pcm;rate=${INPUT_RATE}`;

/**
 * Captures the microphone through an AudioWorklet and hands out base64 PCM16
 * chunks at 16 kHz (what Gemini Live expects). `level` is the recent loudness, 0–1.
 */
export class MicCapture {
  private context: AudioContext;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  muted = false;
  level = 0;

  /** Create inside the click handler so browsers allow audio to start. */
  constructor() {
    this.context = new AudioContext();
  }

  async start(onChunk: (base64Pcm: string) => void): Promise<void> {
    await this.context.resume();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const source = this.context.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.context, 'pcm-capture');
    this.node.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
      if (this.muted) {
        this.level = 0;
        return;
      }
      this.level = Math.min(1, event.data.rms * 4);
      onChunk(toBase64(event.data.pcm));
    };
    source.connect(this.node);
  }

  stop(): void {
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context.close().catch(() => undefined);
    this.node = null;
    this.stream = null;
    this.level = 0;
  }
}

/**
 * Plays Ayuda's 24 kHz PCM16 audio gaplessly by scheduling each chunk right
 * after the last, and measures loudness for the sphere. `interrupt()` stops
 * playback instantly when the person talks over her.
 */
export class AudioPlayer {
  private context: AudioContext;
  private analyser: AnalyserNode;
  private levels: Uint8Array<ArrayBuffer>;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();

  /** Create inside the click handler so browsers allow audio to start. */
  constructor() {
    this.context = new AudioContext({ sampleRate: OUTPUT_RATE });
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;
    this.levels = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.connect(this.context.destination);
  }

  resume(): Promise<void> {
    return this.context.resume();
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  /** Queue one base64 PCM16 chunk directly after the previous one. */
  enqueue(base64Pcm: string): void {
    const pcm = new Int16Array(fromBase64(base64Pcm));
    if (pcm.length === 0) return;
    const buffer = this.context.createBuffer(1, pcm.length, OUTPUT_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 0x8000;

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.nextTime = Math.max(this.nextTime, this.context.currentTime + 0.03);
    source.start(this.nextTime);
    this.nextTime += buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  /** Stop everything at once, e.g. when the person starts talking over the reply. */
  interrupt(): void {
    for (const source of this.sources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  /** Loudness of what is playing now, 0–1. */
  level(): number {
    this.analyser.getByteFrequencyData(this.levels);
    let total = 0;
    // Speech energy sits in the lower bins; ignore the near-silent top end.
    const bins = Math.floor(this.levels.length * 0.6);
    for (let i = 0; i < bins; i++) total += this.levels[i];
    return Math.min(1, (total / bins / 255) * 1.8);
  }

  close(): void {
    this.interrupt();
    void this.context.close().catch(() => undefined);
  }
}
