import { useState, type RefObject } from 'react'

export type ZoneQuery = { data: unknown; error: Error | null; isFetching: boolean }

// Error de una zona y su botón "Reintentar".
// - Si ya hay datos y falla una recarga en segundo plano, se siguen mostrando los datos.
// - Al volver a pedir una consulta que nunca tuvo datos (con el botón o sola, al volver a la
//   pestaña), TanStack Query la devuelve a "pending" y borra el error: el mensaje y el botón
//   desaparecerían a mitad de la carga y el foco caería en el vacío. Por eso se recuerda el
//   último error mientras dura la carga: el botón sigue ahí ("Reintentando…", con el foco)
//   hasta saber el resultado.
// - Si el reintento con el botón sale bien, el botón desaparece y el foco pasa al título de la
//   zona; si falla, se queda en el botón.
export function useZoneError(
  query: ZoneQuery,
  heading: RefObject<HTMLHeadingElement | null>,
  refetch: () => Promise<{ isSuccess: boolean }>,
  // Identifica "qué se está pidiendo" (p. ej. el servicio y el día). Si cambia, el error
  // recordado era de otra consulta y se olvida: si no, al pasar del día A (con error) al día B
  // se seguiría viendo el error de A en vez del skeleton de B.
  resetKey = '',
) {
  const current = query.data === undefined ? query.error : null
  const [lastError, setLastError] = useState<Error | null>(null)
  const [lastKey, setLastKey] = useState(resetKey)
  // Ajuste de estado durante el render (patrón recomendado por React en vez de un efecto):
  // se guarda cada error nuevo y se olvida cuando la carga termina sin error.
  if (lastKey !== resetKey) {
    setLastKey(resetKey)
    setLastError(null)
  }
  const stored = lastKey === resetKey ? lastError : null
  if (current && current !== stored) setLastError(current)
  if (!current && !query.isFetching && stored) setLastError(null)

  const error = current ?? (query.isFetching ? stored : null)

  async function retry() {
    const result = await refetch()
    if (result.isSuccess) heading.current?.focus()
  }

  return { error, retrying: error !== null && query.isFetching, retry }
}
