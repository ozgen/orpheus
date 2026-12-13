/** Counts only complete, well-formed unified hunks; headers and context are not changes. */
export function unifiedChangeCounts(
  diff: string,
): { additions: number; deletions: number } | undefined {
  let oldRemaining = 0;
  let newRemaining = 0;
  let additions = 0;
  let deletions = 0;
  let sawHunk = false;
  for (const line of diff.split(/\r?\n/)) {
    const hunk = line.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@(?:.*)$/);
    if (hunk) {
      if (oldRemaining || newRemaining) return undefined;
      oldRemaining = Number(hunk[1] ?? 1);
      newRemaining = Number(hunk[2] ?? 1);
      sawHunk = true;
      if (!Number.isSafeInteger(oldRemaining) || !Number.isSafeInteger(newRemaining))
        return undefined;
    } else if (oldRemaining || newRemaining) {
      if (line.startsWith('\\ No newline at end of file')) continue;
      if (line.startsWith('+')) {
        additions++;
        newRemaining--;
      } else if (line.startsWith('-')) {
        deletions++;
        oldRemaining--;
      } else if (line.startsWith(' ')) {
        oldRemaining--;
        newRemaining--;
      } else return undefined;
      if (oldRemaining < 0 || newRemaining < 0) return undefined;
    } else if (line.startsWith('@@')) return undefined;
    else if (
      line &&
      !/^(?:diff --git |index |--- |\+\+\+ |\\ No newline at end of file|Moved to: |(?:new file|deleted file|old|new) mode |(?:rename|copy) (?:from|to) |(?:dis)?similarity index )/.test(
        line,
      )
    )
      return undefined;
  }
  return sawHunk && !oldRemaining && !newRemaining ? { additions, deletions } : undefined;
}

export function contentLineCount(value: string): number {
  if (!value) return 0;
  return value.split('\n').length - (value.endsWith('\n') ? 1 : 0);
}
