"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useSpring,
} from "framer-motion";
import { Flame, Plus, Snowflake, Trophy } from "lucide-react";

import { CompletionGlow } from "@/components/completion-glow";
import { HabitCheckinControl } from "@/components/habit-checkin-control";
import { useLanguage } from "@/components/language-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { summarizeDashboard } from "@/lib/dashboard-summary";
import { formatSchedule, getHabitIcon, getLabelBadgeClass } from "@/lib/habit-ui";
import { isHabitDayComplete } from "@/lib/habit-target";
import { CARD_SPRING } from "@/lib/motion";
import { useHydrationSafeReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/utils";
import type { Checkin, Habit } from "@/db/schema";

/**
 * Dashboard client shell: the validated "Bento Glass" variant A — a hero glass
 * tile with the day progress ring and two glass stat circles, plus today's
 * habits as glass capsules in a 2-column grid with animated check-off.
 */

/** Radius of the progress ring inside its 200×200 viewBox. */
const RING_RADIUS = 85;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface TodayItem {
  habit: Habit;
  streak: number;
  todayCheckin: Checkin | null;
  done: boolean;
  isDueToday: boolean;
}

interface DashboardClientProps {
  today: string;
  todayItems: TodayItem[];
  topStreaks: Array<{ habit: Habit; streak: number }>;
  totalFreezes: number;
  totalHabits: number;
}

export function DashboardClient({
  today,
  todayItems,
  topStreaks,
  totalFreezes,
  totalHabits,
}: DashboardClientProps) {
  const { t } = useLanguage();
  // Local mirror so the UI updates instantly without waiting for revalidation,
  // resynced whenever the server sends fresh data.
  const [items, setItems] = useState(todayItems);

  useEffect(() => {
    setItems(todayItems);
  }, [todayItems]);

  const applyResult = (habitId: number, checkin: Checkin | null) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.habit.id !== habitId) return item;
        return {
          ...item,
          todayCheckin: checkin,
          done: isHabitDayComplete(item.habit, checkin),
        };
      })
    );
  };

  const summary = summarizeDashboard(items, topStreaks);

  const { reducedMotion: reduceMotion, hydrated } =
    useHydrationSafeReducedMotion();
  // Spring-driven ring: the circle eases to the new offset while the label
  // counts up. Re-renders only happen when the rounded percentage changes.
  const ringProgress = useSpring(0, { stiffness: 120, damping: 24 });
  const [displayPercent, setDisplayPercent] = useState(0);

  useEffect(() => {
    ringProgress.set(summary.progress);
    if (reduceMotion) {
      ringProgress.jump(summary.progress);
      setDisplayPercent(summary.percent);
    }
  }, [summary.progress, summary.percent, reduceMotion, ringProgress]);

  useMotionValueEvent(ringProgress, "change", (value) => {
    if (reduceMotion) return;
    const next = Math.round(value * 100);
    setDisplayPercent((previous) => (previous === next ? previous : next));
  });

  const todayDescription =
    totalHabits === 0
      ? t("dashboard.createToStart")
      : summary.total === 0
        ? t("dashboard.noDue")
        : t("dashboard.doneOf", { done: summary.done, total: summary.total });

  // The initial state must not depend on reduce motion: the server cannot know
  // the preference, so a branch here renders different styles on the server and
  // the client and React reports a hydration mismatch. The entrance therefore
  // starts after hydration; reduce motion only shortens it to `duration: 0`.
  const entrance = { opacity: 1, y: 0, scale: 1 };
  const hidden = { opacity: 0, y: 16, scale: 0.98 };
  const entranceTarget = hydrated ? entrance : hidden;

  return (
    <div className="space-y-3">
      {/* Hero tile: the day ring plus two stat circles */}
      <motion.div
        initial={hidden}
        animate={entranceTarget}
        transition={reduceMotion ? { duration: 0 } : CARD_SPRING}
        whileHover={reduceMotion ? undefined : { y: -2 }}
        className="glass-panel flex flex-col items-center gap-6 rounded-3xl p-6 sm:flex-row sm:gap-8 sm:p-8"
      >
        <div className="relative size-44 shrink-0">
          <svg
            viewBox="0 0 200 200"
            className="size-full -rotate-90"
            role="img"
            aria-label={t("dashboard.progress")}
          >
            <defs>
              <linearGradient id="dayProgressGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" />
                <stop offset="100%" stopColor="var(--chart-3)" />
              </linearGradient>
            </defs>
            {/* Track */}
            <circle
              cx="100"
              cy="100"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--muted)"
              strokeWidth="22"
            />
            {/* Progress */}
            <motion.circle
              cx="100"
              cy="100"
              r={RING_RADIUS}
              fill="none"
              stroke="url(#dayProgressGradient)"
              strokeWidth="22"
              strokeLinecap={summary.progress > 0 ? "round" : "butt"}
              strokeDasharray={RING_CIRCUMFERENCE}
              initial={{ strokeDashoffset: RING_CIRCUMFERENCE }}
              animate={{
                strokeDashoffset: RING_CIRCUMFERENCE * (1 - summary.progress),
              }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 60, damping: 18 }
              }
            />
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-4xl font-bold tabular-nums">{displayPercent}%</span>
            <span className="text-xs text-muted-foreground">
              {summary.done}/{summary.total}
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h1 className="text-3xl font-bold tracking-tight">{t("dashboard.title")}</h1>
          <p className="mt-1 text-muted-foreground">{todayDescription}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-3 sm:justify-start">
            <div
              className="glass-panel glass-panel-strong flex size-16 flex-col items-center justify-center gap-0.5 rounded-full"
              title={t("dashboard.freezes")}
            >
              <Snowflake className="size-4 text-sky-400" />
              <span className="text-xs font-semibold tabular-nums">{totalFreezes}</span>
            </div>
            <div
              className="glass-panel glass-panel-strong flex size-16 flex-col items-center justify-center gap-0.5 rounded-full"
              title={t("dashboard.bestStreak")}
            >
              <Trophy className="size-4 text-amber-400" />
              <span className="text-xs font-semibold tabular-nums">
                {summary.bestStreak}
              </span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Today's habits as glass capsules in a 2-column bento grid */}
      <div className="grid gap-3 sm:grid-cols-2">
        <AnimatePresence initial={false}>
          {items.length === 0 && (
            <motion.div
              key="empty"
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="glass-panel flex flex-col items-center gap-3 rounded-3xl p-10 text-center sm:col-span-2"
            >
              <p className="text-sm text-muted-foreground">
                {totalHabits === 0
                  ? t("dashboard.emptyNoHabits")
                  : t("dashboard.emptyRest")}
              </p>
              {totalHabits === 0 && (
                <Button asChild size="sm">
                  <Link href="/habits">
                    <Plus data-icon="inline-start" />
                    {t("dashboard.createFirst")}
                  </Link>
                </Button>
              )}
            </motion.div>
          )}
          {items.map((item) => {
            const Icon = getHabitIcon(item.habit.icon);
            const isDone = item.done;
            const isSlipped = item.habit.type === "negative" && item.todayCheckin != null;
            const quantTarget =
              item.habit.type === "quantitative" && item.habit.targetValue != null
                ? item.habit.targetValue
                : null;
            const quantValue = Math.max(0, item.todayCheckin?.value ?? 0);
            const progressPct =
              quantTarget != null && quantTarget > 0
                ? Math.min(100, Math.round((quantValue / quantTarget) * 100))
                : 0;
            return (
              <motion.div
                key={item.habit.id}
                layout
                initial={hidden}
                animate={entranceTarget}
                exit={{ opacity: 0 }}
                whileHover={reduceMotion ? undefined : { y: -3, scale: 1.01 }}
                whileTap={reduceMotion ? undefined : { scale: 0.99 }}
                transition={reduceMotion ? { duration: 0 } : CARD_SPRING}
                className="min-w-0"
              >
                <div
                  className={cn(
                    "glass-panel flex h-full items-center gap-3 rounded-full px-4 py-3 sm:px-5 sm:py-4",
                    isDone &&
                      item.habit.type !== "negative" &&
                      "glass-panel-strong glass-panel-done",
                    isSlipped && "opacity-70"
                  )}
                >
                  <CompletionGlow
                    active={isDone && item.habit.type !== "negative"}
                    className="rounded-full"
                  />
                  <div className="glass-panel glass-panel-strong flex size-10 shrink-0 items-center justify-center rounded-full">
                    <Icon className="size-4" style={{ color: item.habit.color }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "truncate text-sm font-semibold",
                        isDone &&
                          item.habit.type !== "negative" &&
                          "text-muted-foreground line-through"
                      )}
                    >
                      {item.habit.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatSchedule(item.habit.schedule as never, t)}
                      {item.habit.type === "negative" ? t("dashboard.avoid") : ""}
                    </p>
                    {(item.habit.category || (item.habit.tags?.length ?? 0) > 0) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.habit.category && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "max-w-full truncate",
                              getLabelBadgeClass(item.habit.category)
                            )}
                          >
                            {item.habit.category}
                          </Badge>
                        )}
                        {(item.habit.tags ?? []).map((tag) => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className={cn("max-w-full truncate", getLabelBadgeClass(tag))}
                          >
                            #{tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {quantTarget != null && quantTarget > 0 && (
                      <>
                        <p
                          className={cn(
                            "mt-0.5 text-xs font-medium tabular-nums",
                            isDone ? "text-success" : "text-muted-foreground"
                          )}
                        >
                          {quantValue}/{quantTarget}
                          {item.habit.unit ? ` ${item.habit.unit}` : ""}
                          {isDone ? t("dashboard.goalReached") : ""}
                        </p>
                        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              isDone && "bg-success"
                            )}
                            style={{
                              width: `${progressPct}%`,
                              background: isDone ? undefined : item.habit.color,
                            }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <span
                    className="glass-chip shrink-0"
                    title={t("dashboard.streak")}
                  >
                    <Flame className="size-3 text-orange-400" />
                    {item.streak}
                  </span>
                  <div className="shrink-0">
                    <HabitCheckinControl
                      habit={item.habit}
                      today={today}
                      todayCheckin={item.todayCheckin}
                      variant="dashboard"
                      onChanged={(checkin) => applyResult(item.habit.id, checkin)}
                    />
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
