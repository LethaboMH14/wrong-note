import type { Ask, Case, Judged, Result, Step } from './types.ts';
import { readCase } from './reader.ts';
import { alignClassShares } from './class-shares.ts';
import { unresolved, unaccounted } from './comparison.ts';
import { vote } from './vote.ts';
import { percentProof, selfReferences } from './proof.ts';
import { challenge } from './challenger.ts';

/**
 * A value the AI never mentioned looks like one the text does not state. That is fine beside a found mismatch,
 * but it must not turn into "none". Only a complete comparison may come out clean.
 */
function honest(r: Result, c: Case): Result {
  if (r.status !== 'none') return r;
  const of = (lang: string) => r.readings.filter((x) => x.lang === lang);
  if (c.passages.some((p) => !of(p.lang).length))
    return { ...r, status: 'failed', error: 'The AI left out one of the languages' };
  const complete = c.passages.every(
    (p) =>
      r.slots.every((s) => of(p.lang).some((x) => x.slot === s.id)) && of(p.lang).some((x) => x.printed !== null),
  );
  return complete ? r : { ...r, status: 'cannot-tell' };
}

export async function checkCase(
  c: Case,
  ask: Ask,
  onStep: (s: Step) => void = () => {},
  live = false,
): Promise<Result> {
  const out: Result = {
    id: c.id,
    status: 'failed',
    slots: [],
    readings: [],
    dropped: [],
    alarms: [],
    unclear: [],
  };
  try {
    for (const p of c.passages) onStep({ step: 'reading', lang: p.lang });
    Object.assign(out, await readCase(c, ask, (lang) => onStep({ step: 'read', lang })));
    // The offline replay stays reproducible. Live comparisons also require matching units and full coverage per slot.
    if (live && out.slots.length && c.passages.some((p) => !out.readings.some((r) => r.lang === p.lang)))
      throw Error('The AI left out one of the languages');
    if (live) {
      alignClassShares(c, out);
      out.unaccounted = unaccounted(c, out);
    }
    const gaps = live ? unresolved(c, out, true) : [];
    const compared = out.readings.filter((x) => !gaps.includes(x.slot));
    const v = vote(compared),
      about = new Map(out.slots.map((s) => [s.id, s.about])),
      self = selfReferences(c);
    out.unclear = [...gaps, ...v.unclear];
    const voted = v.alarms
      .filter((a) => !self.some((s) => s.lang === a.lang && s.printed === a.printed))
      .map((a) => ({ ...a, about: about.get(a.slot) ?? '', proof: percentProof(a, compared) }));
    onStep({ step: 'vote', detail: [...self, ...voted] });
    // Code has already proved a self-reference, so there is nothing to argue about.
    out.alarms = self.map((a) => ({ ...a, challenge: null, kept: true }));
    out.alarms.push(
      ...(await Promise.all(
        voted.map(async (a): Promise<Judged> => {
          const ch = await challenge(c, a, ask, live);
          // A genuine quote supports provenance. It cannot make unequal quantities equivalent.
          // Keep the objection visible alongside the difference, including when the model silently repairs a typo.
          if (live && ch.explained) {
            const pair = compared.filter(
              (x) => x.slot === a.slot && (x.lang === a.lang || x.lang === a.majorityLang),
            );
            if (
              out.alignedByClass ||
              (ch.reason === 'same_value_written_differently' &&
                pair.length === 2 &&
                pair.every((x) => x.kind === 'value' && x.number !== null && /\d/.test(x.printed ?? '')))
            ) {
              ch.explained = false;
              ch.disputed = true;
            }
          }
          onStep({ step: 'challenge', lang: a.lang, detail: ch });
          return { ...a, challenge: ch, kept: !ch.explained };
        }),
      )),
    );
    out.status = out.alarms.some((a) => a.kept)
      ? 'mismatch'
      : !out.slots.length ||
          out.unaccounted?.length ||
          (live && out.alarms.length > 0) ||
          out.dropped.length ||
          out.unclear.length
        ? 'cannot-tell'
        : 'none';
  } catch (e) {
    out.status = 'failed';
    out.error = e instanceof Error ? e.message : 'Unknown error';
  }
  const end = honest(out, c);
  onStep({ step: 'done', detail: end.status });
  return end;
}
