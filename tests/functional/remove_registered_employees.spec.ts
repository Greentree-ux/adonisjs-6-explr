import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import AppRole from '#models/app_role'
import AssessmentSubmission from '#models/assessment_submission'
import Co from '#models/co'
import DevelopmentPlan from '#models/development_plan'
import EmpData from '#models/emp_data'
import LearningPeriod from '#models/learning_period'
import User from '#models/user'

const baseUrl = `http://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3333'}`
const password = 'Passw0rd!'

async function createScenario() {
  const seed = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  const company = await Co.create({ coName: `Test Co ${seed}` })
  const otherCompany = await Co.create({ coName: `Other Co ${seed}` })

  const createUser = async (name: string, roleName: string, coId = company.id) => {
    const role = await AppRole.findByOrFail('rName', roleName)
    const email = `${name}.${seed}@example.com`
    await EmpData.create({ coId, email, firstName: name })
    return User.create({
      coId,
      email,
      password,
      firstName: name,
      approleId: role.id,
      mustChangePassword: false,
    })
  }

  const orgAdmin = await createUser('org', 'org_admin')
  const first = await createUser('first', 'user')
  const second = await createUser('second', 'user')
  const kept = await createUser('kept', 'user')
  const sysAdmin = await createUser('sys', 'sys_admin')
  const outsider = await createUser('outsider', 'user', otherCompany.id)

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: orgAdmin.email, password }),
  })
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  const remove = (userIds: number[], headers: Record<string, string> = { cookie }) =>
    fetch(`${baseUrl}/api/admin/registered-employees/remove`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ userIds }),
    })

  return { orgAdmin, first, second, kept, sysAdmin, outsider, remove }
}

test.group('Remove registered employees', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('deletes the login, employee record and development plans of those selected', async ({
    assert,
  }) => {
    const { first, second, kept, remove } = await createScenario()
    const period = await LearningPeriod.create({
      coId: first.coId!,
      sequence: 1,
      startedAt: DateTime.now(),
    })
    const assessment = await AssessmentSubmission.create({
      cycleYear: '2026',
      learningPeriodId: period.id,
      subjectUserId: first.id,
      payload: {},
    })
    const plan = await DevelopmentPlan.create({
      userId: first.id,
      learningPeriodId: period.id,
      cycleYear: 2026,
      userStatus: 'stage_1',
      managerStatus: 'notSubmitted',
    })

    const response = await remove([first.id, second.id])
    assert.equal(response.status, 200)

    assert.isNull(await User.find(first.id))
    assert.isNull(await User.find(second.id))
    assert.isNull(await EmpData.findBy('email', first.email))
    assert.isNull(await DevelopmentPlan.find(plan.id))
    assert.isNull(await AssessmentSubmission.find(assessment.id))
    assert.isNotNull(await User.find(kept.id))
    assert.isNotNull(await EmpData.findBy('email', kept.email))
  })

  test('refuses admins and other companies, and then removes nobody', async ({ assert }) => {
    const { orgAdmin, first, sysAdmin, outsider, remove } = await createScenario()

    for (const target of [orgAdmin, sysAdmin, outsider]) {
      const response = await remove([first.id, target.id])
      assert.equal(response.status, 404, target.email)
      assert.isNotNull(await User.find(target.id), target.email)
      assert.isNotNull(await User.find(first.id), 'the whole request is refused')
    }
  })

  test('needs a selection and an org admin session', async ({ assert }) => {
    const { first, remove } = await createScenario()

    const nobodySelected = await remove([])
    const signedOut = await remove([first.id], {})
    assert.equal(nobodySelected.status, 422)
    assert.equal(signedOut.status, 401)
    assert.isNotNull(await User.find(first.id))
  })
})
