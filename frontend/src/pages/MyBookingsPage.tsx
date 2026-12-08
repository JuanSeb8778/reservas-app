import { Page } from '../components/Page'
import { useSession } from '../features/auth/useSession'
import { useDocumentTitle } from '../lib/useDocumentTitle'

// Horas de ejemplo para dibujar la hoja vacía de la agenda (decorativas).
const EMPTY_ROWS = ['09:00', '09:30', '10:00', '10:30']

// Página protegida. Por ahora solo avisa de que la lista está en camino (ver docs/PLAN.md).
export function MyBookingsPage() {
  useDocumentTitle('Mis citas')
  const { user } = useSession()
  const firstName = user?.full_name.split(/\s+/)[0]

  return (
    <Page className="max-w-3xl">
      <h1 tabIndex={-1} className="text-4xl font-bold">
        Mis citas
      </h1>
      {/* overflow-wrap:anywhere: un nombre larguísimo sin espacios no desborda la pantalla. */}
      <p className="mt-2 text-muted [overflow-wrap:anywhere]">
        {firstName ? `Hola, ${firstName}. ` : ''}Pronto verás aquí tus citas.
      </p>

      <section
        aria-labelledby="empty-bookings"
        className="mt-8 overflow-hidden rounded-panel border border-line bg-surface"
      >
        <div className="px-5 pt-6 sm:px-8 sm:pt-8">
          <h2 id="empty-bookings" className="text-2xl font-bold">
            Tu lista de citas llega <span className="marker">pronto</span>
          </h2>
          <p className="mt-2 max-w-prose text-muted">
            Las citas que reserves ya quedan guardadas; en cuanto esta lista esté lista, las verás aquí.
          </p>
        </div>
        {/* Hoja de agenda en blanco: refuerza que el espacio está listo para tus citas. */}
        <ol aria-hidden="true" className="mt-6">
          {EMPTY_ROWS.map((time) => (
            <li
              key={time}
              className="grid h-12 grid-cols-[4.5rem_minmax(0,1fr)] items-center border-t border-line px-5 sm:px-8"
            >
              <span className="text-sm text-muted tabular-nums">{time}</span>
              <span className="border-t border-dashed border-line" />
            </li>
          ))}
        </ol>
      </section>
    </Page>
  )
}
