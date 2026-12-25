import type { SavedMedicine } from './saved.ts';
import reviewed from './reviewed.json' with { type: 'json' };

/** A second, client-side guard against a changed data file, including changes in the underlying passage.
 * A match can retain an existing review, never grant one. Key order changes fail closed. */
export function verifyReview(m: SavedMedicine) {
  for (const f of m.findings) {
    if (f.confirmedBy !== 'person') continue;
    const current = JSON.stringify([
      f,
      m.passages.find((c) => c.id === f.caseId),
      f.pages.map((p) => m.pdf[p.lang]),
    ]);
    if ((reviewed as Record<string, string>)[f.id] !== current) f.confirmedBy = null;
  }
}
