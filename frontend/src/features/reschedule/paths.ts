// Ruta de reprogramar una cita. El día y la hora nuevos viven en la URL (?dia=&hora=), igual que
// en /reservar: se puede recargar y "atrás" vuelve a "Mis citas" (los cambios usan replace).
export const RESCHEDULE_ROUTE = '/mis-citas/:bookingId/reprogramar'

export function reschedulePath(bookingId: number) {
  return `/mis-citas/${bookingId}/reprogramar`
}

// ":bookingId" llega de la URL: solo se aceptan enteros positivos razonables.
export function readBookingId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,10}$/.test(raw)) return null
  const id = Number(raw)
  return id >= 1 && id <= 2_147_483_647 ? id : null
}
