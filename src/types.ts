export interface KybInput {
  queries?: string[]
  query?: string
  countryCode?: string
  includeParentOwnership?: boolean
  includeSecFilings?: boolean
  includeOfacScreening?: boolean
  ofacMinScore?: number
  maxFilings?: number
}

export interface ParentEntityRef {
  lei: string
  legalName: string
  countryCode: string | null
}

export interface GleifEntity extends ParentEntityRef {
  otherNames: string[]
  entityStatus: string
  registrationStatus: string
  matchConfidence: number
  directParent: ParentEntityRef | null
  ultimateParent: ParentEntityRef | null
}

export interface SecFiling {
  form: string
  filingDate: string
  accessionNumber: string
  url: string
}

export interface SecProfile {
  cik: string
  matchedVia: 'entity' | 'ultimate_parent' | 'direct_parent'
  entityName: string
  tickers: string[]
  exchanges: string[]
  sic: string | null
  sicDescription: string | null
  category: string | null
  latestFilings: SecFiling[]
}

export interface OfacMatchedEntry {
  uid: string
  name: string
  matchedTerm: string
  score: number
  program: string | null
  sdnType: string | null
}

export interface SanctionsScreening {
  minScore: number
  matches: OfacMatchedEntry[]
}

export type RiskFlag = 'INACTIVE_ENTITY' | 'LAPSED_LEI_RENEWAL' | 'OFAC_POTENTIAL_HIT'
  | 'NO_GLEIF_RECORD_FOUND' | 'LOW_MATCH_CONFIDENCE' | 'SEC_MATCHED_VIA_PARENT'

export type SourceErrors = Partial<Record<'gleif' | 'directParent' | 'ultimateParent' | 'sec' | 'ofac', string>>

export interface KybEntityRecord extends Omit<GleifEntity, keyof ParentEntityRef | 'entityStatus' | 'registrationStatus'> {
  query: string
  lei: string | null
  legalName: string | null
  countryCode: string | null
  entityStatus: string | null
  registrationStatus: string | null
  secProfile: SecProfile | null
  sanctionsScreening: SanctionsScreening | null
  riskFlags: RiskFlag[]
  sourceErrors: SourceErrors
  disclaimer: string
  fetchedAt: string
}
