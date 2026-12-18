import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

interface Entry { expires: number, value: string }
const memory = new Map<string, Entry>()
const pending = new Map<string, Promise<string>>()

async function store() {
  const { Actor } = await import('apify')
  return Actor.openKeyValueStore('global-kyb-public-cache')
}

async function load(key: string, fetchValue: () => Promise<string>, ttl: number) {
  const file = `.tmp_cache/${key}.json`
  const platform = process.env.APIFY_IS_AT_HOME === '1'
  let entry: Entry | null = null
  try {
    entry = platform ? await (await store()).getValue<Entry>(key)
      : JSON.parse(await readFile(file, 'utf8'))
  } catch { /* A missing or unreadable cache is a miss. */ }
  if (entry && entry.expires > Date.now() && typeof entry.value === 'string') {
    memory.set(key, entry)
    return entry.value
  }
  const value = await fetchValue()
  entry = { value, expires: Date.now() + ttl }
  memory.set(key, entry)
  try {
    if (platform) await (await store()).setValue(key, entry)
    else {
      await mkdir('.tmp_cache', { recursive: true })
      const temp = file + '.' + randomUUID()
      await writeFile(temp, JSON.stringify(entry))
      await rename(temp, file)
    }
  } catch (error) { console.warn('Cache write failed', key, error) }
  return value
}

export async function cached(key: string, fetchValue: () => Promise<string>, ttl = 6 * 3600_000) {
  const hit = memory.get(key)
  if (hit && hit.expires > Date.now()) return hit.value
  if (!pending.has(key)) pending.set(key, load(key, fetchValue, ttl).finally(() => pending.delete(key)))
  return pending.get(key)!
}
