/**
 * Day-progress summary shared by the dashboard hero tile and the ring label.
 *
 * Kept as a pure function so the numbers the ring, the count and the best
 * streak circle show are computed once and are unit-tested without a DOM.
 */

export interface DashboardSummary {
  /** Items completed today. */
  done: number;
  /** Items scheduled for today. */
  total: number;
  /** Completion as a 0..1 fraction (0 when nothing is scheduled). */
  progress: number;
  /** `progress` as a rounded 0..100 percentage for the ring label. */
  percent: number;
  /** Longest current streak across all habits (0 when there are none). */
  bestStreak: number;
}

/** `topStreaks` arrives sorted by streak descending from the server query. */
export function summarizeDashboard(
  items: ReadonlyArray<{ done: boolean }>,
  topStreaks: ReadonlyArray<{ streak: number }>
): DashboardSummary {
  const done = items.filter((item) => item.done).length;
  const total = items.length;
  const progress = total === 0 ? 0 : done / total;

  return {
    done,
    total,
    progress,
    percent: Math.round(progress * 100),
    bestStreak: topStreaks[0]?.streak ?? 0,
  };
}
