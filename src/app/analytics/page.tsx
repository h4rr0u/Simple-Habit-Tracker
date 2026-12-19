import { z } from "zod";

import { AnalyticsView } from "@/components/analytics/analytics-view";
import { LONG_TERM_PERIODS } from "@/lib/long-term-stats";
import { loadCachedAnalyticsData } from "./analytics-data";

/**
 * Analytics page: completion charts, records and the year heatmap.
 *
 * All aggregations run in a Server Component over direct Drizzle queries. The
 * loaded page data is cached in process for 60 seconds and cleared immediately
 * by successful Server Actions, so changes made in another tab or by the
 * Telegram bot show up within a minute. Rendering is delegated to the client
 * `AnalyticsView`, which owns the translated labels.
 */

const PERIOD_CHOICES = ["7", "30", "90"] as const;

/** URL filter contract; anything invalid silently falls back to defaults. */
const searchParamsSchema = z.object({
  period: z.enum(PERIOD_CHOICES).default("30"),
  habit: z
    .union([z.literal("all"), z.string().regex(/^\d+$/)])
    .default("all"),
  // Long-term trend window (12 / 36 / 60 months). Kept in the URL so the
  // server aggregates exactly the selected window; the client never slices it.
  trend: z.enum(LONG_TERM_PERIODS).default("12"),
});

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const parsed = searchParamsSchema.safeParse({
    period: raw.period,
    habit: raw.habit,
    trend: raw.trend,
  });
  const period = parsed.success ? parsed.data.period : "30";
  const habitKey = parsed.success ? parsed.data.habit : "all";
  const trend = parsed.success ? parsed.data.trend : "12";
  const periodDays = Number(period);
  const habitId = habitKey === "all" ? null : Number(habitKey);

  const {
    data,
    habits: habitSummaries,
    hasScope,
    correlations,
    timePatterns,
    longTerm,
  } = await loadCachedAnalyticsData({
    periodDays,
    habitId,
    today: new Date(),
    trend,
  });

  return (
    <AnalyticsView
      period={period}
      habitId={habitKey}
      trend={trend}
      habits={habitSummaries}
      data={hasScope ? data : null}
      correlations={correlations}
      timePatterns={timePatterns}
      longTerm={longTerm}
    />
  );
}
