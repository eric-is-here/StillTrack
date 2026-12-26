import { downloadDemo } from './demo.js'

// StillTrack v1 writes a ZIP with stored entries, known sizes and canonical PCM headers.
// In a worker, read only the manifest and the arranged WAVs, one stem at a time.
const rate = 44100
const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let x = i
  for (let bit = 0; bit < 8; bit++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
  crcTable[i] = x
}
function check(condition, message = 'This project is damaged or incomplete.') {
  if (!condition) throw Error(message)
}
async function read(entry) {
  const data = await entry.blob.arrayBuffer()
  const bytes = new Uint8Array(data)
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  check(~crc >>> 0 === entry.checksum)
  return data
}
async function index(file) {
  const entries = new Map()
  let start = 0
  while (start + 30 <= file.size) {
    const view = new DataView(await file.slice(start, start + 30).arrayBuffer())
    if (view.getUint32(0, true) !== 0x04034b50) break
    check(
      entries.size < 27 && (view.getUint16(6, true) & 9) === 0 && view.getUint16(8, true) === 0,
      'Choose a .dawproject exported by StillTrack.',
    )
    const size = view.getUint32(18, true)
    const nameEnd = start + 30 + view.getUint16(26, true)
    const offset = nameEnd + view.getUint16(28, true)
    const name = await file.slice(start + 30, nameEnd).text()
    check(!entries.has(name) && size === view.getUint32(22, true) && offset + size <= file.size)
    entries.set(name, {
      blob: file.slice(offset, offset + size),
      checksum: view.getUint32(14, true),
    })
    start = offset + size
  }
  check(entries.has('stilltrack/session.json'), 'Choose a .dawproject exported by StillTrack.')
  const end = new DataView(await file.slice(-22).arrayBuffer())
  check(end.getUint32(0, true) === 0x06054b50 && end.getUint16(10, true) === entries.size)
  return entries
}
function level(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100
}
function validate(session) {
  check(session?.version === 1, 'This StillTrack project version is unsupported.')
  const { title, frames, tracks, master, loop, pitch, tempo, lyrics, bpm } = session
  const duration = frames / rate
  check(typeof title === 'string' && Number.isSafeInteger(frames) && frames > 0)
  check(Array.isArray(tracks) && tracks.length >= 1 && tracks.length <= 12)
  const names = new Set()
  for (const track of tracks) {
    check(
      typeof track?.name === 'string' &&
        /^[A-Za-z ]{1,40}$/.test(track.name) &&
        !names.has(track.name),
    )
    names.add(track.name)
    check(level(track.gain) && typeof track.solo === 'boolean' && typeof track.mute === 'boolean')
  }
  check(
    level(master) &&
      Number.isInteger(pitch) &&
      Math.abs(pitch) <= 12 &&
      Number.isFinite(tempo) &&
      tempo >= 0.5 &&
      tempo <= 2,
  )
  check(bpm === null || (Number.isInteger(bpm) && bpm > 0 && bpm < 1000))
  check(
    loop === null ||
      (Number.isFinite(loop?.start) &&
        Number.isFinite(loop.end) &&
        loop.start >= 0 &&
        loop.end <= duration &&
        loop.end - loop.start >= 0.1),
  )
  check(
    Array.isArray(lyrics) &&
      lyrics.every(
        (line) =>
          Number.isFinite(line?.at) &&
          line.at >= 0 &&
          line.at < duration &&
          typeof line.text === 'string',
      ),
  )
}
function decode(data, frames) {
  const h = new DataView(data)
  const tag = (start) => String.fromCharCode(...new Uint8Array(data, start, 4))
  check(
    tag(0) === 'RIFF' &&
      tag(8) === 'WAVE' &&
      tag(12) === 'fmt ' &&
      tag(36) === 'data' &&
      h.getUint16(20, true) === 1 &&
      h.getUint16(22, true) === 2 &&
      h.getUint32(24, true) === rate &&
      h.getUint16(34, true) === 16 &&
      h.getUint32(40, true) === frames * 4,
    'Expected stereo 44.1 kHz WAV stems.',
  )
  return new Int16Array(data, 44)
}
function waveform(pcm, frames) {
  const peaks = new Float32Array(Math.min(frames, 4000))
  const step = pcm.length / peaks.length
  for (let i = 0; i < peaks.length; i++) {
    const end = Math.floor((i + 1) * step)
    for (let j = Math.floor(i * step); j < end; j++) peaks[i] = Math.max(peaks[i], Math.abs(pcm[j]))
  }
  return peaks
}
async function readProject(file) {
  const entries = await index(file)
  const meta = entries.get('stilltrack/session.json')
  check(meta.blob.size <= 8 * 1024 * 1024)
  const session = JSON.parse(new TextDecoder().decode(await read(meta)))
  async function loadTrack(name) {
    const entry = entries.get('audio/' + name + '.wav')
    check(entry && entry.blob.size === 44 + session.frames * 4, 'A stem is missing or incomplete.')
    return decode(await read(entry), session.frames)
  }
  return { session, loadTrack, start: 0, parallel: 1 }
}
self.onmessage = async ({ data: file }) => {
  try {
    const { session, loadTrack, start, parallel } = file
      ? await readProject(file)
      : await downloadDemo()
    validate(session)
    const buffers = []
    const queue = session.tracks.entries()
    let done = 0
    async function processTracks() {
      for (const [i, track] of queue) {
        track.pcm = await loadTrack(track.name, i)
        track.peaks = waveform(track.pcm, session.frames)
        buffers.push(track.pcm.buffer, track.peaks.buffer)
        done++
        postMessage({ percent: start + Math.round(((100 - start) * done) / session.tracks.length) })
      }
    }
    await Promise.all(Array.from({ length: parallel }, processTracks))
    postMessage({ session }, buffers)
  } catch (error) {
    postMessage({
      error: error instanceof SyntaxError ? 'Invalid StillTrack project data.' : error.message,
    })
  }
}
