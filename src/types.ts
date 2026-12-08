export type Classification =
  | "Human"
  | "AI-Assisted"
  | "AI-Generated"
  | "Unclassified";
export type Confidence = "High" | "Medium" | "Low";
export type Source = "live" | "stub" | "fixture";
export type ScanState = "off" | "scanning" | "on" | "error";
export type RawWindow = Record<string, unknown>;
export interface DetectionResponse {
  text: string;
  windows: RawWindow[];
  version?: string;
  source?: string;
  cacheHit?: boolean;
}
export interface Span {
  start: number;
  end: number;
  strong: boolean;
}
export interface ValidatedWindow extends Span {
  text: string;
  label: Classification;
  probabilities: [number, number, number] | null;
  confidence: Confidence | null;
}
export interface ValidatedResult {
  spans: Span[];
  windows: ValidatedWindow[];
  uncertain: number;
  normalizedPresentation: boolean;
}
export interface TextPosition {
  node: Text;
  start: number;
  end: number;
}
export type TextMap = (TextPosition | null)[];
export interface Snapshot {
  text: string;
  map: TextMap;
  total: number;
  checked: number;
  blocks: number;
  article: HTMLElement;
  part?: number;
}
export interface ScanRecord {
  unit: Snapshot;
  spans: Span[];
  windows: ValidatedWindow[];
  version: string | null;
  fingerprint: string;
}
export interface ScanEntry {
  id: string;
  window: ValidatedWindow;
  unit: Snapshot;
  version: string | null;
}
export interface LensOptions {
  mode?: "live" | "fixture";
  configId?: string;
}
export interface LensCallbacks {
  detect: (text: string, options: LensOptions) => Promise<DetectionResponse>;
  onState?: (state: ScanState, count: number) => void;
}
export interface PanelData {
  entries: ScanEntry[];
  count: number;
  checked: number;
  words: number;
  reused: number;
  short: number;
  failure: string;
  source: Source;
  busy: boolean;
  label?: string;
}
export interface UICallbacks {
  onSelect: (id: string | null) => void;
  onJump: (id: string) => void;
  onClose: () => void;
}
export type ExtensionMessage =
  | { type: "slop-toggle"; options: LensOptions }
  | { type: "slop-detect"; text: string }
  | { type: "slop-state"; state: ScanState; count: number };
