/**
 * ============================================================================
 * PLUME STUDIO — MOTEUR IA UNIFIÉ (VERCEL AI SDK + TABLEAU DE BORD + CRÉDITS)
 * ============================================================================
 * - Résout les modèles IA affectés à `plume-studio` dans le Tableau de Bord Admin
 *   (OpenRouter, Gemini, Anthropic, OpenAI, DeepSeek, Cloudflare Workers AI).
 * - Supporte les niveaux de puissance (`standard` | `puissant` | `ultra`).
 * - Déduction atomique des crédits IA (`deductUserAiCreditsAtomic`) + blocage
 *   propre si crédits insuffisants ou modèle réservé aux crédits payants.
 * - Journalise chaque appel dans `ai_usage_logs` (`app_id = 'plume-studio'`)
 *   pour le suivi temps réel dans le Tableau de Bord Admin.
 */
import {
  EDGE_CF_AGENT_DELMAS_ID,
  generateWithEdgeAiSdk,
  isModelVisionCapable,
  type EdgeGenerateResult,
  type EdgePowerLevel,
  type EdgeVisualInput,
} from '../edgeAiPipeline';
import {
  deductPlumeAiCreditsAtomic,
  getPlumeAiCreditsBreakdown,
  type PlumeResolvedAiModel,
} from './credits';

type ResolvedAxioAiModel = PlumeResolvedAiModel;

export const PLUME_AI_APP_ID = 'plume-studio';

export const ALLOWED_PLUME_CATEGORIES = new Set([
  'rapport',
  'ebook',
  'cv',
  'certificat',
  'fiction',
  'devis',
]);

export function normalizePlumePowerLevel(raw: unknown): EdgePowerLevel {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'ultra' || v === 'high' || v === 'max' || v === '3') return 'ultra';
  if (v === 'puissant' || v === 'powerful' || v === 'medium' || v === '2') return 'puissant';
  return 'standard';
}

export async function resolvePlumeAiModels(
  db: any,
  rawEnv: any
): Promise<{ models: ResolvedAxioAiModel[]; hasExplicitAssignments: boolean }> {
  const builtinDelmas: ResolvedAxioAiModel = {
    id: EDGE_CF_AGENT_DELMAS_ID,
    model_id: EDGE_CF_AGENT_DELMAS_ID,
    source: 'builtin',
    provider: 'cloudflare',
    name: 'Agent Delmas',
    nickname: 'Agent Delmas',
    technical_name: 'Agent Delmas',
    is_default: 1,
    billing_mode: 'sum_tokens',
    tokens_per_credit: 1500,
    min_credits_per_call: 0.01,
    fixed_credits_per_call: 0,
    input_token_weight: 1.0,
    output_token_weight: 1.0,
    provider_input_price_per_1m: 0,
    provider_output_price_per_1m: 0,
    cost_margin_multiplier: 3.0,
    _apiUrl: '',
    _apiToken: '',
  };

  if (!db) return { models: [builtinDelmas], hasExplicitAssignments: false };

  try {
    const [assignRes, rrRes, rrGlobal, orRes, orGlobal] = await Promise.all([
      db
        .prepare(
          "SELECT * FROM ai_app_model_assignments WHERE app_id IN ('plume-studio', 'plume_studio') ORDER BY is_default DESC, sort_order ASC"
        )
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare('SELECT * FROM robot_rouge_models ORDER BY is_default DESC, created_at ASC')
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare("SELECT * FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1")
        .first()
        .catch(() => null),
      db
        .prepare('SELECT * FROM openrouter_models_config ORDER BY created_at ASC')
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare("SELECT * FROM openrouter_global_config WHERE id = 'default' LIMIT 1")
        .first()
        .catch(() => null),
    ]);

    const catalogByKey = new Map<string, ResolvedAxioAiModel & { _active: boolean; _hasKey: boolean }>();
    const register = (item: ResolvedAxioAiModel, active: boolean, hasKey: boolean) => {
      const entry = { ...item, _active: active, _hasKey: hasKey };
      catalogByKey.set(`${item.source}::${item.model_id}`, entry);
      catalogByKey.set(`${item.source}::${item.id}`, entry);
      if (!catalogByKey.has(item.model_id)) catalogByKey.set(item.model_id, entry);
      if (!catalogByKey.has(item.id)) catalogByKey.set(item.id, entry);
    };

    const globalOrKey = String(orGlobal?.openrouter_api_key || rawEnv?.OPENROUTER_API_KEY || '').trim();

    for (const r of (rrRes?.results || []) as any[]) {
      const modelId = String(r.model_id || r.id || '').trim();
      if (!modelId) continue;
      const rawProv = String(r.provider || '').trim().toLowerCase();
      const provider =
        rawProv || (modelId.startsWith('@cf/') ? 'cloudflare' : modelId.includes('/') ? 'openrouter' : 'cloudflare');
      let apiToken = String(r.api_token || '').trim();
      let apiUrl = String(r.api_url || '').trim();
      if (!apiToken && rrGlobal) {
        if (provider === 'openai') apiToken = String(rrGlobal.openai_api_key || '').trim();
        else if (provider === 'anthropic') apiToken = String(rrGlobal.anthropic_api_key || '').trim();
        else if (provider === 'google' || provider === 'gemini') apiToken = String(rrGlobal.gemini_api_key || '').trim();
        else if (provider === 'deepseek') apiToken = String(rrGlobal.deepseek_api_key || '').trim();
      }
      if (!apiToken && provider === 'openrouter') apiToken = globalOrKey;
      if (provider === 'openrouter' && !apiUrl) apiUrl = 'https://openrouter.ai/api/v1/chat/completions';
      const hasKey = provider === 'cloudflare' || apiToken.length >= 6;
      const nick = String(r.nickname || '').trim() || String(r.name || '').trim() || modelId;
      register(
        {
          id: String(r.id || modelId),
          model_id: modelId,
          source: 'robot_rouge',
          provider,
          name: nick,
          nickname: nick,
          technical_name: String(r.name || modelId),
          is_default: Number(r.is_default || 0) === 1 ? 1 : 0,
          billing_mode: String(r.billing_mode || 'sum_tokens'),
          tokens_per_credit: Math.max(1, Number(r.tokens_per_credit || 1000)),
          min_credits_per_call: Math.max(0.01, Number(r.min_credits_per_call || 0.01)),
          fixed_credits_per_call: Math.max(0, Number(r.fixed_credits_per_call || 0)),
          input_token_weight: Math.max(0.1, Number(r.input_token_weight || 1.0)),
          output_token_weight: Math.max(0.1, Number(r.output_token_weight || 1.0)),
          provider_input_price_per_1m: Math.max(0, Number(r.provider_input_price_per_1m || 0)),
          provider_output_price_per_1m: Math.max(0, Number(r.provider_output_price_per_1m || 0)),
          cost_margin_multiplier: 3.0,
          _apiUrl: apiUrl,
          _apiToken: apiToken,
        },
        Number(r.is_active ?? 1) === 1,
        hasKey
      );
    }

    for (const o of (orRes?.results || []) as any[]) {
      const modelId = String(o.model_id || '').trim();
      if (!modelId) continue;
      const secretEnvName = String(o.secret_env_name || '').trim();
      const directSecret = /^sk-/i.test(secretEnvName) ? secretEnvName : '';
      const envSecret = secretEnvName && !directSecret ? String(rawEnv?.[secretEnvName] || '').trim() : '';
      const apiToken = String(o.api_token || directSecret || envSecret || globalOrKey).trim();
      const nick = String(o.nickname || '').trim() || String(o.display_name || '').trim() || modelId;
      const hasKey = apiToken.length >= 6;
      register(
        {
          id: modelId,
          model_id: modelId,
          source: 'openrouter',
          provider: 'openrouter',
          name: nick,
          nickname: nick,
          technical_name: String(o.display_name || modelId),
          is_default: 0,
          billing_mode: String(o.billing_mode || 'sum_tokens'),
          tokens_per_credit: Math.max(1, Number(o.tokens_per_credit || 1000)),
          min_credits_per_call: Math.max(0.01, Number(o.min_credits_per_call || 0.01)),
          fixed_credits_per_call: Math.max(0, Number(o.fixed_credits_per_call || 0)),
          input_token_weight: Math.max(0.1, Number(o.input_token_weight || 1.0)),
          output_token_weight: Math.max(0.1, Number(o.output_token_weight || 1.0)),
          provider_input_price_per_1m: Math.max(0, Number(o.provider_input_price_per_1m || 0)),
          provider_output_price_per_1m: Math.max(0, Number(o.provider_output_price_per_1m || 0)),
          cost_margin_multiplier: Math.max(1.0, Number(o.cost_margin_multiplier || 3.0)),
          _apiUrl: 'https://openrouter.ai/api/v1/chat/completions',
          _apiToken: apiToken,
        },
        Number(o.is_enabled ?? o.is_active ?? 1) === 1,
        hasKey
      );
    }

    const assigns = (assignRes?.results || []) as any[];
    if (assigns.length > 0) {
      const assignedList: ResolvedAxioAiModel[] = [];
      for (const a of assigns) {
        if (Number(a.is_enabled ?? a.is_active ?? 1) !== 1) continue;
        const src = String(a.model_source || 'robot_rouge').trim();
        const mid = String(a.model_id || '').trim();
        const base =
          catalogByKey.get(`${src}::${mid}`) ||
          catalogByKey.get(mid) ||
          (mid === EDGE_CF_AGENT_DELMAS_ID ? { ...builtinDelmas, _active: true, _hasKey: true } : null);
        if (!base || !base._hasKey) continue;
        const customBilling = String(a.custom_billing_mode || '').trim();
        const customFixed = Number(a.custom_fixed_credits || 0);
        const customTpc = Number(a.custom_tokens_per_credit || 0);
        assignedList.push({
          ...base,
          nickname: String(a.custom_nickname || '').trim() || base.nickname,
          name: String(a.custom_nickname || '').trim() || base.name,
          is_default: Number(a.is_default || 0) === 1 ? 1 : 0,
          billing_mode: customBilling || base.billing_mode,
          tokens_per_credit: customTpc > 0 ? customTpc : base.tokens_per_credit,
          fixed_credits_per_call: customFixed > 0 ? customFixed : base.fixed_credits_per_call,
          supports_power_levels: Number(a.supports_power_levels || 0) === 1,
          direct_file_mode: Number(a.direct_file_mode || 0) === 1,
          paid_credits_only: Number(a.paid_credits_only || 0) === 1,
        });
      }
      if (assignedList.length > 0) {
        if (!assignedList.some((m) => m.is_default === 1)) assignedList[0].is_default = 1;
        return { models: assignedList, hasExplicitAssignments: true };
      }
    }

    // Fallback si aucun modèle n'a encore été assigné explicitement à plume-studio :
    // proposer les modèles actifs configurés dans le tableau de bord + Agent Delmas
    const activeFallback: ResolvedAxioAiModel[] = [];
    const seen = new Set<string>();
    for (const item of catalogByKey.values()) {
      if (!item._active || !item._hasKey || seen.has(item.model_id)) continue;
      seen.add(item.model_id);
      activeFallback.push(item);
    }
    if (!seen.has(builtinDelmas.model_id)) {
      activeFallback.unshift(builtinDelmas);
    }
    if (activeFallback.length > 0 && !activeFallback.some((m) => m.is_default === 1)) {
      activeFallback[0].is_default = 1;
    }
    return { models: activeFallback.length > 0 ? activeFallback : [builtinDelmas], hasExplicitAssignments: false };
  } catch {
    return { models: [builtinDelmas], hasExplicitAssignments: false };
  }
}

export function serializePlumeModelForClient(m: ResolvedAxioAiModel) {
  return {
    id: m.id,
    model_id: m.model_id,
    source: m.source,
    provider: m.provider,
    name: m.nickname || m.name,
    nickname: m.nickname || m.name,
    is_default: m.is_default,
    billing_mode: m.billing_mode,
    tokens_per_credit: m.tokens_per_credit,
    min_credits_per_call: m.min_credits_per_call,
    fixed_credits_per_call: m.fixed_credits_per_call,
    supports_power_levels: Boolean(m.supports_power_levels),
    direct_file_mode: Boolean(m.direct_file_mode),
    paid_credits_only: Boolean(m.paid_credits_only),
    detected_vision: isModelVisionCapable(m as any),
  };
}

export async function logPlumeAiUsage(
  db: any,
  params: {
    userId: string;
    model: ResolvedAxioAiModel;
    action: string;
    promptTokens: number;
    completionTokens: number;
    creditsDeducted: number;
  }
): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare(
        `INSERT INTO ai_usage_logs (
          id, user_id, action_type, model_used,
          prompt_tokens, completion_tokens, total_tokens, credits_deducted, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
      )
      .bind(
        `plume_use_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        params.userId,
        `plume_${params.action}`,
        params.model.model_id,
        params.promptTokens,
        params.completionTokens,
        params.promptTokens + params.completionTokens,
        params.creditsDeducted
      )
      .run()
      .catch(() => {});
  } catch {}
}

/**
 * Exécute un appel IA Plume Studio via le SDK IA StudyCloud avec contrôle de crédits,
 * déduction atomique et journalisation dans le tableau de bord.
 */
export async function executePlumeAiCall(params: {
  db: any;
  rawEnv: any;
  userId: string;
  action: 'chat' | 'generate_doc' | 'edit_doc' | 'create_version' | 'generate_visual';
  requestedModelId?: string;
  powerLevel?: unknown;
  systemPrompt: string;
  userPrompt: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  visualImages?: EdgeVisualInput[];
  tools?: Record<string, any>;
  maxSteps?: number;
  maxTokens?: number;
  temperature?: number;
  onDelta?: (chunk: string) => void;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  code?: string;
  text: string;
  toolCallCount?: number;
  creditsDeducted: number;
  creditsRemaining: number | null;
  engineLabel: string;
  modelId: string;
}> {
  const { db, rawEnv, userId } = params;
  const powerLevel = normalizePlumePowerLevel(params.powerLevel);

  // 1. Vérifier les crédits IA avant l'appel
  const breakdown = await getPlumeAiCreditsBreakdown(db, userId);
  const currentCredits = breakdown.creditsBalance;
  if (currentCredits <= 0.0001) {
    return {
      ok: false,
      status: 402,
      code: 'INSUFFICIENT_CREDITS',
      error: 'Vos crédits IA sont épuisés. Rechargez vos crédits dans le menu Crédits IA pour continuer.',
      text: '',
      creditsDeducted: 0,
      creditsRemaining: 0,
      engineLabel: '',
      modelId: '',
    };
  }

  // 2. Résoudre les modèles configurés pour Plume Studio dans le Tableau de Bord
  const { models } = await resolvePlumeAiModels(db, rawEnv);
  let chosen =
    (params.requestedModelId
      ? models.find((m) => m.model_id === params.requestedModelId || m.id === params.requestedModelId)
      : null) ||
    models.find((m) => m.is_default === 1) ||
    models[0];

  if (!chosen) {
    return {
      ok: false,
      status: 503,
      error: 'Aucun modèle IA actif disponible pour Plume Studio.',
      text: '',
      creditsDeducted: 0,
      creditsRemaining: currentCredits,
      engineLabel: '',
      modelId: '',
    };
  }

  // 3. Respect strict de `paid_credits_only` (modèles premium réservés aux crédits achetés)
  if (chosen.paid_credits_only && breakdown.purchasedRemaining <= 0.0001) {
    return {
      ok: false,
      status: 402,
      code: 'PAID_CREDITS_REQUIRED',
      error: `Le modèle « ${chosen.nickname || chosen.name} » nécessite des crédits IA achetés. Choisissez un autre modèle ou rechargez vos crédits.`,
      text: '',
      creditsDeducted: 0,
      creditsRemaining: currentCredits,
      engineLabel: chosen.nickname || chosen.name,
      modelId: chosen.model_id,
    };
  }

  const isDocJsonAction =
    params.action === 'generate_doc' || params.action === 'edit_doc' || params.action === 'create_version';
  const maxTokensByPower =
    params.maxTokens ||
    (isDocJsonAction
      ? powerLevel === 'ultra'
        ? 7600
        : powerLevel === 'puissant'
          ? 6400
          : 5400
      : powerLevel === 'ultra'
        ? 6500
        : powerLevel === 'puissant'
          ? 4500
          : 3400);

  // 4. Exécution via Vercel AI SDK unifié (`generateWithEdgeAiSdk`) + outils natifs Plume
  let genRes: EdgeGenerateResult = await generateWithEdgeAiSdk({
    rawEnv,
    selectedModel: chosen,
    powerLevel,
    assistantApp: 'plume-studio',
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    history: params.history || [],
    visualImages: params.visualImages,
    tools: params.tools,
    maxSteps: params.maxSteps ?? (params.tools ? 4 : undefined),
    maxTokens: maxTokensByPower,
    temperature: params.temperature ?? 0.35,
    onDelta: params.onDelta,
  });

  // Fallback gracieux sur un autre modèle configuré si le fournisseur principal est indisponible
  if (!genRes.ok && models.length > 1) {
    const fallbackModel = models.find(
      (m) => m.model_id !== chosen.model_id && (!m.paid_credits_only || breakdown.purchasedRemaining > 0.0001)
    );
    if (fallbackModel) {
      chosen = fallbackModel;
      genRes = await generateWithEdgeAiSdk({
        rawEnv,
        selectedModel: chosen,
        powerLevel,
        assistantApp: 'plume-studio',
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        history: params.history || [],
        visualImages: params.visualImages,
        tools: params.tools,
        maxSteps: params.maxSteps ?? (params.tools ? 4 : undefined),
        maxTokens: maxTokensByPower,
        temperature: params.temperature ?? 0.35,
        onDelta: params.onDelta,
      });
    }
  }

  const hasToolCalls = Number(genRes.toolCallCount || 0) > 0;
  if (!genRes.ok || (!genRes.text.trim() && !hasToolCalls)) {
    return {
      ok: false,
      status: 502,
      error: genRes.error || 'Le service IA est temporairement indisponible. Réessayez dans quelques instants.',
      text: '',
      creditsDeducted: 0,
      creditsRemaining: currentCredits,
      engineLabel: chosen.nickname || chosen.name,
      modelId: chosen.model_id,
    };
  }

  // 5. Déduction atomique des crédits IA + journalisation unique dans ai_usage_logs (`plume_*`)
  const billing = await deductPlumeAiCreditsAtomic(
    db,
    userId,
    chosen,
    params.action,
    Math.max(1, genRes.promptTokens || Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 4)),
    Math.max(1, genRes.completionTokens || Math.ceil((genRes.text.length || 200) / 4))
  );

  return {
    ok: true,
    status: 200,
    text: genRes.text,
    toolCallCount: genRes.toolCallCount || 0,
    creditsDeducted: billing.creditsDeducted,
    creditsRemaining: billing.creditsRemaining,
    engineLabel: chosen.nickname || chosen.name,
    modelId: chosen.model_id,
  };
}

/**
 * Extraction JSON robuste compatible tous modèles (OpenRouter, Gemini, Claude, GPT, Llama, DeepSeek).
 */
export function extractJsonObjectFromAiText(raw: string): Record<string, unknown> | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {}
    return null;
  };

  // 1. Direct JSON
  const direct = tryParse(s);
  if (direct) return direct;

  // 2. Inside ```json ... ``` fence
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) {
    const inside = tryParse(fence[1].trim());
    if (inside) return inside;
  }

  // 3. First balanced { ... } object
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = s.slice(firstBrace, lastBrace + 1);
    const balanced = tryParse(slice);
    if (balanced) return balanced;
  }

  // 4. Réparation douce si le JSON a été légèrement tronqué en fin de réponse
  if (firstBrace !== -1) {
    let partial = s.slice(firstBrace).replace(/```[\s\S]*$/g, '').trim();
    partial = partial.replace(/,\s*$/, '');
    let inStr = false;
    let esc = false;
    const stack: string[] = [];
    for (let i = 0; i < partial.length; i++) {
      const ch = partial[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
      }
    }
    if (inStr) partial += '"';
    partial = partial.replace(/,\s*$/, '');
    while (stack.length > 0) partial += stack.pop();
    const repaired = tryParse(partial);
    if (repaired) return repaired;
  }

  return null;
}

export function sanitizePlumeSvg(rawSvg: string): string | null {
  const match = String(rawSvg || '').match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|https?:|data:)[^"]*"|'\s*(?:javascript:|https?:|data:)[^']*')/gi,
      ''
    );
  if (!/xmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export function attachIdsToCreativeDocument(
  raw: Record<string, unknown>,
  existingImages?: Map<string, { imageUrl: string; caption?: string }>,
  coverImageUrl?: string
) {
  const sectionsRaw = Array.isArray(raw.sections) ? raw.sections : [];
  const now = Date.now();
  const sections = sectionsRaw.map((sec, sIdx) => {
    const s = (sec ?? {}) as Record<string, unknown>;
    const blocksRaw = Array.isArray(s.blocks) ? s.blocks : [];
    const blocks: Array<Record<string, unknown>> = blocksRaw.map((blk, bIdx) => {
      const b = (blk ?? {}) as Record<string, unknown>;
      return {
        id: `blk-${now}-${sIdx}-${bIdx}`,
        ...b,
      };
    });

    const secTitle = typeof s.title === 'string' && s.title.trim() ? s.title.trim() : `Section ${sIdx + 1}`;
    const preserved = existingImages?.get(secTitle.toLowerCase());
    if (preserved) {
      blocks.push({
        id: `blk-img-${now}-${sIdx}`,
        type: 'image',
        imageUrl: preserved.imageUrl,
        caption: preserved.caption || '',
      });
    }

    return {
      id: `sec-${now}-${sIdx}`,
      title: secTitle,
      subtitle: typeof s.subtitle === 'string' ? s.subtitle : undefined,
      blocks,
    };
  });

  return {
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Nouveau document',
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : '',
    author: typeof raw.author === 'string' && raw.author.trim() ? raw.author.trim() : 'Auteur',
    organization: typeof raw.organization === 'string' && raw.organization.trim() ? raw.organization.trim() : 'Plume Studio',
    dateLabel: typeof raw.dateLabel === 'string' && raw.dateLabel.trim() ? raw.dateLabel.trim() : '2026',
    category: ALLOWED_PLUME_CATEGORIES.has(String(raw.category)) ? String(raw.category) : 'rapport',
    theme: ['editorial', 'moderne', 'certificat', 'livre'].includes(String(raw.theme))
      ? String(raw.theme)
      : 'moderne',
    orientation: raw.orientation === 'landscape' ? 'landscape' : 'portrait',
    showBorder: Boolean(raw.showBorder),
    showCover: Boolean(raw.showCover),
    accentColor:
      typeof raw.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.accentColor)
        ? raw.accentColor
        : '#1E3A8A',
    coverImageUrl,
    sections:
      sections.length > 0
        ? sections
        : [
            {
              id: `sec-${now}-0`,
              title: 'Introduction',
              blocks: [{ id: `blk-${now}-0`, type: 'paragraph', text: 'Commencez à rédiger votre contenu ici.' }],
            },
          ],
  };
}

export const PLUME_JSON_CONTRACT_HINT = `
Retourne EXCLUSIVEMENT un objet JSON valide (sans texte avant ni après, sans balise markdown) respectant exactement cette structure :
{
  "title": "Titre principal du document",
  "subtitle": "Sous-titre ou accroche",
  "author": "Nom de l'auteur ou candidat",
  "organization": "Établissement, entreprise ou organisme",
  "dateLabel": "Date ou session (ex: Décembre 2026)",
  "category": "rapport | ebook | cv | certificat | fiction | devis",
  "theme": "editorial | moderne | certificat | livre",
  "orientation": "portrait | landscape",
  "showBorder": true,
  "showCover": true,
  "accentColor": "#1E3A8A",
  "summaryNote": "Court résumé de 1-2 phrases expliquant ce qui a été généré ou modifié",
  "sections": [
    {
      "title": "Titre de la section",
      "subtitle": "Sous-titre facultatif",
      "blocks": [
        { "type": "heading", "text": "Sous-titre" },
        { "type": "paragraph", "text": "Paragraphe rédigé substantiel et soigné." },
        { "type": "bullets", "items": ["Point clé 1", "Point clé 2"] },
        { "type": "quote", "text": "Citation ou encadré important" },
        { "type": "table", "table": { "headers": ["Col 1", "Col 2"], "rows": [["Val 1", "Val 2"]] } },
        { "type": "signature", "signature": { "leftLabel": "Responsable", "leftName": "Nom", "rightLabel": "Direction", "rightName": "Nom", "placeAndDate": "Abidjan, le ..." } }
      ]
    }
  ]
}`.trim();
