import { StudyCloudAPI } from './api';

export type AiPowerLevel = 'standard' | 'puissant' | 'ultra';

export interface AppAiModelOption {
  id: string;
  model_id: string;
  source: 'openrouter' | 'robot_rouge' | string;
  provider: string;
  name: string;
  nickname: string;
  technical_name?: string;
  is_default: number;
  billing_mode?: string;
  tokens_per_credit?: number;
  min_credits_per_call?: number;
  fixed_credits_per_call?: number;
  supports_power_levels: boolean;
  direct_file_mode: boolean;
  paid_credits_only: boolean;
  detected_vision: boolean;
}

export const POWER_LEVEL_OPTIONS: Array<{
  id: AiPowerLevel;
  label: string;
  shortHint: string;
}> = [
  { id: 'standard', label: 'Standard', shortHint: 'Rapide' },
  { id: 'puissant', label: 'Puissant', shortHint: 'Équilibré' },
  { id: 'ultra', label: 'Ultra', shortHint: 'Approfondi' },
];

export function normalizePowerLevel(raw: unknown): AiPowerLevel {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'ultra' || val === 'high' || val === 'max' || val === '3') return 'ultra';
  if (val === 'puissant' || val === 'powerful' || val === 'medium' || val === '2') return 'puissant';
  return 'standard';
}

export function getPowerLevelLabel(level: AiPowerLevel): string {
  const found = POWER_LEVEL_OPTIONS.find((p) => p.id === level);
  return found ? found.label : 'Standard';
}

const MEMORY_CACHE_TTL_MS = 20_000;
const appModelsCache = new Map<string, { ts: number; models: AppAiModelOption[] }>();

function normalizeModelRow(raw: any): AppAiModelOption | null {
  if (!raw) return null;
  const modelId = String(raw.model_id || raw.id || '').trim();
  if (!modelId) return null;
  const displayName = String(raw.nickname || raw.name || modelId).trim();
  return {
    id: String(raw.id || modelId).trim(),
    model_id: modelId,
    source: String(raw.source || 'robot_rouge').trim(),
    provider: String(raw.provider || 'cloudflare').trim(),
    name: displayName,
    nickname: displayName,
    technical_name: String(raw.technical_name || raw.name || modelId).trim(),
    is_default: Number(raw.is_default || 0) === 1 ? 1 : 0,
    billing_mode: String(raw.billing_mode || 'sum_tokens'),
    tokens_per_credit: Number(raw.tokens_per_credit || 0),
    min_credits_per_call: Number(raw.min_credits_per_call || 0),
    fixed_credits_per_call: Number(raw.fixed_credits_per_call || 0),
    supports_power_levels: Boolean(
      raw.supports_power_levels === true || Number(raw.supports_power_levels || 0) === 1
    ),
    direct_file_mode: Boolean(
      raw.direct_file_mode === true || Number(raw.direct_file_mode || 0) === 1
    ),
    paid_credits_only: Boolean(
      raw.paid_credits_only === true || Number(raw.paid_credits_only || 0) === 1
    ),
    detected_vision: Boolean(
      raw.detected_vision === true || Number(raw.detected_vision || 0) === 1
    ),
  };
}

export async function fetchAppAiModels(
  appId: string,
  options?: { force?: boolean }
): Promise<AppAiModelOption[]> {
  const cleanAppId = String(appId || '').trim();
  if (!cleanAppId) return [];

  const cached = appModelsCache.get(cleanAppId);
  if (!options?.force && cached && Date.now() - cached.ts < MEMORY_CACHE_TTL_MS) {
    return cached.models;
  }

  try {
    const res = await StudyCloudAPI.getAppAiConfig(cleanAppId);
    const list: AppAiModelOption[] = Array.isArray(res?.models)
      ? res.models.map(normalizeModelRow).filter((m): m is AppAiModelOption => Boolean(m))
      : [];
    if (list.length > 0) {
      appModelsCache.set(cleanAppId, { ts: Date.now(), models: list });
    }
    return list;
  } catch {
    return cached?.models || [];
  }
}

function getStorageKey(appId: string): string {
  return `studycloud_ai_selection_v1_${String(appId || 'default').trim()}`;
}

export function loadSavedAppAiSelection(appId: string): {
  modelId: string | null;
  powerLevel: AiPowerLevel;
} {
  try {
    const raw = localStorage.getItem(getStorageKey(appId));
    if (!raw) return { modelId: null, powerLevel: 'standard' };
    const parsed = JSON.parse(raw);
    return {
      modelId: typeof parsed?.modelId === 'string' && parsed.modelId.trim() ? parsed.modelId.trim() : null,
      powerLevel: normalizePowerLevel(parsed?.powerLevel),
    };
  } catch {
    return { modelId: null, powerLevel: 'standard' };
  }
}

export function saveAppAiSelection(
  appId: string,
  modelId: string,
  powerLevel: AiPowerLevel
): void {
  try {
    localStorage.setItem(
      getStorageKey(appId),
      JSON.stringify({
        modelId: String(modelId || '').trim(),
        powerLevel: normalizePowerLevel(powerLevel),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function resolveInitialAppAiSelection(
  appId: string,
  models: AppAiModelOption[],
  hasPurchasedCredits: boolean = true
): {
  model: AppAiModelOption | null;
  powerLevel: AiPowerLevel;
} {
  if (!Array.isArray(models) || models.length === 0) {
    return { model: null, powerLevel: 'standard' };
  }
  const saved = loadSavedAppAiSelection(appId);
  const findById = (id: string | null) =>
    id ? models.find((m) => m.model_id === id || m.id === id) || null : null;

  let chosen = findById(saved.modelId);
  if (chosen && chosen.paid_credits_only && !hasPurchasedCredits) {
    // Si l'utilisateur n'a plus de crédit acheté, préférer un modèle accessible par défaut
    const accessibleDefault =
      models.find((m) => m.is_default === 1 && !m.paid_credits_only) ||
      models.find((m) => !m.paid_credits_only);
    if (accessibleDefault) {
      chosen = accessibleDefault;
    }
  }
  if (!chosen) {
    chosen =
      models.find((m) => m.is_default === 1 && (!m.paid_credits_only || hasPurchasedCredits)) ||
      models.find((m) => m.is_default === 1) ||
      models[0];
  }
  const powerLevel: AiPowerLevel = chosen?.supports_power_levels ? saved.powerLevel : 'standard';
  return { model: chosen, powerLevel };
}
