// Prepara una cita de la API para mostrarla: todo en la zona del negocio. Funciones puras.
import { dayStub, formatDayLong, formatDayMonth, formatSlotTime, todayInTimezone } from '../booking/format'
import type { MyBooking } from '../booking/types'
import { formatDuration, formatDurationSpoken, formatPrice, formatPriceSpoken } from '../services/format'

export type BookingView = {
  id: number
  serviceName: string
  cancelled: boolean
  startsAt: string
  endsAt: string
  day: string // "AAAA-MM-DD" en la zona del negocio
  dayLong: string // "jueves 17 de diciembre"
  start: string // "09:00"
  end: string // "09:30"
  range: string // "09:00 – 09:30"
  duration: string // "30 min"
  durationSpoken: string
  price: string // "$ 20.000"
  priceSpoken: string
  bookedOn: string // "8 de diciembre"
  stub: { weekday: string; day: string; month: string }
}

export function toView(booking: MyBooking, timeZone: string, currency?: string): BookingView {
  const day = todayInTimezone(timeZone, new Date(booking.starts_at))
  const start = formatSlotTime(booking.starts_at, timeZone)
  const end = formatSlotTime(booking.ends_at, timeZone)
  const minutes = Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 60_000)
  return {
    id: booking.id,
    serviceName: booking.service.name,
    cancelled: booking.status === 'cancelled',
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    day,
    dayLong: formatDayLong(day),
    start,
    end,
    range: `${start} – ${end}`,
    duration: formatDuration(minutes),
    durationSpoken: formatDurationSpoken(minutes),
    price: formatPrice(booking.price, currency),
    priceSpoken: formatPriceSpoken(booking.price, currency),
    bookedOn: formatDayMonth(todayInTimezone(timeZone, new Date(booking.created_at))),
    stub: dayStub(day),
  }
}

// Tope que devuelve la API (MAX_RESULTS en backend/app/services/bookings.py).
export const API_LIMIT = 50

// Tope de citas por venir por persona (MAX_UPCOMING_PER_CLIENT en backend/app/services/bookings.py).
export const UPCOMING_CAP = 3
// Hasta cuántas horas antes del inicio se puede cancelar o reprogramar (CHANGE_CUTOFF en el backend).
export const CHANGE_CUTOFF_HOURS = 2

// 'yes': se puede cancelar o reprogramar; 'too-late': faltan menos de CHANGE_CUTOFF_HOURS (exactamente 2 h aún
// se puede); 'started': ya empezó. El servidor es quien decide: esto solo evita ofrecer un botón
// que sabemos que fallaría.
export type Cancelability = 'yes' | 'too-late' | 'started'

export function cancelability(view: BookingView, now: Date): Cancelability {
  const untilStart = Date.parse(view.startsAt) - now.getTime()
  if (untilStart <= 0) return 'started'
  if (untilStart < CHANGE_CUTOFF_HOURS * 3_600_000) return 'too-late'
  return 'yes'
}

// ¿Ya empezó y aún no termina? Una cita en curso sigue contando como próxima.
export function isInProgress(view: BookingView, now: Date): boolean {
  return Date.parse(view.startsAt) <= now.getTime() && now.getTime() < Date.parse(view.endsAt)
}

// Los días de la cita que cuentan como "cerca": más allá, la frase relativa no aporta.
export const RELATIVE_LIMIT_DAYS = 13

const relative = new Intl.RelativeTimeFormat('es-CO', { numeric: 'auto' })

// "hoy", "mañana", "pasado mañana", "dentro de 5 días". null si queda muy lejos (o ya pasó).
export function relativeDays(days: number): string | null {
  if (days < 0 || days > RELATIVE_LIMIT_DAYS) return null
  return relative.format(days, 'day')
}

// Etiqueta corta de la ficha: "Hoy", "Mañana", "Pasado mañana", "En 5 días".
export function slipTiming(days: number, inProgress = false): string | null {
  if (inProgress) return 'En curso'
  if (days < 0 || days > RELATIVE_LIMIT_DAYS) return null
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Mañana'
  if (days === 2) return 'Pasado mañana'
  return `En ${days} días`
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? ''
}

// Agrupa (conservando el orden) por mes: [{ key: "2026-11", days: [...] }].
export function groupByMonth(views: BookingView[]) {
  const groups: { key: string; first: string; items: BookingView[] }[] = []
  for (const view of views) {
    const key = view.day.slice(0, 7)
    const last = groups.at(-1)
    if (last?.key === key) last.items.push(view)
    else groups.push({ key, first: view.day, items: [view] })
  }
  return groups
}
