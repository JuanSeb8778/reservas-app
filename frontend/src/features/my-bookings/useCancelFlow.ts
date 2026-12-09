import { useState } from 'react'

import { ApiError } from '../../lib/api'
import { useCancelBooking } from './useCancelBooking'
import { cancelability, type BookingView } from './view'

// Aviso sobre el resultado de una cancelación, en la parte alta de "Próximas".
export type CancelNotice = { kind: 'success' | 'error'; text: string }

// Estado de la cancelación de citas, compartido por todas las filas de "Próximas". Vive en la
// página (no en cada fila) por tres razones: solo puede haber un panel de confirmación abierto,
// el aviso de éxito debe sobrevivir a que la cita desaparezca de la lista, y la mutación
// termina aunque la fila ya no exista.
export function useCancelFlow() {
  const cancel = useCancelBooking()
  const [openId, setOpenId] = useState<number | null>(null)
  // Cita cuya cancelación el servidor rechazó por el plazo: se explica donde estaba el botón.
  const [closedId, setClosedId] = useState<number | null>(null)
  const [notice, setNotice] = useState<CancelNotice | null>(null)
  // Al cerrar el panel el foco vuelve al botón "Cancelar cita" de esa cita.
  const [focusTriggerId, setFocusTriggerId] = useState<number | null>(null)

  function open(view: BookingView) {
    if (cancel.isPending) return
    cancel.reset()
    setFocusTriggerId(null)
    // La página lleva rato abierta: si mientras tanto la cita entró en el plazo de 2 horas, en
    // vez de abrir un panel que fallaría se explica por qué ya no se puede.
    if (cancelability(view, new Date()) !== 'yes') {
      setClosedId(view.id)
      return
    }
    setClosedId(null)
    setOpenId(view.id)
  }

  function close() {
    if (cancel.isPending) return
    cancel.reset()
    setFocusTriggerId(openId)
    setOpenId(null)
  }

  function submit(view: BookingView) {
    if (cancel.isPending) return
    setNotice(null)
    setClosedId(null)
    cancel.mutate(view.id, {
      onSuccess: () => {
        setOpenId(null)
        setClosedId(null)
        setNotice({
          kind: 'success',
          text: `Cancelaste tu cita del ${view.dayLong} a las ${view.start}. Ahora está en tu historial.`,
        })
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 404) {
          setOpenId(null)
          setNotice({ kind: 'error', text: 'No encontramos esta cita.' })
        } else if (error instanceof ApiError && error.code === 'cancellation_closed') {
          setOpenId(null)
          setClosedId(view.id)
        }
        // Red o servidor: el panel sigue abierto con el error (cancel.error) para reintentar.
      },
    })
  }

  return {
    openId,
    closedId,
    notice,
    focusTriggerId,
    pending: cancel.isPending,
    error: cancel.error,
    open,
    close,
    submit,
    clearFocusTrigger: () => setFocusTriggerId(null),
  }
}

export type CancelFlow = ReturnType<typeof useCancelFlow>
