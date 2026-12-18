import { isCikCode } from './matching.ts'
import { lookupGleif } from './sources/gleif.ts'
import { lookupSec } from './sources/sec.ts'
import { screenOfac } from './sources/ofac.ts'
import type { GleifEntity, KybEntityRecord, KybInput, RiskFlag, SourceErrors } from './types.ts'

const sources = { lookupGleif, lookupSec, screenOfac }
const disclaimer = 'Public registry screening aid only. This is not legal advice or statutory compliance certification. Verify identities and potential sanctions matches independently.'

export function validate(input: KybInput) {
  const queries = input.queries ?? (input.query === undefined ? [] : [input.query])
  if (!Array.isArray(queries) || !queries.length || queries.length > 100 ||
      queries.some(q => typeof q !== 'string' || !q.trim())) throw new Error('Provide 1–100 non-empty queries')
  if (input.countryCode !== undefined && (typeof input.countryCode !== 'string' || !/^[a-z]{2}$/i.test(input.countryCode))) {
    throw new Error('Expected an ISO-2 countryCode')
  }
  for (const flag of [input.includeParentOwnership, input.includeSecFilings, input.includeOfacScreening]) {
    if (flag !== undefined && typeof flag !== 'boolean') throw new Error('Expected boolean option')
  }
  const { maxFilings = 5, ofacMinScore = 0.84 } = input
  if (!Number.isInteger(maxFilings) || maxFilings < 1 || maxFilings > 20) throw new Error('Invalid maxFilings')
  if (!Number.isFinite(ofacMinScore) || ofacMinScore < 0.5 || ofacMinScore > 1) throw new Error('Invalid ofacMinScore')
  return { ...input, queries: queries.map(q => q.trim()), countryCode: input.countryCode?.toUpperCase(), maxFilings, ofacMinScore }
}

export async function resolveEntity(query: string, options: KybInput = {}, services = sources): Promise<KybEntityRecord> {
  const config = validate({ ...options, queries: [query] })
  query = config.queries[0]
  const sourceErrors: SourceErrors = {}
  async function isolate<T>(source: keyof SourceErrors, run: () => Promise<T>) {
    try { return await run() }
    catch (error) { sourceErrors[source] = String(error); return null }
  }
  let entity: GleifEntity | null = isCikCode(query)
    ? null
    : await isolate('gleif', () => services.lookupGleif(query, config.countryCode,
        config.includeParentOwnership ?? true, sourceErrors))
  const secProfile = config.includeSecFilings === false
    ? null
    : await isolate('sec', () => services.lookupSec(query, entity, config.maxFilings))
  if (secProfile && secProfile.matchedVia === 'entity' && (!entity || entity.matchConfidence < 0.85)) {
    const refinedErrors: SourceErrors = {}
    const refined = await isolate('gleif', () => services.lookupGleif(secProfile.entityName, config.countryCode,
      config.includeParentOwnership ?? true, refinedErrors))
    if (refined && (!entity || refined.matchConfidence > entity.matchConfidence)) {
      entity = refined
      delete sourceErrors.gleif
      delete sourceErrors.directParent
      delete sourceErrors.ultimateParent
      Object.assign(sourceErrors, refinedErrors)
    }
  }
  const terms = [query, entity?.legalName, secProfile?.entityName, ...(entity?.otherNames ?? []),
    entity?.directParent?.legalName, entity?.ultimateParent?.legalName].filter((s): s is string => !!s)
  const sanctionsScreening = config.includeOfacScreening === false
    ? null
    : await isolate('ofac', () => services.screenOfac(terms, config.ofacMinScore))
  const riskFlags: RiskFlag[] = []
  if (entity?.entityStatus === 'INACTIVE') riskFlags.push('INACTIVE_ENTITY')
  if (entity?.registrationStatus === 'LAPSED') riskFlags.push('LAPSED_LEI_RENEWAL')
  if (sanctionsScreening?.matches.length) riskFlags.push('OFAC_POTENTIAL_HIT')
  if (!entity && !sourceErrors.gleif) riskFlags.push('NO_GLEIF_RECORD_FOUND')
  if (entity && entity.matchConfidence < 0.85) riskFlags.push('LOW_MATCH_CONFIDENCE')
  if (secProfile && secProfile.matchedVia !== 'entity') riskFlags.push('SEC_MATCHED_VIA_PARENT')
  return {
    query, lei: null, legalName: null, countryCode: null, entityStatus: null, registrationStatus: null,
    matchConfidence: 0, otherNames: [], directParent: null, ultimateParent: null, ...entity,
    secProfile, sanctionsScreening, riskFlags, sourceErrors, disclaimer, fetchedAt: new Date().toISOString(),
  }
}

export function billable(row: KybEntityRecord) {
  return Boolean(row.lei || row.secProfile || row.sanctionsScreening?.matches.length)
}

export async function* resolveAll(input: KybInput) {
  const config = validate(input)
  for (const query of config.queries) yield await resolveEntity(query, config)
}
