import type { ProjectSandbox } from "./sandboxDo";
import type { StudioAgent } from "./studioAgent";

export interface Env {
  PROJECT_SANDBOX: DurableObjectNamespace<ProjectSandbox>;
  STUDIO_AGENT: DurableObjectNamespace<StudioAgent>;
  DB: D1Database;
  BUCKET: R2Bucket;
  AI: any;
  BROWSER?: any;
  CF_ACCOUNT_ID?: string;
  CF_AI_TOKEN?: string;
  OPENROUTER_API_KEY?: string;
  OPENAI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  PREVIEW_SIGNING_SECRET?: string;
  JWT_SECRET?: string;
  /** Optionnel : modèle d'origine isolée pour les previews (ex: https://{projectId}.preview.dkd-technologies.com) */
  PREVIEW_ORIGIN_TEMPLATE?: string;
}

export interface VerifiedStudyCloudUser {
  userId: string;
  verified: boolean;
  blocked: boolean;
}

export interface StudioModelConfig {
  id: string;
  modelId: string;
  name: string;
  nickname?: string;
  provider: "cloudflare" | "openrouter" | "openai" | "deepseek" | "anthropic" | "google" | "groq" | "mistral" | "xai" | "together" | "custom";
  source?: "robot_rouge" | "openrouter" | "env";
  apiUrl: string;
  apiToken: string;
  accountId: string;
  contextWindow: number;
  outputLimit: number;
  tokensPerCredit: number;
  isDefault?: boolean;
  badge?: string;
  description?: string;
  supportsVision?: boolean;
  supportsTools?: boolean;
}

export interface AgentPlanStep {
  id: string;
  label: string;
  status: "pending" | "in_progress" | "done" | "error";
}

export type SseEventType =
  | "status"
  | "plan"
  | "todo_update"
  | "thought"
  | "thinking_delta"
  | "text_delta"
  | "tool_progress"
  | "tool_start"
  | "tool_end"
  | "file_write"
  | "checkpoint"
  | "subagent_update"
  | "compact"
  | "ask_user"
  | "plan_approval"
  | "permission_request"
  | "hook_event"
  | "mcp_status"
  | "terminal"
  | "preview_ready"
  | "qa_report"
  | "credits_progress"
  | "crew_update"
  | "done"
  | "error";
