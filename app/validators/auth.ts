import vine from '@vinejs/vine'

export const loginValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
    password: vine.string().minLength(8),
    rememberMe: vine.boolean().optional(),
  })
)

export const resetPasswordValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
    token: vine.string(),
    password: vine.string().minLength(8).confirmed(),
  })
)

export const requestPasswordResetValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
  })
)
