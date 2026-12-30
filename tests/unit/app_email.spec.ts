import { test } from '@japa/runner'
import {
  developmentPlanReminderEmail,
  employeeInvitationEmail,
  orgAdminWelcomeEmail,
  renderEmail,
} from '#mails/app_email'

test.group('App emails', () => {
  test('html escapes every value while plain text keeps it readable', ({ assert }) => {
    const email = renderEmail('Hi', '<b>Ann</b>', ['A & B', { list: ['"x" <i>'] }])

    assert.notInclude(email.html, '<b>Ann</b>')
    assert.include(email.html, 'Hello &lt;b&gt;Ann&lt;/b&gt;,')
    assert.include(email.html, '<li>&quot;x&quot; &lt;i&gt;</li>')
    assert.include(email.text, 'A & B')
    assert.include(email.text, '- "x" <i>')
  })

  test('the set-password link is identical in both bodies and encodes the address', ({
    assert,
  }) => {
    const email = orgAdminWelcomeEmail({
      firstName: 'Ann',
      email: 'ann+test@example.com',
      companyName: 'Acme',
      token: 'tok123',
      validDays: 3,
    })
    const link = email.text.match(/https?:\S+\/reset-password\S+/)![0]

    assert.equal(new URL(link).searchParams.get('token'), 'tok123')
    assert.equal(new URL(link).searchParams.get('email'), 'ann+test@example.com')
    assert.include(email.html, `href="${link.replaceAll('&', '&amp;')}"`)
  })

  test('an invitation names the inviter and company, and copes without a first name', ({
    assert,
  }) => {
    const email = employeeInvitationEmail({
      firstName: null,
      inviterName: 'Ravi Rao',
      companyName: 'Acme',
      token: 'tok',
    })

    assert.include(email.subject, 'Ravi Rao')
    assert.include(email.subject, 'Acme')
    assert.isTrue(email.text.startsWith('Hello,\n'))
  })

  test('a multi-line title cannot break the subject line', ({ assert }) => {
    const email = developmentPlanReminderEmail({
      actionTitle: 'Line one\r\nBcc: x@example.com',
      referenceLabel: 'Start Date',
      days: 2,
      beforeAfter: 'before',
    })

    assert.notMatch(email.subject, /[\r\n]/)
  })
})
