// Keep large blobs out of the sidebar query. A transaction saves or removes a
// complete split, including any shared source and full-resolution model result.
const stores = ['entries', 'sources', 'splits', 'groups']
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('StillTrack', 1)
  request.onupgradeneeded = () => {
    for (const name of stores) request.result.createObjectStore(name)
  }
  request.onerror = () => reject(request.error)
  request.onsuccess = () => resolve(request.result)
})

async function read(name, key) {
  const db = await database
  return new Promise((resolve, reject) => {
    const store = db.transaction(name).objectStore(name)
    const request = key === undefined ? store.getAll() : store.get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export const listEntries = () => read('entries')
export const readSplit = (key) => read('splits', key)

export async function openEntry(entry) {
  const grouped = entry.mode === 'auto' || entry.combined
  const [file, split, group] = await Promise.all([
    entry.project ? null : read('sources', entry.source),
    readSplit(entry.key),
    grouped ? read('groups', entry.id) : null,
  ])
  if ((!file && !entry.project) || !split || (grouped && !group))
    throw Error('Saved track unavailable. Import the original file again.')
  // Original Auto-Stem entries store just the grouped ZIP.
  if (entry.combined)
    return {
      ...entry,
      file,
      ...split,
      zip: group.zip,
      beforeCombine: group.beforeCombine || split.raw,
    }
  return { ...entry, file, ...split, zip: group || split.raw }
}

async function write(update) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
    try {
      update(...stores.map((name) => tx.objectStore(name)))
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}

export function saveEntry(song) {
  const { file, tracks, zip, raw, beforeCombine, ...entry } = song
  entry.combined = !!beforeCombine
  entry.count = tracks.length
  entry.saved = Date.now()
  return write((entries, sources, splits, groups) => {
    entries.put(entry, entry.id)
    if (file) {
      const source = sources.getKey(entry.source)
      source.onsuccess = () => {
        if (!source.result) sources.put(file, entry.source)
      }
    }
    const split = splits.getKey(entry.key)
    split.onsuccess = () => {
      if (!split.result)
        splits.put(
          {
            raw,
            device: entry.device,
            runtime: entry.runtime,
            bpm: entry.bpm,
            analysis: entry.analysis,
          },
          entry.key,
        )
    }
    if (entry.combined)
      groups.put({ zip, beforeCombine: entry.mode === 'auto' ? beforeCombine : null }, entry.id)
    else if (entry.mode === 'auto') groups.put(zip, entry.id)
    else groups.delete(entry.id)
  })
}

export function removeEntry(entry) {
  return write((entries, sources, splits, groups) => {
    entries.delete(entry.id)
    groups.delete(entry.id)
    const remaining = entries.getAll()
    remaining.onsuccess = () => {
      if (!remaining.result.some((item) => item.source === entry.source))
        sources.delete(entry.source)
      if (!remaining.result.some((item) => item.key === entry.key)) splits.delete(entry.key)
    }
  })
}

// Hash fixed-size chunks to bound memory when importing long videos.
const fingerprints = new WeakMap()
export async function fingerprint(file, signal, onProgress) {
  if (fingerprints.has(file)) return fingerprints.get(file)
  const size = 8 * 1024 * 1024
  const hashes = new Uint8Array(32 * Math.ceil(file.size / size))
  for (let start = 0; start < file.size; start += size) {
    signal.throwIfAborted()
    const bytes = await file.slice(start, start + size).arrayBuffer()
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), 32 * (start / size))
    onProgress?.(Math.floor((100 * Math.min(start + size, file.size)) / file.size))
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', hashes))
  const id = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('')
  fingerprints.set(file, id)
  return id
}
