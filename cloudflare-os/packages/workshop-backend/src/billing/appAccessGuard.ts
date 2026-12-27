/**
 * StudyCloud Workshop Backend — Garde serveur d'accès aux applications monétisées D1.
 * Miroir exact de `evaluateAppAndFeaturesAccess` (`worker/src/appMonetization.ts`)
 * sur la base partagée `d1-studycloud` (`monetized_apps`, `user_app_entitlements`).
 *
 * - Si l'application n'existe pas ou `is_paid != 1` → accès libre immédiat (`allowed: true, status: 'free'`).
 * - Si `is_paid == 1` → exige un droit valide (`active`, `trial`, `grace` ou `access_type = 'infinite'`),
 *   avec héritage créateur/organisation lorsque `billing_scope = 'organization'`.
 */

export interface WorkshopAppAccessResult {
  allowed: boolean;
  isPaidApp: boolean;
  appKey: string;
  status: "free" | "active" | "trial" | "grace" | "expired" | "revoked" | "none";
  reason?: string;
}

function isEntitlementValidNow(
  ent: any,
  graceDays: number,
  nowMs: number
): { valid: boolean; status: "active" | "trial" | "grace" | "expired" | "revoked" } {
  if (!ent) return { valid: false, status: "expired" };
  const st = String(ent.status || "").toLowerCase();
  if (st === "revoked") return { valid: false, status: "revoked" };

  if (!ent.expires_at || String(ent.access_type || "").toLowerCase() === "infinite") {
    const activeOk = st === "active" || st === "trial";
    return { valid: activeOk, status: activeOk ? (st === "trial" ? "trial" : "active") : "expired" };
  }

  const expiresMs = Date.parse(String(ent.expires_at));
  if (Number.isFinite(expiresMs) && expiresMs > nowMs) {
    return { valid: true, status: st === "trial" ? "trial" : "active" };
  }

  if (st !== "trial" && graceDays > 0 && Number.isFinite(expiresMs)) {
    const graceEndMs = ent.grace_until
      ? Date.parse(String(ent.grace_until))
      : expiresMs + graceDays * 24 * 60 * 60 * 1000;
    if (Number.isFinite(graceEndMs) && graceEndMs > nowMs) {
      return { valid: true, status: "grace" };
    }
  }

  return { valid: false, status: "expired" };
}

async function resolveOrgOwnerForApp(db: any, userId: string, appKey: string): Promise<string | null> {
  if (!db || !userId) return null;
  if (appKey === "axio" || appKey === "studyhr") {
    const row: any = await db
      .prepare(
        `SELECT o.owner_user_id
         FROM studyhr_members m
         INNER JOIN studyhr_organizations o ON o.id = m.org_id
         WHERE m.user_id = ? AND COALESCE(m.status, 'active') = 'active'
           AND o.owner_user_id IS NOT NULL AND o.owner_user_id != ?
         LIMIT 1`
      )
      .bind(userId, userId)
      .first()
      .catch(() => null);
    if (row?.owner_user_id) return String(row.owner_user_id);
  }
  if (appKey === "maintpro") {
    const row: any = await db
      .prepare(
        `SELECT w.owner_user_id
         FROM maintpro_members m
         INNER JOIN maintpro_workshops w ON w.id = m.workshop_id
         WHERE m.user_id = ? AND w.owner_user_id IS NOT NULL AND w.owner_user_id != ?
         LIMIT 1`
      )
      .bind(userId, userId)
      .first()
      .catch(() => null);
    if (row?.owner_user_id) return String(row.owner_user_id);
  }
  if (appKey === "moyennes" || appKey === "noteflow") {
    const row: any = await db
      .prepare(
        `SELECT s.owner_user_id
         FROM teacher_school_members m
         INNER JOIN teacher_schools s ON s.id = m.school_id
         WHERE m.user_id = ? AND s.owner_user_id IS NOT NULL AND s.owner_user_id != ?
         LIMIT 1`
      )
      .bind(userId, userId)
      .first()
      .catch(() => null);
    if (row?.owner_user_id) return String(row.owner_user_id);
  }
  return null;
}

export async function checkWorkshopAppAccess(
  db: any,
  userId: string,
  appKey: string,
  nowMs = Date.now()
): Promise<WorkshopAppAccessResult> {
  const cleanKey = String(appKey || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  if (!db || !cleanKey) {
    return { allowed: true, isPaidApp: false, appKey: cleanKey, status: "free" };
  }

  const app: any = await db
    .prepare("SELECT app_key, name, is_paid, grace_period_days, billing_scope FROM monetized_apps WHERE app_key = ? LIMIT 1")
    .bind(cleanKey)
    .first()
    .catch(() => null);

  if (!app || Number(app.is_paid) !== 1) {
    return { allowed: true, isPaidApp: false, appKey: cleanKey, status: "free" };
  }

  const uid = String(userId || "").trim();
  const graceDays = Math.max(0, Number(app.grace_period_days) || 0);
  const appLabel = String(app.name || cleanKey);

  if (!uid || uid === "default-user") {
    return {
      allowed: false,
      isPaidApp: true,
      appKey: cleanKey,
      status: "none",
      reason: `Un abonnement actif est requis pour utiliser ${appLabel}.`,
    };
  }

  const ownEnt: any = await db
    .prepare("SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1")
    .bind(uid, cleanKey)
    .first()
    .catch(() => null);

  if (ownEnt) {
    const check = isEntitlementValidNow(ownEnt, graceDays, nowMs);
    if (check.valid) {
      return { allowed: true, isPaidApp: true, appKey: cleanKey, status: check.status };
    }
    if (String(app.billing_scope || "user").toLowerCase() !== "organization") {
      return {
        allowed: false,
        isPaidApp: true,
        appKey: cleanKey,
        status: check.status,
        reason:
          check.status === "revoked"
            ? `Votre accès à ${appLabel} a été révoqué par l'administrateur.`
            : `Votre accès à ${appLabel} a expiré. Renouvelez votre abonnement pour continuer.`,
      };
    }
  }

  if (String(app.billing_scope || "user").toLowerCase() === "organization") {
    const ownerId = await resolveOrgOwnerForApp(db, uid, cleanKey);
    if (ownerId) {
      const ownerEnt: any = await db
        .prepare("SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1")
        .bind(ownerId, cleanKey)
        .first()
        .catch(() => null);
      const ownerCheck = isEntitlementValidNow(ownerEnt, graceDays, nowMs);
      if (ownerCheck.valid) {
        return { allowed: true, isPaidApp: true, appKey: cleanKey, status: ownerCheck.status };
      }
    }
  }

  return {
    allowed: false,
    isPaidApp: true,
    appKey: cleanKey,
    status: ownEnt ? "expired" : "none",
    reason: `Un accès ou abonnement actif est requis pour utiliser ${appLabel}.`,
  };
}

export function buildWorkshopAppPaymentRequiredResponse(
  access: WorkshopAppAccessResult,
  corsHeaders: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: "APP_PAYMENT_REQUIRED",
      appKey: access.appKey,
      status: access.status,
      error: access.reason || "Un accès ou abonnement actif est requis pour utiliser cette application.",
    }),
    {
      status: 402,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    }
  );
}
