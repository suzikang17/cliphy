/**
 * Thrown by a job to fail at once, without its remaining retries (ADR 0074).
 * Its own module so tests that mock lib/jobs.js still get the real class.
 */
export class NonRetriableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "NonRetriableError";
  }
}
