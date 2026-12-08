"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  checkForDesktopUpdate,
  performDesktopUpdate,
} from "@/lib/update-client";
import { cn } from "@/lib/utils";

type UpdateStatus = "idle" | "checking" | "downloading" | "done" | "error";

/**
 * Desktop-only update card: checks for a newer release, then downloads and
 * installs it with progress. The glowing dot marks an advertised version.
 */
export function UpdateCard({ desktop }: { desktop: boolean }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [version, setVersion] = useState<string | undefined>(undefined);
  const [pct, setPct] = useState(0);

  if (!desktop) return null;

  // Only in-flight states disable the button: `done`/`error` must stay re-checkable.
  const busy = status === "checking" || status === "downloading";

  const check = async () => {
    setStatus("checking");
    try {
      const result = await checkForDesktopUpdate();
      if (!result.available) {
        setVersion(undefined);
        setStatus("idle");
        toast.success(t("settings.update.uptodate"));
        return;
      }

      setVersion(result.version);
      setStatus("downloading");
      setPct(0);
      // Pass the advertised version so a changed release aborts instead of installing blind.
      await performDesktopUpdate(setPct, result.version);
      setStatus("done");
    } catch {
      setStatus("error");
      toast.error(t("settings.update.error"));
    }
  };

  const label =
    status === "downloading"
      ? pct >= 100
        ? t("settings.update.installing")
        : t("settings.update.downloading", { pct })
      : t("settings.update.check");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <RefreshCw className="size-5 text-primary-text" />
          {t("settings.update.title")}
        </CardTitle>
        <CardDescription>{t("settings.update.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "size-2.5 rounded-full transition-colors",
              version != null
                ? "bg-primary shadow-[0_0_8px] shadow-primary animate-pulse"
                : "bg-muted",
            )}
            aria-hidden
          />
          <Button onClick={check} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {label}
          </Button>
        </div>
        {version != null ? (
          <p className="text-xs text-muted-foreground">
            {t("settings.update.availableLabel", { version })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}