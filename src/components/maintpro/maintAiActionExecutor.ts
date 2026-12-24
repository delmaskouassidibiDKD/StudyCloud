/**
 * MaintPro — Exécuteur complet des 43 actions IA validées par l'utilisateur
 *
 * - S'exécute UNIQUEMENT après clic explicite sur « Accepter et enregistrer » / « Exécuter la sélection »
 * - Résolution intelligente d'entités (ID, code, numéro OT/DI/PM/INSP/BON/DEVIS, recherche floue normalisée)
 * - Chaînage multi-étapes : un OT, un équipement ou un document créé à l'étape #1 est immédiatement
 *   résolu et utilisable à l'étape #2 (ex. CREATE_TASK → CONSUME_TASK_PART → ATTACH_CHAT_IMAGE_TO_TASK)
 * - Export Excel/CSV local natif via `xlsx` et navigation/filtrage direct dans MaintPro
 */

import * as XLSX from 'xlsx';
import { MaintProAPI } from '../../services/maintProApi';
import type {
  BillingDocument,
  InspectionPoint,
  MaintAiProposedAction,
  MaintAsset,
  MaintInspection,
  MaintPmPlan,
  MaintProState,
  MaintRequest,
  MaintSection,
  MaintSite,
  MaintSupplier,
  MaintTask,
  MaintVoucher,
  MissingPart,
  StockPart,
  TechnicianMember,
} from './types';
import {
  addColumnToSheet,
  applyStyleToColumnInSheet,
  applyStyleToRowInSheet,
  createDefaultWorkbook,
  createEmptyDailyTracker,
  createEmptyWeeklyTracker,
  getCurrentMonthKey,
  hasLocationColumn,
  hasPriceColumn,
  makeWorkBoardId,
  parseCostCellValue,
  renumberSheetRows,
  resizeColumnInSheet,
  resizeRowInSheet,
  sanitizeLoadedWorkbook,
  sanitizeSpreadsheetFormulaCell,
  toggleOptionalLocationColumnInSheet,
  toggleOptionalPriceColumnInSheet,
  toggleRowDoneInSheet,
  updateCellStyleInSheet,
  updateCellValueInSheet,
  type WorkBoardColumn,
  type WorkBoardRow,
  type WorkBoardSheet,
  type WorkBoardsWorkbook,
} from './workBoardsTypes';
import { autoComputeSheetPercentages, syncWorkbookToMonthly } from './workBoardsAnalytics';
import type { MaintAiActionExecResult } from './MaintAiChatView';

export interface MaintAiCachedChatAttachment {
  name: string;
  mimeType: string;
  dataUrl: string;
  kind: string;
}

export type MaintAiChatAttachmentMap = Record<string, MaintAiCachedChatAttachment>;

export interface ExecuteMaintProAiActionsParams {
  actions: MaintAiProposedAction[];
  state: MaintProState;
  todayIso: string;
  displayName: string;
  recentAttachments?: MaintAiChatAttachmentMap;
  onNavigate?: (section: MaintSection, filter?: { searchQuery?: string; statusFilter?: string }) => void;
  onRefreshState: () => Promise<void>;
  onToast?: (msg: string) => void;
}

function normKey(s: unknown): string {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normLoose(s: unknown): string {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function notifyWorkboardsUpdated(): void {
  try {
    window.dispatchEvent(new CustomEvent('maintpro-workboards-updated'));
  } catch {
    // ignore outside browser
  }
}

function findTargetSheet(wb: WorkBoardsWorkbook, rawName: unknown): WorkBoardSheet {
  const targetName = normKey(rawName);
  if (targetName) {
    const direct = wb.sheets.find(
      (s) => normKey(s.tabLabel).includes(targetName) || normKey(s.bannerTitle).includes(targetName)
    );
    if (direct) return direct;
    if (targetName.includes('journal') || targetName.includes('jour')) {
      const daily = wb.sheets.find((s) => s.kind === 'daily');
      if (daily) return daily;
    }
    if (targetName.includes('hebdo') || targetName.includes('projet')) {
      const weekly = wb.sheets.find((s) => s.kind === 'weekly');
      if (weekly) return weekly;
    }
    if (targetName.includes('mois') || targetName.includes('mensuel') || targetName.includes('activite')) {
      const monthly = wb.sheets.find((s) => s.kind === 'monthly');
      if (monthly) return monthly;
    }
  }
  return wb.sheets.find((s) => s.id === wb.activeSheetId) || wb.sheets[0];
}

const WORKBOARD_COL_SYNONYM_GROUPS: Array<{ keys: string[]; aliases: string[] }> = [
  { keys: ['num', 'n', 'no'], aliases: ['num', 'n', 'no', 'numero', 'rang', 'ligne', 'index'] },
  { keys: ['date'], aliases: ['date', 'jour', 'datedebut', 'dateintervention', 'quand'] },
  {
    keys: ['zone', 'zonmac'],
    aliases: ['zonmac', 'zone', 'machine', 'equipement', 'materiel', 'appareil', 'installation', 'poste', 'atelier', 'ligne'],
  },
  {
    keys: ['problem', 'probleme'],
    aliases: ['probleme', 'problemes', 'panne', 'anomalie', 'defaut', 'symptome', 'constat', 'description', 'motif', 'sujet', 'travaux', 'designation', 'intitule', 'libelle'],
  },
  { keys: ['e', 'etat'], aliases: ['e', 'etat', 'etatmachine', 'arret', 'fonctionnement'] },
  {
    keys: ['action', 'actions'],
    aliases: ['action', 'actions', 'intervention', 'solution', 'operation', 'reparation', 'tache', 'mesure', 'travailafaire', 'correctif'],
  },
  { keys: ['p', 'prio', 'priorite'], aliases: ['p', 'prio', 'priorite', 'urgence'] },
  { keys: ['r', 'report'], aliases: ['r', 'report', 'reporte', 'remarque', 'observation', 'obs'] },
  {
    keys: ['team', 'equipe'],
    aliases: ['equipe', 'team', 'technicien', 'techniciens', 'intervenant', 'responsable', 'executant', 'operateur', 'agent'],
  },
  { keys: ['deadline', 'delai'], aliases: ['delai', 'deadline', 'echeance', 'datefin', 'datedelai', 'cible', 'prevu'] },
  { keys: ['s', 'statut', 'status'], aliases: ['s', 'statut', 'status', 'avancement', 'resultat', 'fait', 'cloture'] },
  {
    keys: ['cost', 'cout', 'prix'],
    aliases: ['cost', 'cout', 'prix', 'montant', 'budget', 'tarif', 'fcfa', 'costfcfa', 'depense', 'total', 'valeur', 'prixfcfa', 'coutfcfa'],
  },
  {
    keys: ['location', 'lieu', 'endroit'],
    aliases: ['location', 'lieu', 'endroit', 'emplacement', 'site', 'secteur', 'localisation', 'batiment', 'adresse'],
  },
  {
    keys: ['qty', 'quantite', 'qte', 'nombre'],
    aliases: ['qty', 'quantite', 'qte', 'nombre', 'nb', 'effectif', 'unites'],
  },
];

export function formatWorkBoardCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  if (typeof val === 'boolean') {
    return val ? 'OK' : '';
  }
  return sanitizeSpreadsheetFormulaCell(String(val).trim());
}

export function findWorkBoardColumnSemantic(
  sheet: WorkBoardSheet,
  rawColName: unknown
): WorkBoardColumn | undefined {
  const cNorm = normKey(rawColName);
  if (!cNorm) return undefined;

  // 1. Correspondance exacte label ou clé
  const exact = sheet.columns.find((col) => normKey(col.label) === cNorm || normKey(col.key) === cNorm);
  if (exact) return exact;

  // 2. Correspondance sémantique par famille de synonymes
  const matchingGroup = WORKBOARD_COL_SYNONYM_GROUPS.find(
    (g) => g.keys.includes(cNorm) || g.aliases.includes(cNorm)
  );
  if (matchingGroup) {
    const byGroup = sheet.columns.find((col) => {
      const lNorm = normKey(col.label);
      const kNorm = normKey(col.key);
      return (
        matchingGroup.keys.includes(kNorm) ||
        matchingGroup.keys.includes(lNorm) ||
        matchingGroup.aliases.includes(kNorm) ||
        matchingGroup.aliases.includes(lNorm) ||
        (lNorm.length >= 3 && matchingGroup.aliases.some((a) => a.length >= 3 && (lNorm.includes(a) || a.includes(lNorm))))
      );
    });
    if (byGroup) return byGroup;
  }

  // 3. Correspondance partielle prudente (au moins 3 caractères pour éviter les faux positifs sur E/P/R/S)
  if (cNorm.length >= 3) {
    return sheet.columns.find((col) => {
      const lNorm = normKey(col.label);
      const kNorm = normKey(col.key);
      return (
        (lNorm.length >= 3 && (cNorm.includes(lNorm) || lNorm.includes(cNorm))) ||
        (kNorm.length >= 3 && (cNorm.includes(kNorm) || kNorm.includes(cNorm)))
      );
    });
  }
  return undefined;
}

function findTargetColumn(sheet: WorkBoardSheet, rawColName: unknown): WorkBoardColumn | undefined {
  return findWorkBoardColumnSemantic(sheet, rawColName);
}

function extractNumericCostFromRow(rowObj: Record<string, any>): number | null {
  if (rowObj?.costFcfa !== undefined && rowObj?.costFcfa !== null && String(rowObj.costFcfa).trim() !== '') {
    const parsed = parseCostCellValue(String(rowObj.costFcfa));
    if (parsed !== null && Number.isFinite(parsed)) return Math.max(0, Math.round(parsed));
  }
  for (const [k, v] of Object.entries(rowObj || {})) {
    const nk = normKey(k);
    if (['cost', 'cout', 'prix', 'montant', 'budget', 'tarif', 'fcfa', 'prixfcfa', 'coutfcfa', 'depense'].includes(nk)) {
      if (v === undefined || v === null || String(v).trim() === '') continue;
      const parsed = parseCostCellValue(String(v));
      if (parsed !== null && Number.isFinite(parsed)) return Math.max(0, Math.round(parsed));
    }
  }
  return null;
}

function extractLocationFromRow(rowObj: Record<string, any>): string {
  if (typeof rowObj?.location === 'string' && rowObj.location.trim()) return rowObj.location.trim();
  for (const [k, v] of Object.entries(rowObj || {})) {
    const nk = normKey(k);
    if (['lieu', 'endroit', 'emplacement', 'localisation'].includes(nk) && v !== undefined && v !== null) {
      const s = String(v).trim();
      if (s) return s;
    }
  }
  return '';
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

export async function executeMaintProAiActions(
  params: ExecuteMaintProAiActionsParams
): Promise<MaintAiActionExecResult[]> {
  const { actions, state, todayIso, displayName, recentAttachments, onNavigate, onRefreshState, onToast } =
    params;
  const results: MaintAiActionExecResult[] = [];
  let mutated = false;

  // Mémoire temporaire de la session d'exécution pour le chaînage multi-actions
  const createdTasks: Array<{ id: string; workOrderNumber: string; title: string }> = [];
  const createdAssets: Array<{ id: string; code: string; name: string }> = [];
  const createdStockParts: Array<{ id: string; reference: string; name: string }> = [];
  const createdRequests: Array<{ id: string; number: string; title: string }> = [];
  const createdBillingDocs: Array<{ id: string; number: string; subject: string }> = [];

  const resolveTechnicianIds = (names?: string[]): string[] => {
    if (!Array.isArray(names) || names.length === 0) return [];
    const ids: string[] = [];
    for (const raw of names) {
      const q = normKey(raw);
      if (!q) continue;
      const found = state.team.find(
        (m) => m.id === raw || normKey(m.name) === q || normKey(m.name).includes(q) || q.includes(normKey(m.name))
      );
      if (found && !ids.includes(found.id)) ids.push(found.id);
    }
    return ids;
  };

  const resolveTask = (p: Record<string, any>): { id: string; workOrderNumber?: string; title: string } | null => {
    const idRaw = String(p.taskId || '').trim();
    const woRaw = normKey(p.workOrderNumber);
    const refRaw = normKey(p.taskRef || p.taskTitle || p.title);

    // 1. Vérifier d'abord les OT nouvellement créés dans le même lot (chaînage!)
    if (idRaw) {
      const cById = createdTasks.find((t) => t.id === idRaw);
      if (cById) return cById;
    }
    if (woRaw) {
      const cByWo = createdTasks.find((t) => normKey(t.workOrderNumber) === woRaw);
      if (cByWo) return cByWo;
    }
    if (refRaw) {
      const cByRef = createdTasks.find(
        (t) =>
          normKey(t.workOrderNumber) === refRaw ||
          normKey(t.title).includes(refRaw) ||
          refRaw.includes(normKey(t.title))
      );
      if (cByRef) return cByRef;
    }

    // 2. Chercher dans l'état MaintPro chargé
    const match = state.tasks.find((t: MaintTask) => {
      if (idRaw && t.id === idRaw) return true;
      if (woRaw && normKey(t.workOrderNumber) === woRaw) return true;
      if (refRaw) {
        const tWo = normKey(t.workOrderNumber);
        const tTitle = normKey(t.title);
        if (tWo && (tWo === refRaw || refRaw.includes(tWo))) return true;
        if (tTitle && (tTitle === refRaw || tTitle.includes(refRaw) || refRaw.includes(tTitle))) return true;
      }
      return false;
    });
    if (match) return { id: match.id, workOrderNumber: match.workOrderNumber, title: match.title };

    // 3. Fallback intelligent : si une seule tâche vient d'être créée dans ce lot et la réf dit "NOUVEL_OT" / "LAST"
    if (createdTasks.length > 0 && (!refRaw || refRaw.includes('nouvel') || refRaw.includes('dernier') || refRaw.includes('cree'))) {
      return createdTasks[createdTasks.length - 1];
    }
    return null;
  };

  const resolveAsset = (p: Record<string, any>): { id: string; code: string; name: string } | null => {
    const idRaw = String(p.assetId || '').trim();
    const codeRaw = normKey(p.code);
    const refRaw = normKey(p.assetRef || p.assetName || p.name);

    const createdMatch = createdAssets.find(
      (a) =>
        (idRaw && a.id === idRaw) ||
        (codeRaw && normKey(a.code) === codeRaw) ||
        (refRaw && (normKey(a.code) === refRaw || normKey(a.name).includes(refRaw)))
    );
    if (createdMatch) return createdMatch;

    const match = state.assets.find((a: MaintAsset) => {
      if (idRaw && idRaw !== 'custom' && a.id === idRaw) return true;
      if (codeRaw && normKey(a.code) === codeRaw) return true;
      if (refRaw) {
        const aCode = normKey(a.code);
        const aName = normKey(a.name);
        if (aCode && (aCode === refRaw || refRaw.includes(aCode))) return true;
        if (aName && (aName === refRaw || aName.includes(refRaw) || refRaw.includes(aName))) return true;
      }
      return false;
    });
    return match ? { id: match.id, code: match.code, name: match.name } : null;
  };

  const resolveRequest = (p: Record<string, any>): MaintRequest | { id: string; number: string; title: string } | null => {
    const idRaw = String(p.requestId || '').trim();
    const numRaw = normKey(p.requestNumber);
    const refRaw = normKey(p.requestRef || p.title);
    const cMatch = createdRequests.find(
      (r) => (idRaw && r.id === idRaw) || (numRaw && normKey(r.number) === numRaw) || (refRaw && normKey(r.title).includes(refRaw))
    );
    if (cMatch) return cMatch;
    return (
      state.requests.find((r) => {
        if (idRaw && r.id === idRaw) return true;
        if (numRaw && normKey(r.number) === numRaw) return true;
        if (refRaw) {
          if (normKey(r.number) === refRaw) return true;
          if (normKey(r.title).includes(refRaw) || refRaw.includes(normKey(r.title))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveStockPart = (p: Record<string, any>): StockPart | { id: string; reference: string; name: string } | null => {
    const idRaw = String(p.stockPartId || '').trim();
    const refCode = normKey(p.partReference || p.reference);
    const refAll = normKey(p.partRef || p.partName || p.name);
    const cMatch = createdStockParts.find(
      (sp) =>
        (idRaw && sp.id === idRaw) ||
        (refCode && normKey(sp.reference) === refCode) ||
        (refAll && (normKey(sp.reference) === refAll || normKey(sp.name).includes(refAll)))
    );
    if (cMatch) return cMatch;
    return (
      state.stockParts.find((sp) => {
        if (idRaw && sp.id === idRaw) return true;
        if (refCode && normKey(sp.reference) === refCode) return true;
        if (refAll) {
          const spRef = normKey(sp.reference);
          const spName = normKey(sp.name);
          if (spRef && (spRef === refAll || refAll.includes(spRef))) return true;
          if (spName && (spName === refAll || spName.includes(refAll) || refAll.includes(spName))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveMissingPart = (p: Record<string, any>): MissingPart | null => {
    const idRaw = String(p.missingPartId || '').trim();
    const refAll = normKey(p.partRef || p.name || p.reference);
    return (
      state.missingParts.find((mp) => {
        if (idRaw && mp.id === idRaw) return true;
        if (refAll) {
          if (normKey(mp.reference) && normKey(mp.reference) === refAll) return true;
          if (normKey(mp.name).includes(refAll) || refAll.includes(normKey(mp.name))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveVoucher = (p: Record<string, any>): MaintVoucher | null => {
    const idRaw = String(p.voucherId || '').trim();
    const numRaw = normKey(p.number);
    const refAll = normKey(p.voucherRef || p.title || p.assetName);
    return (
      state.vouchers.find((v) => {
        if (idRaw && v.id === idRaw) return true;
        if (numRaw && normKey(v.number) === numRaw) return true;
        if (refAll) {
          if (normKey(v.number) === refAll) return true;
          const haystack = normKey(
            `${v.number} ${v.assetName || ''} ${v.notes || ''} ${(v.lines || []).map((l) => l.designation).join(' ')}`
          );
          if (haystack && (haystack.includes(refAll) || refAll.includes(normKey(v.number)))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolvePmPlan = (p: Record<string, any>): MaintPmPlan | null => {
    const idRaw = String(p.planId || '').trim();
    const codeRaw = normKey(p.code);
    const refAll = normKey(p.planRef || p.title);
    return (
      state.pmPlans.find((pm) => {
        if (idRaw && pm.id === idRaw) return true;
        if (codeRaw && normKey(pm.code) === codeRaw) return true;
        if (refAll) {
          if (normKey(pm.code) === refAll) return true;
          if (normKey(pm.title).includes(refAll) || refAll.includes(normKey(pm.title))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveInspection = (p: Record<string, any>): MaintInspection | null => {
    const idRaw = String(p.inspectionId || '').trim();
    const codeRaw = normKey(p.code);
    const refAll = normKey(p.inspRef || p.title);
    return (
      state.inspections.find((ins) => {
        if (idRaw && ins.id === idRaw) return true;
        if (codeRaw && normKey(ins.code) === codeRaw) return true;
        if (refAll) {
          if (normKey(ins.code) === refAll) return true;
          if (normKey(ins.title).includes(refAll) || refAll.includes(normKey(ins.title))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveSite = (p: Record<string, any>): MaintSite | null => {
    const idRaw = String(p.siteId || '').trim();
    const codeRaw = normKey(p.code);
    const refAll = normKey(p.siteRef || p.name);
    return (
      state.sites.find((s) => {
        if (idRaw && s.id === idRaw) return true;
        if (codeRaw && normKey(s.code) === codeRaw) return true;
        if (refAll) {
          if (normKey(s.code) === refAll) return true;
          if (normKey(s.name).includes(refAll) || refAll.includes(normKey(s.name))) return true;
        }
        return false;
      }) || null
    );
  };

  const resolveSupplier = (p: Record<string, any>): MaintSupplier | null => {
    const idRaw = String(p.supplierId || '').trim();
    const refAll = normKey(p.supplierRef || p.name);
    return (
      state.suppliers.find((s) => {
        if (idRaw && s.id === idRaw) return true;
        if (refAll && (normKey(s.name) === refAll || normKey(s.name).includes(refAll) || refAll.includes(normKey(s.name)))) {
          return true;
        }
        return false;
      }) || null
    );
  };

  const resolveTeamMember = (p: Record<string, any>): TechnicianMember | null => {
    const idRaw = String(p.memberId || '').trim();
    const refAll = normKey(p.memberRef || p.name);
    return (
      state.team.find((m) => {
        if (idRaw && m.id === idRaw) return true;
        if (refAll && (normKey(m.name) === refAll || normKey(m.name).includes(refAll) || refAll.includes(normKey(m.name)))) {
          return true;
        }
        return false;
      }) || null
    );
  };

  const resolveBillingDoc = (p: Record<string, any>): BillingDocument | null => {
    const idRaw = String(p.docId || '').trim();
    const numRaw = normKey(p.number);
    const refAll = normKey(p.docRef || p.subject);
    const found = state.billingDocs.find((d) => {
      if (idRaw && d.id === idRaw) return true;
      if (numRaw && normKey(d.number) === numRaw) return true;
      if (refAll) {
        if (normKey(d.number) === refAll) return true;
        if (normKey(d.subject).includes(refAll) || refAll.includes(normKey(d.subject))) return true;
      }
      return false;
    });
    if (found) return found;
    // Fallback si créé dans le même lot
    const cMatch = createdBillingDocs.find(
      (d) => (idRaw && d.id === idRaw) || (numRaw && normKey(d.number) === numRaw) || (refAll && normKey(d.subject).includes(refAll))
    );
    if (cMatch) {
      return state.billingDocs.find((d) => d.id === cMatch.id) || null;
    }
    return null;
  };

  const resolveChatAttachment = (attachmentName?: string, preferImage = false): MaintAiCachedChatAttachment | null => {
    if (!recentAttachments) return null;
    const entries = Object.values(recentAttachments);
    if (entries.length === 0) return null;
    const target = normLoose(attachmentName);
    if (target) {
      const exact = entries.find((a) => normLoose(a.name) === target);
      if (exact) return exact;
      const fuzzy = entries.find((a) => normLoose(a.name).includes(target) || target.includes(normLoose(a.name)));
      if (fuzzy) return fuzzy;
    }
    if (preferImage) {
      const imgs = entries.filter((a) => a.mimeType.startsWith('image/') || a.kind === 'image');
      if (imgs.length > 0) return imgs[imgs.length - 1];
    }
    return entries[entries.length - 1];
  };

  for (const act of actions) {
    try {
      const p = act.payload || {};

      // ======================================================================
      // 1. TABLEAUX DE SUIVI (8 actions)
      // ======================================================================
      if (act.type === 'CREATE_WORKBOARD_SHEET') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        const colLabels: string[] =
          Array.isArray(p.columns) && p.columns.length > 0
            ? p.columns.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 14)
            : ['N°', 'Élément', 'Responsable', 'Statut', 'Observation'];
        const columns: WorkBoardColumn[] = colLabels.map((lbl, idx) => ({
          id: makeWorkBoardId('col'),
          key: `col_${idx + 1}`,
          label: lbl,
          width: idx === 0 && lbl.length <= 4 ? 58 : 155,
          defaultAlign: idx === 0 && lbl.length <= 4 ? 'center' : 'left',
          ...(idx === 0 && lbl.length <= 4 ? { isRowIndex: true } : {}),
        }));
        const rawRows: any[] = Array.isArray(p.rows) ? p.rows : [];
        const rows: WorkBoardRow[] = (rawRows.length > 0 ? rawRows : [[]]).map((r) => {
          const cells: Record<string, string> = {};
          columns.forEach((col, ci) => {
            const val = Array.isArray(r) ? r[ci] : r?.[col.label] ?? '';
            cells[col.id] = formatWorkBoardCellValue(val);
          });
          return { id: makeWorkBoardId('row'), cells, styles: {} };
        });
        const title = String(p.title || 'Tableau Agent Delmas').trim().slice(0, 80);
        const kind = p.kind === 'daily' || p.kind === 'monthly' || p.kind === 'weekly' ? p.kind : 'weekly';
        const monthKey = typeof p.monthKey === 'string' ? p.monthKey : getCurrentMonthKey();
        const newSheet: WorkBoardSheet = renumberSheetRows({
          id: makeWorkBoardId('sheet'),
          kind,
          tabLabel: title.slice(0, 26),
          bannerTitle: title,
          leftTag: kind === 'monthly' ? 'BILAN MOIS' : 'SUIVI',
          rightTag: kind === 'monthly' ? monthKey : todayIso,
          columns,
          rows,
          showDoneColumn: true,
          monthKey,
          ...(kind === 'daily' || kind === 'monthly' ? { dailyTracker: createEmptyDailyTracker() } : {}),
          weeklyTracker: createEmptyWeeklyTracker(),
          footerNotes: '',
          updatedAt: new Date().toISOString(),
        });
        const syncedWb = syncWorkbookToMonthly({
          ...currentWb,
          activeSheetId: newSheet.id,
          sheets: [...currentWb.sheets, newSheet],
        }).workbook;
        await MaintProAPI.saveWorkboards(syncedWb);
        notifyWorkboardsUpdated();
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Tableau « ${title} » créé (${rows.length} ligne(s)).`,
          targetSection: 'workboards',
          sheetName: title,
          rowNumbers: rows.map((_, i) => i + 1),
        });
      } else if (act.type === 'ADD_WORKBOARD_ROWS') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        let targetSheet = findTargetSheet(currentWb, p.sheetName);

        const rawRows: Array<Record<string, any>> = Array.isArray(p.rows) ? p.rows : [];
        // Activer automatiquement les colonnes optionnelles Prix (FCFA) / Lieu si les données envoyées en contiennent
        const anyHasCost = rawRows.some((r) => {
          const c = extractNumericCostFromRow(r || {});
          return c !== null && c > 0;
        });
        const anyHasLoc = rawRows.some((r) => Boolean(extractLocationFromRow(r || {})));
        if (anyHasCost && !hasPriceColumn(targetSheet)) {
          targetSheet = toggleOptionalPriceColumnInSheet(targetSheet, true).sheet;
        }
        if (anyHasLoc && !hasLocationColumn(targetSheet)) {
          targetSheet = toggleOptionalLocationColumnInSheet(targetSheet, true).sheet;
        }

        const unmappedFieldSet = new Set<string>();
        const metaKeys = new Set(['done', 'costFcfa', 'location', 'rowBg', 'completedAt']);

        const addedRows: WorkBoardRow[] = rawRows.map((rowObj, rIdx) => {
          const cells: Record<string, string> = {};
          let statusIsDone = false;
          const entries = Object.entries(rowObj || {});

          // Initialiser toutes les cellules vides
          targetSheet.columns.forEach((col, cIdx) => {
            const cNorm = normKey(col.label);
            const kNorm = normKey(col.key);
            if (col.isRowIndex || (cIdx === 0 && (cNorm === 'n' || cNorm === 'no' || kNorm === 'num'))) {
              cells[col.id] = String(targetSheet.rows.length + rIdx + 1);
            } else {
              cells[col.id] = '';
            }
          });

          // Mapper chaque champ de la ligne sur la colonne la plus pertinente (exacte puis sémantique)
          for (const [rawKey, rawVal] of entries) {
            if (metaKeys.has(rawKey)) continue;
            const formatted = formatWorkBoardCellValue(rawVal);
            if (!formatted) continue;
            const matchedCol = findWorkBoardColumnSemantic(targetSheet, rawKey);
            if (matchedCol && !matchedCol.isRowIndex) {
              if (!cells[matchedCol.id]) {
                cells[matchedCol.id] = formatted;
              }
              const kNorm = normKey(matchedCol.key);
              const cNorm = normKey(matchedCol.label);
              if ((kNorm === 's' || cNorm === 's') && ['OK', 'FAIT', 'CLOS', 'TERMINE', 'TERMINÉ'].includes(formatted.toUpperCase())) {
                statusIsDone = true;
              }
            } else if (!matchedCol) {
              unmappedFieldSet.add(String(rawKey).trim().slice(0, 40));
            }
          }

          const isDone = rowObj?.done !== undefined ? Boolean(rowObj.done) : statusIsDone;
          const sCol = targetSheet.columns.find((c) => c.key === 's' || c.label.trim().toUpperCase() === 'S');
          if (isDone && sCol && !cells[sCol.id]) cells[sCol.id] = 'OK';

          const extractedCost = extractNumericCostFromRow(rowObj || {});
          const costNum = extractedCost !== null ? extractedCost : 0;
          const costCol = targetSheet.columns.find(
            (c) => c.key === 'cost' || normKey(c.label).includes('cout') || normKey(c.label).includes('prix')
          );
          if (extractedCost !== null && costCol && !cells[costCol.id]) {
            cells[costCol.id] = String(extractedCost);
          }

          const locText = extractLocationFromRow(rowObj || {});
          const locCol = targetSheet.columns.find(
            (c) => c.key === 'location' || normKey(c.label).includes('lieu') || normKey(c.label).includes('endroit')
          );
          if (locText && locCol && !cells[locCol.id]) {
            cells[locCol.id] = formatWorkBoardCellValue(locText);
          }
          const finalLoc = locText || (locCol ? String(cells[locCol.id] || '').trim() : '');

          return {
            id: makeWorkBoardId('row'),
            cells,
            styles: {},
            ...(isDone ? { done: true, completedAt: rowObj?.completedAt || todayIso } : {}),
            ...(costNum > 0 ? { costFcfa: costNum } : {}),
            ...(finalLoc ? { location: finalLoc.slice(0, 140) } : {}),
            ...(typeof rowObj?.rowBg === 'string' && rowObj.rowBg ? { rowBg: rowObj.rowBg } : {}),
          };
        });

        const indexIds = new Set(targetSheet.columns.filter((c) => c.isRowIndex).map((c) => c.id));
        const isRowBlank = (r: WorkBoardRow) =>
          !r.done &&
          !Object.entries(r.cells).some(([cid, v]) => !indexIds.has(cid) && String(v || '').trim().length > 0);
        const mergedRows = [...targetSheet.rows];
        const writtenRowNumbers: number[] = [];
        for (const newRow of addedRows) {
          const firstBlankIdx = mergedRows.findIndex(isRowBlank);
          if (firstBlankIdx >= 0) {
            mergedRows[firstBlankIdx] = newRow;
            writtenRowNumbers.push(firstBlankIdx + 1);
          } else {
            mergedRows.push(newRow);
            writtenRowNumbers.push(mergedRows.length);
          }
        }

        const updatedTarget = renumberSheetRows({
          ...targetSheet,
          rows: mergedRows,
          updatedAt: new Date().toISOString(),
        });
        let nextWb: WorkBoardsWorkbook = {
          ...currentWb,
          activeSheetId: targetSheet.id,
          sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? updatedTarget : s)),
        };
        if (p.syncToMonth !== false) nextWb = syncWorkbookToMonthly(nextWb).workbook;
        await MaintProAPI.saveWorkboards(nextWb);
        notifyWorkboardsUpdated();
        mutated = true;
        const unmappedFields = Array.from(unmappedFieldSet).slice(0, 8);
        const linesBadge =
          writtenRowNumbers.length > 0
            ? ` (ligne${writtenRowNumbers.length > 1 ? 's' : ''} ${writtenRowNumbers.slice(0, 10).join(', ')})`
            : '';
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `${addedRows.length} ligne(s) ajoutée(s) dans « ${targetSheet.tabLabel} »${linesBadge}${p.syncToMonth !== false ? ' et consolidées dans Activités du Mois' : ''}.`,
          targetSection: 'workboards',
          sheetName: targetSheet.tabLabel,
          rowNumbers: writtenRowNumbers,
          ...(unmappedFields.length > 0 ? { unmappedFields } : {}),
        });
      } else if (act.type === 'UPDATE_WORKBOARD_CELLS') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        let targetSheet = findTargetSheet(currentWb, p.sheetName);
        const updates: Array<any> = Array.isArray(p.updates) ? p.updates : [];
        let touched = 0;
        const touchedRowNumbers: number[] = [];
        const unmappedFieldSet = new Set<string>();

        if (updates.some((u) => u?.costFcfa !== undefined && Number(u.costFcfa) > 0) && !hasPriceColumn(targetSheet)) {
          targetSheet = toggleOptionalPriceColumnInSheet(targetSheet, true).sheet;
        }
        if (updates.some((u) => typeof u?.location === 'string' && u.location.trim()) && !hasLocationColumn(targetSheet)) {
          targetSheet = toggleOptionalLocationColumnInSheet(targetSheet, true).sheet;
        }

        for (const upd of updates) {
          const rowNum = Math.max(1, Number(upd?.rowNumber || 1));
          const rowIdx = rowNum - 1;
          const row = targetSheet.rows[rowIdx];
          if (!row) continue;
          if (upd.cells && typeof upd.cells === 'object') {
            for (const [colKey, val] of Object.entries(upd.cells as Record<string, any>)) {
              const col = findTargetColumn(targetSheet, colKey);
              if (col && !col.isRowIndex) {
                targetSheet = updateCellValueInSheet(targetSheet, row.id, col.id, formatWorkBoardCellValue(val));
              } else if (!col) {
                unmappedFieldSet.add(String(colKey).trim().slice(0, 40));
              }
            }
          }
          if (upd.done !== undefined) {
            targetSheet = toggleRowDoneInSheet(targetSheet, row.id, Boolean(upd.done));
          }
          if (upd.costFcfa !== undefined || upd.location !== undefined || upd.completedAt) {
            const parsedCost =
              upd.costFcfa !== undefined ? parseCostCellValue(String(upd.costFcfa)) : null;
            const costVal =
              upd.costFcfa !== undefined
                ? Math.max(0, Math.round(parsedCost !== null ? parsedCost : Number(upd.costFcfa || 0)))
                : undefined;
            const locVal = upd.location !== undefined ? formatWorkBoardCellValue(upd.location).slice(0, 140) : undefined;
            const costCol = targetSheet.columns.find(
              (c) => c.key === 'cost' || normKey(c.label).includes('cout') || normKey(c.label).includes('prix')
            );
            const locCol = targetSheet.columns.find(
              (c) => c.key === 'location' || normKey(c.label).includes('lieu') || normKey(c.label).includes('endroit')
            );
            targetSheet = {
              ...targetSheet,
              rows: targetSheet.rows.map((r) => {
                if (r.id !== row.id) return r;
                const nextCells = { ...r.cells };
                if (costVal !== undefined && costCol) nextCells[costCol.id] = String(costVal);
                if (locVal !== undefined && locCol) nextCells[locCol.id] = locVal;
                return {
                  ...r,
                  ...(costVal !== undefined ? { costFcfa: costVal } : {}),
                  ...(locVal !== undefined ? { location: locVal || undefined } : {}),
                  ...(upd.completedAt ? { completedAt: String(upd.completedAt) } : {}),
                  cells: nextCells,
                };
              }),
              updatedAt: new Date().toISOString(),
            };
          }
          touched++;
          touchedRowNumbers.push(rowNum);
        }

        const syncedWb = syncWorkbookToMonthly({
          ...currentWb,
          activeSheetId: targetSheet.id,
          sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? targetSheet : s)),
        }).workbook;
        await MaintProAPI.saveWorkboards(syncedWb);
        notifyWorkboardsUpdated();
        mutated = true;
        const unmappedFields = Array.from(unmappedFieldSet).slice(0, 8);
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: touched > 0,
          detail:
            touched > 0
              ? `${touched} ligne(s) mise(s) à jour dans « ${targetSheet.tabLabel} » (ligne${touchedRowNumbers.length > 1 ? 's' : ''} ${touchedRowNumbers.join(', ')}).`
              : `Aucune ligne correspondante trouvée dans « ${targetSheet.tabLabel} ».`,
          targetSection: 'workboards',
          sheetName: targetSheet.tabLabel,
          rowNumbers: touchedRowNumbers,
          ...(unmappedFields.length > 0 ? { unmappedFields } : {}),
        });
      } else if (act.type === 'FORMAT_WORKBOARD') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        let targetSheet = findTargetSheet(currentWb, p.sheetName);
        const target: 'cell' | 'row' | 'column' =
          p.target === 'cell' || p.target === 'column' ? p.target : 'row';
        const rowIdx = p.rowNumber ? Math.max(0, Number(p.rowNumber) - 1) : -1;
        const targetRow = rowIdx >= 0 ? targetSheet.rows[rowIdx] : undefined;
        const targetCol = p.columnName ? findTargetColumn(targetSheet, p.columnName) : undefined;
        const stylePatch = p.style && typeof p.style === 'object' ? p.style : undefined;

        if (target === 'cell' && targetRow && targetCol && stylePatch) {
          targetSheet = updateCellStyleInSheet(targetSheet, targetRow.id, targetCol.id, stylePatch);
        } else if (target === 'row' && targetRow) {
          if (stylePatch) {
            targetSheet = applyStyleToRowInSheet(targetSheet, targetRow.id, stylePatch);
            if (stylePatch.bgColor) {
              targetSheet = {
                ...targetSheet,
                rows: targetSheet.rows.map((r) => (r.id === targetRow.id ? { ...r, rowBg: stylePatch.bgColor } : r)),
              };
            }
          }
          if (p.height !== undefined) targetSheet = resizeRowInSheet(targetSheet, targetRow.id, Number(p.height));
        } else if (target === 'column' && targetCol) {
          if (stylePatch) targetSheet = applyStyleToColumnInSheet(targetSheet, targetCol.id, stylePatch);
          if (p.width !== undefined) targetSheet = resizeColumnInSheet(targetSheet, targetCol.id, Number(p.width));
        }

        await MaintProAPI.saveWorkboards({
          ...currentWb,
          activeSheetId: targetSheet.id,
          sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? targetSheet : s)),
        });
        notifyWorkboardsUpdated();
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Mise en forme appliquée sur « ${targetSheet.tabLabel} ».`,
          targetSection: 'workboards',
        });
      } else if (act.type === 'ADD_WORKBOARD_COLUMN') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        const targetSheet = findTargetSheet(currentWb, p.sheetName);
        const colLabel = String(p.label || 'NOUVELLE COL.').trim();
        const { sheet: updatedSheet } = addColumnToSheet(targetSheet, colLabel, {
          width: p.width ? Number(p.width) : 120,
          headerColor: p.headerColor || undefined,
        });
        await MaintProAPI.saveWorkboards({
          ...currentWb,
          activeSheetId: updatedSheet.id,
          sheets: currentWb.sheets.map((s) => (s.id === updatedSheet.id ? updatedSheet : s)),
        });
        notifyWorkboardsUpdated();
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Colonne « ${colLabel.toUpperCase()} » ajoutée dans « ${updatedSheet.tabLabel} ».`,
          targetSection: 'workboards',
        });
      } else if (act.type === 'SYNC_WORKBOARD_MONTH') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        let nextWb: WorkBoardsWorkbook = currentWb;
        if (p.autoComputePercentages !== false) {
          nextWb = {
            ...nextWb,
            sheets: nextWb.sheets.map((sh) => autoComputeSheetPercentages(sh).sheet),
          };
        }
        nextWb = syncWorkbookToMonthly(nextWb, typeof p.monthKey === 'string' ? p.monthKey : undefined).workbook;
        await MaintProAPI.saveWorkboards(nextWb);
        notifyWorkboardsUpdated();
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: 'Bilan Activités du Mois consolidé et pourcentages recalculés.',
          targetSection: 'workboards',
        });
      } else if (act.type === 'UPDATE_WORKBOARD_TRACKER') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        const targetSheet = findTargetSheet(currentWb, p.sheetName);
        const trackerKind = p.trackerKind === 'weekly' ? 'weekly' : 'daily';
        const entries = (p.entries && typeof p.entries === 'object' ? p.entries : {}) as Record<string, string>;
        const updatedSheet: WorkBoardSheet = {
          ...targetSheet,
          ...(trackerKind === 'weekly'
            ? { weeklyTracker: { ...(targetSheet.weeklyTracker || createEmptyWeeklyTracker()), ...entries } }
            : { dailyTracker: { ...(targetSheet.dailyTracker || createEmptyDailyTracker()), ...entries } }),
          updatedAt: new Date().toISOString(),
        };
        const syncedWb = syncWorkbookToMonthly({
          ...currentWb,
          activeSheetId: updatedSheet.id,
          sheets: currentWb.sheets.map((s) => (s.id === updatedSheet.id ? updatedSheet : s)),
        }).workbook;
        await MaintProAPI.saveWorkboards(syncedWb);
        notifyWorkboardsUpdated();
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `${Object.keys(entries).length} case(s) du suivi ${trackerKind === 'weekly' ? 'hebdo' : 'journalier'} mise(s) à jour dans « ${updatedSheet.tabLabel} ».`,
          targetSection: 'workboards',
        });
      } else if (act.type === 'CONVERT_WORKBOARD_ROW_TO_TASK') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
        const targetSheet = findTargetSheet(currentWb, p.sheetName);
        const rowIdx = Math.max(0, Number(p.rowNumber || 1) - 1);
        const row = targetSheet.rows[rowIdx];
        if (!row) {
          throw new Error(`Ligne #${p.rowNumber} introuvable dans « ${targetSheet.tabLabel} ».`);
        }
        const readCol = (keys: string[]) => {
          const col = targetSheet.columns.find((c) => keys.some((k) => normKey(c.key) === k || normKey(c.label).includes(k)));
          return col ? String(row.cells[col.id] || '').trim() : '';
        };
        const zone = readCol(['zone', 'machine', 'equipement', 'ligne']);
        const problem = readCol(['problem', 'probleme', 'panne', 'defaut', 'description']);
        const actionTxt = readCol(['action', 'travail', 'tache', 'intervention']);
        const teamTxt = readCol(['team', 'equipe', 'technicien', 'responsable']);
        const title = (problem || actionTxt || `Intervention tableau ligne #${p.rowNumber}`).slice(0, 180);
        const matchedAsset = zone ? resolveAsset({ assetName: zone }) : null;
        const techNames =
          Array.isArray(p.technicianNames) && p.technicianNames.length > 0
            ? p.technicianNames
            : teamTxt
            ? teamTxt.split(/[,/+&]/).map((s) => s.trim()).filter(Boolean)
            : [];
        const res = await MaintProAPI.createTask({
          scheduledDate: p.scheduledDate || todayIso,
          dueDate: p.dueDate || p.scheduledDate || todayIso,
          assetId: matchedAsset?.id || 'custom',
          assetName: matchedAsset?.name || zone || 'Équipement atelier',
          maintenanceType: p.maintenanceType || 'CORRECTIF',
          title,
          description: [actionTxt ? `Action prévue : ${actionTxt}` : '', row.location ? `Lieu : ${row.location}` : '', `Issu du tableau « ${targetSheet.tabLabel} » (ligne #${p.rowNumber}).`]
            .filter(Boolean)
            .join('\n'),
          priority: p.priority || 'HAUTE',
          status: 'A_FAIRE',
          technicianIds: resolveTechnicianIds(techNames),
          hseChecks: {},
          timerRunning: false,
          elapsedSeconds: 0,
          downtimeMinutes: 0,
          estimatedCostFcfa: Number(row.costFcfa || 0),
          photos: [],
        });
        createdTasks.push({ id: res.id, workOrderNumber: res.workOrderNumber || '', title });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Ligne #${p.rowNumber} convertie en Ordre de Travail ${res.workOrderNumber || ''}.`,
          targetSection: 'schedule',
        });

      // ======================================================================
      // 2. DEMANDES D'INTERVENTION (DI) (3 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_REQUEST') {
        const matchedAsset = p.assetId || p.assetName ? resolveAsset(p) : null;
        const res = await MaintProAPI.createRequest({
          assetId: matchedAsset?.id || p.assetId,
          assetName: matchedAsset?.name || p.assetName || 'Équipement à préciser',
          location: p.location || '',
          title: p.title,
          category: p.category || 'Correctif',
          priority: p.priority || 'HAUTE',
          description: p.description || '',
          requesterName: displayName,
        });
        createdRequests.push({ id: res.id, number: res.item?.number || '', title: p.title });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Demande ${res.item?.number || ''} enregistrée.`,
          targetSection: 'requests',
        });
      } else if (act.type === 'UPDATE_REQUEST') {
        const req = resolveRequest(p);
        if (!req) throw new Error(`Demande « ${p.requestRef || p.requestNumber || p.requestId} » introuvable.`);
        const patch: Partial<MaintRequest> = {};
        if (p.status) patch.status = p.status;
        if (p.priority) patch.priority = p.priority;
        if (p.assetName) patch.assetName = p.assetName;
        if (p.location) patch.location = p.location;
        if (p.decisionNote) patch.decisionNote = p.decisionNote;
        await MaintProAPI.updateRequest(req.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Demande ${req.number || req.title} mise à jour${p.status ? ` (${p.status})` : ''}.`,
          targetSection: 'requests',
        });
      } else if (act.type === 'CONVERT_REQUEST_TO_TASK') {
        const req = resolveRequest(p);
        if (!req) throw new Error(`Demande « ${p.requestRef || p.requestNumber || p.requestId} » introuvable.`);
        const res = await MaintProAPI.convertRequestToWo(req.id, {
          priority: p.priority || 'HAUTE',
          scheduledDate: p.scheduledDate || todayIso,
          dueDate: p.dueDate || p.scheduledDate || todayIso,
          technicianIds: resolveTechnicianIds(p.technicianNames),
          decisionNote: p.decisionNote || undefined,
        });
        createdTasks.push({ id: res.taskId, workOrderNumber: res.workOrderNumber, title: req.title });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Demande ${req.number || ''} convertie en ${res.workOrderNumber}.`,
          targetSection: 'schedule',
        });

      // ======================================================================
      // 3. ORDRES DE TRAVAIL (OT) (4 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_TASK') {
        const matchedAsset = p.assetId || p.assetName ? resolveAsset(p) : null;
        const res = await MaintProAPI.createTask({
          scheduledDate: p.scheduledDate || todayIso,
          dueDate: p.dueDate || p.scheduledDate || todayIso,
          assetId: matchedAsset?.id || p.assetId || 'custom',
          assetName: matchedAsset?.name || p.assetName || 'Équipement atelier',
          maintenanceType: p.maintenanceType || 'CORRECTIF',
          title: p.title,
          description: p.description || '',
          priority: p.priority || 'NORMALE',
          status: 'A_FAIRE',
          technicianIds: resolveTechnicianIds(p.technicianNames),
          hseChecks: {},
          timerRunning: false,
          elapsedSeconds: 0,
          downtimeMinutes: 0,
          estimatedCostFcfa: Number(p.estimatedCostFcfa || 0),
          photos: [],
        });
        createdTasks.push({ id: res.id, workOrderNumber: res.workOrderNumber || '', title: p.title });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Ordre de travail ${res.workOrderNumber || ''} créé.`,
          targetSection: 'schedule',
        });
      } else if (act.type === 'UPDATE_TASK') {
        const task = resolveTask(p);
        if (!task) throw new Error(`Ordre de travail « ${p.taskRef || p.workOrderNumber || p.taskId} » introuvable.`);
        const patch: Partial<MaintTask> = {};
        if (p.status) patch.status = p.status;
        if (p.priority) patch.priority = p.priority;
        if (p.scheduledDate) patch.scheduledDate = p.scheduledDate;
        if (p.dueDate) patch.dueDate = p.dueDate;
        if (Array.isArray(p.technicianNames)) {
          const ids = resolveTechnicianIds(p.technicianNames);
          if (ids.length > 0) patch.technicianIds = ids;
        }
        if (p.rootCause !== undefined) patch.rootCause = p.rootCause;
        if (p.resolutionNotes !== undefined) patch.resolutionNotes = p.resolutionNotes;
        if (p.downtimeMinutes !== undefined) patch.downtimeMinutes = Number(p.downtimeMinutes);
        if (p.elapsedSeconds !== undefined) patch.elapsedSeconds = Number(p.elapsedSeconds);
        if (p.estimatedCostFcfa !== undefined) patch.estimatedCostFcfa = Number(p.estimatedCostFcfa);
        if (p.laborCostFcfa !== undefined) patch.laborCostFcfa = Number(p.laborCostFcfa);
        if (p.hseChecks && typeof p.hseChecks === 'object') {
          const existingTask = state.tasks.find((t) => t.id === task.id);
          patch.hseChecks = { ...(existingTask?.hseChecks || {}), ...p.hseChecks };
        }
        await MaintProAPI.updateTask(task.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `OT ${task.workOrderNumber || task.title} mis à jour${p.status ? ` (${p.status})` : ''}.`,
          targetSection: 'schedule',
        });
      } else if (act.type === 'CONSUME_TASK_PART') {
        const task = resolveTask(p);
        if (!task) throw new Error(`Ordre de travail « ${p.taskRef || p.workOrderNumber} » introuvable.`);
        const part = resolveStockPart(p);
        if (!part) throw new Error(`Pièce stock « ${p.partRef || p.partReference || p.partName} » introuvable au magasin.`);
        const qty = Math.max(1, Math.round(Number(p.quantity || 1)));
        const res = await MaintProAPI.consumeTaskPart(task.id, {
          stockPartId: part.id,
          quantity: qty,
          technicianName: p.technicianName || displayName,
          reason: p.reason || `Consommation sur ${task.workOrderNumber || task.title}`,
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `${qty} × ${part.name} sorti(s) vers ${task.workOrderNumber || task.title} (reste en stock : ${res.quantityAfter}).`,
          targetSection: 'schedule',
        });
      } else if (act.type === 'ATTACH_CHAT_IMAGE_TO_TASK') {
        const task = resolveTask(p);
        if (!task) throw new Error(`Ordre de travail « ${p.taskRef || p.workOrderNumber} » introuvable.`);
        const att = resolveChatAttachment(p.attachmentName, true);
        if (!att || !att.dataUrl) {
          throw new Error(
            'Image introuvable en mémoire locale (elle doit avoir été jointe dans cette discussion avant validation).'
          );
        }
        const photoLabel: 'Avant' | 'Après' | 'Constat' =
          p.photoLabel === 'Avant' || p.photoLabel === 'Après' ? p.photoLabel : 'Constat';
        await MaintProAPI.uploadTaskPhoto(task.id, {
          label: photoLabel,
          dataUrl: att.dataUrl,
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Photo « ${att.name} » (${photoLabel}) attachée à ${task.workOrderNumber || task.title}.`,
          targetSection: 'schedule',
        });

      // ======================================================================
      // 4. PRÉVENTIF & INSPECTIONS (5 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_PM_PLAN') {
        const matchedAsset = p.assetName ? resolveAsset(p) : null;
        const res = await MaintProAPI.createPmPlan({
          title: p.title,
          assetId: matchedAsset?.id,
          assetName: matchedAsset?.name || p.assetName || '',
          triggerType: p.triggerType || 'CALENDAIRE',
          intervalDays: Number(p.intervalDays || 30),
          estimatedMinutes: Number(p.estimatedMinutes || 60),
          nextDueDate: p.nextDueDate || todayIso,
          checklist: Array.isArray(p.checklist) ? p.checklist : [],
          notes: p.notes || '',
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Plan préventif ${res.code || ''} créé.`,
          targetSection: 'preventive',
        });
      } else if (act.type === 'UPDATE_PM_PLAN') {
        const plan = resolvePmPlan(p);
        if (!plan) throw new Error(`Plan préventif « ${p.planRef || p.code} » introuvable.`);
        const patch: Partial<MaintPmPlan> = {};
        if (p.title) patch.title = p.title;
        if (p.intervalDays !== undefined) patch.intervalDays = Number(p.intervalDays);
        if (p.currentMeter !== undefined) patch.currentMeter = Number(p.currentMeter);
        if (p.meterThreshold !== undefined || p.meterInterval !== undefined) {
          patch.meterThreshold = Number(p.meterThreshold ?? p.meterInterval);
        }
        if (p.nextDueDate) patch.nextDueDate = p.nextDueDate;
        if (p.active !== undefined) patch.active = Boolean(p.active);
        if (Array.isArray(p.checklist)) patch.checklist = p.checklist;
        if (p.notes !== undefined) patch.notes = p.notes;
        await MaintProAPI.updatePmPlan(plan.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Plan préventif ${plan.code || plan.title} mis à jour.`,
          targetSection: 'preventive',
          entityRef: plan.code || plan.title,
        });
      } else if (act.type === 'TRIGGER_PM_PLAN') {
        const plan = resolvePmPlan(p);
        if (!plan) throw new Error(`Plan préventif « ${p.planRef || p.code} » introuvable.`);
        const res = await MaintProAPI.triggerPmPlan(plan.id);
        createdTasks.push({ id: res.taskId, workOrderNumber: res.workOrderNumber, title: plan.title });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Plan ${plan.code} déclenché → ${res.workOrderNumber} créé (prochaine échéance : ${res.nextDueDate}).`,
          targetSection: 'preventive',
          entityRef: res.workOrderNumber,
        });
      } else if (act.type === 'CREATE_INSPECTION') {
        const matchedAsset = p.assetName ? resolveAsset(p) : null;
        const rawPoints = Array.isArray(p.items) ? p.items : Array.isArray(p.points) ? p.points : [];
        const items: InspectionPoint[] = rawPoints.map((pt: any, idx: number) => {
          const rawRes = String(pt?.result || pt?.status || 'CONFORME').toUpperCase();
          const result: InspectionPoint['result'] =
            rawRes === 'ANOMALIE' || rawRes === 'NOK' || rawRes === 'NON_CONFORME'
              ? 'ANOMALIE'
              : rawRes === 'NA'
              ? 'NA'
              : 'CONFORME';
          return {
            id: String(pt?.id || `pt_${idx + 1}`),
            label: String(pt?.label || `Point ${idx + 1}`).slice(0, 140),
            expected: String(pt?.expected || '').slice(0, 80),
            unit: String(pt?.unit || '').slice(0, 24),
            measured: String(pt?.measured || '').slice(0, 80),
            result,
            comment: String(pt?.comment || '').slice(0, 220),
          };
        });
        const hasAnomaly = items.some((pt) => pt.result === 'ANOMALIE');
        const resolvedStatus =
          p.status === 'NON_CONFORME'
            ? 'ANOMALIE'
            : p.status || (hasAnomaly ? 'ANOMALIE' : 'PLANIFIEE');
        const res = await MaintProAPI.createInspection({
          title: p.title,
          assetId: matchedAsset?.id,
          assetName: matchedAsset?.name || p.assetName || '',
          inspectorName: p.inspectorName || displayName,
          scheduledDate: p.scheduledDate || todayIso,
          status: resolvedStatus,
          items,
          summary: String(p.summary || p.notes || ''),
        });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Inspection ${res.code || ''} créée (${items.length} point(s) de contrôle).`,
          targetSection: 'inspections',
          entityRef: res.code || p.title,
        });
      } else if (act.type === 'UPDATE_INSPECTION') {
        const insp = resolveInspection(p);
        if (!insp) throw new Error(`Inspection « ${p.inspRef || p.code} » introuvable.`);
        const patch: Partial<MaintInspection> = {};
        if (p.status) {
          patch.status = p.status === 'NON_CONFORME' ? 'ANOMALIE' : p.status;
          if (p.status === 'TERMINEE' || p.status === 'NON_CONFORME' || p.status === 'ANOMALIE') {
            patch.completedAt = todayIso;
          }
        }
        const rawPoints = Array.isArray(p.items) ? p.items : Array.isArray(p.points) ? p.points : null;
        if (rawPoints) {
          patch.items = rawPoints.map((pt: any, idx: number) => {
            const rawRes = String(pt?.result || pt?.status || 'CONFORME').toUpperCase();
            const result: InspectionPoint['result'] =
              rawRes === 'ANOMALIE' || rawRes === 'NOK' || rawRes === 'NON_CONFORME'
                ? 'ANOMALIE'
                : rawRes === 'NA'
                ? 'NA'
                : 'CONFORME';
            return {
              id: String(pt?.id || `pt_${idx + 1}`),
              label: String(pt?.label || `Point ${idx + 1}`).slice(0, 140),
              expected: String(pt?.expected || '').slice(0, 80),
              unit: String(pt?.unit || '').slice(0, 24),
              measured: String(pt?.measured || '').slice(0, 80),
              result,
              comment: String(pt?.comment || '').slice(0, 220),
            };
          });
        }
        if (p.summary !== undefined || p.notes !== undefined) {
          patch.summary = String(p.summary ?? p.notes ?? '');
        }
        await MaintProAPI.updateInspection(insp.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Inspection ${insp.code || insp.title} mise à jour.`,
          targetSection: 'inspections',
          entityRef: insp.code || insp.title,
        });

      // ======================================================================
      // 5. ÉQUIPEMENTS & SITES (5 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_ASSET') {
        const res = await MaintProAPI.createAsset({
          code: p.code || 'EQ-NEW',
          name: p.name,
          category: p.category || 'Équipements',
          brandModel: p.brandModel || '',
          serialNumber: p.serialNumber || '',
          location: p.location || '',
          status: p.status || 'EN_MARCHE',
          criticality: p.criticality || 'B',
          preventiveEveryDays: Number(p.preventiveEveryDays || 30),
          lastMaintenanceDate: '',
          notes: p.notes || '',
        });
        createdAssets.push({ id: res.id, code: p.code || 'EQ-NEW', name: p.name });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Équipement ${p.code || ''} — ${p.name} enregistré.`,
          targetSection: 'assets',
        });
      } else if (act.type === 'UPDATE_ASSET') {
        const asset = resolveAsset(p);
        if (!asset) throw new Error(`Équipement « ${p.assetRef || p.code} » introuvable.`);
        const patch: Partial<MaintAsset> = {};
        if (p.name) patch.name = p.name;
        if (p.status) patch.status = p.status;
        if (p.criticality) patch.criticality = p.criticality;
        if (p.location !== undefined) patch.location = p.location;
        if (p.category !== undefined) patch.category = p.category;
        if (p.brandModel !== undefined) patch.brandModel = p.brandModel;
        if (p.serialNumber !== undefined) patch.serialNumber = p.serialNumber;
        if (p.warrantyUntil !== undefined) patch.warrantyUntil = p.warrantyUntil;
        if (p.preventiveEveryDays !== undefined) patch.preventiveEveryDays = Number(p.preventiveEveryDays);
        if (p.notes !== undefined) patch.notes = p.notes;
        await MaintProAPI.updateAsset(asset.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Équipement ${asset.code} (${asset.name}) mis à jour${p.status ? ` → ${p.status}` : ''}.`,
          targetSection: 'assets',
        });
      } else if (act.type === 'IMPORT_ASSETS_BULK') {
        const rows = Array.isArray(p.rows) ? p.rows : [];
        const res = await MaintProAPI.importAssetsCsv(rows);
        for (const imp of res.imported || []) {
          createdAssets.push({ id: imp.id, code: imp.code, name: imp.name });
        }
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: res.importedCount > 0,
          detail: `${res.importedCount} équipement(s) importé(s)${res.rejectedCount > 0 ? ` (${res.rejectedCount} rejeté(s))` : ''}.`,
          targetSection: 'assets',
        });
      } else if (act.type === 'CREATE_SITE') {
        const siteCode = p.code || `SITE-${Date.now().toString(36).slice(-3).toUpperCase()}`;
        await MaintProAPI.createSite({
          code: siteCode,
          name: p.name,
          building: p.building || '',
          zone: p.zone || '',
          address: p.address || '',
          managerName: p.managerName || '',
        });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Site / zone « ${p.name} » enregistré.`,
          targetSection: 'sites',
          entityRef: siteCode,
        });
      } else if (act.type === 'UPDATE_SITE') {
        const site = resolveSite(p);
        if (!site) throw new Error(`Site « ${p.siteRef || p.code} » introuvable.`);
        const patch: Partial<MaintSite> = {};
        if (p.name) patch.name = p.name;
        if (p.building !== undefined) patch.building = p.building;
        if (p.zone !== undefined) patch.zone = p.zone;
        if (p.address !== undefined) patch.address = p.address;
        if (p.managerName !== undefined) patch.managerName = p.managerName;
        await MaintProAPI.updateSite(site.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Site « ${site.name} » mis à jour.`,
          targetSection: 'sites',
          entityRef: site.code || site.name,
        });

      // ======================================================================
      // 6. MAGASIN, PIÈCES MANQUANTES, BONS DE SORTIE & FOURNISSEURS (9 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_STOCK_PART') {
        const res = await MaintProAPI.createStockPart({
          reference: p.reference || 'REF-NEW',
          name: p.name,
          category: p.category || 'Pièces détachées',
          quantity: Number(p.quantity || 0),
          minQuantity: Number(p.minQuantity || 1),
          unit: p.unit || 'unité',
          unitCostFcfa: Number(p.unitCostFcfa || 0),
          location: p.location || '',
        });
        createdStockParts.push({ id: res.id, reference: res.reference || p.reference || '', name: p.name });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Pièce « ${p.name} » ajoutée au magasin.`,
          targetSection: 'vouchers',
        });
      } else if (act.type === 'ADJUST_STOCK_PART') {
        const part = resolveStockPart(p);
        if (!part) throw new Error(`Pièce magasin « ${p.partRef || p.reference} » introuvable.`);
        const delta = Math.round(Number(p.delta || 0));
        const res = await MaintProAPI.adjustStockPart(part.id, delta, p.reason || undefined);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Stock « ${part.name} » ajusté (${delta > 0 ? `+${delta}` : delta}) → Nouveau stock : ${res.quantity}.`,
          targetSection: 'vouchers',
        });
      } else if (act.type === 'UPDATE_STOCK_PART') {
        const part = resolveStockPart(p);
        if (!part) throw new Error(`Pièce magasin « ${p.partRef || p.reference} » introuvable.`);
        const patch: Partial<StockPart> = {};
        if (p.name) patch.name = p.name;
        if (p.minQuantity !== undefined) patch.minQuantity = Number(p.minQuantity);
        if (p.unitCostFcfa !== undefined) patch.unitCostFcfa = Number(p.unitCostFcfa);
        if (p.location !== undefined) patch.location = p.location;
        if (p.supplierName || p.supplier) {
          const matchedSup = resolveSupplier({ supplierRef: p.supplierName || p.supplier });
          if (matchedSup) patch.supplierId = matchedSup.id;
        }
        await MaintProAPI.updateStockPart(part.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Fiche magasin « ${part.name} » mise à jour.`,
          targetSection: 'vouchers',
          entityRef: part.reference || part.name,
        });
      } else if (act.type === 'CREATE_MISSING_PART') {
        await MaintProAPI.createMissingPart({
          name: p.name,
          reference: p.reference || '',
          quantity: Number(p.quantity || 1),
          unitCostFcfa: Number(p.unitCostFcfa || 0),
          assetName: p.assetName || '',
          urgency: p.urgency || 'HAUTE',
          status: 'A_ACHETER',
          requestedDate: todayIso,
          supplier: p.supplier || '',
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Pièce manquante « ${p.name} » enregistrée.`,
          targetSection: 'vouchers',
        });
      } else if (act.type === 'UPDATE_MISSING_PART') {
        const mp = resolveMissingPart(p);
        if (!mp) throw new Error(`Pièce manquante « ${p.partRef} » introuvable.`);
        const patch: Partial<MissingPart> = {};
        if (p.status) patch.status = p.status;
        if (p.supplier !== undefined) patch.supplier = p.supplier;
        if (p.unitCostFcfa !== undefined) patch.unitCostFcfa = Number(p.unitCostFcfa);
        if (p.quantity !== undefined) patch.quantity = Number(p.quantity);
        if (p.urgency) patch.urgency = p.urgency;
        await MaintProAPI.updateMissingPart(mp.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Pièce manquante « ${mp.name} » mise à jour${p.status ? ` (${p.status})` : ''}.`,
          targetSection: 'vouchers',
        });
      } else if (act.type === 'CREATE_VOUCHER') {
        const linkedTask = p.taskRef ? resolveTask({ taskRef: p.taskRef }) : null;
        const linkedAsset = p.assetName ? resolveAsset({ assetName: p.assetName }) : null;
        const rawLines = Array.isArray(p.lines) ? p.lines : Array.isArray(p.items) ? p.items : [];
        const lines = rawLines.map((it: any, idx: number) => ({
          id: String(it?.id || `vl_${idx + 1}`),
          ref: String(it?.ref || it?.reference || '').slice(0, 48),
          designation: String(it?.designation || it?.name || 'Pièce').slice(0, 140),
          quantity: Math.max(1, Number(it?.quantity || 1)),
          unitPriceFcfa: Number(it?.unitPriceFcfa ?? it?.unitCostFcfa ?? 0),
        }));
        const res = await MaintProAPI.createVoucher({
          number: '',
          date: todayIso,
          mode: p.mode || 'NUMERIQUE',
          step: 'RECU',
          assetId: linkedAsset?.id,
          assetName: linkedAsset?.name || p.assetName || '',
          taskId: linkedTask?.id,
          operatorName: p.operatorName || p.requestedBy || displayName,
          technicianName: p.technicianName || p.requestedBy || displayName,
          caisseRecipient: p.caisseRecipient || p.cashierRecipient || '',
          lines,
          notes: [p.title && p.title !== 'Bon de sortie magasin' ? String(p.title) : '', p.notes || '']
            .filter(Boolean)
            .join(' — '),
        });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Bon de sortie ${res.number || ''} créé (étape REÇU).`,
          targetSection: 'vouchers',
          entityRef: res.number || res.id,
        });
      } else if (act.type === 'UPDATE_VOUCHER') {
        const voucher = resolveVoucher(p);
        if (!voucher) throw new Error(`Bon de sortie « ${p.voucherRef || p.number} » introuvable.`);
        const patch: Partial<MaintVoucher> = {};
        if (p.step) patch.step = p.step;
        if (p.caisseRecipient !== undefined || p.cashierRecipient !== undefined) {
          patch.caisseRecipient = String(p.caisseRecipient ?? p.cashierRecipient ?? '');
        }
        if (p.notes !== undefined) patch.notes = p.notes;
        await MaintProAPI.updateVoucher(voucher.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Bon ${voucher.number || voucher.assetName || voucher.id} mis à jour${p.step ? ` → ${p.step}` : ''}.`,
          targetSection: 'vouchers',
          entityRef: voucher.number || voucher.id,
        });
      } else if (act.type === 'CREATE_SUPPLIER') {
        const mergedNotes = [p.address ? `Adresse : ${p.address}` : '', p.notes || ''].filter(Boolean).join('\n');
        await MaintProAPI.createSupplier({
          name: p.name,
          category: p.category || 'Pièces détachées',
          contactName: p.contactName || '',
          phone: p.phone || '',
          email: p.email || '',
          leadTimeDays: Number(p.leadTimeDays || 3),
          contractRef: p.contractRef || '',
          notes: mergedNotes,
        });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Fournisseur « ${p.name} » ajouté.`,
          targetSection: 'suppliers',
          entityRef: p.name,
        });
      } else if (act.type === 'UPDATE_SUPPLIER') {
        const sup = resolveSupplier(p);
        if (!sup) throw new Error(`Fournisseur « ${p.supplierRef} » introuvable.`);
        const patch: Partial<MaintSupplier> = {};
        if (p.name) patch.name = p.name;
        if (p.category !== undefined) patch.category = p.category;
        if (p.contactName !== undefined) patch.contactName = p.contactName;
        if (p.phone !== undefined) patch.phone = p.phone;
        if (p.email !== undefined) patch.email = p.email;
        if (p.leadTimeDays !== undefined) patch.leadTimeDays = Number(p.leadTimeDays);
        if (p.contractRef !== undefined) patch.contractRef = p.contractRef;
        if (p.notes !== undefined) patch.notes = p.notes;
        await MaintProAPI.updateSupplier(sup.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Fournisseur « ${sup.name} » mis à jour.`,
          targetSection: 'suppliers',
        });

      // ======================================================================
      // 7. ÉQUIPE, FACTURATION & GED (6 actions)
      // ======================================================================
      } else if (act.type === 'CREATE_TEAM_MEMBER') {
        await MaintProAPI.createTeamMember({
          name: p.name,
          role: p.role || 'TECHNICIEN',
          specialty: p.specialty || 'Maintenance générale',
          phone: p.phone || '',
          email: p.email || '',
          presence: p.presence || 'PRESENT',
          hourlyRateFcfa: Number(p.hourlyRateFcfa || 0),
          skills: Array.isArray(p.skills) ? p.skills : [],
          certifications: Array.isArray(p.certifications) ? p.certifications : [],
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `${p.name} ajouté(e) dans l’équipe.`,
          targetSection: 'team',
        });
      } else if (act.type === 'UPDATE_TEAM_MEMBER') {
        const member = resolveTeamMember(p);
        if (!member) throw new Error(`Membre d'équipe « ${p.memberRef} » introuvable.`);
        const patch: Partial<TechnicianMember> = {};
        if (p.presence) patch.presence = p.presence;
        if (p.role) patch.role = p.role;
        if (p.specialty !== undefined) patch.specialty = p.specialty;
        if (p.phone !== undefined) patch.phone = p.phone;
        if (p.email !== undefined) patch.email = p.email;
        if (p.hourlyRateFcfa !== undefined) patch.hourlyRateFcfa = Number(p.hourlyRateFcfa);
        if (Array.isArray(p.skills)) patch.skills = p.skills;
        if (Array.isArray(p.certifications)) {
          // Fusion intelligente avec les habilitations existantes pour ne pas en écraser
          const merged = [...(member.certifications || [])];
          for (const c of p.certifications) {
            const idx = merged.findIndex((ex) => normKey(ex.name) === normKey(c.name));
            if (idx >= 0) merged[idx] = c;
            else merged.push(c);
          }
          patch.certifications = merged;
        }
        await MaintProAPI.updateTeamMember(member.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `${member.name} mis(e) à jour${p.presence ? ` (${p.presence})` : ''}.`,
          targetSection: 'team',
        });
      } else if (act.type === 'CREATE_BILLING_DOC') {
        const res = await MaintProAPI.createBillingDoc({
          type: p.type === 'FACTURE' ? 'FACTURE' : 'DEVIS',
          status: 'BROUILLON',
          number: '',
          date: p.date || todayIso,
          validUntil: p.validUntil || undefined,
          clientOrService: p.clientOrService || 'Service interne',
          contactPhone: p.contactPhone || '',
          assetName: p.assetName || '',
          subject: p.subject || 'Document importé',
          applyVat: Boolean(p.applyVat),
          vatRate: Number(p.vatRate ?? state.settings.defaultVatRate ?? 18),
          notes: p.notes || '',
          lines: Array.isArray(p.lines) ? p.lines : [],
        });
        createdBillingDocs.push({ id: res.id, number: res.number || '', subject: p.subject || '' });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Document ${res.number || ''} enregistré en Brouillon.`,
          targetSection: 'billing',
        });
      } else if (act.type === 'UPDATE_BILLING_DOC') {
        const doc = resolveBillingDoc(p);
        if (!doc) throw new Error(`Document comptable « ${p.docRef || p.number} » introuvable.`);
        if ((doc.status === 'PAYE' || doc.status === 'VALIDE') && p.lines) {
          throw new Error(`Le document ${doc.number} est verrouillé (${doc.status}) : ses lignes ne peuvent plus être modifiées.`);
        }
        const patch: Partial<BillingDocument> = {};
        if (p.status) patch.status = p.status;
        if (p.clientOrService !== undefined) patch.clientOrService = p.clientOrService;
        if (p.subject !== undefined) patch.subject = p.subject;
        if (p.applyVat !== undefined) patch.applyVat = Boolean(p.applyVat);
        if (p.vatRate !== undefined) patch.vatRate = Number(p.vatRate);
        if (p.validUntil) patch.validUntil = p.validUntil;
        if (Array.isArray(p.lines)) patch.lines = p.lines;
        if (p.notes !== undefined) patch.notes = p.notes;
        await MaintProAPI.updateBillingDoc(doc.id, patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Document ${doc.number} mis à jour${p.status ? ` → ${p.status}` : ''}.`,
          targetSection: 'billing',
        });
      } else if (act.type === 'CONVERT_QUOTE_TO_INVOICE') {
        const quote = resolveBillingDoc(p);
        if (!quote) throw new Error(`Devis « ${p.docRef || p.number} » introuvable.`);
        const res = await MaintProAPI.createBillingDoc({
          type: 'FACTURE',
          status: 'BROUILLON',
          number: '',
          date: todayIso,
          clientOrService: quote.clientOrService,
          contactPhone: quote.contactPhone || '',
          assetName: quote.assetName || '',
          subject: quote.subject,
          applyVat: quote.applyVat,
          vatRate: quote.vatRate,
          notes: `${quote.notes ? `${quote.notes}\n` : ''}Facture générée depuis le devis ${quote.number}.`,
          lines: (quote.lines || []).map((ln, idx) => ({ ...ln, id: `ln_${idx + 1}` })),
        });
        createdBillingDocs.push({ id: res.id, number: res.number || '', subject: quote.subject });
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `Devis ${quote.number} converti en Facture Brouillon ${res.number || ''}.`,
          targetSection: 'billing',
          entityRef: res.number || quote.number,
        });
      } else if (act.type === 'ARCHIVE_CHAT_ATTACHMENT_TO_GED') {
        const att = resolveChatAttachment(p.attachmentName, false);
        if (!att || !att.dataUrl) {
          throw new Error(
            'Fichier introuvable en mémoire locale (le document doit avoir été envoyé dans cette discussion).'
          );
        }
        const linkedAsset = p.assetName ? resolveAsset({ assetName: p.assetName }) : null;
        const linkedTask = p.taskRef ? resolveTask({ taskRef: p.taskRef }) : null;
        await MaintProAPI.uploadDocument({
          title: p.title || att.name,
          category: p.category || 'RAPPORT',
          assetId: linkedAsset?.id,
          assetName: linkedAsset?.name || p.assetName || undefined,
          taskId: linkedTask?.id,
          fileName: att.name,
          dataUrl: att.dataUrl,
          notes: p.notes || '',
        });
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Document « ${p.title || att.name} » classé dans la GED (${p.category || 'RAPPORT'}).`,
          targetSection: 'documents',
        });

      // ======================================================================
      // 8. PARAMÈTRES, PILOTAGE ÉCRAN & EXPORT EXCEL/CSV (3 actions)
      // ======================================================================
      } else if (act.type === 'UPDATE_SETTINGS') {
        const patch: Record<string, any> = {};
        if (p.workshopName) patch.workshopName = p.workshopName;
        if (p.chiefName) patch.chiefName = p.chiefName;
        if (p.companyName) patch.companyName = p.companyName;
        if (p.phone !== undefined) patch.phone = p.phone;
        if (p.address !== undefined) patch.address = p.address;
        if (p.annualBudgetFcfa !== undefined) patch.annualBudgetFcfa = Number(p.annualBudgetFcfa);
        if (p.defaultVatRate !== undefined) patch.defaultVatRate = Number(p.defaultVatRate);
        if (Array.isArray(p.categories)) patch.categories = p.categories;
        if (Array.isArray(p.hseChecklist)) patch.hseChecklist = p.hseChecklist;
        await MaintProAPI.updateSettings(patch);
        mutated = true;
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: 'Paramètres de l’atelier enregistrés.',
          targetSection: 'settings',
        });
      } else if (act.type === 'NAVIGATE_AND_FILTER') {
        const section = (p.section || 'dashboard') as MaintSection;
        onNavigate?.(section, {
          searchQuery: p.searchQuery || undefined,
          statusFilter: p.statusFilter || undefined,
        });
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Navigation vers « ${section} »${p.searchQuery ? ` (filtre : ${p.searchQuery})` : ''}.`,
          targetSection: section,
        });
      } else if (act.type === 'EXPORT_WORKSHOP_REPORT') {
        const reportKind = String(p.reportKind || 'full_summary');
        const format = p.format === 'csv' ? 'csv' : 'xlsx';
        const safeBaseName = String(p.title || `Rapport_MaintPro_${todayIso}`)
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 64);

        const wb = XLSX.utils.book_new();
        const addSheet = (sheetName: string, rowsData: Array<Record<string, any>>) => {
          const safeRows = rowsData.length > 0 ? rowsData : [{ Info: 'Aucune donnée enregistrée' }];
          const ws = XLSX.utils.json_to_sheet(safeRows);
          XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
        };

        if (reportKind === 'tasks' || reportKind === 'full_summary') {
          addSheet(
            'Ordres_de_Travail',
            state.tasks.map((t) => ({
              Numero: t.workOrderNumber || t.id,
              Date: t.scheduledDate,
              Echeance: t.dueDate || '',
              Equipement: t.assetName,
              Titre: t.title,
              Type: t.maintenanceType || 'CORRECTIF',
              Priorite: t.priority,
              Statut: t.status,
              Arret_min: t.downtimeMinutes || 0,
              Cout_estime_FCFA: t.estimatedCostFcfa || 0,
              Cout_pieces_FCFA: t.partsCostFcfa || 0,
              Cause_racine: t.rootCause || '',
            }))
          );
        }
        if (reportKind === 'assets' || reportKind === 'full_summary') {
          addSheet(
            'Equipements',
            state.assets.map((a) => ({
              Code: a.code,
              Nom: a.name,
              Categorie: a.category,
              Marque_Modele: a.brandModel || '',
              Localisation: a.location,
              Etat: a.status,
              Criticite: a.criticality,
              Preventif_jours: a.preventiveEveryDays,
            }))
          );
        }
        if (reportKind === 'stock' || reportKind === 'full_summary') {
          addSheet(
            'Stock_Magasin',
            state.stockParts.map((s) => ({
              Reference: s.reference,
              Designation: s.name,
              Categorie: s.category,
              Quantite: s.quantity,
              Seuil_min: s.minQuantity,
              Unite: s.unit,
              Prix_unitaire_FCFA: s.unitCostFcfa,
              Rayon: s.location,
            }))
          );
        }
        if (reportKind === 'billing' || reportKind === 'full_summary') {
          addSheet(
            'Devis_Factures',
            state.billingDocs.map((d) => {
              const ht = (d.lines || []).reduce((acc, l) => acc + l.quantity * l.unitPriceFcfa, 0);
              const ttc = d.applyVat ? Math.round(ht * (1 + (d.vatRate || 0) / 100)) : Math.round(ht);
              return {
                Numero: d.number,
                Type: d.type,
                Statut: d.status,
                Date: d.date,
                Client_Service: d.clientOrService,
                Objet: d.subject,
                Total_HT_FCFA: Math.round(ht),
                Total_TTC_FCFA: ttc,
              };
            })
          );
        }
        if (reportKind === 'team' || reportKind === 'full_summary') {
          addSheet(
            'Equipe',
            state.team.map((m) => ({
              Nom: m.name,
              Role: m.role,
              Specialite: m.specialty,
              Presence: m.presence,
              Telephone: m.phone || '',
              Taux_horaire_FCFA: m.hourlyRateFcfa || 0,
              Habilitations: (m.certifications || []).map((c) => `${c.name} (${c.expiresAt})`).join(' ; '),
            }))
          );
        }
        if (reportKind === 'workboard') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook);
          if (currentWb) {
            for (const sh of currentWb.sheets) {
              const rowsObj = sh.rows.map((r, idx) => {
                const obj: Record<string, any> = { N: idx + 1 };
                for (const col of sh.columns) {
                  if (!col.isRowIndex) obj[col.label] = r.cells[col.id] || '';
                }
                obj.Fait = r.done ? 'OUI' : 'NON';
                if (r.costFcfa) obj.Cout_FCFA = r.costFcfa;
                if (r.location) obj.Lieu = r.location;
                return obj;
              });
              addSheet(sh.tabLabel || 'Tableau', rowsObj);
            }
          } else {
            addSheet('Tableaux', [{ Info: 'Aucun tableau de suivi enregistré' }]);
          }
        }

        if (format === 'csv') {
          const firstSheet = wb.Sheets[wb.SheetNames[0]];
          const csvText = XLSX.utils.sheet_to_csv(firstSheet, { FS: ';' });
          const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
          triggerBrowserDownload(blob, `${safeBaseName}.csv`);
        } else {
          const outBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
          const blob = new Blob([outBytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
          triggerBrowserDownload(blob, `${safeBaseName}.xlsx`);
        }
        onToast?.(`Export ${safeBaseName}.${format} téléchargé.`);
        results.push({
          actionId: act.id,
          label: act.label,
          ok: true,
          detail: `Fichier « ${safeBaseName}.${format} » généré et téléchargé.`,
          targetSection: 'reports',
        });
      } else if (act.type === 'DELETE_WORKBOARD_ROWS') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook);
        if (!currentWb || currentWb.sheets.length === 0) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: 'Aucun tableau de suivi enregistré à modifier.',
            targetSection: 'workboards',
          });
        } else {
          const targetSheet = findTargetSheet(currentWb, p.sheetName);
          const requestedNums = new Set<number>(
            (Array.isArray(p.rowNumbers) ? p.rowNumbers : [])
              .map((n: any) => Math.floor(Number(n)))
              .filter((n: number) => Number.isFinite(n) && n >= 1)
          );
          const matchQuery = normLoose(p.matchText || p.searchText || '');
          const removedNums: number[] = [];

          const remainingRows = targetSheet.rows.filter((row, idx) => {
            const rowNumber = idx + 1;
            if (requestedNums.has(rowNumber)) {
              removedNums.push(rowNumber);
              return false;
            }
            if (matchQuery) {
              const rowHaystack = normLoose(
                `${Object.values(row.cells || {}).join(' ')} ${row.location || ''} ${row.costFcfa ?? ''}`
              );
              if (rowHaystack.includes(matchQuery)) {
                removedNums.push(rowNumber);
                return false;
              }
            }
            return true;
          });

          if (removedNums.length === 0) {
            results.push({
              actionId: act.id,
              type: act.type,
              label: act.label,
              ok: false,
              detail: `Aucune ligne correspondante trouvée dans « ${targetSheet.tabLabel} ».`,
              targetSection: 'workboards',
            });
          } else {
            let updatedSheet = renumberSheetRows({
              ...targetSheet,
              rows: remainingRows,
              updatedAt: new Date().toISOString(),
            });
            updatedSheet = autoComputeSheetPercentages(updatedSheet).sheet;
            let nextWb: WorkBoardsWorkbook = {
              ...currentWb,
              activeSheetId: targetSheet.id,
              sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? updatedSheet : s)),
            };
            if (p.syncToMonth !== false) {
              nextWb = syncWorkbookToMonthly(nextWb).workbook;
            }
            await MaintProAPI.saveWorkboards(nextWb);
            notifyWorkboardsUpdated();
            mutated = true;
            results.push({
              actionId: act.id,
              type: act.type,
              label: act.label,
              ok: true,
              detail: `${removedNums.length} ligne(s) supprimée(s) dans « ${targetSheet.tabLabel} » (n° ${removedNums.slice(0, 12).join(', ')}).`,
              targetSection: 'workboards',
              sheetName: targetSheet.tabLabel,
              rowNumbers: removedNums,
            });
          }
        }
      } else if (act.type === 'DELETE_WORKBOARD_SHEET') {
        const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
        const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook);
        if (!currentWb || currentWb.sheets.length <= 1) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: 'Impossible de supprimer le dernier onglet du classeur de suivi.',
            targetSection: 'workboards',
          });
        } else {
          const targetSheet = findTargetSheet(currentWb, p.sheetName || p.tabLabel);
          const remaining = currentWb.sheets.filter((s) => s.id !== targetSheet.id);
          if (remaining.length === currentWb.sheets.length || remaining.length === 0) {
            results.push({
              actionId: act.id,
              type: act.type,
              label: act.label,
              ok: false,
              detail: `Onglet « ${p.sheetName || 'cible'} » introuvable ou protégé.`,
              targetSection: 'workboards',
            });
          } else {
            let nextWb: WorkBoardsWorkbook = {
              ...currentWb,
              activeSheetId: currentWb.activeSheetId === targetSheet.id ? remaining[0].id : currentWb.activeSheetId,
              sheets: remaining,
            };
            nextWb = syncWorkbookToMonthly(nextWb).workbook;
            await MaintProAPI.saveWorkboards(nextWb);
            notifyWorkboardsUpdated();
            mutated = true;
            results.push({
              actionId: act.id,
              type: act.type,
              label: act.label,
              ok: true,
              detail: `Tableau « ${targetSheet.tabLabel} » supprimé définitivement.`,
              targetSection: 'workboards',
              sheetName: targetSheet.tabLabel,
            });
          }
        }
      } else if (act.type === 'DELETE_TASK') {
        const target = resolveTask(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Ordre de travail introuvable (${p.workOrderNumber || p.taskRef || p.taskId || 'non précisé'}).`,
            targetSection: 'schedule',
          });
        } else {
          await MaintProAPI.deleteTask(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Ordre de travail ${target.workOrderNumber || ''} « ${target.title} » supprimé.`.trim(),
            targetSection: 'schedule',
            entityRef: target.workOrderNumber || target.id,
          });
        }
      } else if (act.type === 'CLEAR_DAY_TASKS') {
        const dateIso = String(p.date || todayIso).slice(0, 10);
        const mode = p.mode === 'COMPLETED_ONLY' || p.mode === 'PENDING_ONLY' ? p.mode : 'ALL';
        const resClear = await MaintProAPI.clearDayTasks(dateIso, mode);
        mutated = true;
        results.push({
          actionId: act.id,
          type: act.type,
          label: act.label,
          ok: true,
          detail: `${resClear?.deletedCount ?? 0} ordre(s) de travail supprimé(s) pour le ${dateIso}.`,
          targetSection: 'schedule',
        });
      } else if (act.type === 'DELETE_REQUEST') {
        const target = resolveRequest(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Demande d’intervention introuvable (${p.requestNumber || p.requestRef || p.requestId || 'non précisée'}).`,
            targetSection: 'requests',
          });
        } else {
          await MaintProAPI.deleteRequest(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Demande ${target.number} « ${target.title} » supprimée.`,
            targetSection: 'requests',
            entityRef: target.number,
          });
        }
      } else if (act.type === 'DELETE_PM_PLAN') {
        const target = resolvePmPlan(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Plan préventif introuvable (${p.code || p.planRef || p.planId || 'non précisé'}).`,
            targetSection: 'preventive',
          });
        } else {
          await MaintProAPI.deletePmPlan(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Plan préventif ${target.code} « ${target.title} » supprimé.`,
            targetSection: 'preventive',
            entityRef: target.code,
          });
        }
      } else if (act.type === 'DELETE_INSPECTION') {
        const target = resolveInspection(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Inspection introuvable (${p.code || p.inspRef || p.inspectionId || 'non précisée'}).`,
            targetSection: 'inspections',
          });
        } else {
          await MaintProAPI.deleteInspection(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Inspection ${target.code} « ${target.title} » supprimée.`,
            targetSection: 'inspections',
            entityRef: target.code,
          });
        }
      } else if (act.type === 'DELETE_ASSET') {
        const target = resolveAsset(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Équipement introuvable (${p.code || p.assetRef || p.assetId || 'non précisé'}).`,
            targetSection: 'assets',
          });
        } else {
          await MaintProAPI.deleteAsset(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Équipement ${target.code} « ${target.name} » supprimé du parc.`,
            targetSection: 'assets',
            entityRef: target.code,
          });
        }
      } else if (act.type === 'DELETE_SITE') {
        const target = resolveSite(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Site/zone introuvable (${p.code || p.siteRef || p.siteId || 'non précisé'}).`,
            targetSection: 'sites',
          });
        } else {
          await MaintProAPI.deleteSite(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Site ${target.code} « ${target.name} » supprimé.`,
            targetSection: 'sites',
            entityRef: target.code,
          });
        }
      } else if (act.type === 'DELETE_STOCK_PART') {
        const target = resolveStockPart(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Article de stock introuvable (${p.reference || p.partRef || p.stockPartId || 'non précisé'}).`,
            targetSection: 'vouchers',
          });
        } else {
          await MaintProAPI.deleteStockPart(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Article de stock ${target.reference} « ${target.name} » supprimé.`,
            targetSection: 'vouchers',
            entityRef: target.reference,
          });
        }
      } else if (act.type === 'DELETE_MISSING_PART') {
        const target = resolveMissingPart(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Pièce manquante introuvable (${p.reference || p.partRef || p.missingPartId || 'non précisée'}).`,
            targetSection: 'vouchers',
          });
        } else {
          await MaintProAPI.deleteMissingPart(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Pièce manquante « ${target.name} » supprimée.`,
            targetSection: 'vouchers',
            entityRef: target.reference || target.id,
          });
        }
      } else if (act.type === 'DELETE_VOUCHER') {
        const target = resolveVoucher(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Bon d’achat/sortie introuvable (${p.number || p.voucherRef || p.voucherId || 'non précisé'}).`,
            targetSection: 'vouchers',
          });
        } else {
          await MaintProAPI.deleteVoucher(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Bon ${target.number} supprimé.`,
            targetSection: 'vouchers',
            entityRef: target.number,
          });
        }
      } else if (act.type === 'DELETE_SUPPLIER') {
        const target = resolveSupplier(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Fournisseur introuvable (${p.supplierRef || p.name || p.supplierId || 'non précisé'}).`,
            targetSection: 'suppliers',
          });
        } else {
          await MaintProAPI.deleteSupplier(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Fournisseur « ${target.name} » supprimé.`,
            targetSection: 'suppliers',
            entityRef: target.name,
          });
        }
      } else if (act.type === 'DELETE_TEAM_MEMBER') {
        const target = resolveTeamMember(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Membre d’équipe introuvable (${p.memberRef || p.name || p.memberId || 'non précisé'}).`,
            targetSection: 'team',
          });
        } else {
          await MaintProAPI.deleteTeamMember(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Membre « ${target.name} » supprimé de l’équipe.`,
            targetSection: 'team',
            entityRef: target.name,
          });
        }
      } else if (act.type === 'DELETE_BILLING_DOC') {
        const target = resolveBillingDoc(p);
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Document devis/facture introuvable (${p.number || p.docRef || p.docId || 'non précisé'}).`,
            targetSection: 'billing',
          });
        } else if (target.status === 'PAYE') {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Suppression bloquée par sécurité comptable : le document ${target.number} est déjà au statut PAYÉ.`,
            targetSection: 'billing',
            entityRef: target.number,
          });
        } else {
          await MaintProAPI.deleteBillingDoc(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Document ${target.number} « ${target.subject} » supprimé.`,
            targetSection: 'billing',
            entityRef: target.number,
          });
        }
      } else if (act.type === 'DELETE_DOCUMENT') {
        const idRaw = String(p.documentId || '').trim();
        const refAll = normKey(p.docRef || p.title || p.fileName);
        const target =
          state.documents.find((d) => {
            if (idRaw && d.id === idRaw) return true;
            if (refAll) {
              if (normKey(d.title).includes(refAll) || refAll.includes(normKey(d.title))) return true;
              if (normKey(d.fileName).includes(refAll) || refAll.includes(normKey(d.fileName))) return true;
            }
            return false;
          }) || null;
        if (!target) {
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: false,
            detail: `Document GED introuvable (${p.docRef || p.title || p.documentId || 'non précisé'}).`,
            targetSection: 'documents',
          });
        } else {
          await MaintProAPI.deleteDocument(target.id);
          mutated = true;
          results.push({
            actionId: act.id,
            type: act.type,
            label: act.label,
            ok: true,
            detail: `Document GED « ${target.title} » supprimé.`,
            targetSection: 'documents',
            entityRef: target.title,
          });
        }
      } else {
        results.push({
          actionId: act.id,
          label: act.label,
          ok: false,
          detail: `Type d’action non reconnu (${act.type}).`,
          targetSection: act.targetSection,
        });
      }
    } catch (err: any) {
      results.push({
        actionId: act.id,
        label: act.label,
        ok: false,
        detail: err?.message || 'Erreur lors de l’enregistrement.',
        targetSection: act.targetSection,
      });
    }
  }

  if (mutated) {
    await onRefreshState();
  }
  return results;
}
