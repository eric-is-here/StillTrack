const $ = (selector) => document.querySelector(selector)
const paths = {
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9.3 9a2.8 2.8 0 1 1 4.1 2.5Q12 12.2 12 14m0 3h.01',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  reset: 'M3 4v6h6M3.3 10a9 9 0 1 1 .8 6',
  play: 'M7 4Q6 3.5 6 5v14q0 1.5 1 .9l13-7.4q1-.5 0-1Z',
  pause: 'M6 5h4v14H6zM15 5h4v14h-4z',
  back: 'M8 2 4 6l4 4M4 6h9a8 8 0 1 1-8 9M15 10h-4v3h2a2 2 0 0 1 0 4h-2',
  forward: 'M16 2l4 4-4 4m4-4h-9a8 8 0 1 0 8 9M13 10H9v3h2a2 2 0 0 1 0 4H9',
  repeat: 'M17 2l4 4-4 4m4-4H7a4 4 0 0 0-4 4v1m4 11-4-4 4-4m-4 4h14a4 4 0 0 0 4-4v-1',
  note: 'M9 18V5l12-3v13M9 18a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0',
  speed: 'M3 19a10 10 0 1 1 18 0ZM12 15l5-6M6 13h1m1-5 1 1m3-3v1',
  lyrics:
    'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
  x: 'M6 6l12 12M6 18 18 6',
  volume: 'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  folder:
    'M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 18l2.6-7A1.5 1.5 0 0 1 7 10h14a1 1 0 0 1 1 1.4L19 20H5a2 2 0 0 1-2-2Z',
}
function icon(key) {
  const filled = key === 'play' || key === 'pause'
  return `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="${filled ? 'currentColor' : 'none'}"><path d="${paths[key]}"/></svg>`
}
for (const root of [document, $('#stem').content]) {
  for (const i of root.querySelectorAll('[data-icon]')) i.outerHTML = icon(i.dataset.icon)
}
function drawArtwork() {
  for (const height of [14, 30, 52, 24, 64, 42, 20]) {
    const bar = document.createElement('i')
    bar.style.height = height + 'px'
    $('#cover').append(bar)
  }
  const canvas = $('#ribbons')
  const c = canvas.getContext('2d')
  c.scale(2, 2)
  const gradient = c.createLinearGradient(0, 0, 900, 0)
  for (const [at, color] of [
    [0, '#7760fa00'],
    [0.23, '#9b80ff'],
    [0.45, '#769dff'],
    [0.7, '#c389ff'],
    [1, '#eb95e400'],
  ])
    gradient.addColorStop(at, color)
  c.strokeStyle = gradient
  for (let i = 0; i < 36; i++) {
    const t = i / 35
    c.globalAlpha = 0.12 + 0.25 * Math.pow(t, 5)
    c.lineWidth = 0.85
    c.beginPath()
    for (let x = 0; x <= 900; x += 2) {
      const phase = x / 51 + t * 2.6
      const height = 28 + 27 * Math.sin(x / 103 - 1.2) ** 2
      const y =
        111 + height * Math.sin(phase) * Math.sin(x / 179 + t * 3.6) + Math.sin(x / 29 + t) * 10
      c.lineTo(x, y)
    }
    c.stroke()
  }
}
drawArtwork()

const timeline = $('#timeline')
const master = $('#master')
const loading = $('#loading')
let song, reader, context, node, masterGain, workletReady
let playing = false,
  version = 0,
  position = 0,
  previousVolume = 100
let panel = '',
  selectedLine = -1,
  errorTimer
const time = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
function showError(message) {
  clearTimeout(errorTimer)
  $('#error').textContent = message
  $('#error').hidden = false
  errorTimer = setTimeout(() => ($('#error').hidden = true), 6500)
}
const redeemForm = $('#redeem-form')
const code = $('#code')
$('#help').onclick = () => {
  $('#redeem').hidden = false
  $('#redeem').setAttribute('aria-expanded', 'false')
  redeemForm.hidden = true
  redeemForm.reset()
  $('#code-error').hidden = true
  $('#guide').showModal()
}
$('#close').onclick = () => $('#guide').close()
$('#redeem').onclick = () => {
  $('#redeem').hidden = true
  $('#redeem').setAttribute('aria-expanded', 'true')
  redeemForm.hidden = false
  code.focus()
}
code.oninput = () => ($('#code-error').hidden = true)
redeemForm.onsubmit = (event) => {
  event.preventDefault()
  if (code.value.trim().toLowerCase() !== 'ztmy') {
    $('#code-error').hidden = false
    code.select()
    return
  }
  $('#guide').close()
  openProject(null)
}
$('#drop').onclick = $('#another').onclick = () => $('#file').click()
$('#file').onchange = (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  if (file) openProject(file)
}
window.ondragover = (e) => {
  e.preventDefault()
  if (!document.querySelector('dialog[open]')) document.body.classList.add('drag')
}
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drag')
}
window.ondrop = (e) => {
  e.preventDefault()
  document.body.classList.remove('drag')
  const file = e.dataTransfer.files[0]
  if (file && !document.querySelector('dialog[open]')) openProject(file)
}
function finishReading() {
  reader?.terminate()
  reader = null
  loading.close()
}
loading.oncancel = $('#cancel').onclick = finishReading
function progress(value) {
  $('#percent').textContent = value + '%'
  $('progress').value = value
}
// Audio decoding is a window API. Transfer channel buffers back to the worker.
async function decodeStem(decoder, encoded, port) {
  try {
    const audio = await decoder.decodeAudioData(encoded)
    if (audio.numberOfChannels !== 2) throw Error('Expected stereo audio.')
    const left = audio.getChannelData(0)
    const right = audio.getChannelData(1)
    port.postMessage({ left, right }, [left.buffer, right.buffer])
  } catch {
    port.postMessage({ error: 'Could not decode the demo. Try a browser with Opus support.' })
  } finally {
    port.close()
  }
}
function openProject(file) {
  if (file && !file.name.toLowerCase().endsWith('.dawproject'))
    return showError('Choose a StillTrack .dawproject file.')
  $('#error').hidden = true
  pause()
  progress(0)
  loading.showModal()
  try {
    const decoder = file ? null : new OfflineAudioContext(2, 1, 44100)
    const worker = (reader = new Worker(new URL('./project.js', import.meta.url), {
      type: 'module',
    }))
    worker.onerror = () => {
      if (reader !== worker) return
      finishReading()
      showError('Could not start the project reader. Reload the page and try again.')
    }
    worker.onmessage = ({ data }) => {
      if (reader !== worker) return
      if ('percent' in data) return progress(data.percent)
      if (data.encoded) return decodeStem(decoder, data.encoded, data.port)
      finishReading()
      if (data.error) return showError(data.error)
      render(data.session)
    }
    worker.postMessage(file)
  } catch {
    finishReading()
    showError('Open this player over HTTPS or localhost to load a project.')
  }
}

const colors = [
  '#bb9aff',
  '#ff987d',
  '#55d6b8',
  '#7bafff',
  '#ffc872',
  '#e295e6',
  '#99ddea',
  '#daaeff',
  '#98d299',
  '#e9a96c',
  '#94a5fe',
  '#ff99cd',
]
function render(session) {
  node?.disconnect()
  node?.port.close()
  node = null
  song = session
  song.duration = session.frames / 44100
  const tracks = song.tracks
  const loudest = Math.max(1, ...tracks.map((t) => Math.max(...t.peaks)))
  position = song.loop?.start ?? 0
  previousVolume = 100
  $('#welcome').hidden = true
  $('#another').hidden = $('#workspace').hidden = false
  $('#name').textContent = $('#name').title = song.title || 'Untitled project'
  timeline.setAttribute('aria-valuemax', song.duration)
  $('#end').textContent = time(song.duration)
  $('#tracks').replaceChildren()
  for (const [i, t] of tracks.entries()) {
    t.initial = { gain: t.gain, mute: t.mute, solo: t.solo }
    t.color = colors[i]
    t.peaks = t.peaks.map((x) => (x / loudest) ** 0.72)
    const row = $('#stem').content.cloneNode(true)
    t.wave = row.querySelector('.wave')
    t.wave.style.setProperty('--color', t.color)
    t.element = row.querySelector('.track')
    t.element.style.setProperty('--color', t.color)
    t.element.querySelector('strong').textContent = t.name
    const [mute, solo] = t.element.querySelectorAll('button')
    mute.setAttribute('aria-label', 'Mute ' + t.name)
    solo.setAttribute('aria-label', 'Solo ' + t.name)
    mute.onclick = () => {
      t.mute = !t.mute
      updateMix()
    }
    solo.onclick = () => {
      t.solo = !t.solo
      updateMix()
    }
    const input = t.element.querySelector('input')
    input.setAttribute('aria-label', t.name + ' volume')
    input.oninput = () => {
      t.gain = input.valueAsNumber
      updateMix()
    }
    $('#tracks').append(row)
  }
  $('#lyrics').hidden = !song.lyrics.length
  setMaster(song.master)
  updateMix()
  showPanel('')
  updatePractice()
  displayTime()
  draw()
  window.scrollTo(0, 0)
}
function draw() {
  if (!song || !timeline.clientWidth) return
  const width = timeline.clientWidth
  const seconds = song.duration / Math.max(2, Math.floor(width / 80))
  const interval =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600].find(
      (x) => x >= seconds,
    ) || seconds
  const step = (interval * width) / song.duration
  const ruler = $('#ruler')
  ruler.replaceChildren()
  for (let i = 0; i * step < width - 30; i++) {
    const tick = document.createElement('span')
    tick.textContent = interval < 1 ? (i * interval).toFixed(1) + 's' : time(i * interval)
    tick.style.left = i * step + 5 + 'px'
    ruler.append(tick)
  }
  for (const t of song.tracks) {
    const canvas = t.wave.firstElementChild
    const h = t.wave.clientHeight
    canvas.width = width * devicePixelRatio
    canvas.height = h * devicePixelRatio
    const ctx = canvas.getContext('2d')
    ctx.scale(devicePixelRatio, devicePixelRatio)
    ctx.fillStyle = '#ffffff12'
    for (let x = step; x < width; x += step) ctx.fillRect(x, 0, 1, h)
    ctx.fillStyle = t.color
    const bars = Math.ceil(width / 3)
    for (let i = 0; i < bars; i++) {
      const start = Math.floor((i * t.peaks.length) / bars)
      const end = Math.max(start + 1, Math.floor(((i + 1) * t.peaks.length) / bars))
      let sum = 0,
        peak = 0
      for (let j = start; j < end; j++) {
        sum += t.peaks[j]
        peak = Math.max(peak, t.peaks[j])
      }
      const amplitude = Math.max(1, ((sum / (end - start)) * 0.52 + peak * 0.48) * h * 0.44)
      ctx.fillRect(i * 3, h / 2 - amplitude, 2, amplitude * 2)
    }
  }
}
new ResizeObserver(draw).observe(timeline)
const send = (data) => node?.port.postMessage(data)
function gains() {
  const solo = song.tracks.some((t) => t.solo)
  return song.tracks.map((t) => (t.mute || (solo && !t.solo) ? 0 : t.gain / 100))
}
function updateMix() {
  const levels = gains()
  song.tracks.forEach((t, i) => {
    const [mute, solo] = t.element.querySelectorAll('button')
    mute.setAttribute('aria-pressed', t.mute)
    solo.setAttribute('aria-pressed', t.solo)
    t.element.querySelector('input').value = t.gain
    t.element.querySelector('output').textContent = t.gain + '%'
    t.wave.classList.toggle('quiet', levels[i] === 0)
  })
  send({ gains: levels })
}
function setMaster(value) {
  if (value) previousVolume = value
  master.value = value
  master.nextElementSibling.textContent = value + '%'
  $('#mute').innerHTML = icon(value ? 'volume' : 'muted')
  $('#mute').setAttribute('aria-label', value ? 'Mute master' : 'Unmute master')
  if (masterGain) masterGain.gain.setTargetAtTime(value / 100, context.currentTime, 0.008)
}
master.oninput = () => setMaster(master.valueAsNumber)
$('#mute').onclick = () => setMaster(master.valueAsNumber ? 0 : previousVolume)
$('#reset').onclick = () => {
  for (const t of song.tracks) Object.assign(t, t.initial)
  setMaster(song.master)
  updateMix()
}
function displayTime() {
  $('#head').style.left = 'min(calc(100% - 2px), ' + (100 * position) / song.duration + '%)'
  $('#now').textContent = time(position)
  timeline.setAttribute('aria-valuenow', position.toFixed(3))
  timeline.setAttribute('aria-valuetext', time(position))
  if (panel === 'lyrics') follow()
}
function seek(seconds) {
  position = Math.max(0, Math.min(song.duration, seconds))
  if (song.loop && (position < song.loop.start || position >= song.loop.end)) {
    song.loop = null
    updatePractice()
    if (panel === 'loop') showPanel('loop')
  }
  send({ position, version: ++version })
  displayTime()
}
function playState(value) {
  playing = value
  $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Play')
  $('#play').innerHTML = icon(playing ? 'pause' : 'play')
}
function pause() {
  playState(false)
  send({ playing: false })
}
function sampleLoop() {
  const { loop } = song
  return (
    loop && {
      start: Math.floor(loop.start * 44100),
      end: Math.min(song.frames, Math.ceil(loop.end * 44100)),
    }
  )
}
function connectPlayer() {
  node = new AudioWorkletNode(context, 'stilltrack', { outputChannelCount: [2] })
  node.connect(masterGain)
  node.port.onmessage = ({ data }) => {
    if (data.version !== version || !playing) return
    position = Math.min(song.duration, data.position)
    displayTime()
    if (data.ended) pause()
  }
  node.onprocessorerror = () => {
    pause()
    showError('Playback stopped. Open the project again.')
  }
  const tracks = song.tracks.map((t) => t.pcm)
  node.port.postMessage(
    { tracks, gains: gains() },
    tracks.map((t) => t.buffer),
  )
}
async function toggle() {
  if (playing) return pause()
  const current = song
  playState(true)
  try {
    if (!context) {
      context = new AudioContext({ sampleRate: 44100 })
      masterGain = context.createGain()
      masterGain.gain.value = master.valueAsNumber / 100
      masterGain.connect(context.destination)
    }
    workletReady ??= context.audioWorklet.addModule(new URL('./player.js', import.meta.url))
    await Promise.all([context.resume(), workletReady])
    if (!playing || song !== current) return
    if (!node) connectPlayer()
  } catch {
    workletReady = null
    pause()
    showError('Playback needs a browser with Web Audio over HTTPS or localhost.')
    return
  }
  if (position >= song.duration) seek(0)
  send({
    playing: true,
    position,
    version: ++version,
    tempo: song.tempo,
    pitch: song.pitch,
    loop: sampleLoop(),
  })
}
$('#play').onclick = toggle
$('#back').onclick = () => seek(position - 5)
$('#forward').onclick = () => seek(position + 5)
function scrub(e) {
  const rect = timeline.getBoundingClientRect()
  seek((song.duration * (e.clientX - rect.left)) / rect.width)
}
timeline.onpointerdown = (e) => {
  timeline.setPointerCapture(e.pointerId)
  scrub(e)
}
timeline.onpointermove = (e) => {
  if (timeline.hasPointerCapture(e.pointerId)) scrub(e)
}
document.onkeydown = (e) => {
  if (
    !song ||
    document.querySelector('dialog[open]') ||
    e.target.matches('input') ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return
  if (e.code === 'Space' && !e.repeat && !e.target.matches('button:focus-visible')) toggle()
  else if (e.key === 'ArrowLeft') seek(position - 5)
  else if (e.key === 'ArrowRight') seek(position + 5)
  else return
  e.preventDefault()
}
function updatePractice() {
  const { pitch, tempo, loop, bpm, tracks } = song
  $('#meta').textContent = [
    tracks.length + (tracks.length === 1 ? ' stem' : ' stems'),
    time(song.duration),
    '44.1 kHz',
    bpm && Math.round(bpm * tempo) + ' BPM',
  ]
    .filter(Boolean)
    .join('  ·  ')
  $('#pitch b').textContent = (pitch > 0 ? '+' : '') + pitch
  $('#tempo b').textContent = tempo + '×'
  $('#loop').classList.toggle('active', !!loop)
  $('#region').hidden = !loop
  if (loop) {
    $('#region').style.left = (100 * loop.start) / song.duration + '%'
    $('#region').style.width = (100 * (loop.end - loop.start)) / song.duration + '%'
  }
  send({ pitch, tempo, loop: sampleLoop() })
}
const controls = document.querySelectorAll('.practice button')
for (const button of controls)
  button.onclick = () => showPanel(panel === button.id ? '' : button.id)
function showPanel(type) {
  panel = type
  for (const button of controls) button.setAttribute('aria-expanded', button.id === type)
  const box = $('#panel')
  box.hidden = !type
  box.replaceChildren()
  if (!type) return
  if (type === 'lyrics') {
    const list = document.createElement('div')
    list.id = 'lines'
    for (const line of song.lyrics) {
      const button = document.createElement('button')
      button.className = 'plain'
      const label = document.createElement('span')
      label.textContent = time(line.at)
      button.append(label, line.text)
      button.onclick = () => seek(line.at)
      list.append(button)
    }
    box.append(list)
    selectedLine = -1
    follow()
  } else if (type === 'loop') {
    const start = song.loop?.start ?? (position >= song.duration - 0.1 ? 0 : position)
    const end = song.loop?.end ?? Math.min(song.duration, start + 8)
    box.innerHTML =
      '<div class="adjust"><label>Start (s)<input id="a" type="number" step="0.01"></label><label>End (s)<input id="b" type="number" step="0.01"></label><button id="clear">Clear loop</button><button id="apply" class="primary">Set loop</button></div>'
    $('#a').value = +start.toFixed(2)
    $('#b').value = song.loop?.end ?? Math.floor(end * 100) / 100
    $('#clear').hidden = !song.loop
    $('#clear').onclick = () => {
      song.loop = null
      updatePractice()
      showPanel(type)
    }
    $('#apply').onclick = () => {
      const a = $('#a').valueAsNumber,
        b = $('#b').valueAsNumber
      if (!(a >= 0 && b <= song.duration && b - a >= 0.1))
        return showError('Choose a loop of at least 0.1 seconds within the track.')
      song.loop = { start: a, end: b }
      updatePractice()
      seek(a)
      showPanel(type)
    }
  } else {
    const pitch = type === 'pitch'
    box.innerHTML =
      '<div class="adjust"><label for="adjust"></label><input id="adjust" type="range"><button id="default">Reset</button></div>'
    box.querySelector('label').textContent = pitch ? 'Pitch (semitones)' : 'Tempo'
    const input = $('#adjust')
    Object.assign(input, pitch ? { min: -12, max: 12, step: 1 } : { min: 0.5, max: 2, step: 0.05 })
    input.value = song[type]
    input.oninput = () => {
      song[type] = input.valueAsNumber
      updatePractice()
    }
    $('#default').onclick = () => {
      input.value = pitch ? 0 : 1
      input.oninput()
    }
  }
  box.scrollIntoView({ block: 'nearest' })
}
function follow() {
  const index = song.lyrics.findLastIndex((line) => line.at <= position)
  if (index === selectedLine) return
  const list = $('#lines')
  list.children[selectedLine]?.classList.remove('current')
  selectedLine = index
  if (index >= 0) {
    const line = list.children[index]
    line.classList.add('current')
    list.scrollTop +=
      line.getBoundingClientRect().top -
      list.getBoundingClientRect().top -
      list.clientHeight / 2 +
      line.clientHeight / 2
  }
}
