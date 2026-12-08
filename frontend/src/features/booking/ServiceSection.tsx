import type { RefObject } from 'react'
import { Link } from 'react-router'

import { Loadable } from '../../components/Loadable'
import { QueryError } from '../../components/QueryError'
import { SHEET_HEADING } from '../../components/sheetStyles'
import { Skeleton } from '../../components/Skeleton'
import { linkClasses } from '../../components/buttonStyles'
import type { useZoneError } from '../../lib/useZoneError'
import type { Service } from '../services/types'
import type { useServices } from '../services/useServices'
import { bookingSearch, PICKER_PATH } from './params'
import { ServicePicker, ServicePickerSkeleton } from './ServicePicker'
import { ServiceGone } from './StateBlocks'

// Hoja "Servicio": la lista para elegir, o la línea del servicio elegido con "Cambiar".
export function ServiceSection({
  headingRef,
  zone,
  serviceId,
  gone,
  services,
  settingsPending,
  currency,
  service,
  summary,
  urlDay,
  onPick,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>
  zone: ReturnType<typeof useZoneError>
  serviceId: number | null
  gone: boolean // el servicio ya no existe o está archivado
  services: ReturnType<typeof useServices>
  settingsPending: boolean // la moneda aún no ha llegado
  currency: string | undefined
  service: Service | undefined
  summary: string | null // "45 min · $25.000"
  urlDay: string | null // día de la URL, para conservarlo al cambiar de servicio
  onPick: (serviceId: number) => void
}) {
  const body = 'px-5 pt-3 pb-5 sm:px-8'

  return (
    <section aria-labelledby="service-heading">
      <h2
        id="service-heading"
        ref={headingRef}
        tabIndex={-1}
        className={`${SHEET_HEADING} px-5 pt-5 sm:px-8 sm:pt-6`}
      >
        Servicio
      </h2>
      {zone.error ? (
        <div className={body}>
          <QueryError
            title="No pudimos cargar los servicios."
            message={zone.error.message}
            retrying={zone.retrying}
            onRetry={zone.retry}
          />
        </div>
      ) : gone ? (
        <div className={body}>
          <ServiceGone />
        </div>
      ) : serviceId === null ? (
        <>
          <p className="mt-1 px-5 text-muted sm:px-8">Elige un servicio</p>
          <Loadable
            pending={services.isPending || settingsPending}
            label="Cargando servicios…"
            skeleton={<ServicePickerSkeleton />}
          >
            {services.data && <ServicePicker services={services.data} currency={currency} onPick={onPick} />}
          </Loadable>
        </>
      ) : (
        <div className={`${body} flex items-start justify-between gap-3`}>
          {/* min-w-0 flex-1: el esqueleto no empuja ni recorta el enlace "Cambiar". En móvil son
              dos líneas (nombre y resumen), como el texto real, para que no salte al cargar. */}
          <div className="min-w-0 flex-1">
            <Loadable
              pending={services.isPending || settingsPending}
              label="Cargando el servicio…"
              skeleton={
                <>
                  <Skeleton className="h-6 w-48 max-w-full sm:w-72" />
                  <Skeleton className="mt-1.5 h-4 w-32 sm:hidden" />
                </>
              }
            >
              {service && (
                <p className="[overflow-wrap:anywhere]">
                  <span className="block font-semibold sm:inline">{service.name}</span>
                  <span aria-hidden="true" className="hidden text-muted sm:inline">
                    {' · '}
                  </span>
                  <span className="block text-sm text-muted tabular-nums sm:inline sm:text-base">{summary}</span>
                </p>
              )}
            </Loadable>
          </div>
          <Link
            to={{ pathname: PICKER_PATH, search: bookingSearch({ day: urlDay }) }}
            className={`${linkClasses} inline-flex min-h-11 shrink-0 items-center`}
          >
            Cambiar<span className="sr-only"> de servicio</span>
          </Link>
        </div>
      )}
    </section>
  )
}
