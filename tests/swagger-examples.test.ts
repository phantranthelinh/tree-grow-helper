import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { config } from '../src/config'
import { buildServer } from '../src/http/server'
import { AppState } from '../src/setup/state'

describe('Swagger "Try it out" examples', () => {
  let app: FastifyInstance | undefined
  afterEach(async () => {
    await app?.close()
  })

  it('ask about the default plant, bean sprouts, not strawberries', async () => {
    app = buildServer({ state: new AppState(), config })
    const res = await app.inject({ method: 'GET', url: '/docs/json' })
    expect(res.statusCode).toBe(200)
    const spec = res.body
    expect(spec).not.toMatch(/dâu/i)
    expect(spec).toContain('Ủ giá đỗ cần nhiệt độ bao nhiêu?')
  })
})
