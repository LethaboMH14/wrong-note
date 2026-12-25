export type Lang = 'en' | 'de' | 'es' | 'fr' | 'it' | 'pl' | 'pt';
export type Passage = { lang: Lang; text: string; pages: number[] };
export type Case = { id: string; medicine: string; section: string; passages: Passage[] };
export type SlotKind = 'value' | 'reference' | 'identifier';
export type Slot = { id: string; kind: SlotKind; about: string };
export type Reading = { lang: Lang; slot: string; kind: SlotKind; printed: string | null; number: number | null; unit: string; quote: string };
export type Alarm = { slot: string; about: string; lang: Lang; printed: string; majority: string; majorityLang: Lang; support: number; kind: 'outvoted' | 'differs' | 'self-reference'; proof?: string };
export type Challenge = { disputed?: boolean; explained: boolean; reason: string; quotes: string[] };
export type Judged = Alarm & { challenge: Challenge | null; kept: boolean };
export type Result = { unaccounted?: Lang[]; alignedByClass?: boolean; id: string; status: 'mismatch' | 'none' | 'cannot-tell' | 'failed'; slots: Slot[]; readings: Reading[]; dropped: Reading[]; alarms: Judged[]; unclear: string[]; error?: string };
export type Step = { step: 'reading' | 'read' | 'vote' | 'challenge' | 'done'; lang?: Lang; detail?: unknown };
export type AskOptions = { role: 'reader' | 'challenger'; system: string; user: string; name: string; schema: object };
export type Ask = (o: AskOptions) => Promise<unknown>;

