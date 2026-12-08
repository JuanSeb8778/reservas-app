// Deben coincidir con backend/app/schemas/availability.py y booking.py

// Slot: un hueco libre. Las horas llegan en UTC ("2026-11-12T14:00:00Z").
export type Slot = {
  starts_at: string
  ends_at: string
}

// AvailabilityRead
export type Availability = {
  date: string // "AAAA-MM-DD", día local del negocio
  timezone: string // nombre IANA
  service_id: number
  slots: Slot[]
}

// BookingStatus (app/models/enums.py)
export type BookingStatus = 'confirmed' | 'cancelled'

// BookingRead
export type Booking = {
  id: number
  service_id: number
  starts_at: string // UTC
  ends_at: string // UTC
  status: BookingStatus
  created_at: string // UTC
}

// BookingCreate: la hora de fin la calcula el servidor.
export type BookingInput = {
  service_id: number
  starts_at: string
}
