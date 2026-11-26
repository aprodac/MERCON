/** Control Center settings. Secrets come from the server's environment, never from git. */
function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export const env = {
  get databaseUrl() { return required('CC_DATABASE_URL'); },
  /** Signs staff sign-in tokens. */
  get jwtSecret() { return required('CC_JWT_SECRET'); },
  /** 32-byte base64 key: encrypts each client's platform key and staff authenticator secrets. */
  get encryptionKey() { return required('CC_ENCRYPTION_KEY'); },
  port: Number(process.env.PORT) || 3070,
  /** Shown in authenticator apps next to the account. */
  issuer: process.env.CC_ISSUER?.trim() || 'Linaul Control Center',
};
