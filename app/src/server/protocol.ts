/** What POST /api/check sends and receives. Types only, so the page can import this file. */
import type { Passage, Result, Step } from '../core/types.ts';

/** `section` (such as "4.4") is optional. With it, code can also find a section that sends the reader to itself. */
export type CheckRequest = { caseId: string; languages?: Passage["lang"][] } | { passages: Passage[]; section?: string };

/** One line of the reply for each step, sent when that step has really finished. */
export type StepLine = { type: 'step'; step: Step };
/** Always the last line. When result.status is 'failed', result.error is a plain sentence. */
export type ResultLine = { calls?:{anchor:number;reader:number;challenge:number}; type: 'result'; result: Result; ms: number; checkedAt: string; checkedByPerson: false };
export type CheckLine = StepLine | ResultLine;

export type ErrorCode = 'bad-request' | 'unknown-language' | 'unknown-case' | 'too-large' | 'visitor-limit' | 'daily-limit' | 'unavailable';
/** Body of every reply that is not 200. A 429 also has a Retry-After header, in seconds. */
export type ApiError = { error: ErrorCode; message: string };
