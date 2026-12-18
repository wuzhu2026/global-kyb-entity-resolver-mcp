import { Actor } from 'apify'
import { billable, resolveAll } from './resolver.ts'
import type { KybInput } from './types.ts'

await Actor.init()
try {
  const input = await Actor.getInput<KybInput>()
  for await (const record of resolveAll(input ?? {})) {
    await Actor.pushData({ ...record })
    if (billable(record)) {
      try {
        const receipt = await Actor.charge({ eventName: 'entity-verified', count: 1 })
        if (receipt.eventChargeLimitReached) break
      } catch (error) { console.warn('Could not charge entity-verified', error) }
    }
  }
  await Actor.exit()
} catch (error) {
  console.error(error)
  await Actor.fail({ statusMessage: String(error).slice(0, 250) })
}
