/**
 * DKD Studio Sandbox — Garde serveur d'accès aux applications monétisées D1.
 * Vérifie `monetized_apps` & `user_app_entitlements` sur la base partagée `d1-studycloud`.
 * Actif uniquement lorsque l'administrateur bascule `is_paid = 1` pour `appKey` (`studyspace` ou `red_robot`).
 */

export interface SandboxAppAccessResult {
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

export async function checkSandboxAppAccess(
  db: any,
  userId: string,
  appKey: string,
  nowMs = Date.now()
): Promise<SandboxAppAccessResult> {
  const cleanKey = String(appKey || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  if (!db || !cleanKey) {
    return { allowed: true, isPaidApp: false, appKey: cleanKey, status: "free" };
  }

  const app: any = await db
    .prepare("SELECT app_key, name, is_paid, grace_period_days FROM monetized_apps WHERE app_key = ? LIMIT 1")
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

  return {
    allowed: false,
    isPaidApp: true,
    appKey: cleanKey,
    status: "none",
    reason: `Un accès ou abonnement actif est requis pour utiliser ${appLabel}.`,
  };
}
