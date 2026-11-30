"use client";

import type { ProfileStats } from "@/lib/xp";
import { useLanguage } from "@/components/language-provider";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function ProfileView({ stats }: { stats: ProfileStats }) {
  const { t } = useLanguage();

  return (
    <main className="space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("profile.title")}</h1>
      </div>

      {stats.completedCount === 0 && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          {t("profile.empty")}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t("profile.level")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-3xl font-semibold">{stats.level}</p>
            <div className="space-y-1">
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>{t("profile.progress")}</span>
                <span>{Math.round(stats.progressPercent)}%</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={stats.progressPercent}
                aria-label={t("profile.progress")}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${stats.progressPercent}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {stats.xpIntoLevel} / {stats.xpForNextLevel} XP
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("profile.xp")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{stats.totalXp}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("profile.completed")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{stats.completedCount}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("profile.currentStreak")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{stats.currentBestStreak}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("profile.longestStreak")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{stats.longestBestStreak}</p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
