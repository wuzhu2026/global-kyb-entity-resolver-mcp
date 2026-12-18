import { computeNameSimilarity, isLeiCode, normalizeCompanyName } from '../matching.ts'
import { gleifLimit, request } from '../rate_limiter.ts'
import type { GleifEntity, ParentEntityRef, SourceErrors } from '../types.ts'

const base = 'https://api.gleif.org/api/v1/lei-records'
interface RecordData {
  id: string
  attributes: {
    entity: {
      legalName: { name: string }
      legalAddress?: { country?: string }
      otherNames?: { name: string }[] | null
      status: string
    }
    registration: { status: string }
  }
  relationships?: Record<string, { links?: { 'lei-record'?: string } }>
}

function ref(row: RecordData): ParentEntityRef {
  const entity = row.attributes.entity
  return { lei: row.id, legalName: entity.legalName.name, countryCode: entity.legalAddress?.country ?? null }
}

async function byUrl(url: string): Promise<RecordData | null> {
  if (!url.startsWith(base + '/')) throw new Error('Unexpected GLEIF record link')
  const response = await request(url, gleifLimit, true)
  return response ? (await response.json()).data : null
}

async function search(query: string, field: string, country?: string, term = query) {
  const params = new URLSearchParams({ [`filter[${field}]`]: query, 'page[size]': '5' })
  if (country) params.set('filter[entity.legalAddress.country]', country)
  const response = await request(`${base}?${params}`, gleifLimit)
  const rows: RecordData[] = (await response!.json()).data
  return rows.map(row => ({
    row, score: computeNameSimilarity(term, ref(row).legalName),
    priority: Number(row.attributes.entity.status === 'ACTIVE') + Number(row.attributes.registration.status === 'ISSUED'),
  }))
}

export async function lookupGleif(query: string, country: string | undefined, parents: boolean, errors: SourceErrors): Promise<GleifEntity | null> {
  let row: RecordData | null
  let matchConfidence = 1
  if (isLeiCode(query)) row = await byUrl(base + '/' + query.toUpperCase())
  else {
    const candidates = await search(query, 'entity.legalName', country)
    if (!candidates.some(c => c.score >= 0.85)) {
      try { candidates.push(...await search(query, 'fulltext', country)) }
      catch (error) { errors.gleif = String(error) }
      // Expand common abbreviated legal suffixes before falling back to the suffix-stripped core name.
      const suffixExpansions: [RegExp, string][] = [
        [/\s+AG$/i, ' Aktiengesellschaft'],
        [/\s+CORP\.?$/i, ' Corporation'],
        [/\s+INC\.?$/i, ' Incorporated'],
        [/\s+LTD\.?$/i, ' Limited'],
      ]
      for (const [pattern, fullSuffix] of suffixExpansions) {
        if (pattern.test(query) && !candidates.some(c => c.score >= 0.85)) {
          try { candidates.push(...await search(query.replace(pattern, fullSuffix), 'entity.legalName', country, query)) }
          catch (error) { errors.gleif = String(error) }
          break
        }
      }
      const core = normalizeCompanyName(query).core
      if (core && core.length >= 4 && core !== normalizeCompanyName(query).full && !candidates.some(c => c.score >= 0.85)) {
        try { candidates.push(...await search(core, 'entity.legalName', country, query)) }
        catch (error) { errors.gleif = String(error) }
      }
    }
    const best = candidates.sort((a, b) => b.score - a.score || b.priority - a.priority)[0]
    if (!best || best.score < 0.65) return null
    row = best.row
    matchConfidence = best.score
  }
  if (!row) return null
  async function parent(kind: 'direct' | 'ultimate') {
    const url = row?.relationships?.[kind + '-parent']?.links?.['lei-record']
    if (!parents || !url) return null
    try {
      const data = await byUrl(url)
      return data ? ref(data) : null
    } catch (error) {
      errors[kind === 'direct' ? 'directParent' : 'ultimateParent'] = String(error)
      return null
    }
  }
  const [directParent, ultimateParent] = await Promise.all([parent('direct'), parent('ultimate')])
  const { entity, registration } = row.attributes
  return {
    ...ref(row), matchConfidence, directParent, ultimateParent,
    otherNames: (entity.otherNames ?? []).map(n => n.name),
    entityStatus: entity.status, registrationStatus: registration.status,
  }
}
