import type { ZodError } from "zod";

/**
 * Shape returned by every Server Action: `{ ok: true, data }` on success,
 * `{ ok: false, error }` on failure. Shared so the action modules do not each
 * redeclare the same types and message helpers.
 */

/** Success branch of the action result. */
export interface ActionOk<T> {
  ok: true;
  data: T;
}

/** Failure branch of the action result. */
export interface ActionErr {
  ok: false;
  error: string;
}

/** Result returned by every action. */
export type ActionResult<T> = ActionOk<T> | ActionErr;

/** Flattens a ZodError into a single human-readable message. */
export function firstIssueMessage(error: ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

/** Extracts a message from an unknown thrown value. */
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}
