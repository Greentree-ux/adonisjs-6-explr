import env from '#start/env'

/**
 * Every email this application sends, as matching HTML and plain-text bodies.
 *
 * Plain text matters for delivery: HTML-only mail is marked down by spam
 * filters, and the first production emails were filed as spam. All values are
 * escaped here, so callers pass raw names (which can come from uploaded files).
 */
export type AppEmail = { subject: string; html: string; text: string }

type Block = string | { list: string[] } | { action: string; url: string }

/** Matches the sender name, so the body and the From line agree. */
const productName = env.get('MAIL_FROM_NAME') || 'Evolve Lift'

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderEmail(
  subject: string,
  name: string | null | undefined,
  blocks: Block[]
): AppEmail {
  const all: Block[] = [name?.trim() ? `Hello ${name.trim()},` : 'Hello,', ...blocks]

  const html = all.map((block) => {
    if (typeof block === 'string') return `<p>${escapeHtml(block)}</p>`
    if ('list' in block) {
      return `<ul>${block.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    }
    const url = escapeHtml(block.url)
    return `<p><a href="${url}">${escapeHtml(block.action)}</a></p>`
  })

  const text = all.map((block) => {
    if (typeof block === 'string') return block
    if ('list' in block) return block.list.map((item) => `- ${item}`).join('\n')
    return `${block.action}:\n${block.url}`
  })

  return {
    // A subject is one line; collapse anything a stored title might contain.
    subject: subject.replace(/\s+/g, ' ').trim(),
    html: `<!DOCTYPE html><html lang="en"><body>${html.join('')}<p>${escapeHtml(productName)}</p></body></html>`,
    text: `${text.join('\n\n')}\n\n${productName}\n`,
  }
}

function appLink(path: string, query: Record<string, string> = {}): string {
  const search = new URLSearchParams(query).toString()
  return `${env.get('APP_URL')}${path}${search ? `?${search}` : ''}`
}

export function orgAdminWelcomeEmail(data: {
  firstName: string
  email: string
  companyName: string
  token: string
  validDays: number
}): AppEmail {
  return renderEmail(`Your ${productName} account for ${data.companyName}`, data.firstName, [
    `An organisation admin account has been created for you on ${productName}, for ${data.companyName}. ${productName} helps organisations map roles, skills and employee development.`,
    `Your sign-in email is ${data.email}. Choose your password to get started:`,
    {
      action: 'Set your password',
      url: appLink('/reset-password', { token: data.token, email: data.email }),
    },
    `This link works once, for ${data.validDays} days. After that, use "Forgot password" at ${appLink('/login')}.`,
    'If you were not expecting this, reply to this email and let us know.',
  ])
}

export function employeeInvitationEmail(data: {
  firstName: string | null
  inviterName: string
  companyName: string
  token: string
}): AppEmail {
  return renderEmail(
    `${data.inviterName} invited you to ${productName} (${data.companyName})`,
    data.firstName,
    [
      `${data.inviterName} has invited you to join ${data.companyName} on ${productName}, where you can see the tasks and skills for your role and plan your development.`,
      'Create your account by choosing a password:',
      {
        action: 'Accept the invitation',
        url: appLink('/register-invite', { token: data.token }),
      },
      'Questions or feedback? Reply to this email.',
    ]
  )
}

export function registrationConfirmedEmail(data: {
  firstName: string
  fnRoleLabel: string
  managerLabel: string
}): AppEmail {
  return renderEmail(`Your ${productName} account is ready`, data.firstName, [
    'Your registration is confirmed. Your current assignment:',
    { list: [`Function role: ${data.fnRoleLabel}`, `Manager: ${data.managerLabel}`] },
    'Sign in with your email and the password you chose:',
    { action: 'Sign in', url: appLink('/login') },
  ])
}

export function passwordResetEmail(data: {
  firstName: string
  email: string
  token: string
}): AppEmail {
  return renderEmail(`Reset your ${productName} password`, data.firstName, [
    'We received a request to reset your password. To choose a new one:',
    {
      action: 'Reset your password',
      url: appLink('/reset-password', { token: data.token, email: data.email }),
    },
    'This link works once, for 1 hour.',
    'If you did not ask for this, you can ignore this email. Your password has not changed.',
  ])
}

export function assignmentChangedEmail(data: { firstName: string; changes: string[] }): AppEmail {
  return renderEmail(`Your ${productName} role or manager has changed`, data.firstName, [
    'Your assignment has been updated:',
    { list: data.changes },
    'If this looks wrong, please contact your organisation admin.',
  ])
}

export function developmentPlanReminderEmail(data: {
  actionTitle: string
  referenceLabel: string
  days: number
  beforeAfter: string
}): AppEmail {
  return renderEmail(`Development plan reminder: ${data.actionTitle}`, null, [
    `This is a reminder about the development action "${data.actionTitle}".`,
    `It was set for ${data.days} day(s) ${data.beforeAfter} the action's ${data.referenceLabel.toLowerCase()}.`,
    { action: 'Open your development plan', url: appLink('/development-planning') },
  ])
}
