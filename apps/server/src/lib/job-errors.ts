/**
 * Throw to stop retrying: the job fails at once and its `onFailure` runs.
 * Inngest's own class until the cutover (ADR 0074), so the Inngest runner
 * recognises it. Its own module so tests that stub `jobs.js` keep it.
 */
export { NonRetriableError } from "inngest";
