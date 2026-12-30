import { test } from '@japa/runner'
import mail from '@adonisjs/mail/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import AppRole from '#models/app_role'
import Co from '#models/co'
import EmpData from '#models/emp_data'
import User from '#models/user'

const baseUrl = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}`

async function post(path: string, body: unknown, cookie = '') {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

test.group('Org admin welcome email', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('emails a working set-password link and never the starting password', async ({ assert }) => {
    mail.fake()
    const fake = mail.use() as unknown as {
      messages: { sent(): Array<{ nodeMailerMessage: any }> }
    }

    const seed = Date.now()
    const sysRole = await AppRole.findByOrFail('rName', 'sys_admin')
    const company = await Co.create({ coName: `Test Co ${seed}` })
    const sysEmail = `sys.${seed}@example.com`
    await EmpData.create({ coId: company.id, email: sysEmail, firstName: 'Sys' })
    await User.create({
      coId: company.id,
      approleId: sysRole.id,
      email: sysEmail,
      password: 'Passw0rd!',
      firstName: 'Sys',
      mustChangePassword: false,
    })
    const signedIn = await post('/api/auth/login', { email: sysEmail, password: 'Passw0rd!' })
    assert.equal(signedIn.status, 200)
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ')

    // Mixed case on purpose: logins and links look addresses up in lower case.
    const created = await post(
      '/api/sysadmin/org-admins',
      {
        coId: company.id,
        email: `New.Admin.${seed}@Example.com`,
        password: 'Starting-Pw-1',
        firstName: 'Newton',
      },
      cookie
    )
    assert.equal(created.status, 201)

    const sent = fake.messages.sent()
    assert.lengthOf(sent, 1)
    const { html, text, subject } = sent[0].nodeMailerMessage
    assert.include(subject, company.coName)
    for (const body of [html, text]) assert.notInclude(body, 'Starting-Pw-1')

    const link = new URL(text.match(/https?:\S+\/reset-password\S+/)[0])
    const email = link.searchParams.get('email')!
    const choose = {
      email,
      token: link.searchParams.get('token'),
      password: 'Chosen-Pw-1',
      password_confirmation: 'Chosen-Pw-1',
    }
    const firstUse = await post('/api/auth/reset-password', choose)
    assert.equal(firstUse.status, 200)
    const secondUse = await post('/api/auth/reset-password', choose)
    assert.equal(secondUse.status, 400, 'link works once')

    const login = await post('/api/auth/login', { email, password: 'Chosen-Pw-1' })
    assert.equal(login.status, 200)
    const payload = (await login.json()) as { data: { user: { mustChangePassword: boolean } } }
    assert.isFalse(payload.data.user.mustChangePassword)
  })
})
