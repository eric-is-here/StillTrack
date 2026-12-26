// Keep compressed stems in IndexedDB. A changed hash replaces only that track.
const folder = new URL('./demo/ztmy/', import.meta.url)
const downloadPercent = 75

function openCache() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('StillTrackDemo', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('stems')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function cacheEntry(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('stems', value ? 'readwrite' : 'readonly')
    const store = tx.objectStore('stems')
    const request = value ? store.put(value, key) : store.get(key)
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
async function matches(data, asset) {
  if (data?.byteLength !== asset.bytes) return false
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hash === asset.sha256
}
async function loadAsset(db, asset, progress) {
  const url = new URL(asset.file, folder)
  const key = url.href
  if (db) {
    const cached = await cacheEntry(db, key).catch(() => null)
    if (await matches(cached, asset)) {
      progress(asset.bytes)
      return cached
    }
  }
  url.searchParams.set('v', asset.sha256.slice(0, 12))
  const response = await fetch(url)
  if (!response.ok) throw Error('Could not download the demo. Try again later.')
  const reader = response.body.getReader()
  const data = new Uint8Array(asset.bytes)
  let offset = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (offset + value.length > data.length) throw Error('Unexpected demo size. Reload the player.')
    data.set(value, offset)
    offset += value.length
    progress(value.length)
  }
  if (offset !== asset.bytes || !(await matches(data.buffer, asset)))
    throw Error('Incomplete demo download. Try again.')
  // Private browsing or a full disk may prevent saving. Playback still works.
  if (db) await cacheEntry(db, key, data.buffer).catch(() => {})
  return data.buffer
}

function decode(encoded) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      port1.close()
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    postMessage({ encoded, port: port2 }, [encoded, port2])
  })
}

export async function downloadDemo() {
  const response = await fetch(new URL('project.json', folder), { cache: 'no-cache' })
  if (!response.ok) throw Error('Demo unavailable. Try again later.')
  const session = await response.json()
  const { assets, frames } = session
  if (
    !Array.isArray(assets) ||
    assets.length !== session.tracks.length ||
    !assets.every(
      (a) => /^[a-z-]+[.](opus|flac)$/.test(a.file) && Number.isSafeInteger(a.bytes) && a.bytes > 0,
    )
  )
    throw Error('Invalid demo metadata.')
  const db = await openCache().catch(() => null)
  const total = assets.reduce((sum, a) => sum + a.bytes, 0)
  let bytes = 0,
    percent = 0
  function progress(count) {
    bytes += count
    const next = Math.floor((downloadPercent * bytes) / total)
    if (next > percent) {
      percent = next
      postMessage({ percent })
    }
  }
  let files
  try {
    files = await Promise.all(assets.map((asset) => loadAsset(db, asset, progress)))
  } finally {
    db?.close()
  }
  async function loadTrack(name, index) {
    const { left, right } = await decode(files[index])
    // Browser sample-rate conversion can round the final frame in either direction.
    if (Math.abs(left.length - frames) > 1 || right.length !== left.length)
      throw Error('Unexpected duration for ' + name + '.')
    const pcm = new Int16Array(frames * 2)
    const count = Math.min(left.length, frames)
    for (let i = 0; i < count; i++) {
      pcm[2 * i] = Math.max(-32768, Math.min(32767, Math.round(left[i] * 32768)))
      pcm[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(right[i] * 32768)))
    }
    return pcm
  }
  // Each decoded stereo pair needs about 96 MB before PCM conversion.
  const parallel = navigator.deviceMemory >= 8 && !navigator.userAgentData?.mobile ? 3 : 1
  return { session, loadTrack, start: downloadPercent, parallel }
}
