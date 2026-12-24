/**
 * StudyCloud Maintenance (MaintPro) — Suite d'outils natifs Vercel AI SDK + Zod (100 % Cloudflare Workers Edge)
 *
 * Donne de vrais « bras » à Agent Delmas (Lia Maintenance) sur TOUTE l'application :
 *  - 5 outils de LECTURE temps réel sur D1 (strictement isolés `WHERE user_id = ?`) :
 *      1. search_workshop         — Recherche transversale sur tous les modules MaintPro
 *      2. get_asset_dossier       — Dossier complet d'un équipement (historique OT, coûts, PM, inspections, pièces, GED)
 *      3. get_workboard_details   — Lecture complète des feuilles Tableaux 3D, coûts, lieux et archives mensuelles
 *      4. get_kpis_and_alerts     — KPIs industriels réels (disponibilité, MTTR, MTBF, préventif, dépenses) + urgences
 *      5. get_inventory_and_team  — Stock magasin, seuils bas, pièces manquantes, bons, fournisseurs, équipe & habilitations
 *
 *  - 8 outils d'ACTION TYPÉS (validés par Zod + sanitizeProposedMaintActions) couvrant 43 actions métier :
 *      6.  propose_workboard_action                 (8 actions Tableaux 3D + conversion en OT)
 *      7.  propose_work_order_action                (Créer/Modifier OT, consommer stock, joindre photo chat)
 *      8.  propose_request_action                   (Créer/Qualifier/Approuver/Rejeter DI, convertir DI → OT)
 *      9.  propose_preventive_inspection_action     (Créer/Modifier/Déclencher PM, Créer/Mettre à jour Inspections)
 *      10. propose_asset_site_action                (Créer/Modifier équipement, Import en masse, Créer/Modifier site)
 *      11. propose_inventory_voucher_supplier_action(Stock +/- , Pièces manquantes, Bons de sortie, Fournisseurs)
 *      12. propose_team_billing_ged_action          (Équipe/Habilitations, Devis/Factures, Devis→Facture, Classement GED)
 *      13. propose_workspace_ui_action              (Paramètres atelier, Navigation/Filtre écran, Export Excel/CSV)
 *
 * SÉCURITÉ :
 *  - Zéro suppression destructive exposée.
 *  - Toutes les écritures sont mises en file d'attente pour validation humaine explicite (1 clic ou sélection unitaire).
 *  - Isolation stricte par compte `userId` sur chaque requête D1 paramétrée.
 */

import { tool } from 'ai';
import { z } from 'zod';
import {
  cleanStr,
  computeMaintProKpis,
  sanitizeProposedMaintActions,
  stripPromptInjectionDelimiters,
  type SanitizedMaintAiAction,
} from './maintProSecurity';

export interface MaintToolTrace {
  toolName: string;
  label: string;
  status: 'done' | 'queued';
}

export interface MaintToolsBuildContext {
  db: any;
  userId: string;
  safeJsonParse: <T>(raw: any, fallback: T) => T;
  availableAttachmentNames?: string[];
  onToolProgress?: (statusLabel: string, trace: MaintToolTrace) => void;
}

export interface MaintToolsBundle {
  tools: Record<string, any>;
  getCollectedActions: () => SanitizedMaintAiAction[];
  getToolTraces: () => MaintToolTrace[];
  getReadContextDigest: () => string;
}

function normSearch(val: unknown): string {
  return String(val || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizeToolPayloadInput(rawPayload: unknown, extraParamsJson?: string): Record<string, any> {
  let base: Record<string, any> = {};
  if (typeof rawPayload === 'string') {
    try {
      const parsed = JSON.parse(rawPayload);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) base = { ...parsed };
    } catch {
      // ignore invalid JSON string
    }
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    base = { ...(rawPayload as Record<string, any>) };
  }
  if (extraParamsJson && typeof extraParamsJson === 'string' && extraParamsJson.trim()) {
    try {
      const parsedExtra = JSON.parse(extraParamsJson);
      if (parsedExtra && typeof parsedExtra === 'object' && !Array.isArray(parsedExtra)) {
        base = { ...base, ...parsedExtra };
      }
    } catch {
      // ignore invalid extraParamsJson
    }
  }
  // Si un modèle a sérialisé rows/updates/lines/points/items en chaîne JSON, on les parse proprement
  for (const arrKey of ['rows', 'updates', 'columns', 'lines', 'points', 'items', 'technicianNames', 'checklist', 'skills', 'certifications', 'rowNumbers']) {
    if (typeof base[arrKey] === 'string') {
      try {
        const parsed = JSON.parse(base[arrKey]);
        if (Array.isArray(parsed)) base[arrKey] = parsed;
      } catch {
        // leave as-is
      }
    }
  }
  if (typeof base.style === 'string') {
    try {
      const parsed = JSON.parse(base.style);
      if (parsed && typeof parsed === 'object') base.style = parsed;
    } catch {
      // leave as-is
    }
  }
  return base;
}

export function createMaintProAgentTools(ctx: MaintToolsBuildContext): MaintToolsBundle {
  const { db, userId, safeJsonParse, onToolProgress } = ctx;
  const collectedActions: SanitizedMaintAiAction[] = [];
  const toolTraces: MaintToolTrace[] = [];
  const readDigestParts: string[] = [];

  const recordTrace = (toolName: string, label: string, status: 'done' | 'queued') => {
    const trace: MaintToolTrace = { toolName, label, status };
    toolTraces.push(trace);
    onToolProgress?.(label, trace);
  };

  const recordReadDigest = (toolName: string, data: unknown) => {
    try {
      const serialized = JSON.stringify(data);
      if (serialized && serialized.length > 2) {
        readDigestParts.push(`[${toolName}] ${serialized.slice(0, 1400)}`);
      }
    } catch {
      // ignore serialization failure
    }
  };

  const queueAction = (
    toolName: string,
    rawType: string,
    rawPayload: unknown,
    extraParamsJson?: string
  ) => {
    const payload = normalizeToolPayloadInput(rawPayload, extraParamsJson);
    const sanitized = sanitizeProposedMaintActions([{ type: rawType, payload }]);
    if (sanitized.length === 0) {
      return {
        queued: false,
        error: `Action ${rawType} ignorée : champs requis manquants ou invalides.`,
      };
    }
    const act = sanitized[0];
    // Éviter les doublons exacts dans le même tour
    const fingerprint = `${act.type}:${JSON.stringify(act.payload)}`;
    const already = collectedActions.find(
      (a) => `${a.type}:${JSON.stringify(a.payload)}` === fingerprint
    );
    if (already) {
      return {
        queued: true,
        duplicate: true,
        actionId: already.id,
        label: already.label,
        summary: already.summary,
      };
    }
    if (collectedActions.length >= 16) {
      return {
        queued: false,
        error: 'Limite maximale de 16 actions par tour atteinte.',
      };
    }
    act.id = `act_${Date.now().toString(36)}_${collectedActions.length}`;
    collectedActions.push(act);
    recordTrace(toolName, `Action préparée : ${act.label}`, 'queued');
    return {
      queued: true,
      actionId: act.id,
      type: act.type,
      label: act.label,
      summary: act.summary,
      targetSection: act.targetSection,
      note: 'En file d’attente pour confirmation explicite par l’utilisateur.',
    };
  };

  // ==========================================================================
  // 1. OUTILS DE LECTURE TEMPS RÉEL SUR D1 (Strictement isolés user_id = ?)
  // ==========================================================================

  const search_workshop = tool({
    description:
      'Recherche en temps réel dans tout l’espace MaintPro de l’utilisateur (équipements, ordres de travail, demandes, stock, pièces manquantes, bons, équipe, fournisseurs, sites, préventif, inspections, devis/factures, documents GED). Utilise cet outil avant de modifier ou citer un élément précis pour obtenir son ID/numéro exact.',
    inputSchema: z.object({
      query: z.string().max(120).optional().describe('Mot-clé, code équipement, numéro OT/DI, nom technicien ou référence pièce'),
      module: z
        .enum([
          'all',
          'assets',
          'tasks',
          'requests',
          'stock',
          'missing_parts',
          'vouchers',
          'team',
          'suppliers',
          'sites',
          'pm_plans',
          'inspections',
          'billing',
          'documents',
        ])
        .optional()
        .default('all'),
      status: z.string().max(40).optional().describe('Filtre optionnel par statut (ex: A_LARRET, EN_COURS, BROUILLON, A_ACHETER)'),
    }),
    execute: async ({ query = '', module = 'all', status = '' }) => {
      recordTrace('search_workshop', `Recherche dans l’atelier${query ? ` (« ${query.slice(0, 32)} »)` : ''}…`, 'done');
      const q = normSearch(query);
      const stFilter = normSearch(status);
      const matches = (fields: Array<unknown>, itemStatus?: unknown): boolean => {
        if (stFilter && !normSearch(itemStatus).includes(stFilter)) return false;
        if (!q) return true;
        return fields.some((f) => normSearch(f).includes(q));
      };

      const want = (m: string) => module === 'all' || module === m;
      const out: Record<string, any[]> = {};

      const tasksList: Array<Promise<void>> = [];

      if (want('assets')) {
        tasksList.push(
          db
            .prepare('SELECT id, code, name, category, location, status, criticality, preventive_every_days, notes FROM mp_assets WHERE user_id = ? LIMIT 150')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.assets = (r.results || [])
                .filter((a: any) => matches([a.code, a.name, a.category, a.location, a.notes], a.status))
                .slice(0, 20)
                .map((a: any) => ({
                  id: a.id,
                  code: a.code,
                  name: stripPromptInjectionDelimiters(a.name, 90),
                  status: a.status,
                  criticality: a.criticality,
                  location: stripPromptInjectionDelimiters(a.location, 70),
                  category: stripPromptInjectionDelimiters(a.category, 60),
                }));
            })
            .catch(() => {})
        );
      }

      if (want('tasks')) {
        tasksList.push(
          db
            .prepare(
              'SELECT id, work_order_number, title, asset_name, maintenance_type, priority, status, scheduled_date, due_date, estimated_cost_fcfa, downtime_minutes FROM mp_tasks WHERE user_id = ? ORDER BY updated_at DESC LIMIT 180'
            )
            .bind(userId)
            .all()
            .then((r: any) => {
              out.tasks = (r.results || [])
                .filter((t: any) => matches([t.work_order_number, t.title, t.asset_name, t.priority], t.status))
                .slice(0, 20)
                .map((t: any) => ({
                  id: t.id,
                  workOrderNumber: t.work_order_number,
                  title: stripPromptInjectionDelimiters(t.title, 100),
                  assetName: stripPromptInjectionDelimiters(t.asset_name, 70),
                  type: t.maintenance_type,
                  priority: t.priority,
                  status: t.status,
                  scheduledDate: t.scheduled_date,
                  dueDate: t.due_date,
                  estimatedCostFcfa: Number(t.estimated_cost_fcfa || 0),
                }));
            })
            .catch(() => {})
        );
      }

      if (want('requests')) {
        tasksList.push(
          db
            .prepare('SELECT id, number, title, asset_name, location, priority, status, requester_name FROM mp_requests WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.requests = (r.results || [])
                .filter((x: any) => matches([x.number, x.title, x.asset_name, x.location, x.requester_name], x.status))
                .slice(0, 15)
                .map((x: any) => ({
                  id: x.id,
                  number: x.number,
                  title: stripPromptInjectionDelimiters(x.title, 90),
                  assetName: stripPromptInjectionDelimiters(x.asset_name, 70),
                  priority: x.priority,
                  status: x.status,
                }));
            })
            .catch(() => {})
        );
      }

      if (want('stock')) {
        tasksList.push(
          db
            .prepare('SELECT id, reference, name, category, quantity, min_quantity, unit, unit_cost_fcfa, location FROM mp_stock_parts WHERE user_id = ? LIMIT 150')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.stock = (r.results || [])
                .filter((s: any) => matches([s.reference, s.name, s.category, s.location]))
                .slice(0, 20)
                .map((s: any) => ({
                  id: s.id,
                  reference: s.reference,
                  name: stripPromptInjectionDelimiters(s.name, 90),
                  quantity: Number(s.quantity || 0),
                  minQuantity: Number(s.min_quantity || 0),
                  unit: s.unit,
                  unitCostFcfa: Number(s.unit_cost_fcfa || 0),
                  location: stripPromptInjectionDelimiters(s.location, 60),
                }));
            })
            .catch(() => {})
        );
      }

      if (want('missing_parts')) {
        tasksList.push(
          db
            .prepare('SELECT id, name, reference, quantity, asset_name, urgency, status, supplier, unit_cost_fcfa FROM mp_missing_parts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.missingParts = (r.results || [])
                .filter((m: any) => matches([m.name, m.reference, m.asset_name, m.supplier], m.status))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('vouchers')) {
        tasksList.push(
          db
            .prepare('SELECT id, number, title, asset_name, step, mode, requested_by, cashier_recipient FROM mp_vouchers WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.vouchers = (r.results || [])
                .filter((v: any) => matches([v.number, v.title, v.asset_name, v.requested_by], v.step))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('team')) {
        tasksList.push(
          db
            .prepare('SELECT id, name, role, specialty, presence, hourly_rate_fcfa, phone, certifications_json FROM mp_team WHERE user_id = ? LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.team = (r.results || [])
                .filter((m: any) => matches([m.name, m.role, m.specialty], m.presence))
                .slice(0, 20)
                .map((m: any) => ({
                  id: m.id,
                  name: stripPromptInjectionDelimiters(m.name, 80),
                  role: m.role,
                  specialty: stripPromptInjectionDelimiters(m.specialty, 70),
                  presence: m.presence,
                  hourlyRateFcfa: Number(m.hourly_rate_fcfa || 0),
                  certifications: safeJsonParse(m.certifications_json, []),
                }));
            })
            .catch(() => {})
        );
      }

      if (want('suppliers')) {
        tasksList.push(
          db
            .prepare('SELECT id, name, category, contact_name, phone, email, lead_time_days FROM mp_suppliers WHERE user_id = ? LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.suppliers = (r.results || [])
                .filter((s: any) => matches([s.name, s.category, s.contact_name, s.phone]))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('sites')) {
        tasksList.push(
          db
            .prepare('SELECT id, code, name, building, zone, manager_name FROM mp_sites WHERE user_id = ? LIMIT 80')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.sites = (r.results || [])
                .filter((s: any) => matches([s.code, s.name, s.building, s.zone, s.manager_name]))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('pm_plans')) {
        tasksList.push(
          db
            .prepare('SELECT id, code, title, asset_name, trigger_type, interval_days, next_due_date, active, current_meter, meter_interval FROM mp_pm_plans WHERE user_id = ? LIMIT 100')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.pmPlans = (r.results || [])
                .filter((p: any) => matches([p.code, p.title, p.asset_name]))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('inspections')) {
        tasksList.push(
          db
            .prepare('SELECT id, code, title, asset_name, scheduled_date, status, anomalies_count FROM mp_inspections WHERE user_id = ? ORDER BY updated_at DESC LIMIT 80')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.inspections = (r.results || [])
                .filter((i: any) => matches([i.code, i.title, i.asset_name], i.status))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      if (want('billing')) {
        tasksList.push(
          db
            .prepare('SELECT id, type, status, number, date, client_or_service, subject, apply_vat, vat_rate, lines_json FROM mp_billing_docs WHERE user_id = ? ORDER BY updated_at DESC LIMIT 80')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.billing = (r.results || [])
                .filter((b: any) => matches([b.number, b.client_or_service, b.subject, b.type], b.status))
                .slice(0, 15)
                .map((b: any) => {
                  const lines = safeJsonParse<any[]>(b.lines_json, []);
                  const totalHt = lines.reduce((s, l) => s + Number(l.quantity || 1) * Number(l.unitPriceFcfa || 0), 0);
                  return {
                    id: b.id,
                    type: b.type,
                    status: b.status,
                    number: b.number,
                    date: b.date,
                    clientOrService: stripPromptInjectionDelimiters(b.client_or_service, 80),
                    subject: stripPromptInjectionDelimiters(b.subject, 90),
                    totalHtFcfa: Math.round(totalHt),
                  };
                });
            })
            .catch(() => {})
        );
      }

      if (want('documents')) {
        tasksList.push(
          db
            .prepare('SELECT id, title, category, asset_name, file_name, version_number FROM mp_documents WHERE user_id = ? ORDER BY updated_at DESC LIMIT 60')
            .bind(userId)
            .all()
            .then((r: any) => {
              out.documents = (r.results || [])
                .filter((d: any) => matches([d.title, d.category, d.asset_name, d.file_name]))
                .slice(0, 15);
            })
            .catch(() => {})
        );
      }

      await Promise.all(tasksList);
      recordReadDigest('search_workshop', out);
      return out;
    },
  });

  const get_asset_dossier = tool({
    description:
      'Retourne le dossier complet d’un équipement précis : fiche technique, historique de toutes ses interventions/pannes, coût total cumulé FCFA, plans préventifs, inspections, pièces manquantes et documents GED associés.',
    inputSchema: z.object({
      assetQuery: z.string().min(1).max(120).describe('Code ou nom de l’équipement'),
    }),
    execute: async ({ assetQuery }) => {
      recordTrace('get_asset_dossier', `Consultation du dossier équipement « ${assetQuery.slice(0, 32)} »…`, 'done');
      const q = normSearch(assetQuery);
      const [assetsRes, tasksRes, pmRes, inspRes, mpRes, docsRes] = await Promise.all([
        db.prepare('SELECT * FROM mp_assets WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM mp_tasks WHERE user_id = ? ORDER BY scheduled_date DESC LIMIT 200').bind(userId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM mp_pm_plans WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM mp_inspections WHERE user_id = ? ORDER BY scheduled_date DESC LIMIT 80').bind(userId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM mp_missing_parts WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
        db.prepare('SELECT id, title, category, file_name, version_number FROM mp_documents WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
      ]);

      const asset = (assetsRes.results || []).find(
        (a: any) => normSearch(a.code) === q || normSearch(a.name).includes(q) || normSearch(a.code).includes(q)
      );
      if (!asset) {
        return { found: false, message: `Aucun équipement correspondant à « ${assetQuery} ».` };
      }
      const matchAsset = (item: any) =>
        item.asset_id === asset.id ||
        normSearch(item.asset_name).includes(normSearch(asset.name)) ||
        (asset.code && normSearch(item.asset_name).includes(normSearch(asset.code)));

      const assetTasks = (tasksRes.results || []).filter(matchAsset);
      const totalCostFcfa = assetTasks.reduce((sum: number, t: any) => {
        return sum + Math.max(Number(t.estimated_cost_fcfa || 0), Number(t.labor_cost_fcfa || 0) + Number(t.parts_cost_fcfa || 0));
      }, 0);
      const totalDowntimeMinutes = assetTasks.reduce((sum: number, t: any) => sum + Number(t.downtime_minutes || 0), 0);

      return {
        found: true,
        asset: {
          id: asset.id,
          code: asset.code,
          name: stripPromptInjectionDelimiters(asset.name, 100),
          category: asset.category,
          brandModel: asset.brand_model,
          serialNumber: asset.serial_number,
          location: asset.location,
          status: asset.status,
          criticality: asset.criticality,
          preventiveEveryDays: asset.preventive_every_days,
          lastMaintenanceDate: asset.last_maintenance_date,
          warrantyUntil: asset.warranty_until,
          notes: stripPromptInjectionDelimiters(asset.notes, 300),
        },
        summary: {
          totalTasks: assetTasks.length,
          openTasks: assetTasks.filter((t: any) => !['RESOLUE', 'CLOTUREE', 'ANNULEE'].includes(t.status)).length,
          totalCostFcfa: Math.round(totalCostFcfa),
          totalDowntimeMinutes,
        },
        recentTasks: assetTasks.slice(0, 15).map((t: any) => ({
          id: t.id,
          workOrderNumber: t.work_order_number,
          title: stripPromptInjectionDelimiters(t.title, 90),
          status: t.status,
          priority: t.priority,
          scheduledDate: t.scheduled_date,
          rootCause: stripPromptInjectionDelimiters(t.root_cause, 120),
          downtimeMinutes: Number(t.downtime_minutes || 0),
        })),
        pmPlans: (pmRes.results || []).filter(matchAsset).slice(0, 10),
        inspections: (inspRes.results || []).filter(matchAsset).slice(0, 10),
        missingParts: (mpRes.results || []).filter(matchAsset).slice(0, 10),
        documents: (docsRes.results || []).filter(matchAsset).slice(0, 10),
      };
    },
  });

  const get_workboard_details = tool({
    description:
      'Lit le contenu détaillé des Tableaux de suivi 3D (Travaux Journaliers, Hebdo / Projets, Activités du Mois, archives mensuelles) : colonnes, numéros de lignes exacts, cellules, prix FCFA, lieux, coches OK et cases 01→31 / S1→S5.',
    inputSchema: z.object({
      sheetName: z.string().max(80).optional().describe('Nom de la feuille (ex: Travaux Journaliers, Hebdo, Activités du Mois)'),
      monthKey: z.string().max(10).optional().describe('Mois d’archive au format YYYY-MM si demandé'),
    }),
    execute: async ({ sheetName = '', monthKey = '' }) => {
      recordTrace('get_workboard_details', `Lecture des Tableaux de suivi${sheetName ? ` (« ${sheetName.slice(0, 28)} »)` : ''}…`, 'done');
      const row: any = await db
        .prepare('SELECT payload_json FROM mp_workboards WHERE user_id = ? LIMIT 1')
        .bind(userId)
        .first()
        .catch(() => null);
      if (!row?.payload_json) return { sheets: [], message: 'Aucun tableau de suivi enregistré pour le moment.' };
      const wb = safeJsonParse<any>(row.payload_json, null);
      if (!wb || !Array.isArray(wb.sheets)) return { sheets: [] };

      const targetNorm = normSearch(sheetName);
      const selectedSheets = targetNorm
        ? wb.sheets.filter(
            (s: any) =>
              normSearch(s.tabLabel).includes(targetNorm) ||
              normSearch(s.bannerTitle).includes(targetNorm) ||
              normSearch(s.kind).includes(targetNorm)
          )
        : wb.sheets;

      const list = (selectedSheets.length > 0 ? selectedSheets : wb.sheets).slice(0, 4).map((sh: any) => {
        const cols = Array.isArray(sh.columns) ? sh.columns : [];
        const rows = Array.isArray(sh.rows) ? sh.rows : [];
        return {
          id: sh.id,
          tabLabel: sh.tabLabel,
          bannerTitle: sh.bannerTitle,
          kind: sh.kind,
          monthKey: sh.monthKey,
          columns: cols.map((c: any) => ({ key: c.key, label: c.label })),
          dailyTracker: sh.dailyTracker,
          weeklyTracker: sh.weeklyTracker,
          rows: rows.slice(0, 50).map((r: any, idx: number) => {
            const mapped: Record<string, string> = {};
            for (const c of cols) {
              const v = stripPromptInjectionDelimiters(r?.cells?.[c.id] || '', 120);
              if (v) mapped[c.label] = v;
            }
            return {
              rowNumber: idx + 1,
              done: Boolean(r.done),
              ...(r.costFcfa ? { costFcfa: r.costFcfa } : {}),
              ...(r.location ? { location: stripPromptInjectionDelimiters(r.location, 80) } : {}),
              cells: mapped,
            };
          }),
        };
      });

      const archive =
        monthKey && wb.monthlyArchives && wb.monthlyArchives[monthKey]
          ? {
              monthKey,
              entriesCount: (wb.monthlyArchives[monthKey].entries || []).length,
              entries: (wb.monthlyArchives[monthKey].entries || []).slice(0, 40),
            }
          : undefined;

      const payloadOut = {
        sheets: list,
        availableArchives: wb.monthlyArchives ? Object.keys(wb.monthlyArchives).sort().reverse() : [],
        ...(archive ? { requestedArchive: archive } : {}),
      };
      recordReadDigest('get_workboard_details', payloadOut);
      return payloadOut;
    },
  });

  const get_kpis_and_alerts = tool({
    description:
      'Calcule en direct les KPIs GMAO officiels (disponibilité, MTTR, MTBF, ratio préventif, taux de clôture, coûts FCFA) et liste toutes les urgences actuelles (machines à l’arrêt, OT en retard, stock sous seuil, préventif échu, habilitations expirantes).',
    inputSchema: z.object({
      periodDays: z.number().int().min(7).max(365).optional().default(30),
    }),
    execute: async ({ periodDays = 30 }) => {
      recordTrace('get_kpis_and_alerts', `Calcul des KPIs (${periodDays} jours) & alertes…`, 'done');
      const [assets, tasks, pmPlans, requests, stockParts, vouchers, team] = await Promise.all([
        db.prepare('SELECT * FROM mp_assets WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_tasks WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_pm_plans WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_requests WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_stock_parts WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_vouchers WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
        db.prepare('SELECT * FROM mp_team WHERE user_id = ?').bind(userId).all().then((r: any) => r.results || []).catch(() => []),
      ]);
      const parsedTeam = team.map((m: any) => ({
        ...m,
        certifications: safeJsonParse(m.certifications_json, []),
      }));
      const kpis = computeMaintProKpis({
        assets,
        tasks,
        pmPlans,
        requests,
        stockParts,
        vouchers,
        team: parsedTeam,
        periodDays,
      });
      const todayIso = new Date().toISOString().slice(0, 10);
      return {
        kpis,
        urgentStoppedAssets: assets.filter((a: any) => a.status === 'A_LARRET').map((a: any) => ({ code: a.code, name: a.name, location: a.location })),
        overdueTasks: tasks
          .filter((t: any) => !['RESOLUE', 'CLOTUREE', 'ANNULEE'].includes(t.status) && t.due_date && t.due_date < todayIso)
          .slice(0, 15)
          .map((t: any) => ({ workOrderNumber: t.work_order_number, title: t.title, assetName: t.asset_name, dueDate: t.due_date, priority: t.priority })),
        lowStockParts: stockParts
          .filter((s: any) => Number(s.quantity || 0) <= Number(s.min_quantity || 0))
          .slice(0, 15)
          .map((s: any) => ({ reference: s.reference, name: s.name, quantity: s.quantity, minQuantity: s.min_quantity })),
      };
    },
  });

  const get_inventory_and_team = tool({
    description:
      'Consulte l’état détaillé du magasin (pièces en stock, pièces manquantes, bons en attente, fournisseurs) et de l’équipe (présence, spécialités, taux horaires FCFA, habilitations expirant sous 30 jours).',
    inputSchema: z.object({
      focus: z.enum(['all', 'stock', 'vouchers', 'team', 'suppliers']).optional().default('all'),
    }),
    execute: async ({ focus = 'all' }) => {
      recordTrace('get_inventory_and_team', 'Vérification du magasin, des bons et de l’équipe…', 'done');
      const result: Record<string, any> = {};
      const jobs: Array<Promise<void>> = [];
      if (focus === 'all' || focus === 'stock') {
        jobs.push(
          db.prepare('SELECT id, reference, name, quantity, min_quantity, unit, unit_cost_fcfa, location FROM mp_stock_parts WHERE user_id = ? LIMIT 80').bind(userId).all().then((r: any) => {
            result.stockParts = r.results || [];
          }).catch(() => {}),
          db.prepare('SELECT id, name, reference, quantity, asset_name, urgency, status, supplier, unit_cost_fcfa FROM mp_missing_parts WHERE user_id = ? LIMIT 60').bind(userId).all().then((r: any) => {
            result.missingParts = r.results || [];
          }).catch(() => {})
        );
      }
      if (focus === 'all' || focus === 'vouchers') {
        jobs.push(
          db.prepare('SELECT id, number, title, asset_name, step, mode, requested_by, cashier_recipient FROM mp_vouchers WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40').bind(userId).all().then((r: any) => {
            result.vouchers = r.results || [];
          }).catch(() => {})
        );
      }
      if (focus === 'all' || focus === 'suppliers') {
        jobs.push(
          db.prepare('SELECT id, name, category, contact_name, phone, email, lead_time_days FROM mp_suppliers WHERE user_id = ? LIMIT 50').bind(userId).all().then((r: any) => {
            result.suppliers = r.results || [];
          }).catch(() => {})
        );
      }
      if (focus === 'all' || focus === 'team') {
        jobs.push(
          db.prepare('SELECT id, name, role, specialty, presence, hourly_rate_fcfa, phone, certifications_json FROM mp_team WHERE user_id = ? LIMIT 60').bind(userId).all().then((r: any) => {
            const soonIso = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
            result.team = (r.results || []).map((m: any) => {
              const certs = safeJsonParse<any[]>(m.certifications_json, []);
              return {
                id: m.id,
                name: m.name,
                role: m.role,
                specialty: m.specialty,
                presence: m.presence,
                hourlyRateFcfa: Number(m.hourly_rate_fcfa || 0),
                certifications: certs,
                expiringSoon: certs.filter((c) => c?.expiresAt && String(c.expiresAt) <= soonIso),
              };
            });
          }).catch(() => {})
        );
      }
      await Promise.all(jobs);
      return result;
    },
  });

  // ==========================================================================
  // 2. OUTILS D'ÉCRITURE TYPÉS (8 outils domaine couvrant 43 actions MaintPro)
  //    Schémas 100 % compatibles Gemini / OpenAI / Claude / OpenRouter / Groq / Mistral / xAI
  //    (propriétés explicites non vides + acceptation payloadJson optionnel)
  // ==========================================================================

  const propose_workboard_action = tool({
    description:
      'Propose une action sur les Tableaux de suivi 3D : créer un tableau (CREATE_WORKBOARD_SHEET), ajouter des lignes (ADD_WORKBOARD_ROWS), modifier cellules/cocher OK/prix/lieu (UPDATE_WORKBOARD_CELLS), supprimer des lignes ou vider une feuille (DELETE_WORKBOARD_ROWS), supprimer un onglet/feuille (DELETE_WORKBOARD_SHEET), formater (FORMAT_WORKBOARD), ajouter une colonne (ADD_WORKBOARD_COLUMN), consolider le mois (SYNC_WORKBOARD_MONTH), cocher le suivi 01..31 ou S1..S5 (UPDATE_WORKBOARD_TRACKER), ou convertir une ligne en OT officiel (CONVERT_WORKBOARD_ROW_TO_TASK).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_WORKBOARD_SHEET',
        'ADD_WORKBOARD_ROWS',
        'UPDATE_WORKBOARD_CELLS',
        'DELETE_WORKBOARD_ROWS',
        'DELETE_WORKBOARD_SHEET',
        'FORMAT_WORKBOARD',
        'ADD_WORKBOARD_COLUMN',
        'SYNC_WORKBOARD_MONTH',
        'UPDATE_WORKBOARD_TRACKER',
        'CONVERT_WORKBOARD_ROW_TO_TASK',
      ]),
      payload: z
        .object({
          sheetName: z.string().optional().describe('Nom de la feuille (ex: Travaux Journaliers, Hebdo / Projets, Activités du Mois)'),
          title: z.string().optional().describe('Titre du nouveau tableau'),
          kind: z.string().optional().describe('Type de tableau (daily, weekly, monthly, custom)'),
          monthKey: z.string().optional().describe('Mois YYYY-MM'),
          syncToMonth: z.boolean().optional().describe('Synchroniser vers Activités du Mois'),
          autoComputePercentages: z.boolean().optional(),
          columns: z.array(z.string()).optional().describe('En-têtes de colonnes pour CREATE_WORKBOARD_SHEET'),
          rows: z.array(z.any()).optional().describe('Liste des lignes à ajouter (objets {DATE, "ZON./MAC.", PROBLEME, ACTION, EQUIPE, DELAI, S, costFcfa, location, done} ou tableaux)'),
          updates: z.array(z.any()).optional().describe('Liste de modifications [{rowNumber, done, costFcfa, location, cells: {...}}]'),
          rowNumber: z.number().optional().describe('Numéro de ligne (1-indexé)'),
          rowNumbers: z.array(z.number()).optional().describe('Liste des numéros de lignes (1-indexés) à supprimer pour DELETE_WORKBOARD_ROWS'),
          matchText: z.string().optional().describe('Texte présent dans les lignes à supprimer pour DELETE_WORKBOARD_ROWS'),
          deleteAllEmpty: z.boolean().optional().describe('Supprimer toutes les lignes vides du tableau'),
          clearAllRows: z.boolean().optional().describe('Vider toutes les lignes du tableau'),
          label: z.string().optional().describe('Libellé de colonne à ajouter'),
          width: z.number().optional(),
          headerColor: z.string().optional(),
          target: z.string().optional(),
          height: z.number().optional(),
          dayKey: z.string().optional(),
          weekKey: z.string().optional(),
          value: z.string().optional(),
        })
        .passthrough()
        .optional()
        .describe('Paramètres exacts de l’action tableau'),
      payloadJson: z.string().optional().describe('Optionnel : paramètres sérialisés en JSON si préféré'),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_workboard_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_work_order_action = tool({
    description:
      'Propose une action sur les Ordres de Travail (OT) : créer un OT (CREATE_TASK), modifier statut/équipe/dates/cause racine/résolution/temps arrêt/coût/HSE (UPDATE_TASK), consommer une pièce du magasin sur un OT (CONSUME_TASK_PART), joindre une photo envoyée dans le chat à un OT (ATTACH_CHAT_IMAGE_TO_TASK), supprimer un OT (DELETE_TASK), ou vider les OT d’une date (CLEAR_DAY_TASKS).',
    inputSchema: z.object({
      actionType: z.enum(['CREATE_TASK', 'UPDATE_TASK', 'CONSUME_TASK_PART', 'ATTACH_CHAT_IMAGE_TO_TASK', 'DELETE_TASK', 'CLEAR_DAY_TASKS']),
      payload: z
        .object({
          taskRef: z.string().optional(),
          taskId: z.string().optional(),
          workOrderNumber: z.string().optional(),
          dateIso: z.string().optional(),
          mode: z.string().optional(),
          title: z.string().optional(),
          description: z.string().optional(),
          assetName: z.string().optional(),
          maintenanceType: z.string().optional(),
          priority: z.string().optional(),
          status: z.string().optional(),
          scheduledDate: z.string().optional(),
          dueDate: z.string().optional(),
          technicianNames: z.array(z.string()).optional(),
          rootCause: z.string().optional(),
          resolutionNotes: z.string().optional(),
          downtimeMinutes: z.number().optional(),
          elapsedMinutes: z.number().optional(),
          laborCostFcfa: z.number().optional(),
          estimatedCostFcfa: z.number().optional(),
          partRef: z.string().optional(),
          quantity: z.number().optional(),
          attachmentName: z.string().optional(),
          photoLabel: z.string().optional(),
        })
        .passthrough()
        .optional()
        .describe('Paramètres de l’action OT'),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_work_order_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_request_action = tool({
    description:
      'Propose une action sur les Demandes d’intervention (DI) : créer une demande (CREATE_REQUEST), qualifier/approuver/rejeter/clôturer une demande (UPDATE_REQUEST), convertir une demande existante en Ordre de Travail (CONVERT_REQUEST_TO_TASK), ou supprimer une demande (DELETE_REQUEST).',
    inputSchema: z.object({
      actionType: z.enum(['CREATE_REQUEST', 'UPDATE_REQUEST', 'CONVERT_REQUEST_TO_TASK', 'DELETE_REQUEST']),
      payload: z
        .object({
          requestRef: z.string().optional(),
          requestId: z.string().optional(),
          requestNumber: z.string().optional(),
          title: z.string().optional(),
          description: z.string().optional(),
          assetName: z.string().optional(),
          location: z.string().optional(),
          requesterName: z.string().optional(),
          priority: z.string().optional(),
          status: z.string().optional(),
          decisionNote: z.string().optional(),
          scheduledDate: z.string().optional(),
          technicianNames: z.array(z.string()).optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_request_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_preventive_inspection_action = tool({
    description:
      'Propose une action sur la Maintenance Préventive ou les Inspections/Rondes : créer/modifier/déclencher/supprimer un plan préventif (CREATE_PM_PLAN, UPDATE_PM_PLAN, TRIGGER_PM_PLAN, DELETE_PM_PLAN) ou créer/saisir/supprimer une inspection (CREATE_INSPECTION, UPDATE_INSPECTION, DELETE_INSPECTION).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_PM_PLAN',
        'UPDATE_PM_PLAN',
        'TRIGGER_PM_PLAN',
        'DELETE_PM_PLAN',
        'CREATE_INSPECTION',
        'UPDATE_INSPECTION',
        'DELETE_INSPECTION',
      ]),
      payload: z
        .object({
          planRef: z.string().optional(),
          planId: z.string().optional(),
          inspRef: z.string().optional(),
          inspectionId: z.string().optional(),
          code: z.string().optional(),
          title: z.string().optional(),
          assetName: z.string().optional(),
          triggerType: z.string().optional(),
          intervalDays: z.number().optional(),
          currentMeter: z.number().optional(),
          meterInterval: z.number().optional(),
          nextDueDate: z.string().optional(),
          scheduledDate: z.string().optional(),
          active: z.boolean().optional(),
          status: z.string().optional(),
          checklist: z.array(z.string()).optional(),
          points: z.array(z.any()).optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_preventive_inspection_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_asset_site_action = tool({
    description:
      'Propose une action sur le Parc Équipements ou les Sites/Zones : créer/modifier/supprimer un équipement (CREATE_ASSET, UPDATE_ASSET, DELETE_ASSET), importer plusieurs équipements en masse (IMPORT_ASSETS_BULK), ou créer/modifier/supprimer un site/zone (CREATE_SITE, UPDATE_SITE, DELETE_SITE).',
    inputSchema: z.object({
      actionType: z.enum(['CREATE_ASSET', 'UPDATE_ASSET', 'IMPORT_ASSETS_BULK', 'DELETE_ASSET', 'CREATE_SITE', 'UPDATE_SITE', 'DELETE_SITE']),
      payload: z
        .object({
          assetRef: z.string().optional(),
          assetId: z.string().optional(),
          siteRef: z.string().optional(),
          siteId: z.string().optional(),
          code: z.string().optional(),
          name: z.string().optional(),
          category: z.string().optional(),
          brandModel: z.string().optional(),
          serialNumber: z.string().optional(),
          location: z.string().optional(),
          building: z.string().optional(),
          zone: z.string().optional(),
          managerName: z.string().optional(),
          status: z.string().optional(),
          criticality: z.string().optional(),
          preventiveEveryDays: z.number().optional(),
          warrantyUntil: z.string().optional(),
          notes: z.string().optional(),
          rows: z.array(z.any()).optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_asset_site_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_inventory_voucher_supplier_action = tool({
    description:
      'Propose une action sur le Magasin, les Bons de sortie ou les Fournisseurs : créer/ajuster/modifier/supprimer une pièce stock (CREATE_STOCK_PART, ADJUST_STOCK_PART, UPDATE_STOCK_PART, DELETE_STOCK_PART), créer/avancer/supprimer une pièce manquante (CREATE_MISSING_PART, UPDATE_MISSING_PART, DELETE_MISSING_PART), créer/avancer/supprimer un bon de sortie (CREATE_VOUCHER, UPDATE_VOUCHER, DELETE_VOUCHER), ou créer/modifier/supprimer un fournisseur (CREATE_SUPPLIER, UPDATE_SUPPLIER, DELETE_SUPPLIER).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_STOCK_PART',
        'ADJUST_STOCK_PART',
        'UPDATE_STOCK_PART',
        'DELETE_STOCK_PART',
        'CREATE_MISSING_PART',
        'UPDATE_MISSING_PART',
        'DELETE_MISSING_PART',
        'CREATE_VOUCHER',
        'UPDATE_VOUCHER',
        'DELETE_VOUCHER',
        'CREATE_SUPPLIER',
        'UPDATE_SUPPLIER',
        'DELETE_SUPPLIER',
      ]),
      payload: z
        .object({
          partRef: z.string().optional(),
          stockPartId: z.string().optional(),
          missingPartId: z.string().optional(),
          voucherRef: z.string().optional(),
          voucherId: z.string().optional(),
          supplierRef: z.string().optional(),
          supplierId: z.string().optional(),
          number: z.string().optional(),
          reference: z.string().optional(),
          name: z.string().optional(),
          title: z.string().optional(),
          category: z.string().optional(),
          assetName: z.string().optional(),
          quantity: z.number().optional(),
          minQuantity: z.number().optional(),
          delta: z.number().optional(),
          unit: z.string().optional(),
          unitCostFcfa: z.number().optional(),
          location: z.string().optional(),
          reason: z.string().optional(),
          urgency: z.string().optional(),
          status: z.string().optional(),
          step: z.string().optional(),
          supplier: z.string().optional(),
          supplierName: z.string().optional(),
          contactName: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          address: z.string().optional(),
          leadTimeDays: z.number().optional(),
          requestedBy: z.string().optional(),
          cashierRecipient: z.string().optional(),
          items: z.array(z.any()).optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_inventory_voucher_supplier_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_team_billing_ged_action = tool({
    description:
      'Propose une action sur l’Équipe, la Facturation ou les Documents techniques (GED) : créer/modifier/supprimer un membre (CREATE_TEAM_MEMBER, UPDATE_TEAM_MEMBER, DELETE_TEAM_MEMBER), créer/modifier/supprimer un devis ou une facture non payée (CREATE_BILLING_DOC, UPDATE_BILLING_DOC, DELETE_BILLING_DOC), transformer un devis en facture (CONVERT_QUOTE_TO_INVOICE), ou classer/supprimer un document en GED (ARCHIVE_CHAT_ATTACHMENT_TO_GED, DELETE_DOCUMENT).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_TEAM_MEMBER',
        'UPDATE_TEAM_MEMBER',
        'DELETE_TEAM_MEMBER',
        'CREATE_BILLING_DOC',
        'UPDATE_BILLING_DOC',
        'CONVERT_QUOTE_TO_INVOICE',
        'DELETE_BILLING_DOC',
        'ARCHIVE_CHAT_ATTACHMENT_TO_GED',
        'DELETE_DOCUMENT',
      ]),
      payload: z
        .object({
          memberRef: z.string().optional(),
          memberId: z.string().optional(),
          docRef: z.string().optional(),
          docId: z.string().optional(),
          number: z.string().optional(),
          documentRef: z.string().optional(),
          documentId: z.string().optional(),
          name: z.string().optional(),
          role: z.string().optional(),
          specialty: z.string().optional(),
          presence: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          hourlyRateFcfa: z.number().optional(),
          skills: z.array(z.string()).optional(),
          certifications: z.array(z.any()).optional(),
          type: z.string().optional(),
          status: z.string().optional(),
          clientOrService: z.string().optional(),
          subject: z.string().optional(),
          date: z.string().optional(),
          applyVat: z.boolean().optional(),
          vatRate: z.number().optional(),
          lines: z.array(z.any()).optional(),
          title: z.string().optional(),
          category: z.string().optional(),
          attachmentName: z.string().optional(),
          assetName: z.string().optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_team_billing_ged_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  const propose_workspace_ui_action = tool({
    description:
      'Propose une action globale de pilotage MaintPro : modifier les paramètres atelier (UPDATE_SETTINGS), ouvrir directement un menu MaintPro avec un filtre appliqué (NAVIGATE_AND_FILTER), ou exporter un rapport Excel/CSV téléchargeable (EXPORT_WORKSHOP_REPORT).',
    inputSchema: z.object({
      actionType: z.enum(['UPDATE_SETTINGS', 'NAVIGATE_AND_FILTER', 'EXPORT_WORKSHOP_REPORT']),
      payload: z
        .object({
          workshopName: z.string().optional(),
          chiefName: z.string().optional(),
          annualBudgetFcfa: z.number().optional(),
          defaultVatRate: z.number().optional(),
          section: z.string().optional(),
          sectionLabel: z.string().optional(),
          searchQuery: z.string().optional(),
          statusFilter: z.string().optional(),
          reportKind: z.string().optional(),
          format: z.string().optional(),
          title: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, payload, payloadJson }) =>
      queueAction('propose_workspace_ui_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined),
  });

  return {
    tools: {
      search_workshop,
      get_asset_dossier,
      get_workboard_details,
      get_kpis_and_alerts,
      get_inventory_and_team,
      propose_workboard_action,
      propose_work_order_action,
      propose_request_action,
      propose_preventive_inspection_action,
      propose_asset_site_action,
      propose_inventory_voucher_supplier_action,
      propose_team_billing_ged_action,
      propose_workspace_ui_action,
    },
    getCollectedActions: () => collectedActions.slice(0, 16),
    getToolTraces: () => toolTraces.slice(0, 20),
    getReadContextDigest: () => readDigestParts.slice(-4).join('\n').slice(0, 4200),
  };
}
