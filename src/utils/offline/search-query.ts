/**
 * The FTS5 query for what the user typed: every word must match (as a prefix, so results show up
 * while typing), in any indexed column. Words are quoted, so FTS operators and punctuation in the
 * input are matched literally instead of being parsed (or rejected) as query syntax.
 */
export function searchMatch(input: string | undefined): string | undefined {
  const words = (input ?? '')
    .split(/\s+/)
    .map((word) => word.replace(/"/g, '""'))
    .filter((word) => word !== '');
  return words.length === 0 ? undefined : words.map((word) => `"${word}"*`).join(' ');
}
