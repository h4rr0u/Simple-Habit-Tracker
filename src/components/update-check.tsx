"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useLanguage } from "@/components/language-provider";
import { desktopBridge } from "@/lib/desktop-bridge";
import { checkForDesktopUpdate } from "@/lib/update-client";

/**
 * One launch-time toast when a newer desktop release exists. Each launch checks
 * again (no dismissal is remembered). Renders nothing.
 */
export function UpdateCheck() {
  const { t } = useLanguage();
  const startedRef = useRef(false);

  useEffect(() => {
    // Guard against re-running when the language changes mid-session.
    if (startedRef.current) return;
    startedRef.current = true;
    if (desktopBridge() === null) return;

    let cancelled = false;
    void checkForDesktopUpdate()
      .then((result) => {
        if (cancelled || !result.available) return;
        // Without a version the plain toast text is all we can show.
        toast.info(
          t("settings.update.toast"),
          result.version
            ? {
                description: t("settings.update.available", {
                  version: result.version,
                }),
              }
            : undefined,
        );
      })
      .catch(() => {
        // A failed launch check is silent; the settings card offers a retry.
      });

    return () => {
      cancelled = true;
    };
  }, [t]);

  return null;
}