import { ApiError } from '../../lib/api'

// El cliente ya tiene el máximo de citas por venir. Es un 409 como "hora ocupada", pero la hora
// no se perdió: no se debe marcar como perdida ni pedir que elija otra.
export function isLimitError(error: Error | null): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === 'booking_limit_reached'
}

// Conflicto real con la hora elegida (otra persona la apartó o dejó de ser válida).
export function conflictStatus(error: Error | null): 409 | 422 | null {
  if (!(error instanceof ApiError) || isLimitError(error)) return null
  return error.status === 409 || error.status === 422 ? error.status : null
}
