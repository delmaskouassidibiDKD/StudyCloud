/**
 * StudyCloud — Module de Monétisation Multi-Applications & Par Fonctionnalités
 *
 * Étend le socle Paystack (`paystackBilling.ts`) sans aucune régression :
 * 1. Catalogue unifié & extensible (`monetized_apps`) synchronisé avec toutes les apps StudyCloud & IA.
 * 2. Monétisation à 2 niveaux :
 *    - Niveau Application (`target_scope = 'app_full'`) : paiement fixe permanent ou abonnement récurrent.
 *    - Niveau Fonctionnalité interne (`app_monetized_features` + `target_scope = 'feature_pack'`).
 * 3. Portée de facturation configurable par application (`billing_scope = 'user' | 'organization'`) :
 *    en mode `organization`, le créateur de l'espace/entreprise paie pour toute son équipe (ex. Axio).
 * 4. Contrôle d'accès 100 % serveur + conservation intégrale des données à l'expiration.
 * 5. API Admin complète (`/api/admin/billing/monetized-apps/*`) sécurisée par `X-Admin-Key`
 *    ou session Super-Admin vérifiée côté serveur.
 */

export type AppBillingScope = 'user' | 'organization';
export type PlanTargetScope = 'app_full' | 'feature_pack';
export type FeatureAccessMode = 'free' | 'included_in_app_plan' | 'paid_addon';

export interface MonetizedFeatureRecord {
  id: string;
  app_key: string;
  feature_key: string;
  name: string;
  description: string;
  access_mode: FeatureAccessMode;
  is_active: number;
  sort_order: number;
}

export interface EvaluatedFeatureAccess {
  feature_key: string;
  name: string;
  description: string;
  access_mode: FeatureAccessMode;
  unlocked: boolean;
  status: 'free' | 'active' | 'trial' | 'grace' | 'expired' | 'locked';
  reason?: string;
  expires_at: string | null;
  covered_by_organization?: boolean;
  unlocking_plan_ids: string[];
}

export interface OrganizationCoverageInfo {
  coveredByOrganization: boolean;
  coveredByOwnerId: string | null;
  coveredByOrgName: string | null;
  organizationBillingRequired: boolean;
}

export interface AppAndFeaturesAccessResult {
  allowed: boolean;
  isPaidApp: boolean;
  billingScope: AppBillingScope;
  status: 'free' | 'active' | 'trial' | 'grace' | 'expired' | 'revoked' | 'none';
  reason?: string;
  app: any | null;
  entitlement: any | null;
  canStartTrial: boolean;
  daysRemaining: number | null;
  coveredByOrganization: boolean;
  coveredByOwnerId?: string | null;
  coveredByOrgName?: string | null;
  organizationName?: string | null;
  organizationBillingRequired?: boolean;
  features: EvaluatedFeatureAccess[];
  unlockedFeatures: string[];
}

export interface AppMonetizationSeed {
  app_key: string;
  name: string;
  icon: string;
  description: string;
  category: string;
  billing_scope: AppBillingScope;
  sort_order: number;
  default_features: Array<{
    feature_key: string;
    name: string;
    description: string;
    access_mode: FeatureAccessMode;
  }>;
}

/**
 * Catalogue unifié des applications StudyCloud & IA.
 * Toute application est initialisée en mode GRATUIT (`is_paid = 0`) par défaut
 * afin de ne jamais perturber les utilisateurs tant que l'admin n'active pas la monétisation.
 */
export const STUDYCLOUD_UNIFIED_APPS_CATALOG: AppMonetizationSeed[] = [
  {
    app_key: 'moyennes',
    name: 'NoteFlow (Gestion Scolaire & Moyennes)',
    icon: 'NF',
    description:
      'Gestion complète des écoles, classes, trimestres, relevés de notes, moyennes générales automatiques, exports PDF/Word/Excel et Assistant Delmas.',
    category: 'productivite',
    billing_scope: 'user',
    sort_order: 1,
    default_features: [
      {
        feature_key: 'noteflow_exports_pro',
        name: 'Exports Bulletins PDF / Excel Avancés',
        description: 'Génération illimitée de bulletins officiels, PV de conseils et exports Excel multi-classes.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'noteflow_assistant_delmas',
        name: 'Assistant IA Delmas (NoteFlow)',
        description: 'Saisie vocale/intelligente des notes, appréciations automatiques et analyses de classe.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'noteflow_multi_ecoles',
        name: 'Gestion Multi-Établissements',
        description: 'Pilotez plusieurs établissements scolaires et archives annuelles depuis un seul compte.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'maintpro',
    name: 'MaintPro (GMAO & Atelier)',
    icon: 'MP',
    description:
      'GMAO industrielle complète : parc équipements, QR codes, DI/OT, préventif, magasin, tableaux de suivi analytiques et IA Maintenance.',
    category: 'entreprise',
    billing_scope: 'organization',
    sort_order: 2,
    default_features: [
      {
        feature_key: 'maintpro_ia_maintenance',
        name: 'IA Maintenance & Diagnostic Pannes',
        description: 'Analyse intelligente des pannes récurrentes, recommandations préventives et calculs KPI automatiques.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'maintpro_tableaux_analytiques',
        name: 'Tableaux de Suivi & Courbes Mensuelles',
        description: 'Suivi hebdomadaire/mensuel avancé, courbes comparatives et historisation complète.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'maintpro_exports_audit',
        name: 'Exports Rapports & Audits Pro',
        description: 'Exports PDF/Excel des ordres de travail, fiches équipements et bilans de maintenance.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'axio',
    name: 'Axio (Gestion Entreprise & RH)',
    icon: 'AX',
    description:
      "Pilotage complet d'entreprise : personnel, sections, présences, annonces internes, paie, coffre-fort fichiers et assistant IA RH.",
    category: 'entreprise',
    billing_scope: 'organization',
    sort_order: 3,
    default_features: [
      {
        feature_key: 'axio_ia_assistant',
        name: 'Assistant IA Axio RH',
        description: 'Rédaction assistée de notes de service, analyses RH et réponses instantanées sur vos dossiers.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'axio_paie_exports',
        name: 'Module Paie & Exports Comptables',
        description: 'Préparation des fiches de paie, primes, retenues et exports mensuels structurés.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'axio_multi_sections',
        name: 'Sections & Équipes Illimitées',
        description: 'Déploiement multi-départements avec permissions granulaires par responsable.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'drive_pro',
    name: 'Espace Cloud Pro',
    icon: 'CP',
    description:
      'Espace de travail cloud avancé : dossiers collaboratifs, partage sécurisé, gestion des versions et organisation professionnelle.',
    category: 'cloud',
    billing_scope: 'user',
    sort_order: 4,
    default_features: [
      {
        feature_key: 'drive_pro_partage_equipe',
        name: 'Partage Équipe & Permissions Avancées',
        description: 'Liens protégés par expiration, permissions fines et suivi des accès.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'drive_pro_corbeille_etendue',
        name: 'Récupération & Historique Étendu',
        description: 'Conservation prolongée et restauration rapide de vos documents importants.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'clipchat',
    name: 'ClipChat (Messagerie & Collaboration)',
    icon: 'CC',
    description:
      'Messagerie instantanée StudyCloud : discussions directes, groupes de travail, appels et échanges de fichiers en temps réel.',
    category: 'productivite',
    billing_scope: 'user',
    sort_order: 5,
    default_features: [
      {
        feature_key: 'clipchat_groupes_pro',
        name: 'Groupes Professionnels Illimités',
        description: 'Création de salons d’équipe avancés avec modération et partage rapide.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'studymarket',
    name: 'StudyMarket (Boutiques & Publicités)',
    icon: 'SM',
    description:
      'Place de marché StudyCloud : boutiques vendeurs, produits sponsorisés, bannières carrousel et Carte Pub Visa.',
    category: 'commerce',
    billing_scope: 'user',
    sort_order: 6,
    default_features: [
      {
        feature_key: 'studymarket_boost_pro',
        name: 'Campagnes Boost & Produits Sponsorisés',
        description: 'Mise en avant prioritaire de votre boutique et de vos produits sur StudyMarket.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'red_robot',
    name: 'Applications IA & Studio IA',
    icon: 'IA',
    description:
      'Suite d’outils d’intelligence artificielle : générateurs IA, création d’applications et assistants spécialisés StudyCloud.',
    category: 'ia',
    billing_scope: 'user',
    sort_order: 7,
    default_features: [
      {
        feature_key: 'ia_studio_projets_illimites',
        name: 'Projets Studio IA Illimités',
        description: 'Création, publication et exportation sans limite de vos mini-applications IA.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'ia_modeles_avances',
        name: 'Accès Modèles IA Prioritaires',
        description: 'Accès prioritaire aux modèles IA haute précision et aux analyses multimodales.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'studyspace',
    name: 'StudySpace (Espace d’Étude & IA)',
    icon: 'SS',
    description:
      'Espace d’apprentissage interactif : lecture de documents, résumés intelligents, fiches de révision et quiz IA.',
    category: 'ia',
    billing_scope: 'user',
    sort_order: 8,
    default_features: [
      {
        feature_key: 'studyspace_quiz_illimites',
        name: 'Quiz & Fiches de Révision IA Illimités',
        description: 'Génération illimitée de quiz chronométrés et synthèses personnalisées à partir de vos cours.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'lava_pressing',
    name: 'Lava Pressing (Gestion Pressing & Boutique)',
    icon: 'LP',
    description:
      'Plateforme commerciale complète de gestion de pressing, blanchisserie, commandes, caisse, boutique, QR Codes et espace client dédié.',
    category: 'pro',
    billing_scope: 'organization',
    sort_order: 9,
    default_features: [
      {
        feature_key: 'lava_pressing_portail_client',
        name: 'Portail Client Personnalisable & QR Codes',
        description: 'Site public aux couleurs de votre pressing, liens d’activation uniques et suivi temps réel des vêtements.',
        access_mode: 'included_in_app_plan',
      },
      {
        feature_key: 'lava_pressing_boutique_caisse',
        name: 'Boutique POS, Stocks & Clôture de Caisse',
        description: 'Caisse journalière espèces/numérique, ventes boutique, alertes stock et rapports financiers exportables.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
  {
    app_key: 'plume_studio',
    name: 'Plume Studio (Rapports, E-books & Documents IA)',
    icon: 'PL',
    description:
      'Studio éditorial IA tout-en-un : rédaction de rapports de stage, mémoires, e-books, CV, certificats, romans et devis avec 50 modèles et export PDF/Word.',
    category: 'ia',
    billing_scope: 'user',
    sort_order: 10,
    default_features: [
      {
        feature_key: 'plume_studio_export_pro',
        name: 'Export PDF/Word Haute Qualité & Versions Illimitées',
        description: 'Génération IA complète, 50 couvertures professionnelles, versioning cloud et exportation PDF/DOCX prête à imprimer.',
        access_mode: 'included_in_app_plan',
      },
    ],
  },
];

const initializedMonetizationDbs = new WeakSet<object>();

export function sanitizeSlugKey(raw: unknown, maxLen = 64): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

export function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => sanitizeSlugKey(v)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => sanitizeSlugKey(v)).filter(Boolean);
      }
    } catch {
      // Fallback comma-separated
      return raw
        .split(',')
        .map((v) => sanitizeSlugKey(v))
        .filter(Boolean);
    }
  }
  return [];
}

/**
 * Initialise et migre sans perte les tables de monétisation d'applications et de fonctionnalités.
 */
export async function ensureAppMonetizationSchema(db: any, forceResync = false): Promise<void> {
  if (!db) return;
  if (initializedMonetizationDbs.has(db) && !forceResync) return;

  // 1. Colonnes additionnelles sur monetized_apps
  for (const sql of [
    "ALTER TABLE monetized_apps ADD COLUMN billing_scope TEXT DEFAULT 'user'",
    "ALTER TABLE monetized_apps ADD COLUMN category TEXT DEFAULT 'application'",
    "ALTER TABLE monetized_apps ADD COLUMN source_catalog TEXT DEFAULT 'studycloud'",
    "ALTER TABLE monetized_apps ADD COLUMN accent_color TEXT DEFAULT '#FF6D29'",
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {
      // Déjà migré
    }
  }

  // 2. Colonnes additionnelles sur app_subscription_plans (cartes niveau App OU niveau Fonctionnalité)
  for (const sql of [
    "ALTER TABLE app_subscription_plans ADD COLUMN target_scope TEXT DEFAULT 'app_full'",
    "ALTER TABLE app_subscription_plans ADD COLUMN included_feature_keys TEXT DEFAULT '[]'",
    "ALTER TABLE app_subscription_plans ADD COLUMN pricing_model TEXT DEFAULT 'subscription'",
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {
      // Déjà migré
    }
  }

  // 3. Table des fonctionnalités monétisables par application
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_monetized_features (
        id TEXT PRIMARY KEY,
        app_key TEXT NOT NULL,
        feature_key TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        access_mode TEXT DEFAULT 'included_in_app_plan',
        is_active INTEGER DEFAULT 1,
        sort_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(app_key, feature_key)
      )`
    )
    .run()
    .catch(() => {});

  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_app_monetized_features_app ON app_monetized_features(app_key, is_active, sort_order)'
    )
    .run()
    .catch(() => {});

  // 4. Table des droits individuels par fonctionnalité débloquée
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS user_feature_entitlements (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        app_key TEXT NOT NULL,
        feature_key TEXT NOT NULL,
        plan_id TEXT DEFAULT '',
        plan_name TEXT DEFAULT '',
        status TEXT DEFAULT 'active',
        access_type TEXT DEFAULT 'manual',
        starts_at TEXT DEFAULT CURRENT_TIMESTAMP,
        expires_at TEXT DEFAULT NULL,
        grace_until TEXT DEFAULT NULL,
        last_transaction_ref TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, app_key, feature_key)
      )`
    )
    .run()
    .catch(() => {});

  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_user_feat_ent_uid ON user_feature_entitlements(user_id, app_key, status)'
    )
    .run()
    .catch(() => {});

  // 5. Seed idempotent du catalogue unifié StudyCloud
  for (const seed of STUDYCLOUD_UNIFIED_APPS_CATALOG) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO monetized_apps (
           app_key, name, icon, description, is_paid, trial_days, grace_period_days,
           is_active, sort_order, billing_scope, category, source_catalog
         ) VALUES (?, ?, ?, ?, 0, 0, 5, 1, ?, ?, ?, 'studycloud')`
      )
      .bind(
        seed.app_key,
        seed.name,
        seed.icon,
        seed.description,
        seed.sort_order,
        seed.billing_scope,
        seed.category
      )
      .run()
      .catch(() => {});

    // Mettre à jour category / billing_scope uniquement si encore par défaut vide
    await db
      .prepare(
        `UPDATE monetized_apps
         SET category = CASE WHEN COALESCE(category, '') IN ('', 'application') THEN ? ELSE category END,
             billing_scope = CASE WHEN COALESCE(billing_scope, '') = '' THEN ? ELSE billing_scope END
         WHERE app_key = ?`
      )
      .bind(seed.category, seed.billing_scope, seed.app_key)
      .run()
      .catch(() => {});

    for (let i = 0; i < seed.default_features.length; i++) {
      const feat = seed.default_features[i];
      await db
        .prepare(
          `INSERT OR IGNORE INTO app_monetized_features (
             id, app_key, feature_key, name, description, access_mode, is_active, sort_order
           ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(
          `feat_${seed.app_key}_${feat.feature_key}`,
          seed.app_key,
          feat.feature_key,
          feat.name,
          feat.description,
          feat.access_mode,
          i + 1
        )
        .run()
        .catch(() => {});
    }
  }

  // 6. Synchronisation dynamique avec d'éventuelles applications enregistrées dans le catalogue "Applications IA"
  await syncDynamicAiAppsCatalog(db);

  initializedMonetizationDbs.add(db);
}

/**
 * Miroir automatique : si la base D1 possède une table d'applications IA (`ai_apps`, `ai_applications`
 * ou `studycloud_ai_apps`), chaque nouvelle application ajoutée y est automatiquement reflétée
 * dans `monetized_apps` en mode gratuit par défaut (prête à être monétisée).
 */
export async function syncDynamicAiAppsCatalog(db: any): Promise<number> {
  if (!db) return 0;
  let synced = 0;
  try {
    const tablesRes = await db
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name IN ('ai_apps', 'ai_applications', 'studycloud_ai_apps', 'custom_ai_apps')`
      )
      .all()
      .catch(() => ({ results: [] }));

    for (const t of tablesRes.results || []) {
      const tableName = String(t.name || '').trim();
      if (!/^[a-z0-9_]+$/i.test(tableName)) continue;
      const rows = await db
        .prepare(`SELECT * FROM ${tableName} LIMIT 200`)
        .all()
        .catch(() => ({ results: [] }));

      for (const row of rows.results || []) {
        const rawKey = row.app_key || row.slug || row.key || row.id;
        const appKey = sanitizeSlugKey(rawKey);
        if (!appKey) continue;
        const appName = String(row.name || row.title || appKey).trim().slice(0, 100);
        const appDesc = String(row.description || row.subtitle || '').trim().slice(0, 400);
        const appIcon = String(row.icon || 'IA').trim().slice(0, 12);
        const res = await db
          .prepare(
            `INSERT OR IGNORE INTO monetized_apps (
               app_key, name, icon, description, is_paid, trial_days, grace_period_days,
               is_active, sort_order, billing_scope, category, source_catalog
             ) VALUES (?, ?, ?, ?, 0, 0, 5, 1, 50, 'user', 'ia', 'ai_apps')`
          )
          .bind(appKey, appName, appIcon, appDesc)
          .run()
          .catch(() => null);
        if (res?.meta?.changes) synced += Number(res.meta.changes);
      }
    }
  } catch {
    // Non-bloquant
  }
  return synced;
}

/**
 * Résout le créateur / propriétaire d'organisation qui couvre `userId` pour une application
 * configurée en portée `billing_scope = 'organization'` (ex. Axio, MaintPro, NoteFlow Écoles).
 */
export async function resolveOrganizationOwnerForUser(
  db: any,
  userId: string,
  appKey: string,
  orgIdHint?: string | null
): Promise<{ ownerUserId: string | null; orgName: string | null }> {
  const uid = String(userId || '').trim();
  const cleanKey = sanitizeSlugKey(appKey);
  if (!uid || !cleanKey) return { ownerUserId: null, orgName: null };

  // 1. Axio (StudyHR) : table shr_organizations + shr_members / shr_employees
  if (cleanKey === 'axio' || cleanKey === 'studyhr') {
    if (orgIdHint) {
      const org: any = await db
        .prepare('SELECT id, name, owner_user_id FROM shr_organizations WHERE id = ? LIMIT 1')
        .bind(String(orgIdHint).trim())
        .first()
        .catch(() => null);
      if (org?.owner_user_id && String(org.owner_user_id) !== uid) {
        return { ownerUserId: String(org.owner_user_id), orgName: String(org.name || 'Entreprise Axio') };
      }
    }
    // Rechercher via appartenance membre (`shr_memberships` avec `tenant_id`)
    const memberOrg: any = await db
      .prepare(
        `SELECT o.owner_user_id, o.name
         FROM shr_memberships m
         INNER JOIN shr_organizations o ON o.id = m.tenant_id
         WHERE m.user_id = ? AND COALESCE(m.status, 'active') = 'active'
           AND o.owner_user_id IS NOT NULL AND o.owner_user_id != ?
         LIMIT 1`
      )
      .bind(uid, uid)
      .first()
      .catch(() => null);
    if (memberOrg?.owner_user_id) {
      return {
        ownerUserId: String(memberOrg.owner_user_id),
        orgName: String(memberOrg.name || 'Entreprise Axio'),
      };
    }
    const empOrg: any = await db
      .prepare(
        `SELECT o.owner_user_id, o.name
         FROM shr_employees e
         INNER JOIN shr_organizations o ON o.id = e.tenant_id
         WHERE e.user_id = ? AND o.owner_user_id IS NOT NULL AND o.owner_user_id != ?
         LIMIT 1`
      )
      .bind(uid, uid)
      .first()
      .catch(() => null);
    if (empOrg?.owner_user_id) {
      return {
        ownerUserId: String(empOrg.owner_user_id),
        orgName: String(empOrg.name || 'Entreprise Axio'),
      };
    }
  }

  // 2. MaintPro : espace collaboratif si présent
  if (cleanKey === 'maintpro') {
    const mpOrg: any = await db
      .prepare(
        `SELECT w.owner_user_id, w.name
         FROM mp_workspace_members m
         INNER JOIN mp_workspaces w ON w.id = m.workspace_id
         WHERE m.user_id = ? AND w.owner_user_id IS NOT NULL AND w.owner_user_id != ?
         LIMIT 1`
      )
      .bind(uid, uid)
      .first()
      .catch(() => null);
    if (mpOrg?.owner_user_id) {
      return {
        ownerUserId: String(mpOrg.owner_user_id),
        orgName: String(mpOrg.name || 'Atelier MaintPro'),
      };
    }
  }

  // 3. NoteFlow Écoles : collaboration établissement si présente
  if (cleanKey === 'moyennes' || cleanKey === 'noteflow') {
    const nfSchool: any = await db
      .prepare(
        `SELECT s.owner_user_id, s.name
         FROM teacher_school_members m
         INNER JOIN teacher_schools s ON s.id = m.school_id
         WHERE m.user_id = ? AND s.owner_user_id IS NOT NULL AND s.owner_user_id != ?
         LIMIT 1`
      )
      .bind(uid, uid)
      .first()
      .catch(() => null);
    if (nfSchool?.owner_user_id) {
      return {
        ownerUserId: String(nfSchool.owner_user_id),
        orgName: String(nfSchool.name || 'Établissement NoteFlow'),
      };
    }
  }

  return { ownerUserId: null, orgName: null };
}

function isEntitlementRowCurrentlyValid(
  ent: any,
  graceDays: number,
  nowMs: number
): { valid: boolean; status: 'active' | 'trial' | 'grace' | 'expired' | 'revoked'; daysRemaining: number | null } {
  if (!ent) return { valid: false, status: 'expired', daysRemaining: 0 };
  if (ent.status === 'revoked') return { valid: false, status: 'revoked', daysRemaining: 0 };

  if (!ent.expires_at || ent.access_type === 'infinite') {
    const activeOk = ent.status === 'active' || ent.status === 'trial';
    return {
      valid: activeOk,
      status: activeOk ? (ent.status === 'trial' ? 'trial' : 'active') : 'expired',
      daysRemaining: null,
    };
  }

  const expiresMs = Date.parse(ent.expires_at);
  if (Number.isFinite(expiresMs) && expiresMs > nowMs) {
    const daysRemaining = Math.max(1, Math.ceil((expiresMs - nowMs) / (24 * 60 * 60 * 1000)));
    return {
      valid: true,
      status: ent.status === 'trial' ? 'trial' : 'active',
      daysRemaining,
    };
  }

  if (ent.status !== 'trial' && graceDays > 0 && Number.isFinite(expiresMs)) {
    const graceEndMs = ent.grace_until
      ? Date.parse(ent.grace_until)
      : expiresMs + graceDays * 24 * 60 * 60 * 1000;
    if (Number.isFinite(graceEndMs) && graceEndMs > nowMs) {
      const daysRemaining = Math.max(1, Math.ceil((graceEndMs - nowMs) / (24 * 60 * 60 * 1000)));
      return { valid: true, status: 'grace', daysRemaining };
    }
  }

  return { valid: false, status: 'expired', daysRemaining: 0 };
}

/**
 * Évalue de façon complète et 100 % côté serveur l'accès d'un utilisateur à une application
 * ET à chacune de ses fonctionnalités internes, en incluant :
 * - Statut Gratuit / Payant de l'application
 * - Essai gratuit configurable (1 fois par compte)
 * - Héritage automatique Créateur / Entreprise lorsque `billing_scope = 'organization'`
 * - Déblocage par carte complète (`app_full`) OU par carte d'option (`feature_pack`)
 * - Conservation intégrale des données en cas d'expiration
 */
export async function evaluateAppAndFeaturesAccess(
  db: any,
  userId: string,
  appKey: string,
  opts?: { nowMs?: number; orgIdHint?: string | null }
): Promise<AppAndFeaturesAccessResult> {
  await ensureAppMonetizationSchema(db);
  const nowMs = opts?.nowMs ?? Date.now();
  const cleanKey = sanitizeSlugKey(appKey);
  const uid = String(userId || '').trim();

  const app: any = await db
    .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
    .bind(cleanKey)
    .first()
    .catch(() => null);

  const billingScope: AppBillingScope =
    String(app?.billing_scope || 'user').toLowerCase() === 'organization' ? 'organization' : 'user';
  const isPaidApp = Boolean(app && Number(app.is_paid) === 1);
  const trialDays = Math.max(0, Number(app?.trial_days) || 0);
  const graceDays = Math.max(0, Number(app?.grace_period_days) || 0);

  // Charger les plans et fonctionnalités actives de l'application
  const [plansRes, featuresRes] = await Promise.all([
    db
      .prepare(
        'SELECT * FROM app_subscription_plans WHERE app_key = ? AND is_active = 1 ORDER BY sort_order ASC, created_at ASC'
      )
      .bind(cleanKey)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(
        'SELECT * FROM app_monetized_features WHERE app_key = ? AND is_active = 1 ORDER BY sort_order ASC, created_at ASC'
      )
      .bind(cleanKey)
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const activePlans: any[] = plansRes.results || [];
  const featureDefs: MonetizedFeatureRecord[] = (featuresRes.results || []) as MonetizedFeatureRecord[];

  // 1. Évaluer l'accès niveau Application (personnel puis héritage organisation si applicable)
  let ownAppEnt: any = null;
  if (uid) {
    ownAppEnt = await db
      .prepare('SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1')
      .bind(uid, cleanKey)
      .first()
      .catch(() => null);
  }

  let effectiveAppAllowed = !isPaidApp;
  let effectiveAppStatus: AppAndFeaturesAccessResult['status'] = isPaidApp ? 'none' : 'free';
  let effectiveAppEnt: any = ownAppEnt;
  let effectiveDaysRemaining: number | null = null;
  let effectiveReason: string | undefined;
  let canStartTrial = isPaidApp && !ownAppEnt && trialDays > 0;
  let coveredByOrganization = false;
  let coveredByOwnerId: string | null = null;
  let coveredByOrgName: string | null = null;
  let organizationBillingRequired = false;

  if (ownAppEnt) {
    const check = isEntitlementRowCurrentlyValid(ownAppEnt, graceDays, nowMs);
    if (check.valid) {
      effectiveAppAllowed = true;
      effectiveAppStatus = check.status;
      effectiveDaysRemaining = check.daysRemaining;
      canStartTrial = false;
      if (check.status === 'grace') {
        effectiveReason = `Période de grâce active (${check.daysRemaining} jour(s) restant(s) pour renouveler).`;
      }
    } else if (isPaidApp) {
      effectiveAppAllowed = false;
      effectiveAppStatus = check.status;
      effectiveDaysRemaining = 0;
      canStartTrial = false;
      if (check.status === 'expired' && ownAppEnt.status !== 'expired') {
        await db
          .prepare("UPDATE user_app_entitlements SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .bind(ownAppEnt.id)
          .run()
          .catch(() => {});
        effectiveAppEnt = { ...ownAppEnt, status: 'expired' };
      }
      effectiveReason =
        check.status === 'revoked'
          ? `Votre accès à ${app?.name || cleanKey} a été révoqué par l'administrateur.`
          : `Votre accès à ${app?.name || cleanKey} a expiré. Vos données restent intactes ; renouvelez pour continuer.`;
    }
  } else if (isPaidApp) {
    effectiveReason = `Un abonnement ou un accès actif est requis pour utiliser ${app?.name || cleanKey}.`;
  }

  // Héritage Créateur / Entreprise si billing_scope === 'organization'
  let resolvedOwnerId: string | null = null;
  if (billingScope === 'organization' && uid) {
    const orgInfo = await resolveOrganizationOwnerForUser(db, uid, cleanKey, opts?.orgIdHint);
    if (orgInfo.ownerUserId) {
      resolvedOwnerId = orgInfo.ownerUserId;
      coveredByOrgName = orgInfo.orgName;
      if (!effectiveAppAllowed) {
        const ownerEnt: any = await db
          .prepare('SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1')
          .bind(orgInfo.ownerUserId, cleanKey)
          .first()
          .catch(() => null);
        const ownerCheck = isEntitlementRowCurrentlyValid(ownerEnt, graceDays, nowMs);
        if (ownerCheck.valid) {
          effectiveAppAllowed = true;
          effectiveAppStatus = ownerCheck.status;
          effectiveAppEnt = ownerEnt;
          effectiveDaysRemaining = ownerCheck.daysRemaining;
          coveredByOrganization = true;
          coveredByOwnerId = orgInfo.ownerUserId;
          canStartTrial = false;
          effectiveReason = undefined;
        } else if (isPaidApp) {
          organizationBillingRequired = true;
          effectiveReason = `L'accès à ${app?.name || cleanKey} est géré par le créateur de « ${orgInfo.orgName || 'votre entreprise'} ». Demandez au responsable de renouveler l'abonnement ou débloquez un accès personnel.`;
        }
      }
    }
  }

  // 2. Évaluer les droits par fonctionnalité interne
  const userIdsToCheck = [uid, ...(resolvedOwnerId ? [resolvedOwnerId] : [])].filter(Boolean);
  const featEntRows: any[] = [];
  for (const checkUid of userIdsToCheck) {
    const r = await db
      .prepare('SELECT * FROM user_feature_entitlements WHERE user_id = ? AND app_key = ?')
      .bind(checkUid, cleanKey)
      .all()
      .catch(() => ({ results: [] }));
    for (const row of r.results || []) {
      featEntRows.push(row);
    }
  }

  // Déterminer quelles fonctionnalités sont incluses dans le plan actif de l'utilisateur (si présent)
  const activeAppPlan =
    effectiveAppAllowed && effectiveAppEnt?.plan_id
      ? activePlans.find((p) => String(p.id) === String(effectiveAppEnt.plan_id))
      : null;
  const activePlanIncludedFeatures = activeAppPlan
    ? parseJsonStringArray(activeAppPlan.included_feature_keys)
    : [];

  const evaluatedFeatures: EvaluatedFeatureAccess[] = featureDefs.map((feat) => {
    const fKey = sanitizeSlugKey(feat.feature_key);
    const mode = (feat.access_mode || 'included_in_app_plan') as FeatureAccessMode;

    // Trouver tous les plans qui débloquent cette fonctionnalité
    const unlockingPlanIds = activePlans
      .filter((p) => {
        const tScope = String(p.target_scope || 'app_full');
        const inc = parseJsonStringArray(p.included_feature_keys);
        if (inc.includes(fKey)) return true;
        if (tScope === 'app_full' && mode === 'included_in_app_plan' && inc.length === 0) {
          return true;
        }
        return false;
      })
      .map((p) => String(p.id));

    // Cas 1 : Fonctionnalité gratuite
    if (mode === 'free') {
      return {
        feature_key: fKey,
        name: feat.name,
        description: feat.description || '',
        access_mode: mode,
        unlocked: true,
        status: 'free',
        expires_at: null,
        unlocking_plan_ids: unlockingPlanIds,
      };
    }

    // Cas 2 : Droit individuel ou hérité organisation sur cette fonctionnalité
    const matchingEnts = featEntRows.filter((e) => sanitizeSlugKey(e.feature_key) === fKey);
    for (const ent of matchingEnts) {
      const validCheck = isEntitlementRowCurrentlyValid(ent, graceDays, nowMs);
      if (validCheck.valid) {
        return {
          feature_key: fKey,
          name: feat.name,
          description: feat.description || '',
          access_mode: mode,
          unlocked: true,
          status: validCheck.status === 'trial' ? 'trial' : validCheck.status === 'grace' ? 'grace' : 'active',
          expires_at: ent.expires_at || null,
          covered_by_organization: String(ent.user_id) !== uid,
          unlocking_plan_ids: unlockingPlanIds,
        };
      }
    }

    // Cas 3 : Incluse dans le plan d'application actif (ou app en essai actif / gratuite si mode = included_in_app_plan)
    if (mode === 'included_in_app_plan') {
      if (!isPaidApp) {
        return {
          feature_key: fKey,
          name: feat.name,
          description: feat.description || '',
          access_mode: mode,
          unlocked: true,
          status: 'free',
          expires_at: null,
          unlocking_plan_ids: unlockingPlanIds,
        };
      }
      if (effectiveAppAllowed) {
        const coveredByPlan =
          effectiveAppStatus === 'trial' ||
          activePlanIncludedFeatures.length === 0 ||
          activePlanIncludedFeatures.includes(fKey);
        if (coveredByPlan) {
          return {
            feature_key: fKey,
            name: feat.name,
            description: feat.description || '',
            access_mode: mode,
            unlocked: true,
            status: effectiveAppStatus === 'trial' ? 'trial' : effectiveAppStatus === 'grace' ? 'grace' : 'active',
            expires_at: effectiveAppEnt?.expires_at || null,
            covered_by_organization: coveredByOrganization,
            unlocking_plan_ids: unlockingPlanIds,
          };
        }
      }
    }

    // Cas 4 : Option payante explicitement incluse dans un plan app_full détenu
    if (mode === 'paid_addon' && effectiveAppAllowed && activePlanIncludedFeatures.includes(fKey)) {
      return {
        feature_key: fKey,
        name: feat.name,
        description: feat.description || '',
        access_mode: mode,
        unlocked: true,
        status: effectiveAppStatus === 'grace' ? 'grace' : 'active',
        expires_at: effectiveAppEnt?.expires_at || null,
        covered_by_organization: coveredByOrganization,
        unlocking_plan_ids: unlockingPlanIds,
      };
    }

    const hadExpiredEnt = matchingEnts.some((e) => e.status === 'expired' || (e.expires_at && Date.parse(e.expires_at) <= nowMs));
    return {
      feature_key: fKey,
      name: feat.name,
      description: feat.description || '',
      access_mode: mode,
      unlocked: false,
      status: hadExpiredEnt ? 'expired' : 'locked',
      reason: hadExpiredEnt
        ? `Votre accès à l'option « ${feat.name} » a expiré. Vos données sont conservées ; renouvelez pour continuer.`
        : `L'option « ${feat.name} » nécessite un déblocage payant.`,
      expires_at: matchingEnts[0]?.expires_at || null,
      unlocking_plan_ids: unlockingPlanIds,
    };
  });

  const unlockedFeatures = evaluatedFeatures.filter((f) => f.unlocked).map((f) => f.feature_key);

  return {
    allowed: effectiveAppAllowed,
    isPaidApp,
    billingScope,
    status: effectiveAppStatus,
    reason: effectiveReason,
    app: app || null,
    entitlement: effectiveAppEnt || null,
    canStartTrial,
    daysRemaining: effectiveDaysRemaining,
    coveredByOrganization,
    coveredByOwnerId,
    coveredByOrgName,
    organizationName: coveredByOrgName,
    organizationBillingRequired,
    features: evaluatedFeatures,
    unlockedFeatures,
  };
}

/**
 * Active / met à jour les droits par fonctionnalité suite à un paiement Paystack vérifié.
 */
export async function fulfillFeaturePackEntitlements(
  db: any,
  params: {
    userId: string;
    appKey: string;
    planId: string;
    planName: string;
    featureKeys: string[];
    accessType: string;
    expiresAt: string | null;
    graceUntil: string | null;
    transactionRef: string;
    nowIso: string;
  }
): Promise<string[]> {
  await ensureAppMonetizationSchema(db);
  const unlocked: string[] = [];
  const cleanAppKey = sanitizeSlugKey(params.appKey);
  for (const rawKey of params.featureKeys) {
    const fKey = sanitizeSlugKey(rawKey);
    if (!fKey) continue;
    const entId = `fent_${cleanAppKey}_${fKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await db
      .prepare(
        `INSERT INTO user_feature_entitlements (
           id, user_id, app_key, feature_key, plan_id, plan_name, status, access_type,
           starts_at, expires_at, grace_until, last_transaction_ref, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id, app_key, feature_key) DO UPDATE SET
           plan_id = excluded.plan_id,
           plan_name = excluded.plan_name,
           status = 'active',
           access_type = CASE WHEN user_feature_entitlements.access_type = 'infinite' THEN 'infinite' ELSE excluded.access_type END,
           expires_at = CASE WHEN user_feature_entitlements.access_type = 'infinite' OR excluded.access_type = 'infinite' THEN NULL ELSE excluded.expires_at END,
           grace_until = CASE WHEN user_feature_entitlements.access_type = 'infinite' OR excluded.access_type = 'infinite' THEN NULL ELSE excluded.grace_until END,
           last_transaction_ref = excluded.last_transaction_ref,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        entId,
        params.userId,
        cleanAppKey,
        fKey,
        params.planId,
        params.planName,
        params.accessType,
        params.nowIso,
        params.expiresAt,
        params.graceUntil,
        params.transactionRef
      )
      .run()
      .catch(() => {});
    unlocked.push(fKey);
  }
  return unlocked;
}

/**
 * Retourne pour `GET /api/billing/my-subscriptions` :
 * - les droits de fonctionnalités débloquées par l'utilisateur
 * - les applications couvertes via l'organisation d'un créateur (ex. Axio)
 */
export async function getUserFeatureEntitlementsAndTeamApps(
  db: any,
  userId: string
): Promise<{
  featureEntitlements: any[];
  teamCoveredApps: Array<{
    app_key: string;
    app_name: string;
    org_name: string;
    status: string;
    expires_at: string | null;
    plan_name: string;
  }>;
}> {
  await ensureAppMonetizationSchema(db);
  const uid = String(userId || '').trim();
  if (!uid) return { featureEntitlements: [], teamCoveredApps: [] };

  const featRes = await db
    .prepare(
      `SELECT ufe.*, ma.name AS app_name, f.name AS feature_name, f.description AS feature_description
       FROM user_feature_entitlements ufe
       LEFT JOIN monetized_apps ma ON ma.app_key = ufe.app_key
       LEFT JOIN app_monetized_features f ON f.app_key = ufe.app_key AND f.feature_key = ufe.feature_key
       WHERE ufe.user_id = ?
       ORDER BY ufe.updated_at DESC LIMIT 100`
    )
    .bind(uid)
    .all()
    .catch(() => ({ results: [] }));

  const orgAppsRes = await db
    .prepare("SELECT * FROM monetized_apps WHERE is_active = 1 AND billing_scope = 'organization'")
    .all()
    .catch(() => ({ results: [] }));

  const teamCoveredApps: Array<{
    app_key: string;
    app_name: string;
    icon: string;
    org_name: string;
    organization_name: string;
    status: string;
    expires_at: string | null;
    plan_name: string;
  }> = [];

  for (const app of orgAppsRes.results || []) {
    const check = await evaluateAppAndFeaturesAccess(db, uid, String(app.app_key));
    if (check.coveredByOrganization && check.allowed) {
      const resolvedOrgName = String(check.coveredByOrgName || 'Votre organisation');
      teamCoveredApps.push({
        app_key: String(app.app_key),
        app_name: String(app.name || app.app_key),
        icon: String(app.icon || '📱'),
        org_name: resolvedOrgName,
        organization_name: resolvedOrgName,
        status: check.status,
        expires_at: check.entitlement?.expires_at || null,
        plan_name: String(check.entitlement?.plan_name || 'Licence Équipe'),
      });
    }
  }

  const featureEntitlements = (featRes.results || []).map((row: any) => ({
    ...row,
    is_permanent: !row.expires_at || String(row.access_type || '') === 'infinite' ? 1 : 0,
  }));

  return {
    featureEntitlements,
    teamCoveredApps,
  };
}

/**
 * Vérification d'accès administrateur pour les routes `/api/admin/billing/monetized-apps*`.
 * Accepte soit la clé serveur-à-serveur (`X-Admin-Key`), soit une session Super-Admin vérifiée côté serveur.
 */
export async function verifyMonetizationAdminAccess(
  request: Request,
  db: any,
  rawEnv: Record<string, any>,
  verifyAdminApiAuthFn: (req: Request, env: Record<string, any>) => { ok: boolean; status?: number; error?: string },
  getAuthUser: (req: Request) => Promise<{ userId: string; email?: string; name?: string } | null>
): Promise<{ ok: boolean; method?: 'admin_key' | 'admin_session'; status?: number; error?: string }> {
  // 1. Clé serveur-à-serveur prioritaire (`X-Admin-Key`)
  const keyAuth = verifyAdminApiAuthFn(request, rawEnv);
  if (keyAuth.ok) {
    return { ok: true, method: 'admin_key' };
  }

  // 2. Session utilisateur vérifiée côté serveur + rôle admin en D1 ou email dans ADMIN_EMAILS
  try {
    const authUser = await getAuthUser(request);
    if (authUser?.userId) {
      const userRow: any = await db
        .prepare('SELECT id, email, role FROM users WHERE id = ? LIMIT 1')
        .bind(String(authUser.userId))
        .first()
        .catch(() => null);

      const role = String(userRow?.role || '').trim().toLowerCase();
      if (role === 'admin' || role === 'super_admin' || role === 'superadmin') {
        return { ok: true, method: 'admin_session' };
      }

      const verifiedEmail = String(userRow?.email || authUser.email || '').trim().toLowerCase();
      const configuredAdminEmails = String(
        rawEnv?.ADMIN_EMAILS ||
          rawEnv?.SUPER_ADMIN_EMAILS ||
          'dibikouassidelmas@gmail.com,delmaskouassidibi@gmail.com'
      )
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);

      if (verifiedEmail && configuredAdminEmails.includes(verifiedEmail)) {
        return { ok: true, method: 'admin_session' };
      }
    }
  } catch {
    // Continuer vers refus
  }

  return {
    ok: false,
    status: keyAuth.status || 401,
    error: keyAuth.error || 'Accès administrateur requis pour gérer la monétisation.',
  };
}

/**
 * Routeur Admin complet pour « Monétisation Applications » (`/api/admin/billing/monetized-apps*`).
 */
export async function handleAdminMonetizedAppsRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: {
    db: any;
    rawEnv: Record<string, any>;
    origin: string;
    getAuthUser: (req: Request) => Promise<{ userId: string; email?: string; name?: string } | null>;
    verifyAdminApiAuth: (req: Request, env: Record<string, any>) => { ok: boolean; status?: number; error?: string };
    jsonResponse: (data: any, status?: number, origin?: string) => Response;
    errorResponse: (msg: string, status?: number, origin?: string) => Response;
  }
): Promise<Response | null> {
  if (!path.startsWith('/api/admin/billing/monetized-apps')) {
    return null;
  }

  const { db, rawEnv, origin, getAuthUser, verifyAdminApiAuth, jsonResponse, errorResponse } = ctx;
  await ensureAppMonetizationSchema(db);

  const auth = await verifyMonetizationAdminAccess(request, db, rawEnv, verifyAdminApiAuth, getAuthUser);

  // 0. GET /api/admin/billing/monetized-apps/check-auth
  if (path === '/api/admin/billing/monetized-apps/check-auth' && method === 'GET') {
    return jsonResponse(
      { success: true, authorized: Boolean(auth.ok), method: auth.ok ? auth.method : null },
      200,
      origin
    );
  }

  if (!auth.ok) {
    return errorResponse(auth.error || 'Accès administrateur refusé.', auth.status || 401, origin);
  }

  // 1. GET /api/admin/billing/monetized-apps — Liste complète synchronisée + statistiques par app
  if (path === '/api/admin/billing/monetized-apps' && method === 'GET') {
    if (url.searchParams.get('sync') === '1') {
      await syncDynamicAiAppsCatalog(db);
    }
    const [appsRes, plansRes, featuresRes, entStatsRes, txStatsRes] = await Promise.all([
      db.prepare('SELECT * FROM monetized_apps ORDER BY sort_order ASC, created_at ASC').all(),
      db.prepare('SELECT * FROM app_subscription_plans ORDER BY sort_order ASC, created_at ASC').all(),
      db.prepare('SELECT * FROM app_monetized_features ORDER BY sort_order ASC, created_at ASC').all(),
      db
        .prepare(
          `SELECT app_key,
                  SUM(CASE WHEN status IN ('active', 'trial', 'grace') THEN 1 ELSE 0 END) AS active_count,
                  SUM(CASE WHEN status = 'trial' THEN 1 ELSE 0 END) AS trial_count,
                  SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) AS expired_count
           FROM user_app_entitlements
           GROUP BY app_key`
        )
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT app_key, COUNT(*) AS paid_tx_count, COALESCE(SUM(paid_amount), 0) AS revenue_fcfa
           FROM payment_transactions
           WHERE product_type = 'app' AND status = 'paid'
           GROUP BY app_key`
        )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const plansByApp = new Map<string, any[]>();
    for (const p of plansRes.results || []) {
      const k = String(p.app_key);
      const arr = plansByApp.get(k) || [];
      arr.push(p);
      plansByApp.set(k, arr);
    }

    const featuresByApp = new Map<string, any[]>();
    for (const f of featuresRes.results || []) {
      const k = String(f.app_key);
      const arr = featuresByApp.get(k) || [];
      arr.push(f);
      featuresByApp.set(k, arr);
    }

    const entMap = new Map<string, any>();
    for (const row of entStatsRes.results || []) {
      entMap.set(String(row.app_key), row);
    }

    const txMap = new Map<string, any>();
    for (const row of txStatsRes.results || []) {
      txMap.set(String(row.app_key), row);
    }

    const apps = (appsRes.results || []).map((a: any) => {
      const k = String(a.app_key);
      const ent = entMap.get(k);
      const tx = txMap.get(k);
      const plans = plansByApp.get(k) || [];
      const features = featuresByApp.get(k) || [];
      return {
        ...a,
        billing_scope: String(a.billing_scope || 'user'),
        category: String(a.category || 'application'),
        plans,
        features,
        stats: {
          activeSubscribers: Number(ent?.active_count || 0),
          activeTrials: Number(ent?.trial_count || 0),
          expiredAccess: Number(ent?.expired_count || 0),
          paidTransactions: Number(tx?.paid_tx_count || 0),
          totalRevenueFcfa: Math.round(Number(tx?.revenue_fcfa || 0)),
          activePlansCount: plans.filter((p) => Number(p.is_active) !== 0).length,
          paidFeaturesCount: features.filter((f) => Number(f.is_active) !== 0 && f.access_mode === 'paid_addon').length,
        },
      };
    });

    return jsonResponse({ success: true, apps }, 200, origin);
  }

  // 2. POST /api/admin/billing/monetized-apps — Enregistrer une nouvelle application dans la monétisation
  if (path === '/api/admin/billing/monetized-apps' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const appKey = sanitizeSlugKey(body.app_key || body.name);
    const name = String(body.name || '').trim().slice(0, 120);
    if (!appKey || !name) {
      return errorResponse('Clé (app_key) et nom de l’application requis.', 400, origin);
    }
    const icon = String(body.icon || name.slice(0, 2).toUpperCase()).trim().slice(0, 16);
    const description = String(body.description || '').trim().slice(0, 500);
    const category = String(body.category || 'ia').trim().slice(0, 40);
    const billingScope: AppBillingScope =
      String(body.billing_scope || 'user').toLowerCase() === 'organization' ? 'organization' : 'user';
    const isPaid = body.is_paid ? 1 : 0;
    const trialDays = Math.max(0, Math.min(365, Math.round(Number(body.trial_days) || 0)));
    const graceDays = Math.max(0, Math.min(60, Math.round(Number(body.grace_period_days ?? 5))));
    const sortOrder = Math.round(Number(body.sort_order ?? 50));

    await db
      .prepare(
        `INSERT INTO monetized_apps (
           app_key, name, icon, description, is_paid, trial_days, grace_period_days,
           is_active, sort_order, billing_scope, category, source_catalog, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'custom', CURRENT_TIMESTAMP)
         ON CONFLICT(app_key) DO UPDATE SET
           name = excluded.name,
           icon = excluded.icon,
           description = excluded.description,
           is_paid = excluded.is_paid,
           trial_days = excluded.trial_days,
           grace_period_days = excluded.grace_period_days,
           billing_scope = excluded.billing_scope,
           category = excluded.category,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(appKey, name, icon, description, isPaid, trialDays, graceDays, sortOrder, billingScope, category)
      .run();

    const created = await db.prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(appKey).first();
    return jsonResponse({ success: true, app: created }, 201, origin);
  }

  // 3. GET / PUT / DELETE /api/admin/billing/monetized-apps/:appKey
  const singleAppMatch = path.match(/^\/api\/admin\/billing\/monetized-apps\/([^/]+)$/);
  if (singleAppMatch) {
    const appKey = sanitizeSlugKey(decodeURIComponent(singleAppMatch[1]));

    if (method === 'GET') {
      const app = await db.prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(appKey).first();
      if (!app) return errorResponse('Application introuvable.', 404, origin);

      const [plansRes, featuresRes, entitlementsRes] = await Promise.all([
        db
          .prepare('SELECT * FROM app_subscription_plans WHERE app_key = ? ORDER BY sort_order ASC, created_at ASC')
          .bind(appKey)
          .all(),
        db
          .prepare('SELECT * FROM app_monetized_features WHERE app_key = ? ORDER BY sort_order ASC, created_at ASC')
          .bind(appKey)
          .all(),
        db
          .prepare(
            `SELECT uae.*, u.name AS user_name, u.email AS user_email
             FROM user_app_entitlements uae
             LEFT JOIN users u ON u.id = uae.user_id
             WHERE uae.app_key = ?
             ORDER BY uae.updated_at DESC LIMIT 100`
          )
          .bind(appKey)
          .all()
          .catch(() => ({ results: [] })),
      ]);

      return jsonResponse(
        {
          success: true,
          app: {
            ...app,
            billing_scope: String(app.billing_scope || 'user'),
            category: String(app.category || 'application'),
            plans: plansRes.results || [],
            features: featuresRes.results || [],
            entitlements: entitlementsRes.results || [],
          },
        },
        200,
        origin
      );
    }

    if (method === 'PUT' || method === 'PATCH') {
      const existing: any = await db
        .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
        .bind(appKey)
        .first();
      if (!existing) return errorResponse('Application introuvable.', 404, origin);

      const body: any = await request.json().catch(() => ({}));
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 120) : existing.name;
      const icon = body.icon !== undefined ? String(body.icon).trim().slice(0, 16) : existing.icon;
      const description =
        body.description !== undefined ? String(body.description).trim().slice(0, 500) : existing.description;
      const isPaid = body.is_paid !== undefined ? (body.is_paid ? 1 : 0) : Number(existing.is_paid || 0);
      const trialDays =
        body.trial_days !== undefined
          ? Math.max(0, Math.min(365, Math.round(Number(body.trial_days) || 0)))
          : Number(existing.trial_days || 0);
      const graceDays =
        body.grace_period_days !== undefined
          ? Math.max(0, Math.min(60, Math.round(Number(body.grace_period_days) || 0)))
          : Number(existing.grace_period_days ?? 5);
      const isActive =
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : Number(existing.is_active ?? 1);
      const billingScope: AppBillingScope =
        body.billing_scope !== undefined
          ? String(body.billing_scope).toLowerCase() === 'organization'
            ? 'organization'
            : 'user'
          : (String(existing.billing_scope || 'user') as AppBillingScope);
      const category =
        body.category !== undefined ? String(body.category).trim().slice(0, 40) : String(existing.category || 'application');

      await db
        .prepare(
          `UPDATE monetized_apps
           SET name = ?, icon = ?, description = ?, is_paid = ?, trial_days = ?,
               grace_period_days = ?, is_active = ?, billing_scope = ?, category = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE app_key = ?`
        )
        .bind(name, icon, description, isPaid, trialDays, graceDays, isActive, billingScope, category, appKey)
        .run();

      const updated = await db.prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(appKey).first();
      return jsonResponse({ success: true, app: updated }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('UPDATE monetized_apps SET is_active = 0, is_paid = 0, updated_at = CURRENT_TIMESTAMP WHERE app_key = ?').bind(appKey).run();
      return jsonResponse({ success: true, deactivated: true }, 200, origin);
    }
  }

  // 4. POST /api/admin/billing/monetized-apps/:appKey/plans — Créer une carte de paiement/abonnement
  const appPlansListMatch = path.match(/^\/api\/admin\/billing\/monetized-apps\/([^/]+)\/plans$/);
  if (appPlansListMatch && method === 'POST') {
    const appKey = sanitizeSlugKey(decodeURIComponent(appPlansListMatch[1]));
    const app = await db.prepare('SELECT app_key FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(appKey).first();
    if (!app) return errorResponse('Application introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 100);
    const price = Number(body.price);
    if (!name || !Number.isFinite(price) || price < 0) {
      return errorResponse('Nom de la carte et prix valide requis.', 400, origin);
    }

    const planId =
      sanitizeSlugKey(body.id, 80) ||
      `plan_${appKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const badge = String(body.badge || '').trim().slice(0, 40);
    const description = String(body.description || '').trim().slice(0, 300);
    const primaryCurrency = ['XOF', 'USD', 'EUR'].includes(String(body.primary_currency || 'XOF').toUpperCase())
      ? String(body.primary_currency || 'XOF').toUpperCase()
      : 'XOF';
    const currenciesEnabled = JSON.stringify(
      Array.isArray(body.currencies_enabled) && body.currencies_enabled.length > 0
        ? body.currencies_enabled.map((c: any) => String(c).toUpperCase())
        : ['XOF', 'USD', 'EUR']
    );
    const currencyConversions = JSON.stringify(
      typeof body.currency_conversions === 'object' && body.currency_conversions !== null
        ? body.currency_conversions
        : {}
    );

    const pricingModel = String(body.pricing_model || '').toLowerCase() === 'one_time' ||
      String(body.billing_mode || '').toLowerCase() === 'infinite' ||
      body.is_infinite
      ? 'one_time'
      : 'subscription';
    const isInfinite = pricingModel === 'one_time' ? 1 : 0;
    const allowAuto = isInfinite ? 0 : body.allow_auto || body.billing_mode === 'auto' ? 1 : 0;
    const allowManual = isInfinite ? 0 : body.allow_manual === false ? 0 : 1;
    const billingMode = isInfinite ? 'infinite' : allowAuto ? 'auto' : 'manual';
    const durationDays = isInfinite
      ? 0
      : Math.max(1, Math.min(3650, Math.round(Number(body.duration_days) || 30)));
    const targetScope: PlanTargetScope =
      String(body.target_scope || 'app_full').toLowerCase() === 'feature_pack' ? 'feature_pack' : 'app_full';
    const includedFeatureKeys = JSON.stringify(parseJsonStringArray(body.included_feature_keys));
    const features = JSON.stringify(
      Array.isArray(body.features)
        ? body.features
            .map((f: any) =>
              typeof f === 'string'
                ? { text: f.trim(), enabled: true }
                : { text: String(f?.text || '').trim(), enabled: f?.enabled !== false }
            )
            .filter((f: any) => f.text.length > 0)
        : []
    );
    const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;
    const sortOrder = Math.round(Number(body.sort_order ?? 10));

    await db
      .prepare(
        `INSERT INTO app_subscription_plans (
           id, app_key, name, badge, description, price, primary_currency,
           currencies_enabled, currency_conversions, billing_mode, duration_days,
           is_auto_billing, allow_auto, allow_manual, is_infinite,
           target_scope, included_feature_keys, pricing_model,
           features, is_active, sort_order, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
      )
      .bind(
        planId,
        appKey,
        name,
        badge,
        description,
        price,
        primaryCurrency,
        currenciesEnabled,
        currencyConversions,
        billingMode,
        durationDays,
        allowAuto,
        allowAuto,
        allowManual,
        isInfinite,
        targetScope,
        includedFeatureKeys,
        pricingModel,
        features,
        isActive,
        sortOrder
      )
      .run();

    const created = await db.prepare('SELECT * FROM app_subscription_plans WHERE id = ? LIMIT 1').bind(planId).first();
    return jsonResponse({ success: true, plan: created }, 201, origin);
  }

  // 5. PUT / DELETE /api/admin/billing/monetized-apps/:appKey/plans/:planId
  const singlePlanMatch = path.match(/^\/api\/admin\/billing\/monetized-apps\/([^/]+)\/plans\/([^/]+)$/);
  if (singlePlanMatch) {
    const appKey = sanitizeSlugKey(decodeURIComponent(singlePlanMatch[1]));
    const planId = decodeURIComponent(singlePlanMatch[2]).trim();

    if (method === 'PUT' || method === 'PATCH') {
      const existing: any = await db
        .prepare('SELECT * FROM app_subscription_plans WHERE id = ? AND app_key = ? LIMIT 1')
        .bind(planId, appKey)
        .first();
      if (!existing) return errorResponse('Carte de paiement introuvable.', 404, origin);

      const body: any = await request.json().catch(() => ({}));
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 100) : existing.name;
      const badge = body.badge !== undefined ? String(body.badge).trim().slice(0, 40) : existing.badge;
      const description =
        body.description !== undefined ? String(body.description).trim().slice(0, 300) : existing.description;
      const price = body.price !== undefined ? Number(body.price) : Number(existing.price);
      if (!Number.isFinite(price) || price < 0) {
        return errorResponse('Prix invalide.', 400, origin);
      }

      const primaryCurrency =
        body.primary_currency !== undefined
          ? String(body.primary_currency).toUpperCase()
          : String(existing.primary_currency || 'XOF');
      const currenciesEnabled =
        body.currencies_enabled !== undefined
          ? JSON.stringify(body.currencies_enabled)
          : String(existing.currencies_enabled || '["XOF","USD","EUR"]');
      const currencyConversions =
        body.currency_conversions !== undefined
          ? JSON.stringify(body.currency_conversions)
          : String(existing.currency_conversions || '{}');

      const pricingModel =
        body.pricing_model !== undefined || body.billing_mode !== undefined || body.is_infinite !== undefined
          ? String(body.pricing_model || '').toLowerCase() === 'one_time' ||
            String(body.billing_mode || '').toLowerCase() === 'infinite' ||
            body.is_infinite
            ? 'one_time'
            : 'subscription'
          : String(existing.pricing_model || (Number(existing.is_infinite) === 1 ? 'one_time' : 'subscription'));

      const isInfinite = pricingModel === 'one_time' ? 1 : 0;
      const allowAuto = isInfinite
        ? 0
        : body.allow_auto !== undefined
        ? body.allow_auto
          ? 1
          : 0
        : body.billing_mode === 'auto'
        ? 1
        : Number(existing.allow_auto || 0);
      const allowManual = isInfinite
        ? 0
        : body.allow_manual !== undefined
        ? body.allow_manual
          ? 1
          : 0
        : Number(existing.allow_manual ?? 1);
      const billingMode = isInfinite ? 'infinite' : allowAuto ? 'auto' : 'manual';
      const durationDays = isInfinite
        ? 0
        : body.duration_days !== undefined
        ? Math.max(1, Math.min(3650, Math.round(Number(body.duration_days) || 30)))
        : Math.max(1, Number(existing.duration_days || 30));

      const targetScope: PlanTargetScope =
        body.target_scope !== undefined
          ? String(body.target_scope).toLowerCase() === 'feature_pack'
            ? 'feature_pack'
            : 'app_full'
          : (String(existing.target_scope || 'app_full') as PlanTargetScope);

      const includedFeatureKeys =
        body.included_feature_keys !== undefined
          ? JSON.stringify(parseJsonStringArray(body.included_feature_keys))
          : String(existing.included_feature_keys || '[]');

      const features =
        body.features !== undefined
          ? JSON.stringify(
              Array.isArray(body.features)
                ? body.features
                    .map((f: any) =>
                      typeof f === 'string'
                        ? { text: f.trim(), enabled: true }
                        : { text: String(f?.text || '').trim(), enabled: f?.enabled !== false }
                    )
                    .filter((f: any) => f.text.length > 0)
                : []
            )
          : String(existing.features || '[]');

      const isActive =
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : Number(existing.is_active ?? 1);
      const sortOrder =
        body.sort_order !== undefined ? Math.round(Number(body.sort_order) || 0) : Number(existing.sort_order || 0);

      await db
        .prepare(
          `UPDATE app_subscription_plans
           SET name = ?, badge = ?, description = ?, price = ?, primary_currency = ?,
               currencies_enabled = ?, currency_conversions = ?, billing_mode = ?, duration_days = ?,
               is_auto_billing = ?, allow_auto = ?, allow_manual = ?, is_infinite = ?,
               target_scope = ?, included_feature_keys = ?, pricing_model = ?,
               features = ?, is_active = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND app_key = ?`
        )
        .bind(
          name,
          badge,
          description,
          price,
          primaryCurrency,
          currenciesEnabled,
          currencyConversions,
          billingMode,
          durationDays,
          allowAuto,
          allowAuto,
          allowManual,
          isInfinite,
          targetScope,
          includedFeatureKeys,
          pricingModel,
          features,
          isActive,
          sortOrder,
          planId,
          appKey
        )
        .run();

      const updated = await db.prepare('SELECT * FROM app_subscription_plans WHERE id = ? LIMIT 1').bind(planId).first();
      return jsonResponse({ success: true, plan: updated }, 200, origin);
    }

    if (method === 'DELETE') {
      await db
        .prepare('DELETE FROM app_subscription_plans WHERE id = ? AND app_key = ?')
        .bind(planId, appKey)
        .run();
      return jsonResponse({ success: true, deleted: true }, 200, origin);
    }
  }

  // 6. POST /api/admin/billing/monetized-apps/:appKey/features — Créer ou mettre à jour une fonctionnalité monétisable
  const appFeaturesMatch = path.match(/^\/api\/admin\/billing\/monetized-apps\/([^/]+)\/features$/);
  if (appFeaturesMatch && method === 'POST') {
    const appKey = sanitizeSlugKey(decodeURIComponent(appFeaturesMatch[1]));
    const app = await db.prepare('SELECT app_key FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(appKey).first();
    if (!app) return errorResponse('Application introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 120);
    const featureKey = sanitizeSlugKey(body.feature_key || name, 64);
    if (!name || !featureKey) {
      return errorResponse('Nom et clé de fonctionnalité requis.', 400, origin);
    }

    const description = String(body.description || '').trim().slice(0, 350);
    const rawMode = String(body.access_mode || 'included_in_app_plan').toLowerCase();
    const accessMode: FeatureAccessMode =
      rawMode === 'free' || rawMode === 'paid_addon' ? rawMode : 'included_in_app_plan';
    const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;
    const sortOrder = Math.round(Number(body.sort_order ?? 10));
    const featId = `feat_${appKey}_${featureKey}`;

    await db
      .prepare(
        `INSERT INTO app_monetized_features (
           id, app_key, feature_key, name, description, access_mode, is_active, sort_order, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(app_key, feature_key) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           access_mode = excluded.access_mode,
           is_active = excluded.is_active,
           sort_order = excluded.sort_order,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(featId, appKey, featureKey, name, description, accessMode, isActive, sortOrder)
      .run();

    const saved = await db
      .prepare('SELECT * FROM app_monetized_features WHERE app_key = ? AND feature_key = ? LIMIT 1')
      .bind(appKey, featureKey)
      .first();
    return jsonResponse({ success: true, feature: saved }, 200, origin);
  }

  // 7. DELETE /api/admin/billing/monetized-apps/:appKey/features/:featureKey
  const singleFeatureMatch = path.match(/^\/api\/admin\/billing\/monetized-apps\/([^/]+)\/features\/([^/]+)$/);
  if (singleFeatureMatch && method === 'DELETE') {
    const appKey = sanitizeSlugKey(decodeURIComponent(singleFeatureMatch[1]));
    const featureKey = sanitizeSlugKey(decodeURIComponent(singleFeatureMatch[2]));
    await db
      .prepare('DELETE FROM app_monetized_features WHERE app_key = ? AND feature_key = ?')
      .bind(appKey, featureKey)
      .run();
    return jsonResponse({ success: true, deleted: true }, 200, origin);
  }

  return null;
}
