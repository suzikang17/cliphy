import type { HelperConfig } from "./config.js";
import { pollPairing, startPairing, type Post } from "./pair.js";

// Whether this Mac is connected, and pairing it when it is not. Everything
// that touches the Mac or the network is passed in; the window and the
// menu-bar item only draw `state`.

/** checking: asking the server whether the saved key still works. */
export type Step = "checking" | "pair" | "ready";

export interface AppState {
  step: Step;
  /** The code to type into the phone, while one is waiting. */
  code: string | null;
  /** The code ran out, was used, or could not be had: offer a new one. */
  needsNewCode: boolean;
  /** The server's message when pairing failed. */
  error: string | null;
  account: string | null;
  /** The server could not be reached when the key was checked. */
  offline: boolean;
  /** After a save: "Saved…", or the server's message. */
  lastSave: string | null;
}

export interface ControllerDeps {
  apiUrl: string;
  loadConfig(): HelperConfig | null;
  saveConfig(config: HelperConfig): void;
  clearConfig(): void;
  /** JSON POST for the open pairing routes. */
  post: Post;
  /** GET /api/auth/me with the key: the status, and the account's email when it answered. Throws when unreachable. */
  me(config: HelperConfig): Promise<{ status: number; account: string | null }>;
  sleep(ms: number): Promise<void>;
  now(): number;
  onChange(state: AppState): void;
  /** Called once a new key has been saved. */
  onPaired?(): void;
}

export const POLL_MS = 3_000;

const errorText = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : "Error";

export class Controller {
  state: AppState = {
    step: "checking",
    code: null,
    needsNewCode: false,
    error: null,
    account: null,
    offline: false,
    lastSave: null,
  };
  /** Bumped whenever a pairing should stop: a newer one started, or it was left. */
  private round = 0;

  constructor(private readonly deps: ControllerDeps) {}

  private set(patch: Partial<AppState>): void {
    Object.assign(this.state, patch);
    this.deps.onChange(this.state);
  }

  /** At launch: check the saved key, or start pairing. */
  async start(): Promise<void> {
    const config = this.deps.loadConfig();
    if (!config) return this.pair();
    this.set({ step: "checking", account: config.account ?? null });
    let answer: { status: number; account: string | null };
    try {
      answer = await this.deps.me(config);
    } catch {
      // Unreachable: keep the key, a save will say what is wrong.
      this.set({ step: "ready", offline: true });
      return;
    }
    if (answer.status === 401) return this.keyRejected();
    const account = answer.account ?? config.account ?? null;
    if (answer.account && answer.account !== config.account) {
      this.deps.saveConfig({ ...config, account: answer.account });
    }
    this.set({ step: "ready", account, offline: false });
  }

  /** The server refused the key (deleted, or replaced by pairing elsewhere): pair again. */
  keyRejected(): Promise<void> {
    this.deps.clearConfig();
    return this.pair();
  }

  /** Forget the key and show a new code. */
  disconnect(): Promise<void> {
    this.deps.clearConfig();
    return this.pair();
  }

  /** "Get a new code". */
  newCode(): Promise<void> {
    return this.pair();
  }

  /** Show how the last save went, in the menu. */
  saved(message: string): void {
    this.set({ lastSave: message });
  }

  stop(): void {
    this.round++;
  }

  /** Ask for a code, show it, and wait for the phone. Never throws. */
  private async pair(): Promise<void> {
    const round = ++this.round;
    this.set({
      step: "pair",
      code: null,
      needsNewCode: false,
      error: null,
      account: null,
      offline: false,
      lastSave: null,
    });
    let start;
    try {
      start = await startPairing(this.deps.apiUrl, this.deps.post);
    } catch (err) {
      if (round === this.round) this.set({ needsNewCode: true, error: errorText(err) });
      return;
    }
    if (round !== this.round) return;
    this.set({ code: start.code });

    const deadline = Date.parse(start.expiresAt);
    while (round === this.round) {
      await this.deps.sleep(POLL_MS);
      if (round !== this.round) return;
      let answer;
      try {
        answer = await pollPairing(this.deps.apiUrl, start.pollToken, this.deps.post);
      } catch {
        // Not an answer: ask again until the code runs out.
        if (this.deps.now() >= deadline) {
          this.set({ code: null, needsNewCode: true });
          return;
        }
        continue;
      }
      if (round !== this.round) return;
      if (answer.kind === "waiting") continue;
      if (answer.kind === "expired") {
        this.set({ code: null, needsNewCode: true, error: answer.error });
        return;
      }
      this.deps.saveConfig({
        apiUrl: this.deps.apiUrl,
        apiKey: answer.apiKey,
        ...(answer.account ? { account: answer.account } : {}),
      });
      this.round++;
      this.set({ step: "ready", code: null, error: null, account: answer.account });
      this.deps.onPaired?.();
      return;
    }
  }
}
