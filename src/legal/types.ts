// The legal pages' text: the terms of use and the privacy notice, in Hungarian, Romanian and
// English (the others show the English one). Written from shared/account/legal (the operator, the age,
// the retention), so the pages say what the app does.
import type { OPERATOR } from '../../shared/account/legal';

export interface LegalSection {
  h: string;
  p?: string[];
  ul?: string[];
}
export interface LegalDoc {
  title: string;
  sections: LegalSection[];
}
export interface LegalTexts {
  terms: LegalDoc;
  privacy: LegalDoc;
}
export interface LegalFacts {
  op: typeof OPERATOR;
  minAge: number;
  retentionYears: number;
}
export type LegalSource = (f: LegalFacts) => LegalTexts;
