import { test } from '@japa/runner'
import ReminderService from '#services/reminder_service'

const service = ReminderService as any

async function waitFor(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

test.group('Reminder worker', (group) => {
  group.each.setup(async () => {
    await ReminderService.stop()
    const original = {
      getConnectionString: service.getConnectionString,
      firstRetryDelayMs: service.firstRetryDelayMs,
      retryDelayMs: service.retryDelayMs,
    }
    return async () => {
      await ReminderService.stop()
      Object.assign(service, original)
    }
  })

  test('a dropped database connection does not crash the app', async ({ assert }) => {
    await ReminderService.start()

    // An 'error' event nobody listens to is thrown by emit().
    assert.doesNotThrow(() => service.boss.emit('error', new Error('connection terminated')))
  })

  test('keeps retrying until the database is available', async ({ assert }) => {
    const original = service.getConnectionString
    service.firstRetryDelayMs = service.retryDelayMs = 50
    service.getConnectionString = () => 'postgres://nobody@127.0.0.1:1/nothing'

    await ReminderService.start()
    assert.isNull(service.boss)
    assert.isNotNull(service.retryTimer)

    service.getConnectionString = original
    await waitFor(() => service.boss !== null)
    assert.isNotNull(service.boss)
    assert.isNull(service.retryTimer)
  })

  test('stopping cancels a pending retry', async ({ assert }) => {
    service.getConnectionString = () => 'postgres://nobody@127.0.0.1:1/nothing'

    await ReminderService.start()
    await ReminderService.stop()
    assert.isNull(service.retryTimer)
  })
})
