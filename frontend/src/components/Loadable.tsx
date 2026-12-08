import type { ReactNode } from 'react'

import { useDelayedFlag } from '../lib/useDelayedFlag'
import { LoadingRegion } from './Skeleton'

// Zona que carga: durante los primeros 200 ms no se ve nada (si la API responde rápido, no
// hay parpadeo), pero el skeleton ya ocupa su sitio de forma invisible para que la página no
// salte cuando aparezca.
export function Loadable({
  pending,
  label,
  skeleton,
  children,
}: {
  pending: boolean
  label: string
  skeleton: ReactNode
  children: ReactNode
}) {
  const showSkeleton = useDelayedFlag(pending)
  if (showSkeleton) return <LoadingRegion label={label}>{skeleton}</LoadingRegion>
  if (pending) return <div className="invisible">{skeleton}</div>
  return children
}
