import { cached } from '../cache.ts'
import { normalizeCompanyName, similarity, type Normalized } from '../matching.ts'
import { request } from '../rate_limiter.ts'
import type { OfacMatchedEntry, SanctionsScreening } from '../types.ts'

type Entry = Omit<OfacMatchedEntry, 'score' | 'matchedTerm'> & { aliases: string[] }

export function parseSdn(csv: string): Entry[] {
  const entries: Entry[] = []
  let row: (string | null)[] = [], field = '', quoted = false
  for (let i = 0; i <= csv.length; i++) {
    const c = csv[i] ?? '\n'
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\r' || c === '\n')) {
      const value = field.trim()
      row.push(value === '-0-' || !value ? null : value)
      field = ''
      if (c === ',') continue
      const [uid, name, sdnType, program] = row
      if (uid && /^\d+$/.test(uid) && name && row.length >= 12) {
        const aliases = [...(row[11] ?? '').matchAll(/a\.k\.a\.\s*'([^']+)'/gi)].map(m => m[1])
        entries.push({ uid, name, sdnType, program, aliases })
      }
      row = []
    } else field += c
  }
  if (quoted) throw new Error('Incomplete SDN CSV')
  return entries
}

function keys(term: Normalized) {
  const keys = new Set(term.tokens)
  // Include character trigrams for single-token misspellings with no shared words.
  for (const token of term.tokens) {
    for (let i = 0; i + 3 <= token.length; i++) keys.add('#' + token.slice(i, i + 3))
  }
  return keys
}

export class OfacIndex {
  private postings = new Map<string, number[]>()
  private names: { term: Normalized, entry: Entry }[] = []

  constructor(entries: Entry[]) {
    for (const entry of entries) {
      for (const name of [entry.name, ...entry.aliases]) {
        const term = normalizeCompanyName(name)
        const id = this.names.push({ term, entry }) - 1
        for (const key of keys(term)) {
          if (!this.postings.has(key)) this.postings.set(key, [])
          this.postings.get(key)!.push(id)
        }
      }
    }
  }

  screen(terms: string[], minScore: number): SanctionsScreening {
    const hits = new Map<string, OfacMatchedEntry>()
    const seen = new Set<string>()
    for (const matchedTerm of terms) {
      const query = normalizeCompanyName(matchedTerm)
      if (!query.full || seen.has(query.full)) continue
      seen.add(query.full)
      const ids = new Set<number>()
      for (const key of keys(query)) for (const id of this.postings.get(key) ?? []) ids.add(id)
      for (const id of ids) {
        const { term, entry } = this.names[id]
        const score = similarity(query, term)
        const { uid, name, program, sdnType } = entry
        if (score >= minScore && score > (hits.get(uid)?.score ?? 0)) {
          hits.set(uid, { uid, name, program, sdnType, score, matchedTerm })
        }
      }
    }
    const matches = [...hits.values()].sort((a, b) => b.score - a.score || a.uid.localeCompare(b.uid)).slice(0, 5)
    return { minScore, matches }
  }
}

let current: { csv: string, index: OfacIndex } | undefined
export async function screenOfac(terms: string[], minScore: number) {
  const csv = await cached('sdn', async () => {
    const response = await request('https://www.treasury.gov/ofac/downloads/sdn.csv')
    const text = await response!.text()
    if (!/^\s*\d+,"/.test(text) || !text.includes('\n')) throw new Error('Invalid SDN download')
    return text
  })
  if (current?.csv !== csv) {
    const entries = parseSdn(csv)
    if (!entries.length) throw new Error('Empty SDN list')
    current = { csv, index: new OfacIndex(entries) }
  }
  return current.index.screen(terms, minScore)
}
