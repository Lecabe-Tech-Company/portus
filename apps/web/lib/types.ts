export type Role = 'user' | 'admin';

export interface Me {
  id: string;
  email: string;
  name: string;
  role: Role;
  emailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
}

export type Transport = 'stdio' | 'http' | 'sse' | 'builtin';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type UpstreamAuth = 'none' | 'headers' | 'oauth';
export type InstallationStatus = 'pending' | 'ok' | 'error' | 'needs_auth' | 'disabled';

export interface UrlParamMapping {
  name: string;
  in: 'path' | 'query';
  sourceKey: string;
  type: 'string' | 'number' | 'integer' | 'boolean';
  description: string;
  required: boolean;
  defaultValue: string;
  multiple?: boolean;
  variableName?: string;
  /** Query padrão oculta: o agente não vê nem altera. `defaultValue` aceita {{variables.NOME}} e {{secrets.NOME}}. */
  hidden?: boolean;
}

export interface StoredValueMetadata {
  id: string;
  name: string;
  kind: 'secret' | 'variable';
  description: string;
  allowedOrigins: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
  valueSet: boolean;
  value?: string;
}
export interface StoredValueUsage { id: string; slug: string; name: string; method: HttpMethod; enabled: boolean }

export interface RestEndpointHeader {
  name: string;
  value: string | null;
  secret: boolean;
  valueSet: boolean;
  template?: string;
}

export type RestServiceAuthType =
  | 'none'
  | 'bearer_token'
  | 'oauth2_client_credentials'
  | 'oauth2_authorization_code'
  | 'custom_token';

export interface RestServiceAuthSummary {
  type: RestServiceAuthType;
  status: 'idle' | 'active' | 'expired' | 'needs_auth' | 'error';
  headerName: string;
  tokenPrefix: string;
  hasToken: boolean;
  hasRefreshToken: boolean;
  expiresAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
  callbackUrl: string;
  config: Record<string, unknown> | null;
}

export interface RestServiceRef {
  id: string;
  slug: string;
  name: string;
  authType?: RestServiceAuthType;
  authStatus?: string;
}

export interface RestServiceSummary extends RestServiceRef {
  definitionId?: string | null;
  headerFields?: { name: string; prefix?: string }[];
  instanceHeaders?: { name: string; valueSet: boolean }[];
  description: string;
  baseUrl: string | null;
  docsUrl: string | null;
  sourceFormat: string | null;
  endpointCount: number;
  activeEndpointCount: number;
  auth?: RestServiceAuthSummary;
  createdAt: string;
  updatedAt: string;
}

export interface RestApiDefinitionSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  baseUrl: string | null;
  docsUrl: string | null;
  sourceFormat: string | null;
  instanceCount: number;
}

export interface RestApiDefinitionDetail extends Omit<RestApiDefinitionSummary, 'instanceCount'> {
  operations: { name: string; slug: string; method: HttpMethod; path: string }[];
  instances: { id: string; name: string; slug: string; baseUrl: string | null; authStatus: string }[];
}

export const officialApiAuthLabels = { oauth2: 'OAuth 2.0', 'api-key': 'Chave de API', 'bearer-token': 'Token Bearer' } as const;

export interface OfficialRestApi {
  slug: string;
  name: string;
  category: string;
  summary: string;
  authentication: keyof typeof officialApiAuthLabels;
  docsUrl: string;
  baseUrl?: string;
  setup: string;
  operations: { id: string; name: string; path: string; method: HttpMethod }[];
}

export interface EndpointHookExtract {
  fromPath: string;
  target: 'header' | 'query' | 'path' | 'body';
  targetName: string;
  prefix?: string;
  secret?: boolean;
}

export interface EndpointHookStep {
  id: string;
  endpointId: string;
  label: string;
  onError: 'abort' | 'continue';
  params?: Record<string, string>;
  body?: unknown;
  extract?: EndpointHookExtract[];
  endpointName?: string;
  endpointSlug?: string;
  endpointMethod?: HttpMethod;
  endpointEnabled?: boolean;
}

export interface EndpointHooksConfig {
  pre: EndpointHookStep[];
  post: EndpointHookStep[];
}

export interface EndpointExecutionTraceStep {
  phase: 'service_auth' | 'pre' | 'main' | 'post';
  label: string;
  endpointId?: string;
  method?: HttpMethod;
  status: 'ok' | 'skipped' | 'error';
  httpStatus?: number;
  durationMs?: number;
  detail?: string;
}

export type RestResponsePolicy = 'metadata_only' | 'redacted_body';

export interface RestEndpointSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  serviceId?: string | null;
  service?: RestServiceRef | null;
  useServiceAuth?: boolean;
  method: HttpMethod;
  url: string;
  urlParamsCount: number;
  headerCount: number;
  preHooksCount?: number;
  postHooksCount?: number;
  hasInputSchema: boolean;
  hasOutputSchema: boolean;
  timeoutMs: number;
  responsePolicy: RestResponsePolicy;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestEndpointDetail extends RestEndpointSummary {
  headers: RestEndpointHeader[];
  urlParams: UrlParamMapping[];
  inputSchema: Record<string, unknown> | null;
  outputSchema: Record<string, unknown> | null;
  hooks?: EndpointHooksConfig;
}

export interface DetectedAuthScheme {
  key: string;
  scheme: 'bearer' | 'apiKey' | 'basic' | 'oauth2' | 'other';
  headerName?: string;
  prefix?: string;
  label: string;
  warning?: string;
}

export interface ImportedOperationPreview {
  key: string;
  slug: string;
  name: string;
  description: string;
  method: HttpMethod;
  path: string;
  tags: string[];
  urlParams: UrlParamMapping[];
  suggestedHeaders: { name: string; secret: boolean; description?: string }[];
  inputSchema: Record<string, unknown> | null;
  outputSchema: Record<string, unknown> | null;
  compatible: boolean;
  incompatibleReason?: string;
  warnings: string[];
  slugConflict: boolean;
}

export interface ApiImportPreviewResponse {
  detectedFormat: 'openapi3' | 'swagger2' | 'postman' | 'docs';
  detectedFramework: string;
  specUrl: string | null;
  discoveredSpecs?: { url: string; label: string }[];
  serviceSuggestion: {
    name: string;
    slug: string;
    description: string;
    baseUrl: string;
    docsUrl: string | null;
    sourceFormat: string;
  };
  servers: string[];
  authSchemes: DetectedAuthScheme[];
  operations: ImportedOperationPreview[];
  warnings: string[];
  summary: {
    total: number;
    compatible: number;
    incompatible: number;
    truncated: boolean;
  };
  matchedService: { id: string; slug: string; name: string; baseUrl: string | null } | null;
  maxCommitOperations: number | null;
}

export interface ApiImportCommitResponse {
  service: RestServiceRef | null;
  createdCount: number;
  endpoints: { id: string; slug: string; name: string; method: HttpMethod; enabled: boolean }[];
}

export type ApiImportJobStatus =
  | 'queued'
  | 'validating'
  | 'creating_service'
  | 'importing'
  | 'refreshing'
  | 'completed'
  | 'failed';

export interface ApiImportJobStartResponse {
  jobId: string;
  status: ApiImportJobStatus;
  total: number;
}

export interface ApiImportJobFailedItem {
  slug: string;
  name: string;
  method: HttpMethod;
  path: string;
  reason: string;
}

export interface ApiImportJobProgress {
  jobId: string;
  status: ApiImportJobStatus;
  phaseLabel: string;
  total: number;
  processed: number;
  created: number;
  failedCount?: number;
  percent: number;
  currentSlug?: string;
  currentName?: string;
  service?: RestServiceRef | null;
  error?: string;
  conflicts?: string[];
  failedItems?: ApiImportJobFailedItem[];
  startedAt: string;
  finishedAt?: string;
}

export interface RestEndpointTestResult {
  endpoint: string;
  method: HttpMethod;
  url: string;
  status: number;
  ok: boolean;
  durationMs: number;
  contentType: string | null;
  body: unknown;
  traceId?: string;
  redacted?: boolean;
  truncated?: boolean;
  code?: string;
  outcomeUnknown?: boolean;
  trace?: EndpointExecutionTraceStep[];
  /** Corpo integral da API (só em testes pela interface), com credenciais mascaradas. */
  raw?: {
    status: number;
    contentType: string | null;
    headers: Record<string, string>;
    body: unknown;
    truncated: boolean;
    bytes: number;
  };
}

export interface ConfigField {
  key: string;
  label: string;
  description?: string;
  required: boolean;
  secret: boolean;
  target: 'env' | 'header' | 'arg';
  name: string;
}

export interface Template {
  category: string;
  id: string;
  name: string;
  slug: string;
  description: string;
  logoUrl: string | null;
  transport: Transport;
  runtime: 'node' | 'python' | null;
  command: string | null;
  args: string[];
  packageRef: string | null;
  url: string | null;
  configSchema: ConfigField[];
  upstreamAuth: UpstreamAuth;
  oauthScopes: string | null;
  visibility: 'public' | 'private';
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string | null;
  reviewedAt: string | null;
  supersedesId: string | null;
  createdAt: string;
  author: { id: string; name: string; email?: string } | null;
  installCount: number;
  hasStaticOAuthClient: boolean;
  /** OC-03: conector oficial definido no código (somente leitura). */
  official: boolean;
  /** OC-02: guias em markdown e vídeo (URL de embed normalizada). */
  setupGuide: string | null;
  usageGuide: string | null;
  videoUrl: string | null;
}

export interface Tool {
  name: string;
  description?: string;
  instructions?: string;
  inputSchema?: { properties?: Record<string, { type?: string; description?: string }>; required?: string[] };
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

export interface ToolSummary {
  name: string;
  description?: string;
  readOnly?: boolean;
}

export interface EndpointScopeSummary {
  id: string;
  slug: string;
  name: string;
  method: HttpMethod;
  url: string;
  enabled: boolean;
  service?: RestServiceRef | null;
}

export interface GrantScopeEntry {
  /** null = todas as tools; array = apenas as tools listadas. */
  allowedTools: string[] | null;
  /** null = todos os endpoints REST da instalação; array = apenas os IDs listados (builtin). */
  allowedEndpoints: string[] | null;
}

/** Mapa installationId -> escopo de tools e endpoints REST liberados. */
export type GrantScopeMap = Record<string, GrantScopeEntry>;

export interface InstallationSummary {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  customLogoUrl?: string | null;
  transport: Transport;
  url: string | null;
  upstreamAuth: UpstreamAuth;
  status: InstallationStatus;
  lastError: string | null;
  template: Pick<Template, 'id' | 'name' | 'slug' | 'logoUrl' | 'transport' | 'runtime' | 'packageRef' | 'status' | 'category'> | null;
  toolCount: number;
  tools?: ToolSummary[];
  endpoints?: EndpointScopeSummary[];
  toolsRefreshedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InstallationDetail extends Omit<InstallationSummary, 'template' | 'tools'> {
  template: Pick<Template, 'id' | 'name' | 'slug' | 'logoUrl' | 'transport' | 'runtime' | 'packageRef' | 'configSchema' | 'upstreamAuth' | 'setupGuide' | 'usageGuide' | 'videoUrl' | 'official'> | null;
  config: { values: Record<string, string | null>; secretKeysSet: string[]; headers: { name: string; valueSet: boolean }[] };
  endpointIds?: string[];
  oauth: {
    callbackUrl: string;
    clientMetadataUrl?: string | null;
    clientId: string | null;
    hasClientSecret: boolean;
    scopes: string | null;
    templateClient: boolean;
    defaultScopes: string | null;
    connected: boolean;
    expiresAt: string | null;
  } | null;
  tools: Tool[];
  newerVersion: { id: string; packageRef: string | null; url: string | null; createdAt: string; official?: boolean } | null;
}

export interface OAuthProviderGuide {
  id: string;
  name: string;
  consoleUrl: string;
  steps: string[];
  requiresSecret: boolean;
}

/** Resultado de GET /installations/:id/oauth/registration e POST /installations/oauth/probe. */
export interface OAuthRegistrationInfo {
  mode: 'cimd' | 'dcr' | 'manual' | 'unknown';
  issuer: string | null;
  authorizationServerUrl: string | null;
  scopesSupported: string[];
  guide: OAuthProviderGuide | null;
  hasClient: boolean;
  needsClient: boolean;
  callbackUrl: string;
}

export interface Grant {
  skillIds: string[];
  id: string;
  type: 'token' | 'oauth';
  name: string;
  tokenPrefix: string;
  clientName: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  allowAdminTools?: boolean;
  createdAt: string;
  calls30d?: number;
  installations: {
    id: string;
    slug: string;
    name: string;
    transport?: Transport;
    status: InstallationStatus;
    toolCount?: number;
    allowedTools?: string[] | null;
    endpointCount?: number;
    allowedEndpoints?: string[] | null;
    allowedEndpointSlugs?: string[] | null;
  }[];
}

export type CallStatus = 'ok' | 'tool_error' | 'timeout' | 'denied' | 'upstream_error';

export interface CallLog {
  id: string;
  grantId: string | null;
  grantName: string | null;
  installationId: string | null;
  mcp: string;
  tool: string;
  status: CallStatus;
  durationMs: number;
  requestBytes: number;
  responseBytes: number;
  error: string | null;
  createdAt: string;
  inputTokens: number | null;
  outputTokens: number | null;
  discovery: boolean;
}

export interface Usage {
  days: number;
  totals: { calls: number; errors: number; errorRate: number; p50Ms: number; p95Ms: number };
  byDay: { day: string; calls: number; errors: number }[];
  topTools: { mcp: string; tool: string; calls: number; errors: number }[];
  byMcp: { mcp: string; calls: number; errors: number; avgMs: number }[];
  installations: Partial<Record<InstallationStatus, number>>;
  activeGrants: number;
}

export interface Session {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  emailVerifiedAt: string | null;
  mfaEnabledAt: string | null;
  suspendedAt: string | null;
  createdAt: string;
  installations: number;
  grants: number;
}
