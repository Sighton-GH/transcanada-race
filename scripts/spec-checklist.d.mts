// Types for scripts/spec-checklist.mjs, so the tests can call it with checking.
export interface RegisterRow { id: string; status: string; requirement: string }
export interface CriterionRow extends RegisterRow { parentId: string; issueIds: string[] }
export interface Registry { releaseVerdict: string; requirements: RegisterRow[]; criteria: CriterionRow[] }
export interface IssueRow { id: string; severity: string; status: string; title: string; requirements: string[] }
export interface IssueRegister { issues: IssueRow[] }
export const CHECKLIST_PATH: string;
export const START: string;
export const END: string;
export const AREAS: Record<string, string>;
export const REQUIREMENT_AREAS: Record<string, string>;
export function renderRegisterAppendix(registry: Registry, issues: IssueRegister): string;
export function replaceAppendix(document: string, appendix: string): string;
export function loadInputs(root?: string): Promise<{ registry: Registry; issues: IssueRegister; document: string }>;
export function main(argv?: string[]): Promise<void>;
