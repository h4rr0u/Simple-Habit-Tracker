import { z } from "zod";

/**
 * Zod schema for a habit `Schedule`, shared by the habit actions and the
 * backup import. `intervalDays` is capped at 366 so an imported schedule can
 * never express a longer interval than the editor allows.
 */
export const scheduleSchema = z.object({
  mode: z.enum(["daily", "weekly", "specific_days", "flexible"]),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  timesPerWeek: z.number().int().min(1).max(7).optional(),
  intervalDays: z.number().int().min(1).max(366).optional(),
});
