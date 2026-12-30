import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import AppRole from '#models/app_role'
import Co from '#models/co'
import EmpData from '#models/emp_data'
import User from '#models/user'

const baseUrl = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}`
const password = 'Passw0rd!'

async function signIn(email: string) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const cookies = response.headers.getSetCookie().map((value) => value.split(';')[0])
  return { status: response.status, cookie: cookies.join('; ') }
}

/** A company with an org admin, plus a system admin wrongly listed in it. */
async function createScenario() {
  const seed = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  const company = await Co.create({ coName: `Test Co ${seed}` })
  const sysRole = await AppRole.findByOrFail('rName', 'sys_admin')
  const orgRole = await AppRole.findByOrFail('rName', 'org_admin')
  const common = { coId: company.id, password, mustChangePassword: false }

  const sysAdmin = await User.create({
    ...common,
    approleId: sysRole.id,
    email: `sys.${seed}@example.com`,
    firstName: 'Sys',
  })
  const orgAdmin = await User.create({
    ...common,
    approleId: orgRole.id,
    email: `org.${seed}@example.com`,
    firstName: 'Org',
  })
  await EmpData.create({ coId: company.id, email: orgAdmin.email, firstName: 'Org' })
  const sysRecord = await EmpData.create({
    coId: company.id,
    email: sysAdmin.email,
    firstName: 'Sys',
  })
  const employee = await EmpData.create({
    coId: company.id,
    email: `emp.${seed}@example.com`,
    firstName: 'Emp',
  })

  const { cookie } = await signIn(orgAdmin.email)
  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl}/api/admin${path}`, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })

  return { sysAdmin, sysRecord, employee, cookie, call }
}

test.group('System admin protection', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a system admin signs in without an employee record; others still cannot', async ({
    assert,
  }) => {
    const { sysAdmin, sysRecord, employee } = await createScenario()
    const userRole = await AppRole.findByOrFail('rName', 'user')
    await User.create({
      approleId: userRole.id,
      email: employee.email,
      firstName: 'Emp',
      password,
      mustChangePassword: false,
    })
    await sysRecord.delete()
    await employee.delete()

    const sysLogin = await signIn(sysAdmin.email)
    const employeeLogin = await signIn(employee.email)
    assert.equal(sysLogin.status, 200)
    assert.equal(employeeLogin.status, 403)
  })

  test('an org admin cannot delete, edit, add or reassign a system admin', async ({ assert }) => {
    const { sysAdmin, sysRecord, employee, call } = await createScenario()

    const attempts = await Promise.all([
      call('DELETE', `/emp-data/${sysRecord.id}`),
      call('PUT', `/emp-data/${sysRecord.id}`, { email: 'moved@example.com', empId: 7 }),
      call('PUT', `/emp-data/${employee.id}`, { email: sysAdmin.email, empId: 7 }),
      call('POST', '/emp-data', { email: sysAdmin.email.toUpperCase() }),
      call('PATCH', `/users/${sysAdmin.id}/role-manager`, { fnroleId: null, mgrId: null }),
    ])
    assert.deepEqual(
      attempts.map((response) => response.status),
      [403, 403, 403, 403, 403]
    )

    await sysRecord.refresh()
    await sysAdmin.refresh()
    assert.equal(sysRecord.email, sysAdmin.email)
    assert.isNull(sysAdmin.empId ?? null)

    const removed = await call('DELETE', `/emp-data/${employee.id}`)
    assert.equal(removed.status, 200, 'ordinary employees can still be removed')
  })

  test('a CSV import skips a system admin', async ({ assert }) => {
    const { sysAdmin, sysRecord, cookie } = await createScenario()
    const form = new FormData()
    const csv = `email,first_name,last_name,emp_id,date_of_joining,last_role_change\n${sysAdmin.email},Hacked,,7,,\n`
    form.set('file', new Blob([csv], { type: 'text/csv' }), 'employees.csv')

    const response = await fetch(`${baseUrl}/api/admin/emp-data/import`, {
      method: 'POST',
      headers: { cookie },
      body: form,
    })
    const payload = (await response.json()) as { data: { summary: { skipped: number } } }

    assert.equal(response.status, 200)
    assert.equal(payload.data.summary.skipped, 1)
    await sysRecord.refresh()
    assert.equal(sysRecord.firstName, 'Sys')
  })

  test('a system admin does not appear in the employee lists', async ({ assert }) => {
    const { sysAdmin, employee, call } = await createScenario()

    for (const path of ['/emp-data', '/emp-data-invite', '/users']) {
      const response = await call('GET', path)
      const body = await response.text()
      assert.equal(response.status, 200, path)
      assert.notInclude(body, sysAdmin.email, path)
      if (path !== '/users') assert.include(body, employee.email, path)
    }
  })
})
