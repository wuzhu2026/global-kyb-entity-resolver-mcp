import assert from 'node:assert/strict'
import { resolveEntity } from '../src/resolver.ts'

const start = performance.now()
const samples = ['Apple Distribution International', 'Siemens AG', 'BANCO NACIONAL DE CUBA', 'Nonexistent Fake Entity XYZ 99999']
const rows = await Promise.all(samples.map(async query => {
  const row = await resolveEntity(query)
  console.log(JSON.stringify({
    query, ms: Math.round(performance.now() - start), name: row.legalName, lei: row.lei,
    parent: row.ultimateParent?.legalName, via: row.secProfile?.matchedVia, tickers: row.secProfile?.tickers,
    hits: row.sanctionsScreening?.matches, flags: row.riskFlags, errors: row.sourceErrors,
  }))
  return row
}))
for (const row of rows) assert.deepEqual(row.sourceErrors, {}, row.query)
const [apple, siemens, bank, fake] = rows
assert.match(apple.ultimateParent?.legalName ?? '', /^apple inc\.?$/i)
assert.equal(apple.secProfile?.matchedVia, 'ultimate_parent')
assert.ok(apple.secProfile.tickers.includes('AAPL'))
assert.ok(apple.secProfile.latestFilings.length)
assert.equal(siemens.countryCode, 'DE')
assert.ok(siemens.matchConfidence >= 0.95)
assert.ok(siemens.lei)
assert.equal(apple.sanctionsScreening?.matches.length, 0)
assert.match(siemens.legalName ?? '', /^siemens (ag|aktiengesellschaft)$/i)
assert.ok(bank.riskFlags.includes('OFAC_POTENTIAL_HIT'))
assert.ok(bank.sanctionsScreening?.matches.some(hit => hit.name === bank.query))
assert.ok(fake.riskFlags.includes('NO_GLEIF_RECORD_FOUND'))
assert.equal(fake.secProfile, null)
assert.equal(fake.sanctionsScreening?.matches.length, 0)
console.log('4 live samples passed in', Math.round(performance.now() - start), 'ms')
