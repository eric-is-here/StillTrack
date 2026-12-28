import {
  fingerprint,
  listEntries,
  openEntry,
  readSplit,
  removeEntry,
  saveEntry,
} from './library.js'

const $ = (selector) => document.querySelector(selector)
const paths = {
  combine: 'M3 5h3c5 0 5 7 10 7h5m-18 7h3c5 0 5-7 10-7m1-4 4 4-4 4',
  sidebar: 'M3 4h18v16H3zM9 4v16',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  plus: 'M12 5v14M5 12h14',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9.3 9a2.8 2.8 0 1 1 4.1 2.5Q12 12.2 12 14m0 3h.01',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  down: 'M6 9l6 6 6-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload: 'M12 16V3M6 9l6-6 6 6M3 16v5h18v-5',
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
  wave: 'M2 10v4m4-9v14m4-16v18m4-14v10m4-12v14m4-9v4',
  x: 'M6 6l12 12M6 18 18 6',
  volume: 'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  Vocals: 'M8.5 6a3.5 3.5 0 0 1 7 0v5a3.5 3.5 0 0 1-7 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
  Drums: 'M3 10c0-4 18-4 18 0s-18 4-18 0v8c0 4 18 4 18 0v-8M6 12l4 8 4-7 4 7M7 9l5-7m1 8 8-7',
  Bass: 'M14 8l5-6 3 3-6 5M14 8q-5-2-5 2-1 2-4 2c-7 2 2 12 6 9q1-1 2-4c0-2 5-1 3-7ZM8 15l2 2m1-4 8-8',
  Guitar: 'M11 10l8-8 3 3-8 8M11 10Q7 7 6 12C-3 15 9 27 12 18q6-1 2-5M8 15l1 1',
  Piano: 'M2 5h20v14H2zM7 5v14m5-14v14m5-14v14M6 6v6h2V6m8 0v6h2V6',
  check: 'M4 12l5 5L20 6',
}
const colors = {
  Vocals: '#b699ff',
  Drums: '#ff9979',
  Bass: '#56d7b6',
  Guitar: '#ffcf69',
  Piano: '#ee8cc5',
  Other: '#78afff',
  Instrumental: '#56d7b6',
  'Acoustic Guitar': '#ffcf69',
  'Electric Guitar': '#ff9170',
  Wind: '#79c9ff',
  'Pitched Percussion': '#cf9eff',
  Keys: '#8fdc88',
  Sitar: '#efac72',
  SFX: '#88a7ff',
  Strings: '#ef94a8',
}
const deformerStems = [
  'Vocals',
  'Drums',
  'Bass',
  'Piano',
  'Acoustic Guitar',
  'Electric Guitar',
  'Wind',
  'Pitched Percussion',
  'Keys',
  'Sitar',
  'SFX',
  'Strings',
]
const modes = {
  auto: ['Auto-Stem', 'Detect instruments and group quieter parts in Other'],
  2: ['2-Stem', 'Vocals + Instrumental'],
  hifi: ['Hi-Fi 2-Stem', 'Vocals + Instrumental'],
  mdx2: ['MDX 2-Stem', 'Vocals + Instrumental'],
  4: ['4-Stem', 'Vocals + Drums + Bass + Other'],
  hifi4: ['Hi-Fi 4-Stem', 'Vocals + Drums + Bass + Other'],
  mdx4: ['MDX 4-Stem', 'Vocals + Drums + Bass + Other'],
  6: ['6-Stem', 'Vocals + Drums + Bass + Guitar + Piano + Other'],
  12: ['12-Stem', deformerStems.join(' · ')],
}
const engines = {
  demucs: {
    name: 'Demucs 4.1',
    note: 'Hi-Fi and MDX each run four models and take longer. Each model downloads once.',
  },
  deformer: {
    name: 'DeFormer-S ONNX',
    note: 'Meta’s model separates 12 instrument families locally. The first run converts the weights to ONNX and saves them for reuse.',
  },
  dsp: {
    name: 'Rust DSP',
    note: 'Fast, AI-free filtering. Vocals and instruments may bleed into each other, especially on mono tracks.',
  },
}
function engineName(entry) {
  if (entry.engine === 'deformer' && entry.runtime !== 'onnx') return 'DeFormer-S · PyTorch'
  return engines[entry.engine]?.name || ''
}
function modelSuffix(engine, mode) {
  if (engine !== 'demucs') return ''
  if (mode === 'hifi' || mode === 'hifi4') return ' · htdemucs_ft'
  if (mode === 'mdx2' || mode === 'mdx4') return ' · mdx_extra_q'
  return ''
}
function icon(key) {
  if (key.endsWith('Guitar') || key === 'Sitar') key = 'Guitar'
  if (key === 'Keys') key = 'Piano'
  if (key === 'Pitched Percussion') key = 'Drums'
  if (key === 'Strings' || key === 'Wind') key = 'note'
  const fill = ['play', 'pause'].includes(key) ? 'currentColor' : 'none'
  return `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="${fill}"><path d="${paths[key] || paths.wave}"/></svg>`
}
document.querySelectorAll('[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon)))

// Draw an original sleeve for each track from its title.
function sleeve(title, canvas = $('#art')) {
  const c = canvas.getContext('2d')
  c.setTransform(canvas.width / 256, 0, 0, canvas.height / 256, 0, 0)
  let seed = [...title].reduce((v, ch) => v + ch.charCodeAt(0), 0)
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const sky = c.createLinearGradient(0, 0, 0, 256)
  ;['#372b87', '#af5eac', '#ff9884', '#ffcb86', '#663285', '#1d124d'].forEach((col, i) =>
    sky.addColorStop(i / 5, col),
  )
  c.fillStyle = sky
  c.fillRect(0, 0, 256, 256)
  c.fillStyle = '#ffefc3'
  c.beginPath()
  c.arc(148, 106, 46, 0, 2 * Math.PI)
  c.fill()
  for (let i = 0; i < 80; i++) c.fillRect(rand() * 256, rand() * 85, rand() * 2, 1.3)
  for (let layer = 0; layer < 5; layer++) {
    c.fillStyle = ['#b95681', '#914478', '#643173', '#40225e', '#1c1340'][layer]
    let y = 0
    for (let x = 0; x < 256; x++) {
      y = y * 0.97 + rand() * 5 - 2.5
      const edge = 126 + layer * 23 + 26 * Math.sin(x / 56 + layer * 1.7) + y
      c.fillRect(x, edge, 1, 256)
    }
  }
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = rand() * 32 - 16
    for (let j = 0; j < 3; j++) pixels.data[i + j] += grain
  }
  c.putImageData(pixels, 0, 0)
}

const modal = $('#modal'),
  content = $('#content'),
  timeline = $('#timeline')
const time = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
const cropTime = (ms) => time(ms / 1000) + '.' + String(ms % 1000).padStart(3, '0')
let song,
  context,
  masterGain,
  node,
  version = 0,
  position = 0,
  playing = false,
  loop = null,
  pitch = 0,
  tempo = 1
let panel = '',
  sourceLines = [],
  lines = [],
  selectedLine = -1,
  pending,
  disposeDialog,
  toastTimer
function notify(message) {
  $('#toast').textContent = message
  $('#toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 4500)
}
function dialog(title, html) {
  disposeDialog?.()
  disposeDialog = null
  $('#heading').textContent = title
  content.innerHTML = html
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
$('#close').onclick = () => modal.close()
modal.oncancel = () => pending?.abort()
modal.onclose = () => {
  if (modal.open) return
  disposeDialog?.()
  disposeDialog = null
  content.replaceChildren()
  pending?.abort()
  if (!song) upload()
}

// The Rust writer stores little-endian PCM WAVs verbatim in local ZIP records.
// Keep slices of the original archive for lossless, instant downloads.
async function stemFiles(zip) {
  const tracks = []
  let offset = 0
  while (offset + 30 <= zip.size) {
    const h = new DataView(await zip.slice(offset, offset + 30).arrayBuffer())
    if (h.getUint32(0, true) !== 0x04034b50) break
    const length = h.getUint32(18, true),
      namesize = h.getUint16(26, true)
    const name = (await zip.slice(offset + 30, offset + 30 + namesize).text()).slice(0, -4)
    if (!Object.hasOwn(colors, name) || h.getUint16(8, true) !== 0)
      throw Error('Unsupported stem format.')
    offset += 30 + namesize + h.getUint16(28, true)
    const blob = zip.slice(offset, offset + length, 'audio/wav')
    if (blob.size !== length || length <= 44) throw Error('Incomplete stem audio.')
    tracks.push({ name, blob })
    offset += length
  }
  if (!tracks.length || tracks.some((t) => t.blob.size !== tracks[0].blob.size))
    throw Error('Incomplete stem archive.')
  return tracks
}

async function unpack(zip, sharedScale) {
  const tracks = await stemFiles(zip)
  for (const track of tracks) {
    const pcm = new Int16Array(await track.blob.slice(44).arrayBuffer())
    Object.assign(track, { pcm, peaks: envelope(pcm), gain: 100, mute: false, solo: false })
  }
  // Preserve relative levels so quiet model spill looks quiet in the mixer.
  const maxima = tracks.map((track) => Math.max(1, ...track.peaks))
  const loudest = Math.max(...maxima)
  for (const [i, track] of tracks.entries()) {
    const scale = sharedScale ? loudest : maxima[i]
    track.peaks = track.peaks.map((x) => Math.pow(x / scale, 0.72))
  }
  return tracks
}

function envelope(pcm, count = 4000) {
  const peaks = new Float32Array(count)
  const step = pcm.length / peaks.length
  for (let i = 0; i < peaks.length; i++) {
    const end = Math.floor((i + 1) * step)
    for (let j = Math.floor(i * step); j < end; j++) peaks[i] = Math.max(peaks[i], Math.abs(pcm[j]))
  }
  return peaks
}

function progressBar(label, stage) {
  return `<div class="split-status"><span id="split-stage">${stage}</span><strong id="split-percent">0%</strong></div>
    <progress id="split-progress" max="100" value="0" aria-label="${label}" aria-describedby="split-stage"></progress>`
}

function showProgress(percent, stage) {
  const bar = $('#split-progress')
  if (!bar || percent < bar.value) return
  bar.value = percent
  $('#split-percent').textContent = percent + '%'
  $('#split-stage').textContent = stage
}

async function postWithProgress(url, file, signal, start = 0, end = 97) {
  const id = crypto.randomUUID()
  const controller = new AbortController()
  let timer
  async function poll() {
    try {
      const response = await fetch('/progress/' + id, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (response.ok) {
        const status = await response.json()
        if (status && !controller.signal.aborted)
          showProgress(start + Math.floor((status.percent * (end - start)) / 97), status.stage)
      }
    } catch {
      // Retry a missed update while the main request is running.
    }
    if (!controller.signal.aborted) timer = setTimeout(poll, 200)
  }
  timer = setTimeout(poll, 75)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'X-StillTrack': file ? 'upload' : 'demo', 'X-StillTrack-Job': id },
      body: file,
      signal,
    })
    if (!response.ok) throw Error(await response.text())
    return response
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

const autoModels = {
  6: 'htdemucs_6s',
  4: 'htdemucs',
  hifi4: 'htdemucs_ft',
  mdx4: 'mdx_extra_q',
}

async function regroup(raw, signal, keep, start = 0) {
  showProgress(start, keep ? 'Updating stems' : 'Detecting instruments')
  const url = keep ? '/regroup?' + new URLSearchParams({ keep: keep.join(',') }) : '/regroup'
  const response = await postWithProgress(url, raw, signal, start)
  const detected = response.headers.get('x-detected').split(',').filter(Boolean)
  return { zip: await response.blob(), detected }
}

async function prepareSong(file, mode, engine, crop, model, signal) {
  const auto = mode === 'auto'
  const native = auto ? model : mode
  const source = file
    ? await fingerprint(file, signal, (n) => showProgress(Math.floor(n / 50), 'Checking library'))
    : null
  const cacheEngine = engine === 'deformer' ? 'deformer-onnx' : engine
  const key = [source, crop?.start || 0, crop?.end || 0, cacheEngine, native].join(':')
  const id = key + ':' + mode
  const entry = file && entries.find((item) => item.id === id)
  if (entry) return openEntry(entry)
  let split = file && (await readSplit(key).catch(() => null))
  if (!split) {
    const params = new URLSearchParams()
    if (file) params.set('engine', engine)
    if (crop?.start) params.set('start_ms', crop.start)
    if (crop && crop.end < crop.duration) params.set('end_ms', crop.end)
    const url = '/split/' + native + (file ? '?' + params : '')
    const response = await postWithProgress(url, file, signal, 0, auto ? 85 : 97)
    showProgress(auto ? 85 : 98, 'Receiving stems')
    split = {
      raw: await response.blob(),
      bpm: Number(response.headers.get('x-bpm')) || null,
      analysis: response.headers.get('x-analysis'),
      device: response.headers.get('x-device'),
      runtime: response.headers.get('x-runtime'),
    }
  }
  const result = auto ? await regroup(split.raw, signal, undefined, 85) : { zip: split.raw }
  return {
    id,
    key,
    source,
    file,
    mode,
    engine,
    crop,
    model: native,
    title: file ? file.name.replace(/\.[^.]+$/, '') : 'Afterglow',
    ...split,
    ...result,
  }
}

async function openProject(file, signal) {
  const hash = await fingerprint(file, signal, (n) =>
    showProgress(Math.floor(n / 10), 'Reading project'),
  )
  const key = 'project:' + hash
  const saved = entries.find((entry) => entry.id === key)
  if (saved) return openEntry(saved)
  const response = await postWithProgress('/project/open', file, signal, 10)
  const data = await response.blob()
  const end = Number(response.headers.get('x-stems-size'))
  const offset = Number(response.headers.get('x-session-offset'))
  const zip = data.slice(0, end, 'application/zip')
  const session = JSON.parse(await data.slice(offset).text())
  const {
    title,
    model,
    engine,
    runtime,
    analysis,
    bpm,
    detected,
    auto,
    tracks,
    master,
    pitch,
    tempo,
    loop,
    lyrics,
  } = session
  return {
    id: key,
    key,
    source: key,
    title,
    model,
    engine,
    runtime,
    analysis,
    bpm,
    detected,
    mode: auto ? 'auto' : model,
    project: { tracks, master, pitch, tempo, loop, lyrics },
    zip,
    raw: auto ? data.slice(end, offset, 'application/zip') : zip,
  }
}

function disconnectPlayer() {
  node?.disconnect()
  node?.port.close()
  node = null
}

async function load(file, mode, engine, crop, model, saved) {
  if (pending) return
  const request = (pending = new AbortController())
  pause()
  const importing = file && /\.dawproject$/i.test(file.name)
  const progress = importing
    ? progressBar('Project progress', 'Reading project')
    : saved
      ? progressBar('Library progress', 'Opening saved stems')
      : file
        ? `<p>${engines[engine].name} · ${modes[mode][0]}</p>
       ${progressBar('Separation progress', 'Checking library')}`
        : progressBar('Demo progress', 'Preparing demo tracks')
  dialog(
    importing
      ? 'Opening project'
      : saved
        ? 'Opening track'
        : file
          ? 'Separating stems'
          : 'Loading demo',
    `${progress}<button id="cancel">Cancel</button>`,
  )
  $('#cancel').onclick = () => modal.close()
  try {
    const next = importing
      ? await openProject(file, request.signal)
      : saved
        ? await openEntry(saved)
        : await prepareSong(file, mode, engine, crop, model, request.signal)
    request.signal.throwIfAborted()
    showProgress(99, 'Preparing the mixer')
    const tracks = (await unpack(next.zip, !!next.engine && next.engine !== 'dsp')).filter(
      (track) => !next.excluded?.includes(track.name),
    )
    const settings = next.project
    if (settings) {
      for (const track of tracks) {
        const mix = settings.tracks.find((t) => t.name === track.name)
        if (mix) Object.assign(track, mix)
      }
    }
    request.signal.throwIfAborted()
    showProgress(100, settings ? 'Project ready' : next.file ? 'Stems ready' : 'Demo ready')
    await new Promise((resolve) => setTimeout(resolve, saved ? 100 : 300))
    request.signal.throwIfAborted()
    if (settings) sourceLines = settings.lyrics
    else if (!song || next.source !== song.source) sourceLines = []
    song = { ...next, tracks, duration: tracks[0].pcm.length / 88200 }
    disconnectPlayer()
    loop = settings?.loop ?? null
    position = loop?.start ?? 0
    pitch = settings?.pitch ?? 0
    tempo = settings?.tempo ?? 1
    if (settings) setMaster(settings.master)
    showPanel('')
    loadVideo(song.file)
    render()
    $('main').inert = !$('#shade').hidden
    modal.close()
    drawLibrary()
    if ((song.file || settings) && !next.saved) remember(song)
  } catch (error) {
    if (!request.signal.aborted) {
      dialog(
        importing ? 'Could not open project' : 'Could not load audio',
        `<p></p>${file && !importing ? '<button id="retry">Change engine or mode</button>' : ''}<button id="another">Choose another file</button>`,
      )
      content.querySelector('p').textContent = error.message
      if ($('#retry')) $('#retry').onclick = () => chooseMode(file, mode, engine, crop, model)
      $('#another').onclick = upload
    }
  } finally {
    pending = null
  }
}

function render() {
  sleeve(song.title)
  $('#name').textContent = $('#name').title = song.title
  $('#demo').hidden = !!song.file || !!song.project
  $('#format').textContent = song.project
    ? 'Project'
    : song.file
      ? song.file.name.split('.').pop().toUpperCase()
      : 'WAV'
  $('#mode').disabled = !!song.project && song.mode !== 'auto'
  $('#mode svg:last-child').toggleAttribute('hidden', $('#mode').disabled)
  $('#duration').textContent = $('#end').textContent = song.crop
    ? cropTime(Math.round(song.duration * 1000))
    : time(song.duration)
  $('#mode span').textContent =
    song.mode === 'auto'
      ? `Auto · ${song.tracks.length} ${song.tracks.length === 1 ? 'stem' : 'stems'}`
      : modes[song.mode][0]
  const engineInfo = $('#engine-info')
  engineInfo.hidden = !song.engine
  engineInfo.textContent = engineName(song)
  engineInfo.textContent +=
    song.mode === 'auto' && song.engine === 'demucs'
      ? ' · ' + autoModels[song.model]
      : modelSuffix(song.engine, song.mode)
  if (!song.project && (song.engine === 'demucs' || song.engine === 'deformer'))
    engineInfo.textContent += song.device === 'cuda' ? ' · GPU' : ' · CPU'
  timeline.setAttribute('aria-valuemax', song.duration)
  $('#grid').style.setProperty('--count', song.tracks.length)
  $('#combine').disabled = song.tracks.length < 2
  const restore = $('#restore-stems')
  restore.hidden = !song.excluded?.length && !song.beforeCombine
  restore.title = song.beforeCombine
    ? 'Undo all combinations and removals'
    : 'Restore removed stems'
  restore.setAttribute('aria-label', restore.title)
  $('#stems').replaceChildren()
  for (const t of song.tracks) {
    const color = colors[t.name]
    const track = (t.element = document.createElement('div'))
    track.className = 'track'
    track.style.setProperty('--color', color)
    track.innerHTML = `<div class="track-top ${t.name.length > 10 ? 'long' : ''}">
      <span class="instrument">${icon(t.name)}</span><b>${t.name}</b>
      <button title="Mute ${t.name}" aria-label="Mute ${t.name}">M</button>
      <button title="Solo ${t.name}" aria-label="Solo ${t.name}">S</button></div>
      <div class="level">${icon('volume')}<input type="range" aria-label="${t.name} volume" min="0" max="100" value="100"><output>100%</output>
      <button class="plain remove-stem" aria-label="Remove ${t.name} stem">${icon('x')}</button></div>`
    const [mute, solo, remove] = track.querySelectorAll('button')
    remove.disabled = song.tracks.length === 1
    remove.title = remove.disabled ? 'Keep at least one stem' : 'Remove ' + t.name + ' stem'
    remove.onclick = () => {
      const keyboard = remove.matches(':focus-visible')
      const index = song.tracks.indexOf(t)
      song.excluded = [...(song.excluded || []), t.name]
      song.tracks.splice(index, 1)
      send({ remove: index, gains: gains() })
      render()
      if ((song.file || song.project) && !song.removed) remember(song)
      if (keyboard) $('#restore-stems').focus({ preventScroll: true })
    }
    if (song.mode === 'auto' && t.name === 'Other') {
      const expand = document.createElement('button')
      expand.className = 'manage-other'
      expand.innerHTML = 'Other ' + icon('down')
      expand.setAttribute('aria-label', 'Manage stems in Other')
      expand.onclick = manageStems
      track.querySelector('b').replaceChildren(expand)
    }
    mute.onclick = () => {
      t.mute = !t.mute
      updateMix()
    }
    solo.onclick = () => {
      t.solo = !t.solo
      updateMix()
    }
    track.querySelector('input').oninput = (e) => {
      t.gain = +e.target.value
      updateMix()
    }
    t.wave = document.createElement('div')
    t.wave.className = 'wave'
    t.wave.style.setProperty('--color', color)
    t.wave.append(document.createElement('canvas'))
    $('#stems').append(track, t.wave)
  }
  draw()
  updateMix()
  updatePractice()
  displayTime()
}

function draw() {
  if (!song) return
  const width = timeline.clientWidth,
    scale = devicePixelRatio
  const seconds = song.duration / Math.max(3, Math.floor(width / 85))
  const interval =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600].find(
      (x) => x >= seconds,
    ) || seconds
  const step = (interval / song.duration) * width
  const ruler = $('#ruler')
  ruler.replaceChildren()
  for (let i = 0; (i * step) / 5 < width; i++) {
    const x = (i * step) / 5
    if (i % 5 === 0 && x < width - 18) {
      const label = document.createElement('span')
      label.textContent =
        interval < 1 ? ((i * interval) / 5).toFixed(1) + 's' : time((i * interval) / 5)
      label.style.left = x + 'px'
      ruler.append(label)
    }
    const tick = document.createElement('i')
    tick.className = i % 5 === 0 ? 'major' : ''
    tick.style.left = x + 'px'
    ruler.append(tick)
  }
  for (const t of song.tracks) {
    const canvas = t.wave.firstChild,
      h = t.wave.clientHeight
    canvas.width = width * scale
    canvas.height = h * scale
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    ctx.fillStyle = '#ffffff10'
    for (let x = step; x < width; x += step) ctx.fillRect(x, 0, 1, h)
    ctx.fillStyle = colors[t.name]
    const bars = Math.ceil(width / 3)
    for (let i = 0; i < bars; i++) {
      const start = Math.floor((i * t.peaks.length) / bars)
      const end = Math.floor(((i + 1) * t.peaks.length) / bars)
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
function slider(input, value) {
  input.value = value
  input.style.setProperty('--fill', (100 * (value - input.min)) / (input.max - input.min) + '%')
}
const master = $('#master-volume')
let previousVolume = 100
function setMaster(value) {
  if (value) previousVolume = value
  slider(master, value)
  master.title = 'Master volume · ' + value + '%'
  master.setAttribute('aria-valuetext', value + '%')
  $('#master-level').textContent = value + '%'
  const button = $('#master-mute')
  button.title = value ? 'Mute master' : 'Unmute master'
  button.setAttribute('aria-label', button.title)
  button.setAttribute('aria-pressed', value === 0)
  button.innerHTML = icon(value ? 'volume' : 'muted')
  if (masterGain) masterGain.gain.setTargetAtTime(value / 100, context.currentTime, 0.008)
}
master.oninput = () => setMaster(master.valueAsNumber)
$('#master-mute').onclick = () => setMaster(master.valueAsNumber ? 0 : previousVolume)
setMaster(master.valueAsNumber)

function updateMix() {
  const levels = gains()
  song.tracks.forEach((t, i) => {
    const [mute, solo] = t.element.querySelectorAll('.track-top > button')
    mute.setAttribute('aria-pressed', t.mute)
    solo.setAttribute('aria-pressed', t.solo)
    slider(t.element.querySelector('input'), t.gain)
    t.element.querySelector('output').textContent = t.gain + '%'
    for (const element of [t.element, t.wave]) element.classList.toggle('quiet', levels[i] === 0)
  })
  send({ gains: levels })
}
$('#reset').onclick = () => {
  for (const t of song.tracks) Object.assign(t, { gain: 100, solo: false, mute: false })
  updateMix()
}
function displayTime() {
  $('#head').style.left = 'min(calc(100% - 2px), ' + (100 * position) / song.duration + '%)'
  $('#now').textContent = time(position)
  timeline.setAttribute('aria-valuenow', position.toFixed(2))
  timeline.setAttribute('aria-valuetext', time(position))
  if (panel === 'lyrics') follow()
  syncVideo()
}
function seek(seconds) {
  position = Math.max(0, Math.min(song.duration, seconds))
  if (loop && (position < loop.start || position >= loop.end)) {
    loop = null
    updatePractice()
    if (panel === 'loop') showPanel('loop')
  }
  send({ position, version: ++version })
  displayTime()
  syncVideo(true)
}
function playIcon() {
  const label = playing ? 'Pause' : 'Play'
  $('#play').title = label + ' (Space)'
  $('#play').setAttribute('aria-label', label)
  $('#play').innerHTML = icon(label.toLowerCase())
  $('#video-play').innerHTML = icon(label.toLowerCase())
  $('#video-play').setAttribute('aria-label', label + ' video')
}
function pause() {
  playing = false
  send({ playing: false })
  video.pause()
  playIcon()
}
async function toggle() {
  if (playing) return pause()
  const currentSong = song
  playing = true
  playIcon()
  try {
    if (!context) {
      context = new AudioContext({ sampleRate: 44100 })
      masterGain = context.createGain()
      masterGain.gain.value = master.valueAsNumber / 100
      masterGain.connect(context.destination)
      await context.audioWorklet.addModule('/player.js')
    }
    await context.resume()
    if (!playing || currentSong !== song) return
    if (!node) {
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
        notify('Playback stopped. Reload this track to try again.')
      }
      const tracks = song.tracks.map((t) => t.pcm)
      node.port.postMessage(
        { tracks, gains: gains() },
        tracks.map((array) => array.buffer),
      )
    }
    if (position >= song.duration) seek(0)
    send({ playing: true, position, version: ++version, tempo, pitch, loop: sampleLoop() })
    syncVideo(true)
  } catch (error) {
    pause()
    notify('Could not start playback. ' + error.message)
  }
}
$('#play').onclick = toggle
const video = $('#video'),
  videoPlayer = $('#video-player'),
  videoSeek = $('#video-seek')
let videoRequest,
  videoUrl,
  videoReady = false
function loadVideo(file) {
  videoRequest?.abort()
  videoReady = false
  video.onloadedmetadata = video.onerror = null
  video.pause()
  video.removeAttribute('src')
  video.load()
  if (videoUrl) URL.revokeObjectURL(videoUrl)
  videoUrl = null
  videoPlayer.hidden = !file || !/\.(mp4|webm|mov|avi)$/i.test(file.name)
  if (videoPlayer.hidden) return

  const status = $('#video-status')
  const request = (videoRequest = new AbortController())
  status.textContent = 'Loading video…'
  videoSeek.max = song.duration
  let fallback = false
  function attach(blob) {
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    videoUrl = URL.createObjectURL(blob)
    video.muted = true
    video.src = videoUrl
  }
  video.onloadedmetadata = () => {
    if (!video.videoWidth) return video.onerror()
    status.textContent = ''
    videoReady = true
    syncVideo(true)
  }
  video.onerror = async () => {
    videoReady = false
    if (fallback) {
      status.textContent = 'Video playback is unavailable in this browser.'
      return
    }
    fallback = true
    status.textContent = 'Preparing a compatible video locally…'
    try {
      const response = await fetch('/preview?kind=video', {
        method: 'POST',
        headers: { 'X-StillTrack': 'upload' },
        body: file,
        signal: request.signal,
      })
      if (!response.ok) throw Error(await response.text())
      const blob = await response.blob()
      if (!request.signal.aborted) attach(blob)
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.message
    }
  }
  attach(file)
}

// The audio worklet owns the transport. Correct video drift after seeks, loop wraps and stalls.
function syncVideo(force = false) {
  if (!videoReady) return
  const at = position + (song.crop?.start || 0) / 1000
  const target = Math.min(at, video.duration)
  slider(videoSeek, position)
  $('#video-time').textContent = time(position) + ' / ' + time(song.duration)
  if (video.playbackRate !== tempo) video.playbackRate = tempo
  if (force || (!video.seeking && Math.abs(video.currentTime - target) > 0.12)) {
    video.currentTime = target
  }
  if (playing && at < video.duration && video.paused) {
    video.play().catch((error) => {
      if (error.name !== 'AbortError' && videoReady) {
        videoReady = false
        $('#video-status').textContent = 'Video playback failed. The stem mixer is still available.'
      }
    })
  }
}
video.onclick = $('#video-play').onclick = toggle
videoSeek.oninput = () => seek(videoSeek.valueAsNumber)
$('#video-fullscreen').hidden = !document.fullscreenEnabled
$('#video-fullscreen').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : videoPlayer.requestFullscreen()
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
  if (!modal.open && !$('#shade').hidden) {
    if (e.key === 'Escape') $('#hide-library').click()
    return
  }
  if (modal.open || !song || e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'Space' && !e.repeat && !e.target.matches('button:focus-visible')) toggle()
  else if (e.key === 'ArrowLeft') seek(position - 5)
  else if (e.key === 'ArrowRight') seek(position + 5)
  else return
  e.preventDefault()
}

function sampleLoop() {
  return loop && { start: Math.floor(loop.start * 44100), end: Math.ceil(loop.end * 44100) }
}
function updatePractice() {
  $('#bpm').textContent = song.bpm ? Math.round(song.bpm * tempo) + ' BPM' : 'BPM —'
  $('#bpm').title = song.bpm ? 'Original tempo · ' + song.bpm + ' BPM' : 'No steady beat detected'
  $('#pitch strong').textContent = (pitch > 0 ? '+' : '') + pitch
  $('#tempo strong').textContent = tempo + '×'
  $('#loop').classList.toggle('active', !!loop)
  $('#region').hidden = !loop
  if (loop) {
    $('#region').style.left = (100 * loop.start) / song.duration + '%'
    $('#region').style.width = (100 * (loop.end - loop.start)) / song.duration + '%'
  }
  send({ pitch, tempo, loop: sampleLoop() })
  syncVideo()
}
for (const button of document.querySelectorAll('.practice button')) {
  button.onclick = () => showPanel(panel === button.id ? '' : button.id)
}
function trackLyrics() {
  const offset = (song.crop?.start || 0) / 1000
  return sourceLines
    .map((line) => ({ ...line, at: line.at - offset }))
    .filter((line, i, all) => line.at < song.duration && (line.at >= 0 || !(all[i + 1]?.at <= 0)))
}
function showPanel(type) {
  panel = type
  for (const button of document.querySelectorAll('.practice button'))
    button.setAttribute('aria-expanded', button.id === type)
  const box = $('#panel')
  box.hidden = !type
  box.replaceChildren()
  if (!type) return
  if (type === 'lyrics') {
    lines = trackLyrics()
    box.innerHTML =
      '<div class="flex"><h2>Timed lyrics</h2><button id="import">Import LRC</button></div><div id="lines"></div>'
    $('#import').onclick = () => $('#lrc').click()
    if (!lines.length)
      $('#lines').innerHTML =
        '<p>Load a timestamped .lrc file to follow the words as you play. Click any line to jump to it.</p>'
    for (const line of lines) {
      const button = document.createElement('button')
      button.className = 'plain'
      const label = document.createElement('span')
      label.textContent = time(Math.max(0, line.at))
      button.append(label, line.text)
      button.onclick = () => seek(line.at)
      $('#lines').append(button)
    }
    selectedLine = -1
    follow()
  } else if (type === 'loop') {
    const start = loop?.start ?? (position >= song.duration - 0.1 ? 0 : position)
    const end = loop?.end ?? Math.min(song.duration, start + 8)
    box.innerHTML = `<div class="flex">
      <label>Start (s) <input id="a" type="number" step="0.01" value="${+start.toFixed(2)}"></label>
      <label>End (s) <input id="b" type="number" step="0.01" value="${Math.floor(end * 100) / 100}"></label>
      <button id="clear" ${loop ? '' : 'hidden'}>Clear loop</button><button class="primary" id="apply">${loop ? 'Update' : 'Set'} loop</button></div>`
    $('#apply').onclick = () => {
      const a = $('#a').valueAsNumber,
        b = $('#b').valueAsNumber
      if (!(a >= 0 && b <= song.duration && b - a >= 0.1))
        return notify('Choose at least 0.1 seconds between 0 and ' + song.duration.toFixed(2) + '.')
      loop = { start: a, end: b }
      updatePractice()
      seek(a)
      showPanel('loop')
    }
    $('#clear').onclick = () => {
      loop = null
      updatePractice()
      showPanel('loop')
    }
  } else {
    const key = type === 'pitch'
    box.innerHTML = `<div class="flex"><label for="adjust">${key ? 'Pitch (semitones)' : 'Tempo'}</label>
      <input id="adjust" type="range" ${key ? 'min="-12" max="12" step="1"' : 'min="0.5" max="2" step="0.05"'}><button id="default">Reset</button></div>`
    const adjust = $('#adjust')
    slider(adjust, key ? pitch : tempo)
    adjust.oninput = () => {
      if (key) pitch = +adjust.value
      else tempo = +adjust.value
      slider(adjust, +adjust.value)
      updatePractice()
    }
    $('#default').onclick = () => {
      adjust.value = key ? 0 : 1
      adjust.oninput()
    }
  }
  box.scrollIntoView({ block: 'nearest' })
}
function follow() {
  const index = lines.findLastIndex((line) => line.at <= position)
  if (index === selectedLine) return
  const list = $('#lines')
  list.children[selectedLine]?.classList.remove('active')
  selectedLine = index
  if (index >= 0) {
    const line = list.children[index]
    line.classList.add('active')
    list.scrollTop +=
      line.getBoundingClientRect().top -
      list.getBoundingClientRect().top -
      list.clientHeight / 2 +
      line.clientHeight / 2
  }
}
$('#lrc').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  const source = await file.text()
  const offset = Number(source.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000
  const timed = []
  for (const row of source.split(/\r?\n/)) {
    const pattern = /\[(\d+):(\d{1,2}(?:\.\d+)?)\]/g
    const text = row.replace(pattern, '').trim()
    for (const [, minutes, seconds] of row.matchAll(pattern)) {
      const at = Math.max(0, minutes * 60 + Number(seconds) - offset)
      if (text) timed.push({ at, text })
    }
  }
  if (!timed.length) return notify('Use LRC lines such as [00:12.50]First line.')
  sourceLines = timed.sort((a, b) => a.at - b.at)
  showPanel('lyrics')
}

async function cropAudio(file, mode, engine, crop, model) {
  pause()
  dialog(
    'Crop audio',
    `<p class="filename"></p>${progressBar('Waveform progress', 'Reading file')}
    <button id="skip-crop">Use full track</button>`,
  )
  $('.filename').textContent = file.name
  const request = new AbortController()
  disposeDialog = () => request.abort()
  const proceed = (range) => chooseMode(file, mode, engine, range, model)
  $('#skip-crop').onclick = () => proceed(null)
  try {
    const response = await postWithProgress('/preview', file, request.signal)
    showProgress(85, 'Receiving audio')
    const samples = new Float32Array(await response.arrayBuffer())
    if (request.signal.aborted || !modal.open) return
    showProgress(95, 'Preparing waveform')
    const audio = new AudioBuffer({
      length: samples.length,
      sampleRate: Number(response.headers.get('x-sample-rate')),
    })
    audio.copyToChannel(samples, 0)
    const peaks = envelope(samples, 160)
    showProgress(100, 'Waveform ready')
    await new Promise((resolve) => setTimeout(resolve, 150))
    if (!request.signal.aborted && modal.open) showCrop(file.name, audio, peaks, crop, proceed)
  } catch (error) {
    if (request.signal.aborted || !modal.open) return
    dialog(
      'Preview unavailable',
      '<p></p><button id="another">Choose another file</button><button id="skip-crop">Use full track</button>',
    )
    content.querySelector('p').textContent = error.message
    $('#another').onclick = upload
    $('#skip-crop').onclick = () => proceed(null)
  }
}

function showCrop(name, audio, peaks, crop, proceed) {
  const duration = Math.max(1, Math.round(audio.duration * 1000))
  dialog(
    'Crop audio',
    `<p class="filename"></p>
    <div class="crop-wave">
      <canvas width="${peaks.length * 6}" height="200" aria-hidden="true"></canvas>
      <div id="crop-region"><span data-edge="start"></span><span data-edge="end"></span></div>
      <i id="crop-head" hidden></i>
    </div>
    <div class="flex crop-scale"><small>0:00</small><small>${cropTime(duration)}</small></div>
    <div class="flex crop-fields">
      <label>Start (s)<input id="crop-start" type="number" min="0" step="0.001" required></label>
      <label>End (s)<input id="crop-end" type="number" min="0" step="0.001" required></label>
    </div>
    <div class="flex crop-tools">
      <button id="preview-crop"></button><output id="crop-length"></output>
      <button id="reset-crop" class="plain">Reset</button>
    </div>
    <small id="crop-error" role="alert" hidden></small>
    <button id="apply-crop" class="primary">Continue</button>`,
  )
  $('.filename').textContent = name
  const wave = $('.crop-wave'),
    region = $('#crop-region'),
    head = $('#crop-head')
  const startField = $('#crop-start'),
    endField = $('#crop-end')
  const preview = $('#preview-crop'),
    apply = $('#apply-crop')
  const canvas = wave.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const maximum = Math.max(0.0001, ...peaks)
  ctx.fillStyle = '#b9a2ff'
  peaks.forEach((peak, i) => {
    const height = Math.max(2, Math.pow(peak / maximum, 0.72) * 172)
    ctx.fillRect(6 * i, (canvas.height - height) / 2, 4, height)
  })

  let start, end, player, source, animation
  function stop() {
    cancelAnimationFrame(animation)
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
      source = null
    }
    head.hidden = true
    preview.innerHTML = icon('play') + 'Preview'
  }
  disposeDialog = () => {
    stop()
    player?.close()
  }
  function play(from) {
    stop()
    player ??= new AudioContext()
    player.resume()
    source = player.createBufferSource()
    source.buffer = audio
    const gain = player.createGain()
    gain.gain.value = master.valueAsNumber / 100
    source.connect(gain).connect(player.destination)
    source.onended = stop
    const began = player.currentTime
    source.start(began, from / 1000, (end - from) / 1000)
    preview.innerHTML = icon('pause') + 'Stop'
    head.hidden = false
    function update() {
      const elapsed = (player.currentTime - began) * 1000
      head.style.left = (100 * Math.min(end, from + elapsed)) / duration + '%'
      animation = requestAnimationFrame(update)
    }
    update()
  }
  preview.onclick = () => (source ? stop() : play(start))

  function updateRange() {
    stop()
    start = Math.round(startField.valueAsNumber * 1000)
    end = Math.round(endField.valueAsNumber * 1000)
    const valid = startField.validity.valid && endField.validity.valid && start < end
    preview.disabled = apply.disabled = !valid
    $('#crop-error').hidden = valid
    $('#crop-length').textContent = valid ? cropTime(end - start) : ''
    if (!valid) return
    region.style.left = (100 * start) / duration + '%'
    region.style.right = (100 * (duration - end)) / duration + '%'
    apply.textContent = start === 0 && end === duration ? 'Use full track' : 'Use selection'
  }
  function setRange(a, b) {
    startField.value = a / 1000
    endField.value = b / 1000
    updateRange()
  }
  startField.max = endField.max = duration / 1000
  startField.oninput = endField.oninput = updateRange
  $('#crop-error').textContent =
    'Use times from 0 to ' + duration / 1000 + ' s, with the end after the start.'
  $('#reset-crop').onclick = () => setRange(0, duration)
  apply.onclick = () => proceed(start === 0 && end === duration ? null : { start, end, duration })
  setRange(crop?.start ?? 0, crop?.end ?? duration)

  // Anchor the drag to the initial pointer so the boundary doesn't jump by the handle width.
  wave.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || apply.disabled) return
    const rect = wave.getBoundingClientRect()
    const edge = event.target.dataset.edge
    if (!edge) {
      const at = Math.round((duration * (event.clientX - rect.left)) / rect.width)
      if (at >= start && at < end) play(at)
      return
    }
    const origin = edge === 'start' ? start : end
    wave.setPointerCapture(event.pointerId)
    wave.onpointermove = (move) => {
      if (move.pointerId !== event.pointerId) return
      const at = origin + Math.round((duration * (move.clientX - event.clientX)) / rect.width)
      if (edge === 'start') setRange(Math.max(0, Math.min(end - 1, at)), end)
      else setRange(start, Math.min(duration, Math.max(start + 1, at)))
    }
  }
  wave.onlostpointercapture = () => {
    wave.onpointermove = null
  }
}

function upload() {
  dialog(
    'New track',
    `<button id="drop">${icon('upload')}Choose a file or drop it here<small>MP3, WAV, FLAC, M4A · MP4, WebM, MOV, AVI</small></button>
    <p>Crop the audio or use the full track, then choose a separation mode. Audio stays on this device.</p>
    <button id="open-project" class="option">${icon('layers')}<span><strong>Open project</strong><small>Load a StillTrack .dawproject with its stems and mix</small></span></button>
    <button id="sample">Open demo track</button>`,
  )
  $('#drop').onclick = () => $('#source').click()
  $('#open-project').onclick = () => $('#project-file').click()
  $('#sample').onclick = () => load(null, '4')
}
async function choose(file) {
  if (!file) return
  if (/\.dawproject$/i.test(file.name)) return load(file)
  if (!/\.(mp3|wav|flac|m4a|mp4|webm|mov|avi)$/i.test(file.name)) {
    dialog(
      'Unsupported file',
      '<p>Choose audio, video or a StillTrack .dawproject file.</p><button>Choose another file</button>',
    )
    content.querySelector('button').onclick = upload
    return
  }
  if (entries.length) {
    const request = new AbortController()
    dialog(
      'Checking library',
      progressBar('Library progress', 'Reading file') + '<button id="cancel">Cancel</button>',
    )
    disposeDialog = () => request.abort()
    $('#cancel').onclick = () => modal.close()
    const hash = await fingerprint(file, request.signal, (value) =>
      showProgress(value, 'Reading file'),
    ).catch(() => null)
    if (request.signal.aborted || !modal.open) return
    const matches = entries.filter((entry) => entry.source === hash)
    if (matches.length) {
      dialog(
        'Already in your library',
        '<p class="filename"></p><div id="matches"></div><button id="new-split">Choose another crop or mode</button>',
      )
      $('.filename').textContent = file.name
      for (const entry of matches) $('#matches').append(entryRow(entry, false))
      $('#new-split').onclick = () => cropAudio(file)
      return
    }
  }
  cropAudio(file)
}
$('#upload').onclick = upload
$('#project-file').onchange = $('#source').onchange = (e) => {
  choose(e.target.files[0])
  e.target.value = ''
}
window.ondragover = (e) => e.preventDefault()
window.ondrop = (e) => {
  e.preventDefault()
  if (!pending) choose(e.dataTransfer.files[0])
}
$('#mode').onclick = () =>
  song.project
    ? manageStems()
    : chooseMode(song.file, song.mode, song.engine, song.crop, song.model)
function chooseMode(
  file,
  selected = song?.mode || '4',
  engine = song?.engine || 'demucs',
  crop,
  model = song?.model,
) {
  const picker = file
    ? `<div class="flex crop-summary"><small></small><button id="edit-crop" class="plain">Edit crop</button></div>
    <div class="engines" role="group" aria-label="Separation engine">
    ${Object.entries(engines)
      .map(
        ([id, info]) =>
          `<button data-engine="${id}"><span>${info.name.replace('/', '/<wbr>')}</span></button>`,
      )
      .join('')}
  </div>`
    : ''
  const options = (
    file ? ['auto', '2', 'hifi', 'mdx2', '4', 'hifi4', 'mdx4', '6', '12'] : ['2', 'hifi', '4', '6']
  )
    .map(
      (id) =>
        `<button class="option" data-mode="${id}"><span><strong>${modes[id][0]}</strong><small>${modes[id][1]}</small></span>${icon('check')}</button>`,
    )
    .join('')
  dialog(
    'Choose separation mode',
    `<p class="filename"></p>${picker}${options}
    <p id="engine-note" aria-live="polite">The demo plays isolated synth parts. Upload a mix to choose a separation engine.</p>
    <button class="primary" id="split">${file ? 'Separate stems' : 'Open demo'}</button>`,
  )
  $('.filename').textContent = file?.name || 'Afterglow · Demo'
  const engineButtons = content.querySelectorAll('[data-engine]')
  const buttons = [...content.querySelectorAll('[data-mode]')]
  if (file) {
    $('[data-mode=auto]').insertAdjacentHTML(
      'afterend',
      `<label id="model-row" hidden>Demucs model
      <select id="auto-model">${['6', '4', 'hifi4', 'mdx4'].map((key) => `<option value="${key}">${autoModels[key]} · ${key === '6' ? 6 : 4} stems</option>`).join('')}</select></label>`,
    )
    if (['4', '6', 'hifi4', 'mdx4'].includes(model) && selected === 'auto')
      $('#auto-model').value = model
  }
  const currentModel = () => (engine === 'deformer' ? '12' : $('#auto-model')?.value)
  function chooseEngine(id) {
    engine = id
    for (const button of engineButtons) {
      button.setAttribute('aria-pressed', button.dataset.engine === id)
    }
    const fallback = id === 'demucs' ? {} : { hifi4: '4', mdx2: '2', mdx4: '4' }
    if (id === 'deformer') fallback.hifi = '2'
    else fallback['12'] = '6'
    if (id === 'dsp') fallback.auto = '4'
    $('#engine-note').textContent = engines[id].note
    for (const button of buttons) {
      const mode = button.dataset.mode
      button.hidden = Object.hasOwn(fallback, mode)
      button.disabled = button.hidden
      button.querySelector('strong').textContent = modes[mode][0] + modelSuffix(id, mode)
      button.querySelector('small').textContent =
        modes[mode][1] + (mode === 'hifi' && id === 'dsp' ? ' · longer analysis window' : '')
    }
    select(fallback[selected] || selected)
  }
  for (const button of engineButtons) button.onclick = () => chooseEngine(button.dataset.engine)
  function select(id) {
    selected = id
    if (file) $('#model-row').hidden = selected !== 'auto' || engine !== 'demucs'
    for (const button of buttons) {
      const active = button.dataset.mode === selected
      button.classList.toggle('chosen', active)
      button.setAttribute('aria-pressed', active)
      button.querySelector('svg').style.visibility = active ? 'visible' : 'hidden'
    }
  }
  for (const button of buttons) button.onclick = () => select(button.dataset.mode)
  select(selected)
  if (file) {
    chooseEngine(engine)
    $('.crop-summary small').textContent = crop
      ? cropTime(crop.start) + ' – ' + cropTime(crop.end)
      : 'Full track'
    $('#edit-crop').onclick = () => cropAudio(file, selected, engine, crop, currentModel())
  }
  $('#split').onclick = () => load(file, selected, file ? engine : undefined, crop, currentModel())
}
function download(blob, suffix) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = song.title + ' - ' + suffix
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function projectSettings() {
  return {
    tracks: song.tracks.map(({ name, gain, mute, solo }) => ({ name, gain, mute, solo })),
    master: master.valueAsNumber,
    pitch,
    tempo,
    loop,
    lyrics: trackLyrics().map(({ at, text }) => ({ at: Math.max(0, at), text })),
  }
}

async function exportProject() {
  if (pending) return
  const request = (pending = new AbortController())
  dialog(
    'Project Export',
    progressBar('Project progress', 'Preparing tracks') + '<button id="cancel">Cancel</button>',
  )
  $('#cancel').onclick = () => modal.close()
  try {
    const session = {
      version: 1,
      title: song.title,
      model: song.model,
      engine: song.engine,
      runtime: song.runtime,
      frames: Math.round(song.duration * 44100),
      analysis: song.analysis,
      bpm: song.bpm,
      // Share the final audio for edited groups, without the original raw tracks.
      auto: song.mode === 'auto' && !song.excluded?.length && !song.beforeCombine,
      detected: song.excluded?.length || song.beforeCombine ? [] : song.detected || [],
      ...projectSettings(),
    }
    const metadata = new Blob([JSON.stringify(session)])
    const length = new DataView(new ArrayBuffer(4))
    length.setUint32(0, metadata.size, true)
    const files = song.tracks.map((t) => t.blob)
    if (session.auto) {
      const raw = await stemFiles(song.raw)
      files.push(...raw.map((t) => t.blob))
    }
    const response = await postWithProgress(
      '/project/export',
      new Blob([length, metadata, ...files]),
      request.signal,
    )
    showProgress(98, 'Saving project')
    const file = await response.blob()
    request.signal.throwIfAborted()
    download(file, 'Project.dawproject')
    modal.close()
  } catch (error) {
    if (!request.signal.aborted) {
      dialog('Could not export project', '<p></p><button id="retry">Try again</button>')
      content.querySelector('p').textContent = error.message
      $('#retry').onclick = exportProject
    }
  } finally {
    pending = null
  }
}

$('#export').onclick = () => {
  const formats = {
    wav: 'Stereo WAV · 44.1 kHz · 16-bit',
    mp3: 'Stereo MP3 · 320 kbps',
    midi: 'Editable notes (.mid) from local Basic Pitch transcription. Drum hits are estimated separately. Dense parts may need editing.',
  }
  let format = 'wav'
  const options = song.tracks
    .map(
      (t) =>
        `<button class="option stem-export" style="--color:${colors[t.name]}"><i class="instrument">${icon(t.name)}</i><span>${t.name}</span><small>WAV</small>${icon('download')}</button>`,
    )
    .join('')
  dialog(
    'Export',
    `<button id="export-project" class="option">${icon('layers')}<span><strong>Project Export</strong>
      <small>Share all stems and the mix in one .dawproject file. StillTrack also restores lyrics, loop, pitch and tempo.</small></span>${icon('download')}</button>
    <div class="engines formats" role="group" aria-label="Export format">
      <button data-format="wav">WAV</button><button data-format="mp3">MP3</button><button data-format="midi">MIDI</button>
    </div><p id="format-note"></p>${options}
    <button class="primary" id="all">${icon('download')}Export all stems (.zip)</button>
    <small id="export-status" role="status"></small>`,
  )
  const status = $('#export-status')
  const selectors = content.querySelectorAll('[data-format]')
  const controls = content.querySelectorAll('button')
  function selectFormat(id) {
    format = id
    status.textContent = ''
    for (const button of selectors)
      button.setAttribute('aria-pressed', button.dataset.format === id)
    for (const label of content.querySelectorAll('.stem-export small'))
      label.textContent = id.toUpperCase()
    $('#format-note').textContent =
      formats[id] +
      (id === 'midi' ? '' : '. Mixer levels and practice settings apply to playback only.')
  }
  async function save(track) {
    const extension = format === 'midi' ? 'mid' : format
    const filename = track ? track.name + '.' + extension : 'Stems.zip'
    const body = track ? track.blob : song.zip
    const selection =
      !track && song.excluded?.length
        ? '?' + new URLSearchParams({ keep: song.tracks.map((t) => t.name).join(',') })
        : ''
    if (format === 'wav' && !selection) return download(body, filename)
    const request = new AbortController()
    disposeDialog = () => request.abort()
    for (const control of controls) control.disabled = true
    status.textContent = {
      midi: 'Transcribing notes locally…',
      mp3: 'Encoding MP3 locally…',
      wav: 'Packing stems…',
    }[format]
    try {
      const response = await fetch(
        '/export/' + format + '/' + encodeURIComponent(track?.name || 'all') + selection,
        {
          method: 'POST',
          headers: { 'X-StillTrack': 'export' },
          body,
          signal: request.signal,
        },
      )
      if (!response.ok) throw Error(await response.text())
      const result = await response.blob()
      if (!modal.open || request.signal.aborted) return
      const empty = response.headers.get('x-empty-stems')
      status.textContent = empty
        ? 'No notes detected in ' + empty + '. These MIDI tracks are silent.'
        : ''
      download(result, filename)
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.message
    } finally {
      for (const control of controls) control.disabled = false
    }
  }
  for (const button of selectors) button.onclick = () => selectFormat(button.dataset.format)
  selectFormat(format)
  content
    .querySelectorAll('.stem-export')
    .forEach((button, i) => (button.onclick = () => save(song.tracks[i])))
  $('#export-project').onclick = exportProject
  $('#all').onclick = () => save()
}
function instrumentScores() {
  const names =
    song.engine === 'deformer'
      ? deformerStems
      : ['Vocals', 'Drums', 'Bass', 'Guitar', 'Piano', 'Other']
  return song.analysis
    .split(',')
    .map((score, i) => ({ name: names[i], score: parseFloat(score) }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => b.score - a.score)
}

$('#restore-stems').onclick = () => updateStems()

$('#combine').onclick = () => {
  const names = song.tracks.map((t) => t.name)
  dialog(
    'Combine stems',
    `<label>Combine into<select id="destination">${names.map((name) => `<option>${name}</option>`).join('')}</select></label>
    <p>Select the parts to add. The combined stem uses the destination’s name, volume, mute and solo settings.</p>
    ${names.map((name) => `<label class="part"><input type="checkbox" value="${name}"><i class="instrument" style="--color:${colors[name]}">${icon(name)}</i>${name}</label>`).join('')}
    <button class="primary" id="apply-combine" disabled>Combine stems</button>`,
  )
  const destination = $('#destination')
  const apply = $('#apply-combine')
  const checks = [...content.querySelectorAll('.part input')]
  const selected = () => checks.filter((input) => input.checked).map((input) => input.value)
  function refresh() {
    for (const input of checks) {
      input.parentElement.hidden = input.value === destination.value
      if (input.parentElement.hidden) input.checked = false
    }
    apply.disabled = !selected().length
    apply.textContent = 'Combine into ' + destination.value
  }
  destination.onchange = refresh
  for (const input of checks) input.onchange = refresh
  refresh()
  apply.onclick = () => updateStems({ combine: [destination.value, ...selected()] })
}

function manageStems() {
  const options = instrumentScores()
    .filter((item) => item.name !== 'Other')
    .map(
      ({ name, score }) =>
        `<label class="part"><input type="checkbox" value="${name}" ${song.tracks.some((t) => t.name === name) ? 'checked' : ''}>${name}<small>${score.toFixed(1)}%</small></label>`,
    )
    .join('')
  dialog(
    'Manage stems',
    `<p>Checked instruments get their own tracks. Other collects the rest. Percentages show estimated audio energy.</p>
    ${options}<button id="restore-parts" class="plain">Restore automatic selection</button>
    ${song.excluded?.length || song.beforeCombine ? '<p>Regrouping undoes combinations and removals. Unchecked parts go into Other.</p>' : ''}
    <button class="primary" id="apply-parts">Apply to mixer</button>`,
  )
  const checks = [...content.querySelectorAll('.part input')]
  $('#restore-parts').onclick = () => {
    for (const input of checks) input.checked = song.detected.includes(input.value)
  }
  $('#apply-parts').onclick = () => {
    const keep = checks.filter((input) => input.checked).map((input) => input.value)
    updateStems({ keep })
  }
}

async function updateStems({ keep, combine } = {}) {
  if (pending) return
  const request = (pending = new AbortController())
  const resume = playing
  pause()
  dialog(
    'Updating mixer',
    progressBar('Grouping progress', 'Updating stems') + '<button id="cancel">Cancel</button>',
  )
  $('#cancel').onclick = () => modal.close()
  try {
    let result
    if (combine) {
      const params = new URLSearchParams({ combine: combine.join(',') })
      const response = await postWithProgress('/regroup?' + params, song.zip, request.signal)
      result = { zip: await response.blob(), beforeCombine: song.beforeCombine || song.zip }
    } else if (keep) {
      result = await regroup(song.raw, request.signal, keep)
    } else {
      result = { zip: song.beforeCombine || song.zip }
    }
    showProgress(99, 'Preparing the mixer')
    const excluded = combine ? song.excluded || [] : []
    const tracks = (await unpack(result.zip, !!song.engine && song.engine !== 'dsp')).filter(
      (track) => !excluded.includes(track.name),
    )
    request.signal.throwIfAborted()
    for (const track of tracks) {
      const old = song.tracks.find((t) => t.name === track.name)
      if (old) Object.assign(track, { gain: old.gain, mute: old.mute, solo: old.solo })
    }
    disconnectPlayer()
    song = { ...song, beforeCombine: null, ...result, tracks, excluded }
    if (song.project) song.project = projectSettings()
    render()
    showProgress(100, 'Stems ready')
    modal.close()
    if ((song.file || song.project) && !song.removed) remember(song)
  } catch (error) {
    if (!request.signal.aborted) {
      modal.close()
      notify(error.message)
    }
  } finally {
    pending = null
    if (resume) toggle()
  }
}

$('#analysis').onclick = () => {
  if (song.analysis === 'demo') {
    dialog(
      'Demo instruments',
      '<p>Afterglow uses a synthesized vowel lead, drums, bass, plucked strings, electric piano and pads. These are the original parts grouped for your chosen mode.</p><button class="primary">Analyze a file</button>',
    )
    content.querySelector('button').onclick = upload
    return
  }
  const estimates = instrumentScores()
  const rows = estimates
    .map(
      ({ name, score }) =>
        `<div class="meter flex"><i class="instrument" style="--color:${colors[name]}">${icon(name)}</i>${name}<b>${score >= 12 ? 'Strong' : score >= 3 ? 'Possible' : 'Weak'}</b></div>`,
    )
    .join('')
  if (song.mode === 'auto') {
    dialog(
      'Instrument analysis',
      `<p>Auto-Stem checks overall energy and short passages. Quiet tracks can contain leakage.</p>${rows}<button class="primary" id="manage">Manage stems</button>`,
    )
    $('#manage').onclick = manageStems
  } else if (song.engine !== 'dsp') {
    const detail =
      song.engine === 'deformer'
        ? song.mode === '12'
          ? 'Use Solo to check each instrument family.'
          : 'Choose 12-Stem to mix each family separately.'
        : song.mode === '6'
          ? 'Guitar and piano can overlap. Use Solo to check each part.'
          : 'Other includes guitar and piano. Choose Demucs 4.1 in 6-Stem mode to separate them.'
    dialog(
      'Instrument analysis',
      `<p>Relative energy in the parts estimated by ${engineName(song)} before grouping. Quiet parts may contain spill from other instruments.</p>${rows}<p>${detail}</p>`,
    )
  } else {
    dialog(
      'Instrument analysis',
      `<p>Estimated from stereo position, bass frequencies, attacks and groups of related harmonics across the recording.</p>${rows}<p>These cues can overlap. Guitar and piano are particularly hard to distinguish. Use Solo to check each estimate.</p>`,
    )
  }
}
$('#guide').onclick = () =>
  dialog(
    'How to use StillTrack',
    `<ol>
  <li>Upload audio or video<p>Choose New track or drop a file on the mixer. Video uses the first audio track. Drag the waveform handles or enter start and end times in seconds. Preview the selection or keep the full track. The player and exports use the selected range.</p></li>
  <li>Choose an engine and mode<p>Auto-Stem detects parts using Demucs or DeFormer-S. Open Other or Instrument analysis to change groups. Rust DSP offers AI-free filtering. The library saves the source and stems in this browser for reuse.</p></li>
  <li>Listen, mix and practice<p>Mute (M) or solo (S) a stem. Choose Combine, pick the stem to keep and check the parts to add. Restore undoes all combinations and removals. Adjust master volume beside Play. Video follows the mix below the stems. Drag the playhead, set a loop, adjust pitch or tempo, and import timed LRC lyrics. Space toggles playback. Arrow keys skip 5 seconds.</p></li>
  <li>Export your tracks<p>Choose WAV, MP3 or MIDI for individual tracks or a ZIP. Project Export saves the mix and all stems in one .dawproject. Open it from New track or drop it on the mixer to skip separation.</p></li>
</ol>`,
  )

const compact = matchMedia('(max-width: 1100px)')
let entries = []
function showLibrary(open) {
  $('#library').hidden = !open
  $('#shade').hidden = !open || !compact.matches
  $('#library-toggle').setAttribute('aria-expanded', open)
  $('main').inert = !song || !$('#shade').hidden
  if (open && compact.matches) $('#hide-library').focus()
}
$('#library-toggle').onclick = () => showLibrary($('#library').hidden)
$('#hide-library').onclick = $('#shade').onclick = () => {
  showLibrary(false)
  $('#library-toggle').focus()
}
compact.onchange = () => showLibrary(!compact.matches)
$('#filter').oninput = drawLibrary
function entryRow(entry, removable = true) {
  const row = document.createElement('div')
  row.className = 'saved-row'
  const open = document.createElement('button')
  open.className = 'saved-track'
  open.innerHTML =
    '<canvas width="84" height="84"></canvas><span><strong></strong><small></small><small></small></span>'
  const label =
    entry.mode === 'auto'
      ? 'Auto (' +
        entry.count +
        ') · ' +
        (entry.engine === 'deformer' ? engineName(entry) : autoModels[entry.model])
      : modes[entry.mode][0] + ' · ' + engineName(entry)
  const info = [
    entry.bpm && entry.bpm + ' BPM',
    entry.crop
      ? cropTime(entry.crop.start) + ' – ' + cropTime(entry.crop.end)
      : time(entry.duration),
  ]
    .filter(Boolean)
    .join(' · ')
  open.querySelector('strong').textContent = entry.title
  open.querySelector('small').textContent = entry.project
    ? 'Project · ' + modes[entry.mode][0]
    : label
  open.querySelector('small:last-child').textContent = info
  open.title = [entry.title, label, info].join(' · ')
  if (song?.id === entry.id) open.setAttribute('aria-current', 'true')
  sleeve(entry.title, open.querySelector('canvas'))
  open.onclick = () => {
    if (compact.matches) showLibrary(false)
    openSaved(entry)
  }
  row.append(open)
  if (removable) {
    const remove = document.createElement('button')
    remove.className = 'plain remove-entry'
    remove.innerHTML = icon('trash')
    remove.setAttribute('aria-label', 'Remove ' + entry.title + ' from library')
    remove.onclick = () => {
      dialog(
        'Remove saved split?',
        '<p class="filename"></p><p>This removes the saved split from this browser. Your original file stays on disk.</p><button id="remove">Remove from library</button><button id="cancel">Cancel</button>',
      )
      $('.filename').textContent = open.title
      $('#cancel').onclick = () => modal.close()
      $('#remove').onclick = async () => {
        $('#remove').disabled = true
        try {
          await removeEntry(entry)
          if (song?.id === entry.id) song.removed = true
          await refreshLibrary()
        } catch {
          notify('Could not remove this split.')
        }
        modal.close()
      }
    }
    row.append(remove)
  }
  return row
}
function drawLibrary() {
  const filter = $('#filter').value.toLowerCase().trim()
  const list = $('#saved')
  list.replaceChildren()
  for (const entry of entries) {
    if (entry.title.toLowerCase().includes(filter)) list.append(entryRow(entry))
  }
  if (!list.childElementCount) {
    list.innerHTML = entries.length
      ? '<p>No matching tracks</p>'
      : `<div class="empty-library">${icon('layers')}<strong>No saved tracks</strong><p>Separate a track to save it here automatically.</p></div>`
  }
}
async function refreshLibrary() {
  entries = (await listEntries()).sort((a, b) => b.saved - a.saved)
  drawLibrary()
}
async function remember(track) {
  $('#storage-note').textContent = 'Saving to library…'
  try {
    await saveEntry(track)
    await refreshLibrary()
    $('#storage-note').textContent = 'Saved in this browser'
  } catch {
    $('#storage-note').textContent = 'Save failed · Check browser storage'
    notify('Could not save this split. Check browser storage or export the tracks now.')
  }
}
function openSaved(entry) {
  return load(null, entry.mode, entry.engine, entry.crop, entry.model, entry)
}
showLibrary(!compact.matches)
try {
  await refreshLibrary()
} catch {
  $('#storage-note').textContent = 'Browser storage unavailable'
}
if (entries.length) openSaved(entries[0])
else load(null, '4')
