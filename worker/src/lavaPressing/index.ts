/**
 * ============================================================================
 * LAVA PRESSING — ROUTEUR PRINCIPAL CLOUDFLARE WORKER
 * ============================================================================
 */
import { LavaPressingDeps, fail } from './context';
import { handleLavaPressingCoreRoutes } from './coreRoutes';
import { handleLavaPressingOperationsRoutes } from './operationsRoutes';
import { handleLavaPressingFinanceRoutes } from './financeRoutes';
import { handleLavaPressingClientRoutes } from './clientRoutes';
import { computeLavaPressingStorageForOwner, ensureLavaPressingSchema } from './schema';

export { computeLavaPressingStorageForOwner, ensureLavaPressingSchema };

export async function handleLavaPressingRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/pressing/')) return null;

  try {
    // 1. Portail client authentifié (/api/pressing/client/*)
    const clientRes = await handleLavaPressingClientRoutes(request, url, path, method, deps);
    if (clientRes) return clientRes;

    // 2. Routes publiques, auth, médias R2, tenant, clients, QR, employés, audit, recherche, superadmin
    const coreRes = await handleLavaPressingCoreRoutes(request, url, path, method, deps);
    if (coreRes) return coreRes;

    // 3. Catalogue vêtements/services, commandes, suivi Kanban/Tableau, contrôle qualité, retraits, livraisons
    const opsRes = await handleLavaPressingOperationsRoutes(request, url, path, method, deps);
    if (opsRes) return opsRes;

    // 4. Tableau de bord, paiements, dettes, remboursements, caisse, boutique POS, stocks, dépenses, rapports, notifs
    const finRes = await handleLavaPressingFinanceRoutes(request, url, path, method, deps);
    if (finRes) return finRes;

    return fail(deps, 'Endpoint Lava Pressing introuvable.', 404);
  } catch (err: any) {
    console.error('[LavaPressing Error]', path, err?.message || err);
    return fail(deps, 'Une erreur interne est survenue dans Lava Pressing. Veuillez réessayer.', 500);
  }
}
