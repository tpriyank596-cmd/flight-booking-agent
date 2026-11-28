/**
 * Raw 16-bit PCM audio capture (16kHz mono) and gapless playback (24kHz mono)
 * for the live voice relay (NVIDIA Riva speech services on the backend).
 */

export function downsampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number
): Float32Array {
  if (inputSampleRate === targetSampleRate) {
    return input;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const nextIdx = Math.min(idx + 1, input.length - 1);
    const frac = pos - idx;
    output[i] = input[idx] * (1 - frac) + input[nextIdx] * frac;
  }
  return output;
}

export function float32ToPcm16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(byteLength / 2);
  const float32 = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

export class LiveAudioPlaybackQueue {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private freqData: Uint8Array<ArrayBuffer> | null = null;

  public async ensureReady(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 24000 });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.72;
      this.analyser.connect(this.ctx.destination);
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  /** Plays 16-bit mono PCM. The browser resamples if sampleRate differs from the context. */
  public enqueuePcmBase64(base64: string, sampleRate = 24000, onEmpty?: () => void): void {
    if (!this.ctx || !this.analyser) return;

    const samples = pcm16Base64ToFloat32(base64);
    if (samples.length === 0) return;

    const audioBuffer = this.ctx.createBuffer(1, samples.length, sampleRate);
    audioBuffer.copyToChannel(samples, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.analyser);

    const now = this.ctx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && onEmpty) {
        onEmpty();
      }
    };
    source.start(startAt);
  }

  public interrupt(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
  }

  public isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  public getSpectrum(bars: number): number[] {
    if (!this.analyser || !this.freqData || this.activeSources.size === 0) {
      return new Array<number>(bars).fill(0);
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const out: number[] = [];
    const usable = Math.min(this.freqData.length, 24);
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor((i / bars) * usable);
      out.push(this.freqData[idx] / 255);
    }
    return out;
  }

  public async dispose(): Promise<void> {
    this.interrupt();
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        // Ignore close error
      }
      this.ctx = null;
      this.analyser = null;
      this.freqData = null;
    }
  }
}

export class LiveMicCapture {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private muteGain: GainNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private muted = false;

  public async start(onPcmChunk: (base64Pcm16k: string) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.ctx = new AudioContext({ sampleRate: 16000 });
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 64;
    this.analyser.smoothingTimeConstant = 0.72;
    this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    // ScriptProcessorNode provides broad iframe compatibility for 16kHz PCM streaming
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.muteGain = this.ctx.createGain();
    this.muteGain.gain.value = 0;

    const actualRate = this.ctx.sampleRate;

    this.processor.onaudioprocess = (event) => {
      if (this.muted) return;
      const channelData = event.inputBuffer.getChannelData(0);
      const resampled = downsampleFloat32(channelData, actualRate, 16000);
      const base64 = float32ToPcm16Base64(resampled);
      onPcmChunk(base64);
    };

    this.source.connect(this.analyser);
    this.analyser.connect(this.processor);
    this.processor.connect(this.muteGain);
    this.muteGain.connect(this.ctx.destination);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
  }

  public getSpectrum(bars: number): number[] {
    if (!this.analyser || !this.freqData || this.muted) {
      return new Array<number>(bars).fill(0);
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const out: number[] = [];
    const usable = Math.min(this.freqData.length, 24);
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor((i / bars) * usable);
      out.push(this.freqData[idx] / 255);
    }
    return out;
  }

  public async stop(): Promise<void> {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.muteGain) {
      this.muteGain.disconnect();
      this.muteGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        // Ignore close error
      }
      this.ctx = null;
    }
    this.freqData = null;
  }
}
