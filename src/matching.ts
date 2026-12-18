const suffixes = new Set('inc incorporated corp corporation ltd limited llc plc ag aktiengesellschaft gmbh sa sarl sas bv nv co company holdings group international intl pte srl spa oy ab as kk'.split(' '))

export function normalizeCompanyName(raw: string) {
  const full = raw.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ').replace(/[.’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const tokens = full ? full.split(' ') : []
  while (tokens.length > 1 && suffixes.has(tokens.at(-1)!)) tokens.pop()
  return { full, core: tokens.join(' '), tokens }
}

export const isLeiCode = (s: string) => /^[A-Z0-9]{18}[0-9]{2}$/i.test(s)
export const isCikCode = (s: string) => /^(?:CIK)?\d{1,10}$/i.test(s)

function jaroWinkler(a: string, b: string) {
  if (a === b) return 1
  const radius = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const used = new Uint8Array(b.length)
  let matched = ''
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - radius); j <= Math.min(b.length - 1, i + radius); j++) {
      if (!used[j] && a[i] === b[j]) {
        used[j] = 1
        matched += a[i]
        break
      }
    }
  }
  const m = matched.length
  if (!m) return 0
  let reversed = 0, k = 0, prefix = 0
  for (let j = 0; j < b.length; j++) if (used[j] && matched[k++] !== b[j]) reversed++
  const jaro = (m / a.length + m / b.length + 1 - reversed / (2 * m)) / 3
  while (prefix < 4 && prefix < a.length && a[prefix] === b[prefix]) prefix++
  return jaro > 0.7 ? jaro + prefix * 0.1 * (1 - jaro) : jaro
}

export type Normalized = ReturnType<typeof normalizeCompanyName>
export function similarity(a: Normalized, b: Normalized) {
  if (!a.full || !b.full) return 0
  if (a.full === b.full) return 1
  if (Math.min(a.core.replaceAll(' ', '').length, b.core.replaceAll(' ', '').length) < 4) return 0
  if (a.core === b.core) return 0.95
  const x = new Set(a.tokens), y = new Set(b.tokens)
  const dice = 2 * [...x].filter(t => y.has(t)).length / (x.size + y.size)
  const jw = jaroWinkler([...a.tokens].sort().join(' '), [...b.tokens].sort().join(' '))
  const weight = x.size === 1 && y.size === 1 ? 0.9 : 0.65
  return Math.min(0.94, jw * weight + dice * (1 - weight))
}

export function computeNameSimilarity(a: string, b: string) {
  return similarity(normalizeCompanyName(a), normalizeCompanyName(b))
}
