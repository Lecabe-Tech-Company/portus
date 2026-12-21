import type { SkillOption } from '@/components/skill-picker';

export interface SkillPackage {
  id: string;
  name: string;
  sourceKey: string;
  source: string | null;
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
  publishedAt: string | null;
  skills: (SkillOption & {key: string; explicitOnly: boolean})[];
  selectedSkillIds: string[];
  artifacts: {client: string; platform: string; skillKeys: string[]; requiresInstaller: boolean; instructions: string; size: number; sha256: string}[];
  checks: CompatibilityCheck[];
}

export type PackageDetail = SkillPackage & { revisions: SkillRevision[] };
