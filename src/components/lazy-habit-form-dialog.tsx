"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { HabitFormDialogProps } from "@/components/habit-form-dialog";

/**
 * Loads the habit form dialog only after it is first opened.
 *
 * `next/dynamic` splits the form and Zod into their own chunk, but rendering
 * the dynamic component on mount would still fetch that chunk immediately.
 * The wrapper therefore renders nothing until `open` turns true once, keeping
 * react-hook-form and the schema out of the `/habits` initial payload. The
 * dialog stays mounted after closing so its exit animation can finish.
 */
const HabitFormDialog = dynamic(
  () =>
    import("@/components/habit-form-dialog").then(
      (mod) => mod.HabitFormDialog
    ),
  { loading: () => null }
);

export function LazyHabitFormDialog({ open, ...props }: HabitFormDialogProps) {
  const [hasOpened, setHasOpened] = useState(open);

  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);

  if (!hasOpened) return null;

  return <HabitFormDialog open={open} {...props} />;
}