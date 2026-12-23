import type { ProjectSandbox } from "./sandboxDo";
import type { StudioAgent } from "./studioAgent";
import type { CreationAgent } from "./creationAgent";

export interface Env {
  PROJECT_SANDBOX: DurableObjectNamespace<ProjectSandbox>;
  STUDIO_AGENT: DurableObjectNamespace<StudioAgent>;
  CREATION_AGENT: DurableObjectNamespace<CreationAgent>;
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
  TAVILY_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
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
  billingMode?: "sum_tokens" | "weighted_tokens" | "fixed_per_call" | "cost_multiplier";
  fixedCreditsPerCall?: number;
  minCreditsPerCall?: number;
  inputTokenWeight?: number;
  outputTokenWeight?: number;
  providerInputPricePer1m?: number;
  providerOutputPricePer1m?: number;
  costMarginMultiplier?: number;
  usdToFcfaRate?: number;
  fcfaPerCreditValue?: number;
  isDefault?: boolean;
  badge?: string;
  description?: string;
  supportsVision?: boolean;
  supportsTools?: boolean;
  supportsPowerLevels?: boolean;
  directFileMode?: boolean;
  paidCreditsOnly?: boolean;
}

export interface AgentPlanStep {
  id: string;
  label: string;
  status: "pending" | "in_progress" | "done" | "error";
}
