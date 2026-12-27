/**
 * ============================================================================
 * STUDYCLOUD - AGENT DELMAS MULTI-MODEL ORCHESTRATION TYPES (OPTION B)
 * ============================================================================
 */

import type { AgentDelmasRoleConfig } from "./delmasRouter.js";

export interface ExpertReport {
  expert: "whisper-audio" | "gemma-vision" | "gpt-oss-math" | "gpt-oss-code";
  status: "success" | "skipped" | "failed";
  summary: string;
  content: string;
  promptTokens?: number;
  completionTokens?: number;
  modelUsed?: string;
}

export interface OrchestrationInput {
  targetModel: string;
  userId?: string;
  userPrompt: string;
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  systemPrompt: string;
  docContent?: string;
  docName?: string;
  imageBase64?: string;
  mimeType?: string;
  audioBase64?: string;
  videoBase64?: string;
  videoUrl?: string;
  documentBase64?: string;
  documentImages?: any[];
  cfToken: string;
  accountId: string;
  geminiKey?: string;
  requestedType?: string;
  perceptionReport?: string;
  roleConfig?: AgentDelmasRoleConfig;
  db?: any;
}

export interface OrchestrationResult {
  isOrchestrated: boolean;
  expertsUsed: string[];
  finalAnswer: string;
  effectiveModelUsed: string;
  actualBackendModel?: string;
  routingReason?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}
