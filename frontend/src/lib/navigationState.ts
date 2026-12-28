// Datos que una página pasa a otra al navegar: navigate(to, { state }).
// Llegan como `unknown` (el historial del navegador puede traer cualquier cosa), así que se
// validan antes de usarlos.

function readString(state: unknown, key: string): string | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const value = (state as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : undefined
}

// Mensaje para mostrar al llegar (p. ej. "Cerraste sesión").
export function getNotice(state: unknown) {
  return readString(state, 'notice')
}

// Id de la cita recién reservada (la pantalla "Cita apartada" lo pasa a "Mis citas").
export function getJustBooked(state: unknown): number | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const value = (state as Record<string, unknown>).justBooked
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined
}

// Correo para rellenar el formulario de login (p. ej. al venir del registro).
export function getEmail(state: unknown) {
  return readString(state, 'email')
}

// Página a la que volver después de iniciar sesión. Solo se aceptan rutas internas:
// "/mis-citas" sí; "https://otra.web", "//otra.web" o "/\t/otra.web" no. Así un enlace
// manipulado no puede llevar al usuario a otra web justo después de entrar (open redirect).
// En vez de buscar patrones peligrosos (siempre se escapa alguno), se deja que el propio
// navegador interprete la ruta con URL y se comprueba que siga en este mismo sitio.
export function getFrom(state: unknown): string | undefined {
  const from = readString(state, 'from')
  // Espacios, caracteres de control y "\" no aparecen en rutas legítimas de la app.
  if (!from || !from.startsWith('/') || /[\s\\\p{Cc}]/u.test(from)) return undefined
  try {
    const url = new URL(from, window.location.origin)
    if (url.origin !== window.location.origin) return undefined
    if (/^\/(login|registro)\/?$/.test(url.pathname)) return undefined
    return url.pathname + url.search + url.hash
  } catch {
    return undefined
  }
}

// Hora ("HH:MM") que alguien apartó justo antes que el usuario (un 409 al confirmar). La página
// de horas la muestra tachada para explicar por qué ya no está.
export function getLostTime(state: unknown) {
  const lost = readString(state, 'lost')
  return lost && /^([01]\d|2[0-3]):[0-5]\d$/.test(lost) ? lost : undefined
}

// Sin página de origen, cada rol entra por su sitio: el administrador no tiene "Mis citas".
export function getRedirectTarget(state: unknown, role: 'client' | 'admin' = 'client') {
  return getFrom(state) ?? (role === 'admin' ? '/admin' : '/mis-citas')
}

// Cita recién reprogramada (la pantalla de reprogramar la pasa a "Mis citas"): su id y los textos
// "antes" y "ahora" para el aviso ("jueves 17 de diciembre a las 09:00"). Se exige que sean
// textos cortos: el estado viene del historial y puede traer cualquier cosa.
export type Rescheduled = { id: number; from: string; to: string }

export function getRescheduled(state: unknown): Rescheduled | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const { rescheduled, from, to } = state as Record<string, unknown>
  const short = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 80
  if (typeof rescheduled !== 'number' || !Number.isInteger(rescheduled)) return undefined
  return short(from) && short(to) ? { id: rescheduled, from, to } : undefined
}
