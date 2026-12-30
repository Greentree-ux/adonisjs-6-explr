import User from '#models/user'
import AppRole from '#models/app_role'
import Co from '#models/co'
import EmpData from '#models/emp_data'
import PasswordReset from '#models/password_reset'
import { orgAdminWelcomeEmail } from '#mails/app_email'
import mail from '@adonisjs/mail/services/main'
import logger from '@adonisjs/core/services/logger'
import { createOrgAdminValidator, deleteOrgAdminsValidator } from '#validators/admin'
import type { HttpContext } from '@adonisjs/core/http'

const SETUP_LINK_DAYS = 3

export default class SysAdminController {
  async createOrgAdmin({ request, response }: HttpContext) {
    const data = await request.validateUsing(createOrgAdminValidator)
    // Logins and password links look addresses up in lower case.
    const email = data.email.toLowerCase()

    const orgAdminRole = await AppRole.findBy('rName', 'org_admin')
    if (!orgAdminRole) {
      return response.internalServerError({ message: 'org_admin role not found in database' })
    }

    const company = await Co.find(data.coId)
    if (!company) {
      return response.notFound({ message: 'Selected company was not found' })
    }

    // Check if user already exists
    const existingUser = await User.findBy('email', email)
    if (existingUser) {
      return response.conflict({ message: 'A user with this email already exists' })
    }

    // Add to emp_data if not already there
    const existingEmpData = await EmpData.findBy('email', email)
    if (!existingEmpData) {
      await EmpData.create({
        coId: data.coId,
        email,
        firstName: data.firstName,
        lastName: data.lastName ?? null,
      })
    } else if (existingEmpData.coId !== data.coId) {
      return response.conflict({
        message: 'This email already exists in employee data for another company',
      })
    }

    // Create the Org Admin user with mustChangePassword = true
    const user = await User.create({
      coId: data.coId,
      email,
      password: data.password,
      firstName: data.firstName,
      lastName: data.lastName ?? null,
      approleId: orgAdminRole.id,
      mustChangePassword: true,
      empId: 0,
      mgrId: 0,
    })

    let emailSent = true

    try {
      // The starting password is never emailed: the link lets them set their own.
      const passwordReset = await PasswordReset.createForEmail(user.email, {
        days: SETUP_LINK_DAYS,
      })
      const content = orgAdminWelcomeEmail({
        firstName: user.firstName,
        email: user.email,
        companyName: company.coName,
        token: passwordReset.token,
        validDays: SETUP_LINK_DAYS,
      })
      await mail.send((message) => {
        message.to(user.email).subject(content.subject).html(content.html).text(content.text)
      })
    } catch (error) {
      // Surfaced to the sys admin in the response below, but also logged: the
      // relay's reason (e.g. a 421 refusal) is otherwise lost for good.
      logger.error({ err: error, to: user.email }, 'org-admin login email failed to send')
      emailSent = false
    }

    return response.created({
      message: emailSent
        ? 'Org Admin created successfully. They have been emailed a link to set their password.'
        : 'Org Admin created successfully, but the email could not be sent. Give them the starting password yourself; they must change it on first login.',
      data: {
        user: {
          id: user.id,
          coId: user.coId,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
        },
      },
    })
  }

  async listOrgAdmins({ request, response }: HttpContext) {
    const orgAdminRole = await AppRole.findBy('rName', 'org_admin')
    const companies = await Co.query().select('id', 'coName').orderBy('coName', 'asc')

    const requestedCoId = Number(request.input('coId'))
    const selectedCoId = companies.some((company) => company.id === requestedCoId)
      ? requestedCoId
      : (companies[0]?.id ?? null)

    if (!orgAdminRole) {
      return response.ok({ data: { companies, selectedCoId, orgAdmins: [] } })
    }

    const orgAdmins = selectedCoId
      ? await User.query()
          .where('approleId', orgAdminRole.id)
          .where('coId', selectedCoId)
          .select('id', 'coId', 'email', 'firstName', 'lastName', 'createdAt')
          .orderBy('createdAt', 'desc')
      : []

    return response.ok({ data: { companies, selectedCoId, orgAdmins } })
  }

  async deleteOrgAdmins({ request, response }: HttpContext) {
    const data = await request.validateUsing(deleteOrgAdminsValidator)

    const orgAdminRole = await AppRole.findBy('rName', 'org_admin')
    if (!orgAdminRole) {
      return response.internalServerError({ message: 'org_admin role not found in database' })
    }

    const company = await Co.find(data.coId)
    if (!company) {
      return response.notFound({ message: 'Selected company was not found' })
    }

    const orgAdmins = await User.query()
      .where('approleId', orgAdminRole.id)
      .where('coId', data.coId)
      .whereIn('id', data.userIds)
      .select('id')

    if (orgAdmins.length !== data.userIds.length) {
      return response.badRequest({ message: 'One or more selected Org Admins could not be found' })
    }

    await User.query().whereIn('id', data.userIds).delete()

    return response.ok({
      message:
        data.userIds.length === 1
          ? 'Org Admin deleted successfully.'
          : `${data.userIds.length} Org Admins deleted successfully.`,
    })
  }
}
