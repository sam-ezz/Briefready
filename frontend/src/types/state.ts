export type Certainty = "confirmed" | "flexible" | "unclear" | "missing";
export type Origin = "client" | "user" | "none";
export type Area = "top" | "nav";
export type UnverifiedTarget = "element" | "screen" | "slot" | "note" | "section";
export type AnalysisMode = "simple" | "detailed";
export type SectionShape = "bar" | "rectangle" | "square";

export interface Message {
  id: string;
  kind: "request" | "reply";
  from: "client" | "other";
  text: string;
}

/** UTF-16 code-unit offsets into Message.text. */
export interface Evidence {
  messageId: string;
  start: number;
  end: number;
  quote: string;
}

export interface Conflict {
  text: string | null;
  evidence: Evidence | null;
  action: "update" | "remove";
}

export interface Item {
  id: string;
  certainty: Certainty;
  origin: Origin;
  text: string | null;
  evidence: Evidence | null;
  question: string;
  changed: boolean;
  conflict: Conflict | null;
}

export interface NamedItem extends Item {
  label: string;
}

export interface Element {
  id: string;
  label: string;
  area: Area;
  exists: Item;
  opens: Item;
}

export interface SectionAction {
  id: string;
  label: string;
  detail: Item;
}

export interface ScreenSection {
  id: string;
  screenId: string;
  title: string;
  shape: SectionShape;
  order: number;
  content: Item;
  actions: SectionAction[];
}

/** Suggestion whose quote failed verification. Never stores the failed quote. */
export interface UnverifiedItem {
  id: string;
  label: string;
  target: UnverifiedTarget;
  targetId: string | null;
  area: Area | null;
  question: string;
}

export interface Slots {
  pageCount: Item;
  visualStyle: Item;
  contentOwnership: Item;
  deadline: Item;
  definitionOfDone: Item;
}

export interface ProjectState {
  schemaVersion: 1 | 2;
  mode?: AnalysisMode;
  messages: Message[];
  elements: Element[];
  sections?: ScreenSection[];
  unnamedButtons: Item;
  homeScreen: Item;
  slots: Slots;
  vagueTerms: NamedItem[];
  otherRequirements: NamedItem[];
  exclusions: NamedItem[];
  unverified: UnverifiedItem[];
}
