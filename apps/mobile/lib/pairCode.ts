/** The Mac's pairing code as it is typed: upper case, "ABCD-EFGH". */
export function formatPairCode(raw: string): string {
  const chars = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  return chars.length > 4 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
}

export const pairCodeComplete = (code: string): boolean => formatPairCode(code).length === 9;
