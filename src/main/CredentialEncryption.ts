/** The part of Electron's `safeStorage` that credential stores use. */
export interface CredentialEncryption {
  isEncryptionAvailable: () => boolean
  getSelectedStorageBackend?: () => string
  encryptString: (value: string) => Buffer
  decryptString: (value: Buffer) => string
}

/** Whether the OS protects encrypted values. Linux without a keychain only obscures them. */
export function encryptsSecurely(encryption: CredentialEncryption): boolean {
  return (
    encryption.isEncryptionAvailable() && encryption.getSelectedStorageBackend?.() !== 'basic_text'
  )
}
