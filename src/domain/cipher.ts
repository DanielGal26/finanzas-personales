import { z } from 'zod'

const FORMAT = 'finanzas-personales-cifrado'
const ITERATIONS = 600_000
export const MIN_PASSWORD = 10

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/)
const envelopeSchema = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(1),
  // Acotadas: un archivo ajeno no debe poder congelar la app.
  iterations: z.number().int().min(100_000).max(2_000_000),
  salt: base64,
  iv: base64,
  data: base64,
})

/** El navegador solo permite cifrar en HTTPS o localhost. */
export const canEncrypt = () => typeof crypto !== 'undefined' && 'subtle' in crypto && !!crypto.subtle

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  // La misma contraseña puede llegar con acentos codificados distinto según el teclado.
  const secret = new TextEncoder().encode(password.normalize('NFC'))
  const material = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptText(text: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, ITERATIONS)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
  return JSON.stringify(
    {
      format: FORMAT,
      version: 1,
      iterations: ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      data: toBase64(new Uint8Array(data)),
    } satisfies z.infer<typeof envelopeSchema>,
    null,
    2,
  )
}

export function isEncrypted(text: string): boolean {
  try {
    return (JSON.parse(text) as { format?: unknown } | null)?.format === FORMAT
  } catch {
    return false
  }
}

/** null si la contraseña es incorrecta o el archivo cambió: AES-GCM no permite distinguirlo. */
export async function decryptText(text: string, password: string): Promise<string | null> {
  try {
    const { salt, iv, data, iterations } = envelopeSchema.parse(JSON.parse(text))
    const key = await deriveKey(password, fromBase64(salt), iterations)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data))
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
