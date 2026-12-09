import { Skeleton } from '../../components/Skeleton'

// Forma real de la página: la ficha de la próxima cita y el historial con su mes.
export function LeadSkeleton() {
  // El mismo alto que la frase real (text-lg, interlineado de 1.75rem) para que no salte.
  return (
    <div className="mt-2 py-1.5">
      <Skeleton className="h-5 w-72 max-w-full" />
    </div>
  )
}

export function UpcomingSkeleton() {
  return (
    <div className="px-5 pt-1 pb-6 sm:px-8">
      <Skeleton className="h-4 w-40" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 border-t border-line py-4 first:border-t-0">
          <Skeleton className="h-3 w-12" />
          <Skeleton className={row === 2 ? 'h-6 w-32' : 'h-5 w-48 max-w-full'} />
        </div>
      ))}
      <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-4 border-t border-line pt-4">
        <Skeleton className="h-16 w-14 rounded-control" />
        <div className="grid gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
      </div>
    </div>
  )
}

export function HistorySkeleton() {
  return (
    <div className="pb-4">
      <Skeleton className="mt-3 h-7 w-full rounded-none" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line px-5 py-3 last:border-b-0">
          <Skeleton className="h-8 w-9" />
          <div className="grid gap-2">
            <Skeleton className="h-4 w-32 max-w-full" />
            <Skeleton className="h-3 w-20" />
          </div>
          <Skeleton className="h-4 w-11" />
        </div>
      ))}
    </div>
  )
}
