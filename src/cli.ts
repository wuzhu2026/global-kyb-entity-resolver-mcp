import { parseArgs } from 'node:util'
import { resolveAll } from './resolver.ts'

const { values } = parseArgs({ options: {
  queries: { type: 'string', multiple: true },
  query: { type: 'string' },
  countryCode: { type: 'string' },
} })
const queries = values.queries?.flatMap(s => s.trim().startsWith('[') ? JSON.parse(s) : s.split(','))
const records = []
for await (const record of resolveAll({ ...values, queries })) records.push(record)
console.log(JSON.stringify(records, null, 2))
