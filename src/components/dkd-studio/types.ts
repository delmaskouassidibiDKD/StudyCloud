export type StudioTemplateId = 'web-react' | 'web-html' | 'python' | 'dashboard';

export interface StudioPublishHistoryEntry {
  id: string;
  slug: string;
  url: string;
  title: string;
  accessType: 'public' | 'private' | 'offline';
  sizeBytes: number;
  publishedAt: string;
  status: 'live' | 'removed';
}

export interface StudioFileOperation {
  action: 'write' | 'delete';
  path: string;
  content?: string;
}

export interface StudioPlanStep {
  id: string;
  label: string;
  status: 'pending' | 'in_progress' | 'done' | 'error';
}

export interface StudioActivityItem {
  id: string;
  tool: string;
  label: string;
  status: 'running' | 'done' | 'error';
  summary?: string;
  path?: string;
  command?: string;
}

export interface StudioQaReport {
  ok: boolean;
  consoleErrorsCount: number;
  brokenImagesCount?: number;
  isBlankPage?: boolean;
  mobileOverflow?: boolean;
  buttonsTested: number;
  buttonsReacted: number;
  visualScore: number | null;
  visualCritique: string;
  visualFixes?: string[];
  screenshotDataUrl?: string;
}

export interface StudioCrewAgentState {
  id: 'architect' | 'media' | 'data' | 'assembler_qa';
  label: string;
  role: string;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'error';
  detail?: string;
}

export interface StudioFileDiff {
  path: string;
  action: 'create' | 'edit' | 'delete';
  addedLines: number;
  removedLines: number;
  preview: string;
}

export interface StudioSubagentState {
  id: string;
  role: 'explore' | 'debug' | 'plan' | 'refactor';
  task: string;
  status: 'running' | 'done' | 'error';
  detail?: string;
  filesInspected?: string[];
  turnsUsed?: number;
  summary?: string;
}

export interface StudioCompactInfo {
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
  usedLlm: boolean;
  summary?: string;
}

export type StudioPermissionMode = 'plan' | 'ask' | 'auto_edit' | 'full_auto';

export interface StudioTodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  priority?: 'high' | 'medium' | 'low';
}

export interface StudioHookEvent {
  phase: 'PreToolUse' | 'PostToolUse' | 'Stop';
  hookId: string;
  tool?: string;
  outcome: 'allow' | 'warn' | 'deny';
  message: string;
}

export interface StudioPendingInteraction {
  interactionId: string;
  kind: 'ask_user' | 'plan_approval' | 'permission';
  title: string;
  question: string;
  options: string[];
  planMarkdown?: string;
  tool?: string;
  riskLevel?: 'safe' | 'moderate' | 'high';
  argsPreview?: string;
}

export interface StudioMcpServerConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  readOnly?: boolean;
  headers?: Record<string, string>;
}

export interface StudioMcpServerStatus {
  id: string;
  name: string;
  ok: boolean;
  toolsCount: number;
  error?: string;
}

export interface StudioLiveAgentState {
  phase: string;
  statusMessage: string;
  planTitle: string;
  planSteps: StudioPlanStep[];
  todos?: StudioTodoItem[];
  activities: StudioActivityItem[];
  lastThought: string;
  streamingThinking?: string;
  streamingText?: string;
  activeToolProgress?: string;
  subagents?: StudioSubagentState[];
  fileDiffs?: StudioFileDiff[];
  hookEvents?: StudioHookEvent[];
  pendingInteraction?: StudioPendingInteraction | null;
  mcpServersStatus?: StudioMcpServerStatus[];
  mcpToolsCount?: number;
  lastCompact?: StudioCompactInfo | null;
  latestQa?: StudioQaReport | null;
  liveCreditsSpent?: number;
  liveCreditsBudgetCap?: number;
  currentStep?: number;
  maxSteps?: number;
  crewAgents?: StudioCrewAgentState[];
}

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  mode?: 'agent' | 'lite' | 'plan' | 'fix';
  modelDisplay?: string;
  operations?: Array<{ action: 'write' | 'delete'; path: string }>;
  fileDiffs?: StudioFileDiff[];
  thinkingSummary?: string;
  subagents?: StudioSubagentState[];
  commands?: Array<{ cmd: string; ok: boolean; output: string }>;
  planTitle?: string;
  planSteps?: StudioPlanStep[];
  activities?: StudioActivityItem[];
  qaReport?: StudioQaReport | null;
  stepsExecuted?: number;
  creditsSpent?: number;
  imagePreview?: string;
  snapshotBefore?: Record<string, string>;
  truncated?: boolean;
}

export interface StudioProjectSummary {
  id: string;
  name: string;
  description: string;
  template: StudioTemplateId | string;
  sizeBytes: number;
  filesCount: number;
  publishedSlug: string | null;
  publishedUrl: string | null;
  isPublished: boolean;
  accessType: 'public' | 'private';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioProjectFull {
  id: string;
  name: string;
  description: string;
  template: StudioTemplateId | string;
  files: Record<string, string>;
  sizeBytes: number;
  publishedSlug: string | null;
  publishedUrl: string | null;
  isPublished: boolean;
  accessType: 'public' | 'private';
  accessKey: string;
  publishedAt: string | null;
  publishHistory: StudioPublishHistoryEntry[];
  chatHistory: StudioChatMessage[];
  plannerHtml: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudioModelOption {
  id: string;
  name: string;
  badge?: string;
  provider?: string;
  isDefault?: boolean;
  description?: string;
  supportsPowerLevels?: boolean;
  directFileMode?: boolean;
  paidCreditsOnly?: boolean;
  supportsVision?: boolean;
}

export interface StudioCreditsState {
  balance: number;
  giftRemaining: number;
  purchasedRemaining: number;
  totalConsumed: number;
  tokensPerCredit: number;
}

export interface StudioConsoleEntry {
  id: string;
  level: 'log' | 'info' | 'warn' | 'error' | 'system' | 'python' | 'cmd';
  text: string;
  timestamp: string;
  source?: string;
}

export interface SecurityFinding {
  id: string;
  severity: 'high' | 'medium' | 'low';
  file: string;
  title: string;
  detail: string;
}

export interface StudioEnvSecret {
  key: string;
  value: string;
  isPublicVite: boolean;
  updatedAt?: string;
}
