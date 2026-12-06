"use client";

import { useEffect, useState } from "react";
import { Monitor } from "lucide-react";
import { toast } from "sonner";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { setDesktopAutostartAction } from "@/actions/settings";
import { useLanguage } from "@/components/language-provider";
import { translateActionError } from "@/lib/action-error";
import {
  readDesktopAutostart,
  toggleDesktopAutostart,
} from "@/lib/desktop-bridge";
import { Switch } from "@/components/ui/switch";

/**
 * System settings: launch the tracker automatically when the computer boots.
 *
 * Inside the packaged desktop app the native Tauri plugin is authoritative; the
 * switch is disabled while that command is unavailable instead of trusting the
 * legacy config.json default. In a browser the switch keeps talking to
 * /api/autostart, which manages the Windows Run registry.
 */

type LoadState = "loading" | "ready" | "error";

/** Shape of GET /api/autostart. */
interface AutostartState {
  enabled?: boolean;
  supported?: boolean;
  /** Desktop builds answer `{ ok: true, data: { managedByDesktop: true } }`. */
  ok?: boolean;
  data?: { managedByDesktop?: boolean };
}

/** Shape of POST /api/autostart responses. */
interface AutostartResult extends AutostartState {
  error?: string;
}

export function SystemCard({
  desktopAutostart = null,
}: {
  /** config.json value, or null outside the packaged desktop app. */
  desktopAutostart?: boolean | null;
}) {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [pending, setPending] = useState(false);

  const desktop = desktopAutostart !== null;

  // Read the current state after mount: the server render always shows the
  // switch off, so hydration stays consistent.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (desktop) {
        // The native plugin is authoritative. `config.json` is never shown as a
        // stand-in state: on first launch the real value can be false while the
        // legacy config default is true. Without the plugin the switch stays
        // disabled instead of reporting a made-up state.
        const native = await readDesktopAutostart();
        if (cancelled) return;
        if (native === null) {
          setSupported(false);
          setLoadState("error");
          return;
        }
        setEnabled(native);
        setSupported(true);
        setLoadState("ready");
        return;
      }

      try {
        const response = await fetch("/api/autostart");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as AutostartState;
        if (cancelled) return;
        setEnabled(data.enabled === true);
        setSupported(data.supported === true);
        setLoadState("ready");
      } catch {
        if (!cancelled) setLoadState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktop, desktopAutostart]);

  const toggle = async (next: boolean) => {
    setPending(true);
    try {
      if (desktop) {
        const native = await toggleDesktopAutostart(next);
        if (native === null) {
          // The plugin must confirm the change; the switch never reports a
          // state the native shell did not accept, so `enabled` stays put.
          toast.error(t("settings.system.toastFailed"));
          return;
        }
        setEnabled(native);
        // Keep config.json in sync only after the native call succeeded. A
        // mirror failure is reported, but the real Windows autostart state
        // stays as the plugin just saved it (no rollback).
        const mirrored = await setDesktopAutostartAction({ enabled: native });
        if (!mirrored.ok) {
          toast.error(translateActionError(t, mirrored.error));
          return;
        }
        toast.success(
          native
            ? t("settings.system.toastEnabled")
            : t("settings.system.toastDisabled"),
        );
        return;
      }

      const response = await fetch("/api/autostart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const data = (await response.json()) as AutostartResult;
      if (response.ok && data.ok) {
        setEnabled(next);
        toast.success(
          next
            ? t("settings.system.toastEnabled")
            : t("settings.system.toastDisabled"),
        );
      } else {
        toast.error(
          data.error
            ? translateActionError(t, data.error)
            : t("settings.system.toastFailed"),
        );
      }
    } catch {
      toast.error(t("settings.system.toastFailed"));
    } finally {
      setPending(false);
    }
  };

  const hint = loadState === "loading"
    ? t("settings.system.hintLoading")
    : loadState === "error"
      ? desktop
        ? t("settings.system.desktopManaged")
        : t("settings.system.hintError")
      : !supported
        ? t("settings.system.hintUnsupported")
        : desktop
          ? enabled
            ? t("settings.system.desktopHintEnabled")
            : t("settings.system.desktopHintDisabled")
          : enabled
            ? t("settings.system.hintEnabled")
            : t("settings.system.hintDisabled");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Monitor className="size-5 text-primary-text" />
          {t("settings.system.title")}
        </CardTitle>
        <CardDescription>{t("settings.system.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">{t("settings.system.launch")}</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </div>
          <Switch
            checked={enabled}
            disabled={loadState !== "ready" || !supported || pending}
            onCheckedChange={toggle}
          />
        </div>
      </CardContent>
    </Card>
  );
}