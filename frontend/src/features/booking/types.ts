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
  price: string // texto ("25000.00"), igual que Service.price
  created_at: string // UTC
  cancelled_at: string | null // UTC; solo si está cancelada
}

// BookingScope (backend/app/schemas/booking.py)
export type BookingScope = 'upcoming' | 'past'

// MyBookingRead: una cita de "Mis citas", con el nombre del servicio. Sin client_id.
export type MyBooking = {
  id: number
  starts_at: string // UTC
  ends_at: string // UTC
  status: BookingStatus
  price: string // el precio que se pagó (copia del servicio al reservar), no el de hoy
  created_at: string // UTC
  cancelled_at: string | null // UTC; solo si está cancelada
  service: { id: number; name: string } // BookingServiceRead
}

// BookingCreate: la hora de fin la calcula el servidor.
export type BookingInput = {
  service_id: number
  starts_at: string
}

// RescheduleInput (BookingReschedule): la nueva hora de inicio; la de fin la calcula el servidor.
export type RescheduleInput = {
  starts_at: string
}
