// Fechas y horas de la reserva. Funciones puras (sin React), solo con Intl: no hace falta una
// librería de fechas.
//
// Dos clases de valores, para no mezclarlos:
// - Día: texto "AAAA-MM-DD" que significa "ese día en la zona del negocio". No es un instante.
//   La aritmética se hace con Date.UTC (siempre 24 h por día, sin saltos de horario de verano).
// - Hora: instante UTC ("2026-12-15T15:30:00Z") que se muestra en la zona del negocio.
import { capitalize } from '../business/format'
import type { BusinessHoursRange } from '../business/types'

const LOCALE = 'es-CO'

// Mismo tope que MAX_DAYS_AHEAD del backend: hoy y 60 días más (61 días en total).
export const MAX_DAYS_AHEAD = 60

// Crear un Intl.DateTimeFormat es caro: se guardan los ya creados.
const formatters = new Map<string, Intl.DateTimeFormat>()

function getFormatter(locale: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale}|${JSON.stringify(options)}`
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    formatters.set(key, formatter)
  }
  return formatter
}

// ---------------------------------------------------------------------------------------------
// Días
// ---------------------------------------------------------------------------------------------

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function toUtcMs(day: string) {
  const match = ISO_DAY.exec(day)
  if (!match) throw new RangeError(`Día no válido: ${day}`)
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function fromUtcMs(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

// ¿Es un día real? "2026-02-30" tiene el formato pero no existe.
export function isIsoDay(value: string | null | undefined): value is string {
  if (!value || !ISO_DAY.test(value)) return false
  return fromUtcMs(toUtcMs(value)) === value
}

// Hoy en la zona del negocio. Se arma con las partes (año, mes, día) y no con toISOString():
// a las 23:00 en Bogotá ya es "mañana" en UTC.
export function todayInTimezone(timeZone: string, now = new Date()): string {
  const parts = getFormatter('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function addDays(day: string, amount: number): string {
  return fromUtcMs(toUtcMs(day) + amount * 86_400_000)
}

// 0 = lunes … 6 = domingo (igual que el backend). getUTCDay() empieza en domingo.
export function weekdayOf(day: string): number {
  return (new Date(toUtcMs(day)).getUTCDay() + 6) % 7
}

// Los 61 días reservables: de hoy a hoy + 60, ambos incluidos.
export function bookableDays(timeZone: string, now = new Date()): string[] {
  const today = todayInTimezone(timeZone, now)
  return Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, offset) => addDays(today, offset))
}

// Lunes de la semana de `day`.
export function weekStart(day: string): string {
  return addDays(day, -weekdayOf(day))
}

// Los 7 días (lunes a domingo) de la semana de `day`.
export function weekDays(day: string): string[] {
  const start = weekStart(day)
  return Array.from({ length: 7 }, (_, offset) => addDays(start, offset))
}

// A qué día saltan los botones "Semana anterior/siguiente". `openDays` son los días reservables
// y abiertos, en orden. Se salta de semana en semana hasta una que tenga algún día abierto
// (si no, el botón dejaría al usuario sin poder avanzar); se elige el primero de esa semana.
// null = no hay más semanas en esa dirección (el botón queda deshabilitado).
export function weekPageTargets(selected: string, openDays: string[]) {
  const start = weekStart(selected)
  const before = openDays.filter((day) => day < start).at(-1)
  return {
    previous: before ? (openDays.find((day) => day >= weekStart(before)) ?? null) : null,
    next: openDays.find((day) => day >= addDays(start, 7)) ?? null,
  }
}

// Las fechas se formatean con timeZone 'UTC' porque `day` se convirtió a medianoche UTC: en la
// zona del visitante (p. ej. Bogotá, UTC-5) saldría el día anterior.
function dayParts(day: string, month: 'long' | 'short', weekday: 'long' | 'short') {
  const parts = getFormatter(LOCALE, {
    timeZone: 'UTC',
    weekday,
    day: 'numeric',
    month,
  }).formatToParts(new Date(toUtcMs(day)))
  const get = (type: string) => (parts.find((part) => part.type === type)?.value ?? '').replace(/\.$/, '')
  return { weekday: get('weekday'), day: get('day'), month: get('month') }
}

// "martes 15 de diciembre"
export function formatDayLong(day: string): string {
  const parts = dayParts(day, 'long', 'long')
  return `${parts.weekday} ${parts.day} de ${parts.month}`
}

// "15 de diciembre" (sin día de la semana)
export function formatDayMonth(day: string): string {
  const parts = dayParts(day, 'long', 'short')
  return `${parts.day} de ${parts.month}`
}

// "Noviembre de 2026" (encabezado de mes del historial)
export function formatMonthYear(day: string): string {
  const text = getFormatter(LOCALE, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
    new Date(toUtcMs(day)),
  )
  return capitalize(text)
}

// Pieza de calendario: día de la semana corto, número y mes corto ("jue", "17", "dic").
export function dayStub(day: string) {
  const parts = dayParts(day, 'short', 'short')
  return { weekday: parts.weekday, day: parts.day, month: parts.month }
}

// Días enteros de `from` a `to` (negativo si `to` es anterior). Son días del negocio, no instantes.
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86_400_000)
}

// "martes 15" (para "No quedan horas libres el martes 15.")
export function formatDayShort(day: string): string {
  const parts = dayParts(day, 'long', 'long')
  return `${parts.weekday} ${parts.day}`
}

// "Mar 15 dic" (barra inferior del móvil)
export function formatDayCompact(day: string): string {
  const parts = dayParts(day, 'short', 'short')
  return `${capitalize(parts.weekday)} ${parts.day} ${parts.month}`
}

// Cabecera de la semana: "14 – 20 de diciembre" o, si cruza de mes, "28 dic – 3 ene".
export function formatWeekRange(start: string): string {
  const first = dayParts(start, 'long', 'short')
  const last = dayParts(addDays(start, 6), 'long', 'short')
  if (first.month === last.month) return `${first.day} – ${last.day} de ${last.month}`
  const shortFirst = dayParts(start, 'short', 'short')
  const shortLast = dayParts(addDays(start, 6), 'short', 'short')
  return `${shortFirst.day} ${shortFirst.month} – ${shortLast.day} ${shortLast.month}`
}

// Lo mismo para lectores de pantalla: "Semana del 14 al 20 de diciembre".
export function formatWeekRangeSpoken(start: string): string {
  const first = dayParts(start, 'long', 'short')
  const last = dayParts(addDays(start, 6), 'long', 'short')
  if (first.month === last.month) return `Semana del ${first.day} al ${last.day} de ${last.month}`
  return `Semana del ${first.day} de ${first.month} al ${last.day} de ${last.month}`
}

// "Lun" (tres letras, para las celdas de la semana)
export function formatWeekdayShort(day: string): string {
  return capitalize(dayParts(day, 'short', 'short').weekday)
}

// ---------------------------------------------------------------------------------------------
// Horas
// ---------------------------------------------------------------------------------------------

// "10:30" en 24 h. hourCycle 'h23' evita "24:00" a medianoche y el "a. m." de es-CO.
// Sin `timeZone` usa el reloj del visitante.
export function formatSlotTime(iso: string, timeZone?: string): string {
  return getFormatter(LOCALE, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))
}

// La hora en el reloj del visitante. Si allí ya es otro día que en el negocio (p. ej. una cita
// a las 19:30 en Bogotá es la 01:30 del día siguiente en Madrid), se añade el día para que no
// parezca un error: "jue 10, 00:30".
export function formatDeviceClock(iso: string, businessDay: string): string {
  const time = formatSlotTime(iso)
  const deviceZone = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const deviceDay = todayInTimezone(deviceZone, new Date(iso))
  if (deviceDay === businessDay) return time
  const parts = dayParts(deviceDay, 'short', 'short')
  return `${parts.weekday} ${parts.day}, ${time}`
}

// Formato de una hora local escrita por el usuario/URL: "HH:MM", 00:00–23:59.
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export function isTimeOfDay(value: string | null | undefined): value is string {
  return !!value && TIME_PATTERN.test(value)
}

export function minutesOfDay(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

// Horas "HH:MM" en las que empieza el segundo (o tercer) tramo de un horario partido ese día
// (p. ej. 09:00–13:00 y 14:00–19:00 → ["14:00"]). Los tramos que se tocan no cuentan como pausa.
export function splitShiftStarts(ranges: BusinessHoursRange[] | undefined, day: string): string[] {
  const weekday = weekdayOf(day)
  const sorted = (ranges ?? [])
    .filter((range) => range.weekday === weekday)
    .sort((a, b) => a.opens_at.localeCompare(b.opens_at))
  return sorted.slice(1).filter((range, index) => sorted[index].closes_at < range.opens_at).map((range) => range.opens_at)
}

export type SlotItem = {
  time: string // "10:30" en la zona del negocio
  taken?: boolean // hora que se perdió por un 409: se muestra tachada y no se puede elegir
  current?: boolean // la hora de la cita que se está moviendo: se ve, pero no se puede elegir
}

export type PartOfDay = 'morning' | 'afternoon' | 'evening'

export type SlotGroup = { key: PartOfDay; label: string; items: SlotItem[] }

const PART_LABELS: Record<PartOfDay, string> = {
  morning: 'Mañana',
  afternoon: 'Tarde',
  evening: 'Noche',
}

export function partOfDay(time: string): PartOfDay {
  const hour = Number(time.slice(0, 2))
  if (hour < 12) return 'morning'
  return hour < 18 ? 'afternoon' : 'evening'
}

// Agrupa las horas (ya ordenadas) en Mañana (<12:00), Tarde (12:00–17:59) y Noche (≥18:00).
// Los grupos vacíos no aparecen.
export function groupByPartOfDay(items: SlotItem[]): SlotGroup[] {
  return (['morning', 'afternoon', 'evening'] as const)
    .map((key) => ({
      key,
      label: PART_LABELS[key],
      items: items.filter((item) => partOfDay(item.time) === key),
    }))
    .filter((group) => group.items.length > 0)
}
