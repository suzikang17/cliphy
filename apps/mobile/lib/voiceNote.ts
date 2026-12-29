// Voice notes: the parts that need nothing from the phone. Saving them is in voiceApi.ts.

/** How long a recording has run, as a clock shows it: "1:05". */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Where a voice note stands, in a word or the system's own reason. Null once it is ready. */
export function voiceStatus(note: {
  status?: string;
  errorMessage?: string | null;
}): string | null {
  if (note.status === "processing" || note.status === "pending") return "Transcribing";
  if (note.status === "failed") return note.errorMessage?.trim() || "Error";
  return null;
}

export interface Recording {
  /** The recording's file on the phone. */
  source: { uri: string };
  mediaType: string;
  seconds: number;
}
