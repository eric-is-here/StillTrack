// All stems use a single sample clock, including when a loop wraps.
const hop = 1536
const rate = 44100
class Mixer extends AudioWorkletProcessor {
  constructor() {
    super()
    this.playing = false
    this.clock = 0
    this.pitch = this.speed = 1
    this.report = 0
    this.port.onmessage = ({ data }) => {
      if (data.tracks) {
        this.tracks = data.tracks
        this.length = this.tracks[0].length / 2
        this.levels = [...data.gains]
      }
      if ('remove' in data) {
        this.tracks.splice(data.remove, 1)
        this.levels.splice(data.remove, 1)
      }
      if (data.gains) this.targets = data.gains
      if ('loop' in data) this.loop = data.loop
      if ('playing' in data) this.playing = data.playing
      if ('pitch' in data) this.pitch = 2 ** (data.pitch / 12)
      if ('tempo' in data) this.speed = data.tempo
      if ('position' in data) {
        this.clock = data.position * rate
        this.current = this.previous = this.clock
        this.phase = 0
        this.version = data.version
      }
    }
  }

  wrap(index) {
    if (this.loop && index >= this.loop.end) {
      return this.loop.start + ((index - this.loop.start) % (this.loop.end - this.loop.start))
    }
    return index
  }

  // Waveform-similarity overlap-add. Match each new grain to the previous
  // one within 10 ms of the tempo clock, using the loudest active part.
  align() {
    const target = Math.round(this.clock)
    if (this.speed === this.pitch || (this.loop && target + hop >= this.loop.end)) return this.clock
    const base = Math.floor(this.current)
    if (base + 512 >= this.length) return this.clock
    let source,
      peak = 0
    for (let t = 0; t < this.tracks.length; t++) {
      let energy = 0
      for (let i = 0; i < 512; i += 16) energy += Math.abs(this.tracks[t][(base + i) * 2])
      if (energy * this.levels[t] > peak) {
        peak = energy * this.levels[t]
        source = this.tracks[t]
      }
    }
    if (!source) return this.clock
    let best = Infinity,
      match = target
    const start = Math.max(this.loop?.start || 0, target - 440)
    const end = Math.min(this.length - 512, target + 440)
    for (let candidate = start; candidate < end; candidate += 2) {
      let error = 0
      for (let i = 0; i < 512; i += 8) {
        const diff = source[2 * (base + i)] - source[2 * (candidate + i)]
        error += diff * diff
      }
      if (error < best) {
        best = error
        match = candidate
      }
    }
    return match
  }

  mix(position, weight, frame, output) {
    if (position >= this.length) return
    const index = Math.floor(position)
    const next = index + 1 === this.length && !this.loop ? index : this.wrap(index + 1)
    const fraction = position - index
    let left = 0,
      right = 0
    for (let t = 0; t < this.tracks.length; t++) {
      const audio = this.tracks[t],
        gain = this.levels[t]
      left += gain * (audio[2 * index] * (1 - fraction) + audio[2 * next] * fraction)
      right += gain * (audio[2 * index + 1] * (1 - fraction) + audio[2 * next + 1] * fraction)
    }
    output[0][frame] += (left * weight) / 32768
    output[1][frame] += (right * weight) / 32768
  }

  process(_, [output]) {
    if (!this.playing || !this.tracks) return true
    for (let i = 0; i < output[0].length; i++) {
      if (this.phase === hop) {
        this.previous = this.current
        this.current = this.align()
        this.phase = 0
      }
      for (let t = 0; t < this.levels.length; t++)
        this.levels[t] += (this.targets[t] - this.levels[t]) * 0.01
      const weight = this.phase / hop
      this.mix(this.previous, 1 - weight, i, output)
      this.mix(this.current, weight, i, output)
      this.phase++
      this.current = this.wrap(this.current + (this.pitch * rate) / sampleRate)
      this.previous = this.wrap(this.previous + (this.pitch * rate) / sampleRate)
      this.clock = this.wrap(this.clock + (this.speed * rate) / sampleRate)
      if (this.clock >= this.length) {
        this.playing = false
        break
      }
    }
    if (!this.playing || ++this.report >= 8) {
      this.report = 0
      this.port.postMessage({ position: this.clock / rate, ended: !this.playing, version: this.version })
    }
    return true
  }
}
registerProcessor('stilltrack', Mixer)
