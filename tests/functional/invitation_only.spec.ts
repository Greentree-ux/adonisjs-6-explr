import { test } from '@japa/runner'
import mail from '@adonisjs/mail/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import AppRole from '#models/app_role'
import Co from '#models/co'
import EmpData from '#models/emp_data'
import User from '#models/user'

const baseUrl = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}`
const password = 'Passw0rd!'

async function post(path: string, body: unknown) {
  return fetch(`${baseUrl}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test.group('Accounts are by invitation only', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a listed employee joins by invitation, always as an ordinary user', async ({ assert }) => {
    mail.fake()
    const seed = Date.now()
    const company = await Co.create({ coName: `Test Co ${seed}` })
    const sysRole = await AppRole.findByOrFail('rName', 'sys_admin')
    const userRole = await AppRole.findByOrFail('rName', 'user')
    const employee = await EmpData.create({
      coId: company.id,
      email: `emp.${seed}@example.com`,
      firstName: 'Emp',
      invitationToken: `token-${seed}`,
    })
    const details = {
      password,
      password_confirmation: password,
      approleId: sysRole.id,
    }

    const open = await post('/register', { ...details, email: employee.email, firstName: 'Emp' })
    assert.equal(open.status, 404)
    assert.isNull(await User.findBy('email', employee.email))

    const wrongToken = await post('/register-invite', { ...details, token: 'guess' })
    assert.equal(wrongToken.status, 404)

    const invited = await post('/register-invite', { ...details, token: `token-${seed}` })
    assert.equal(invited.status, 201)
    const user = await User.findByOrFail('email', employee.email)
    assert.equal(user.approleId, userRole.id)
  })
})
