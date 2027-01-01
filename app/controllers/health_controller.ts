import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'

const TIMEOUT_MS = 5000

/**
 * Public status address for the uptime monitor. It answers 200 only when the
 * database does, and says nothing about the cause: that goes to the log.
 */
export default class HealthController {
  async show({ response }: HttpContext) {
    response.header('Cache-Control', 'no-store')

    let timer: NodeJS.Timeout | undefined
    try {
      // A database that hangs is as down as one that refuses connections.
      await Promise.race([
        db.rawQuery('select 1 from users limit 1'),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('database check timed out')), TIMEOUT_MS)
        }),
      ])
      return response.ok({ status: 'ok' })
    } catch (error) {
      logger.error({ err: error }, 'health check failed')
      return response.serviceUnavailable({ status: 'unavailable' })
    } finally {
      clearTimeout(timer)
    }
  }
}
