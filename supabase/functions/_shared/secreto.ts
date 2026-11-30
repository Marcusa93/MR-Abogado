// Comparación de secretos compartidos (x-ingesta-secret, x-cron-secret) en
// tiempo constante: no corta en el primer carácter distinto.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/web-clientes.test.ts.

export function secretoIgual(recibido: string | null | undefined, esperado: string): boolean {
  if (!recibido || !esperado) return false
  const a = new TextEncoder().encode(recibido)
  const b = new TextEncoder().encode(esperado)
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
