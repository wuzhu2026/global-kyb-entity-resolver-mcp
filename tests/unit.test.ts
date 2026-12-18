import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeCompanyName, computeNameSimilarity, isLeiCode, isCikCode } from '../src/matching.ts'
import { OfacIndex, parseSdn } from '../src/sources/ofac.ts'
import { filings, matchSec, padCik } from '../src/sources/sec.ts'
import { lookupGleif } from '../src/sources/gleif.ts'
import { TokenBucket } from '../src/rate_limiter.ts'
import { billable, resolveEntity, validate } from '../src/resolver.ts'
import type { GleifEntity, SecProfile } from '../src/types.ts'

const csv = `306,"BANK, ""CUBA""",-0- ,"CUBA",-0-,-0-,-0-,-0-,-0-,-0-,-0-,"a.k.a. 'BNC'.\r\na.k.a. 'BANCO NACIONAL DE CUBA'."\r\n307,"Other Corp",Entity,-0-,-0-,-0-,-0-,-0-,-0-,-0-,-0-,-0-`
const entries = parseSdn(csv)
const index = new OfacIndex(entries)
const entity: GleifEntity = {
  lei: '54930027SQL2KPSDBM58', legalName: 'Apple Distribution International Limited',
  otherNames: ['BNC'], countryCode: 'IE', registrationStatus: 'LAPSED', entityStatus: 'INACTIVE',
  matchConfidence: 0.8, directParent: { lei: 'a', legalName: 'Operations Inc', countryCode: 'IE' },
  ultimateParent: { lei: 'b', legalName: 'Apple Inc.', countryCode: 'US' },
}
const directory = [{ title: 'Apple Inc.', ticker: 'AAPL', cik_str: 320193 }]
const profile: SecProfile = {
  cik: '0000320193', matchedVia: 'ultimate_parent', tickers: ['AAPL'], entityName: 'Apple Inc.',
  exchanges: [], sic: null, sicDescription: null, category: null, latestFilings: [],
}
const services = {
  lookupGleif: async () => entity, lookupSec: async () => profile,
  screenOfac: async (terms: string[], min: number) => index.screen(terms, min),
}

test('normalizes punctuation, accents, ampersands and stacked suffixes', () => {
  assert.deepEqual(normalizeCompanyName(' Café & Tea Holdings Pte. Ltd. '), {
    full: 'cafe and tea holdings pte ltd', core: 'cafe and tea', tokens: ['cafe', 'and', 'tea'],
  })
})
test('exact, core and reordered matches', () => {
  assert.equal(computeNameSimilarity('Apple Inc.', 'APPLE INC'), 1)
  assert.equal(computeNameSimilarity('Apple LLC', 'Apple'), 0.95)
  assert.ok(computeNameSimilarity('Alpha Beta', 'Beta Alpha') > 0.9)
  assert.equal(computeNameSimilarity('Siemens AG', 'Siemens Aktiengesellschaft'), 0.95)
})
test('short names require full equality', () => {
  assert.equal(computeNameSimilarity('ABC', 'abc'), 1)
  for (const name of ['AB', 'ABD', 'ABC Inc.', 'ABCD']) assert.equal(computeNameSimilarity('ABC', name), 0)
  assert.equal(computeNameSimilarity('.', '!'), 0)
})
test('identifier shape and CIK zero padding', () => {
  assert.ok(isLeiCode(entity.lei))
  assert.ok(!isLeiCode(entity.lei.slice(0, -1) + 'X'))
  assert.ok(isCikCode('CIK320193'))
  assert.equal(padCik('cik320193'), profile.cik)
  assert.throws(() => padCik('12345678901'))
})
test('RFC 4180 quotes, embedded CRLF, null fields and aliases', () => {
  assert.equal(entries.length, 2)
  assert.equal(entries[0].name, 'BANK, "CUBA"')
  assert.equal(entries[0].sdnType, null)
  assert.deepEqual(entries[0].aliases, ['BNC', 'BANCO NACIONAL DE CUBA'])
  assert.equal(entries[1].program, null)
  assert.throws(() => parseSdn('1,"unfinished'))
})
test('SDN index keeps best match per UID and guards short aliases', () => {
  const hits = index.screen(['BNC', 'bnc', 'BANK, CUBA'], 1).matches
  assert.equal(hits.length, 1)
  assert.equal(hits[0].matchedTerm, 'BNC')
  assert.equal(index.screen(['BNK'], 0.5).matches.length, 0)
})
test('trigrams retrieve misspelled single words, top five only', () => {
  const idx = new OfacIndex(Array.from({ length: 7 }, (_, i) => ({ ...entries[0], uid: String(i), name: 'Petroleum' })))
  assert.equal(idx.screen(['Petroleun'], 0.84).matches.length, 5)
  assert.equal(idx.screen(['Petroleun'], 1).matches.length, 0)
})
test('SEC CIK and ticker take precedence', () => {
  for (const query of ['aapl', 'CIK320193', '320193']) {
    assert.deepEqual(matchSec(query, entity, directory), { cik: profile.cik, matchedVia: 'entity' })
  }
})
test('SEC tries ultimate then direct parent', () => {
  assert.equal(matchSec(entity.legalName, entity, directory)?.matchedVia, 'ultimate_parent')
  assert.equal(matchSec('subsidiary', { ...entity, ultimateParent: null, directParent: entity.ultimateParent }, directory)?.matchedVia, 'direct_parent')
  assert.equal(matchSec('unknown', null, directory), null)
})
test('filing priority, limit and archive link', () => {
  const [item] = filings(profile.cik, { form: ['4', '10-K'], filingDate: ['2026-01-01', '2025-01-01'],
    accessionNumber: ['a', '123-45'], primaryDocument: ['a.htm', 'b.htm'] }, 1)
  assert.equal(item.form, '10-K')
  assert.equal(item.url, 'https://www.sec.gov/Archives/edgar/data/320193/12345/b.htm')
})
test('concurrent bucket acquisitions are spaced', async () => {
  const bucket = new TokenBucket(8)
  const start = performance.now()
  await Promise.all([bucket.acquire(), bucket.acquire(), bucket.acquire()])
  assert.ok(performance.now() - start >= 249)
})
test('flags, other-name screening and disclaimer', async () => {
  const row = await resolveEntity('subsidiary', {}, services)
  assert.deepEqual(row.riskFlags, ['INACTIVE_ENTITY', 'LAPSED_LEI_RENEWAL', 'OFAC_POTENTIAL_HIT', 'LOW_MATCH_CONFIDENCE', 'SEC_MATCHED_VIA_PARENT'])
  assert.match(row.disclaimer, /not legal advice or statutory compliance certification/)
  assert.ok(billable(row))
})
test('failed lookups remain distinct from negative results', async () => {
  const fail = async () => { throw new Error('offline') }
  const row = await resolveEntity('BNC', {}, { ...services, lookupGleif: fail, lookupSec: fail })
  assert.deepEqual(row.riskFlags, ['OFAC_POTENTIAL_HIT'])
  assert.ok(row.sourceErrors.gleif && row.sourceErrors.sec)
  assert.ok(billable(row))
  const partial = await resolveEntity('Apple', {}, { ...services, screenOfac: fail })
  assert.equal(partial.sanctionsScreening, null)
  assert.ok(partial.sourceErrors.ofac && partial.secProfile)
})
test('empty results are free and disabled sources are skipped', async () => {
  const row = await resolveEntity('none', { includeSecFilings: false, includeOfacScreening: false },
    { ...services, lookupGleif: async () => null })
  assert.deepEqual(row.riskFlags, ['NO_GLEIF_RECORD_FOUND'])
  assert.equal(row.sanctionsScreening, null)
  assert.equal(billable(row), false)
})
test('single query, batch bounds and option ranges', () => {
  assert.deepEqual(validate({ query: ' AAPL ' }).queries, ['AAPL'])
  for (const input of [{}, { queries: Array(101).fill('x') }, { query: ' ' }, { query: 'x', maxFilings: 21 },
    { query: 'x', countryCode: 'USA' }, { query: 'x', ofacMinScore: 0.49 }]) assert.throws(() => validate(input))
})
test('GLEIF direct LEI, missing parent and recoverable parent failure', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/direct')) return new Response(null, { status: 404 })
    if (url.endsWith('/ultimate')) return new Response(null, { status: 403 })
    return Response.json({ data: { id: entity.lei, attributes: {
      entity: { legalName: { name: 'Example' }, status: 'ACTIVE' }, registration: { status: 'ISSUED' },
    }, relationships: Object.fromEntries(['direct', 'ultimate'].map(kind => [kind + '-parent', {
      links: { 'lei-record': url + '/' + kind },
    }])) } })
  })
  const errors = {}
  const result = await lookupGleif(entity.lei.toLowerCase(), undefined, true, errors)
  assert.equal(result?.matchConfidence, 1)
  assert.equal(result?.directParent, null)
  assert.deepEqual(Object.keys(errors), ['ultimateParent'])
  assert.equal(mock.mock.callCount(), 3)
})

test('cache coalesces concurrent requests and retries after a failed refresh', async () => {
  const { cached } = await import('../src/cache.ts')
  const { randomUUID } = await import('node:crypto')
  const { unlink } = await import('node:fs/promises')
  const key = randomUUID()
  let calls = 0
  const fetchValue = async () => String(++calls)
  try {
    await assert.rejects(cached(key, async () => { throw new Error('network') }))
    assert.deepEqual(await Promise.all([cached(key, fetchValue, 0), cached(key, fetchValue, 0)]), ['1', '1'])
    assert.equal(await cached(key, fetchValue), '2')
    assert.equal(await cached(key, fetchValue), '2')
  } finally {
    await unlink(`.tmp_cache/${key}.json`).catch(() => {})
  }
})

test('GLEIF country filter and fulltext fallback break ties by active issued status', async t => {
  const urls: URL[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    urls.push(new URL(url))
    assert.equal(new Headers(options.headers).get('User-Agent'), 'GlobalKybEntityResolver/0.1 (wuzhu2026@gmail.com)')
    const data = ['INACTIVE', 'ACTIVE'].map(status => ({
      id: status, attributes: { entity: { legalName: { name: 'Example Corp' }, status }, registration: { status: 'ISSUED' } },
    }))
    return Response.json({ data: urls.length === 1 ? [] : data })
  })
  const row = await lookupGleif('Example', 'US', false, {})
  assert.equal(row?.lei, 'ACTIVE')
  assert.equal(urls[0].searchParams.get('filter[entity.legalName]'), 'Example')
  assert.equal(urls[1].searchParams.get('filter[fulltext]'), 'Example')
  assert.ok(urls.every(url => url.searchParams.get('filter[entity.legalAddress.country]') === 'US'))
})

test('ticker and CIK queries refine low-confidence GLEIF via SEC entityName and screen it against OFAC', async () => {
  const gleifCalls: string[] = []
  const screened: string[][] = []
  const appleGleif: GleifEntity = {
    lei: 'HWUPKR0MPOU8FGXBT394', legalName: 'Apple Inc.', otherNames: [], countryCode: 'US',
    entityStatus: 'ACTIVE', registrationStatus: 'ISSUED', matchConfidence: 1,
    directParent: null, ultimateParent: null,
  }
  const wrongGleif: GleifEntity = {
    lei: 'WRONG123', legalName: 'AAPL PROJECTS PRIVATE LIMITED', otherNames: [], countryCode: 'IN',
    entityStatus: 'ACTIVE', registrationStatus: 'ISSUED', matchConfidence: 0.72,
    directParent: null, ultimateParent: null,
  }
  const refinedServices = {
    lookupGleif: async (q: string) => {
      gleifCalls.push(q)
      return q === 'Apple Inc.' ? appleGleif : wrongGleif
    },
    lookupSec: async () => ({ ...profile, matchedVia: 'entity' as const }),
    screenOfac: async (terms: string[], min: number) => {
      screened.push(terms)
      return index.screen(terms, min)
    },
  }
  const tickerRow = await resolveEntity('AAPL', {}, refinedServices)
  assert.equal(tickerRow.lei, 'HWUPKR0MPOU8FGXBT394')
  assert.equal(tickerRow.legalName, 'Apple Inc.')
  assert.deepEqual(gleifCalls, ['AAPL', 'Apple Inc.'])
  assert.ok(screened[0].includes('Apple Inc.'))

  gleifCalls.length = 0
  const cikRow = await resolveEntity('CIK320193', {}, refinedServices)
  assert.equal(cikRow.lei, 'HWUPKR0MPOU8FGXBT394')
  assert.deepEqual(gleifCalls, ['Apple Inc.'])
})
