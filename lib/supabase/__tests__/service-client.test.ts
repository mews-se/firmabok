import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServiceRoleClient } from '../service-client'

// The real supabase-js on purpose: what matters is that no timer starts, not
// which options we pass.
describe('createServiceRoleClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts no refresh timer', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')

    const client = createServiceRoleClient('http://127.0.0.1:1', 'service-key')
    // getSession waits for the auth client to finish initializing, which is
    // where the timer would start.
    await client.auth.getSession()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(setIntervalSpy).not.toHaveBeenCalled()
  })

  it('sends the service key', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('[]', { status: 200 }))

    await createServiceRoleClient('http://127.0.0.1:1', 'service-key').from('companies').select('id')

    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toContain('http://127.0.0.1:1/rest/v1/companies')
    const headers = new Headers(init?.headers)
    expect(headers.get('apikey')).toBe('service-key')
    expect(headers.get('authorization')).toBe('Bearer service-key')
  })
})
