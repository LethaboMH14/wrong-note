/** Shape of public/data/medicines.json. Shared by the data builder, the live service and the page. Change only by agreement. */
import type { Alarm, Case, Lang, Result } from './types.ts';

export type OfficialPage = { lang: Lang; page: number; image: string; pdf: string;
  /** Where the value is printed on the picture: left, top, width, height as shares of the page. Missing when not certain. */
  mark?: [number, number, number, number] };
export type Finding = {
  id: string; caseId: string; lang: Lang;
  /** Exactly as printed. */
  printed: string; majority: string;
  /** Plain sentence, always "X prints A where Y print B". */
  says: string;
  kind: Alarm['kind']; proof?: string;
  /** null until the user has compared the official pages. Never set by code. */
  confirmedBy: 'person' | null;
  pages: OfficialPage[];
};
export type SavedMedicine = {
  id: string; name: string; what: string; languages: Lang[];
  passages: Case[]; results: Result[]; findings: Finding[];
  checkedAt: string;
  pdf: Partial<Record<Lang, { url: string; sha256: string; modified: string }>>;
};
export type SavedData = { source: 'European Medicines Agency'; medicines: SavedMedicine[] };
