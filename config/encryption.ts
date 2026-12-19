import env from '#start/env'
import { defineConfig, drivers } from '@adonisjs/core/encryption'

/**
 * Encryption is used for signed and encrypted cookies (including the session
 * cookie), signed URLs and anything passed to the "encryption" service.
 *
 * The "legacy" driver produces and reads exactly the format AdonisJS 6 used,
 * keyed by APP_KEY. It is the upgrade path the v7 guide prescribes: anything
 * encrypted before the upgrade, such as a signed-in user's session cookie,
 * stays readable. A newer driver (aes256gcm) would invalidate all of it at once.
 *
 * Data encrypted with APP_KEY cannot be decrypted if the key is lost or
 * changed, so keep it secret and stable for each deployment.
 */
const encryptionConfig = defineConfig({
  default: 'legacy',

  list: {
    legacy: drivers.legacy({
      /**
       * The first key encrypts; every key is tried for decryption.
       */
      keys: [env.get('APP_KEY')],
    }),
  },
})

export default encryptionConfig

/**
 * Inferring types for the list of encryptors configured above.
 */
declare module '@adonisjs/core/types' {
  export interface EncryptorsList extends InferEncryptors<typeof encryptionConfig> {}
}
