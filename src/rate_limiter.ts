// A one-token bucket spaces departures even after long idle periods.
export class TokenBucket {
  private next = 0
  private interval: number
  constructor(rate: number) {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Invalid rate')
    this.interval = 1000 / rate
  }

  async acquire() {
    while (performance.now() < this.next) {
      await new Promise(resolve => setTimeout(resolve, Math.ceil(this.next - performance.now())))
    }
    this.next = performance.now() + this.interval
  }
}

export const secLimit = new TokenBucket(8)
export const gleifLimit = new TokenBucket(10)

export async function request(url: string, limit?: TokenBucket, allowMissing = false) {
  for (let attempt = 0; ; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 1000))
    await limit?.acquire()
    let response: Response
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': 'GlobalKybEntityResolver/0.1 (wuzhu2026@gmail.com)' },
        signal: AbortSignal.timeout(45000),
      })
    } catch (error) {
      if (attempt) throw error
      continue
    }
    if (response.ok) return response
    await response.body?.cancel()
    if (allowMissing && response.status === 404) return null
    if (!attempt && (response.status === 429 || response.status >= 500)) continue
    throw new Error(`HTTP ${response.status} ${url}`)
  }
}
