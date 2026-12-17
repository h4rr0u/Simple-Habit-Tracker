import { Skeleton } from "@/components/ui/skeleton";

/**
 * Dashboard loading state: the same Bento Glass silhouette as the loaded page
 * (hero ring tile + two-column capsule rows), so the shell does not jump when
 * the data arrives.
 */

export default function DashboardLoading() {
  return (
    <div className="space-y-3">
      <div className="glass-panel flex flex-col items-center gap-6 rounded-3xl p-6 sm:flex-row sm:gap-8 sm:p-8">
        <Skeleton className="size-44 shrink-0 rounded-full" />
        <div className="flex w-full flex-col items-center gap-3 sm:items-start">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-4 w-64 max-w-full" />
          <div className="mt-1 flex gap-3">
            <Skeleton className="size-16 rounded-full" />
            <Skeleton className="size-16 rounded-full" />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="glass-panel flex items-center gap-3 rounded-full px-4 py-3 sm:px-5 sm:py-4"
          >
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-6 w-12 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
