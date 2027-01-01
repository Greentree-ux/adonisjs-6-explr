import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'

const url = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}/api/health`

test.group('Health endpoint', () => {
  test('answers ok without signing in, to GET and HEAD', async ({ assert }) => {
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { status: 'ok' })

    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(head.status, 200)
  })

  test('answers 503 without details when the database fails', async ({ assert, cleanup }) => {
    const original = db.rawQuery
    cleanup(() => {
      db.rawQuery = original
    })
    db.rawQuery = (() => Promise.reject(new Error('secret-host refused'))) as any

    const response = await fetch(url)
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { status: 'unavailable' })
  })
})
