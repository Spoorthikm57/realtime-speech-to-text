class PcmStreamProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.phase = 0;
    this.sampleSum = 0;
    this.sampleCount = 0;
    this.chunk = new Int16Array(1600);
    this.chunkOffset = 0;
    this.port.onmessage = (event) => {
      if (event.data?.type === "flush") {
        this.flushChunk();
        this.port.postMessage({ type: "flushed" });
      }
    };
  }

  flushChunk() {
    if (this.chunkOffset === 0) return;
    const remaining = this.chunk.slice(0, this.chunkOffset);
    this.port.postMessage(remaining.buffer, [remaining.buffer]);
    this.chunk = new Int16Array(1600);
    this.chunkOffset = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;

    const frameCount = channels[0].length;
    for (let frame = 0; frame < frameCount; frame += 1) {
      let sample = 0;
      for (let channel = 0; channel < channels.length; channel += 1) {
        sample += channels[channel][frame] || 0;
      }
      sample /= channels.length;
      this.sampleSum += sample;
      this.sampleCount += 1;
      this.phase += this.targetRate;

      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        const averaged = this.sampleSum / this.sampleCount;
        const normalized = Math.max(-1, Math.min(1, averaged));
        this.chunk[this.chunkOffset] =
          normalized < 0
            ? Math.round(normalized * 32768)
            : Math.round(normalized * 32767);
        this.chunkOffset += 1;
        this.sampleSum = 0;
        this.sampleCount = 0;

        if (this.chunkOffset === this.chunk.length) {
          this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
          this.chunk = new Int16Array(1600);
          this.chunkOffset = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor("pcm-stream-processor", PcmStreamProcessor);
