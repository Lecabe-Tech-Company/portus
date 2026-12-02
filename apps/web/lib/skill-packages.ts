import type { SkillOption } from '@/components/skill-picker';

export interface SkillPackage {
  id: string;
  name: string;
  sourceKey: string;
  publishedRevisionId: string | null;
  publicationVersion: number;
}

export interface CompatibilityCheck {
  id: string;
  client: 'codex' | 'claude-code';
  clientVersion: string;
  platform: string;
  action: string;
  status: 'passed' | 'failed' | 'limited';
  evidence: string;
  installer: string;
  createdAt: string;
}

export interface SkillRevision {
  id: string;
  revision: string;
  createdAt: string;
  provenance: Record<string, unknown>;
  skills: (SkillOption & {key: string; explicitOnly: boolean})[];
  selectedSkillIds: string[];
  artifacts: {client: string; platform: string; skillKeys: string[]; requiresInstaller: boolean; instructions: string; size: number}[];
  checks: CompatibilityCheck[];
}

export type PackageDetail = SkillPackage & { revisions: SkillRevision[] };
