import { cached } from '../cache.ts'
import { isCikCode, normalizeCompanyName, similarity } from '../matching.ts'
import { request, secLimit } from '../rate_limiter.ts'
import type { GleifEntity, SecFiling, SecProfile } from '../types.ts'

const normalizedTitles = new WeakMap<Ticker, ReturnType<typeof normalizeCompanyName>>()
interface Ticker { cik_str: number, ticker: string, title: string }
export function padCik(value: string) {
  if (!isCikCode(value)) throw new Error('Invalid CIK')
  return value.replace(/^CIK/i, '').padStart(10, '0')
}

let directory: { raw: string, rows: Ticker[] } | undefined
async function tickers() {
  const raw = await cached('company_tickers', async () => {
    const response = await request('https://www.sec.gov/files/company_tickers.json', secLimit)
    const text = await response!.text()
    if (!JSON.parse(text)['0']?.ticker) throw new Error('Invalid SEC ticker directory')
    return text
  })
  if (directory?.raw !== raw) directory = { raw, rows: Object.values(JSON.parse(raw)) }
  return directory.rows
}

export function matchSec(query: string, entity: GleifEntity | null, rows: Ticker[]) {
  if (isCikCode(query)) return { cik: padCik(query), matchedVia: 'entity' as const }
  const ticker = rows.find(r => r.ticker === query.toUpperCase())
  if (ticker) return { cik: padCik(String(ticker.cik_str)), matchedVia: 'entity' as const }
  const names: [SecProfile['matchedVia'], string | undefined][] = [
    ['entity', entity?.legalName], ['entity', query],
    ['ultimate_parent', entity?.ultimateParent?.legalName], ['direct_parent', entity?.directParent?.legalName],
  ]
  const seen = new Set<string>()
  for (const [matchedVia, name] of names) {
    if (!name) continue
    const term = normalizeCompanyName(name)
    if (seen.has(term.full)) continue
    seen.add(term.full)
    let best: Ticker | undefined, score = 0
    for (const row of rows) {
      let title = normalizedTitles.get(row)
      if (!title) {
        title = normalizeCompanyName(row.title)
        normalizedTitles.set(row, title)
      }
      const next = similarity(term, title)
      if (next > score) { best = row; score = next }
      if (score === 1) break
    }
    if (best && score >= 0.90) return { cik: padCik(String(best.cik_str)), matchedVia }
  }
  return null
}

const important = new Set(['10-K', '10-Q', '8-K', '20-F', '6-K', 'D', 'S-1'])
export function filings(cik: string, recent: Record<string, string[]>, max: number): SecFiling[] {
  return (recent.form ?? []).map((form, i) => {
    const accessionNumber = recent.accessionNumber[i]
    const doc = recent.primaryDocument?.[i] || accessionNumber + '-index.html'
    const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accessionNumber.replaceAll('-', '')}/${doc}`
    return { form, filingDate: recent.filingDate[i], accessionNumber, url }
  }).sort((a, b) => Number(important.has(b.form)) - Number(important.has(a.form))
    || b.filingDate.localeCompare(a.filingDate)).slice(0, max)
}

export async function lookupSec(query: string, entity: GleifEntity | null, max: number): Promise<SecProfile | null> {
  const match = matchSec(query, entity, isCikCode(query) ? [] : await tickers())
  if (!match) return null
  const response = await request(`https://data.sec.gov/submissions/CIK${match.cik}.json`, secLimit, true)
  if (!response) return null
  const data = await response.json()
  return {
    ...match, entityName: data.name, tickers: data.tickers ?? [], exchanges: data.exchanges ?? [],
    sic: data.sic || null, sicDescription: data.sicDescription || null, category: data.category || null,
    latestFilings: filings(match.cik, data.filings?.recent ?? {}, max),
  }
}
