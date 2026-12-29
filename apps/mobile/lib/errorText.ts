/**
 * What to show when something fails: the system's own message, or the one
 * word "Error". Never a sentence of our own about what might have happened.
 */
export function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Error";
}
