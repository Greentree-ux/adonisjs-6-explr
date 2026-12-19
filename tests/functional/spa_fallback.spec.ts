import { test } from '@japa/runner'

const baseUrl = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}`

test.group('SPA fallback route', () => {
  test('unknown API paths answer a JSON 404 instead of the SPA', async ({ assert }) => {
    for (const path of ['/api', '/api/does-not-exist', '/api/does-not-exist?x=1']) {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: { accept: 'application/json, text/plain, */*' },
      })

      assert.equal(response.status, 404, path)
      assert.include(response.headers.get('content-type') ?? '', 'application/json', path)
      assert.deepEqual(await response.json(), { message: 'Not found' }, path)
    }
  })

  test('real API routes are still reached', async ({ assert }) => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { accept: 'application/json' },
    })

    assert.equal(response.status, 401)
  })

  test('other paths, including ones that merely start with "api", still get the SPA', async ({
    assert,
  }) => {
    for (const path of ['/some/spa/route', '/apiary']) {
      const response = await fetch(`${baseUrl}${path}`, { headers: { accept: 'text/html' } })

      assert.equal(response.status, 200, path)
      assert.include(response.headers.get('content-type') ?? '', 'text/html', path)
    }
  })
})
