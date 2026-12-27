import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { reserveCreditsAtomically, settleCreditReservation } from "../dkd-studio-sandbox/src/credits";
import { getOpenRouterModelConfig } from "../cloudflare-os/packages/workshop-backend/src/openrouterControl";

const root = process.cwd();

function createMockD1ForCredits(initialGift: number, initialPaid: number) {
  let gift = initialGift;
  let paid = initialPaid;
  const reservations = new Map<string, any>();

  const db: any = {
    prepare(sql: string) {
      const s = sql.replace(/\s+/g, " ").trim();
      return {
        bind(...args: any[]) {
          return {
            async first() {
              if (s.includes("FROM user_ai_credits")) {
                return {
                  user_id: args[0],
                  credits_balance: +(gift + paid).toFixed(2),
                  remaining_credits: +(gift + paid).toFixed(2),
                  gift_remaining: gift,
                  purchased_remaining: paid,
                  is_blocked: 0,
                };
              }
              if (s.includes("FROM ai_credit_reservations")) {
                return reservations.get(args[0]) || null;
              }
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              if (s.startsWith("INSERT INTO ai_credit_reservations")) {
                reservations.set(args[0], {
                  reservation_id: args[0],
                  user_id: args[1],
                  held_credits: args[4],
                  held_from_gift: args[5],
                  held_from_purchased: args[6],
                  status: "held",
                });
                return { meta: { changes: 1 } };
              }
              if (s.startsWith("UPDATE ai_credit_reservations SET status = 'settled'")) {
                const row = reservations.get(args[2]);
                if (!row || row.status !== "held") return { meta: { changes: 0 } };
                row.status = "settled";
                return { meta: { changes: 1 } };
              }
              if (s.startsWith("UPDATE user_ai_credits SET gift_remaining = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ?)")) {
                const dGift = Number(args[0]);
                const dPaid = Number(args[1]);
                if (gift + 1e-9 < dGift || paid + 1e-9 < dPaid) return { meta: { changes: 0 } };
                gift = +(Math.max(0, gift - dGift)).toFixed(2);
                paid = +(Math.max(0, paid - dPaid)).toFixed(2);
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 1 } };
            },
          };
        },
        async run() {
          return { meta: { changes: 1 } };
        },
        async first() {
          return null;
        },
      };
    },
    getState: () => ({ gift, paid }),
  };
  return db;
}

async function runTests() {
  // 1. Runtime test: purchasedOnly reservation MUST NEVER drain gift_remaining even when actualCredits > heldCredits
  const mockDb = createMockD1ForCredits(50, 3);
  const resv = await reserveCreditsAtomically({
    db: mockDb,
    userId: "u-paid-test",
    actionType: "creation_ia_agent",
    targetHold: 1.0,
    minRequiredBalance: 0.1,
    purchasedOnly: true,
  });
  assert.equal(resv.ok, true, "Reservation with 3 paid credits should succeed");
  assert.equal(resv.reservation?.purchasedOnly, true, "Reservation must preserve purchasedOnly=true");
  assert.equal(mockDb.getState().gift, 50, "Gift balance must be untouched during hold");
  assert.equal(mockDb.getState().paid, 2, "Paid balance must hold 1.0 credit");

  const settled = await settleCreditReservation({
    db: mockDb,
    reservation: resv.reservation!,
    actualCredits: 2.5,
    totalTokens: 5000,
    promptTokens: 3000,
    completionTokens: 2000,
    modelLabel: "openrouter-paid-model",
  });
  assert.equal(settled.settled, true);
  assert.equal(mockDb.getState().gift, 50, "CRITICAL: gift_remaining MUST NEVER be debited on purchasedOnly overrun!");
  assert.equal(mockDb.getState().paid, 0.5, "Paid balance must absorb the full 2.5 credit cost (3.0 -> 0.5)");

  // 2. Runtime test: getOpenRouterModelConfig fails closed (is_enabled: 0) for unknown model_id not in D1
  const emptyD1: any = {
    prepare() {
      return {
        bind() {
          return {
            async first() { return null; },
            async run() { return { meta: { changes: 0 } }; },
          };
        },
        async run() { return { meta: { changes: 0 } }; },
        async first() { return null; },
      };
    },
  };
  const unknownCfg = await getOpenRouterModelConfig(emptyD1, "openai/expensive-unregistered-model");
  assert.equal(unknownCfg.is_enabled, 0, "Unknown OpenRouter model MUST fail closed with is_enabled=0");

  // 3. Static P0 guards: Paystack anti-replay post-refund, atomic AI credit delivery, recurring webhooks & manual receipt 410
  const paystackSrc = fs.readFileSync(path.join(root, "worker/src/paystackBilling.ts"), "utf8");
  const workerIndexSrc = fs.readFileSync(path.join(root, "worker/src/index.ts"), "utf8");
  assert.ok(
    paystackSrc.includes("WHERE reference = ? AND status IN ('pending', 'initialized') AND fulfilled_at IS NULL"),
    "fulfillPaidTransaction must lock strictly on pending/initialized AND fulfilled_at IS NULL"
  );
  assert.ok(
    paystackSrc.includes("['refunded', 'disputed', 'cancelled', 'revoked'].includes(currentTxStatus)") &&
      paystackSrc.includes("['refunded', 'disputed', 'cancelled', 'revoked'].includes(txStatusLower)") &&
      paystackSrc.includes("['refunded', 'disputed', 'cancelled', 'revoked'].includes(reverifyStatus)"),
    "All Paystack fulfillment/verify/otp/webhook/reverify paths must reject terminal statuses"
  );
  assert.ok(
    paystackSrc.includes("alreadyRefunded: true") && paystackSrc.includes("protection anti-double remboursement"),
    "retry-refund must block double refunds when already refunded"
  );
  assert.ok(
    paystackSrc.includes("INSERT OR IGNORE INTO user_ai_credits") &&
      paystackSrc.includes("COALESCE(gift_remaining, MAX(0, COALESCE(credits_balance, 0) - COALESCE(purchased_remaining, 0)))"),
    "AI credit fulfillment must be atomic and preserve legacy NULL gift_remaining"
  );
  assert.ok(
    paystackSrc.includes("AND app_key = ?") &&
      paystackSrc.includes("SELECT app_key FROM app_subscription_plans WHERE paystack_plan_code = ? LIMIT 1"),
    "subscription.create webhook must target exact app_key via paystack_plan_code"
  );
  assert.ok(
    paystackSrc.includes("manualReceiptEnabled: false") &&
      workerIndexSrc.includes("Les demandes manuelles de paiement/stockage par reçu sont définitivement désactivées"),
    "Manual receipt payment endpoints must be permanently disabled (410)"
  );

  // 4. Static P0 guards: workshop-backend OpenRouter telemetry auth, orGlobalCfgLoaded, subscription blocked, model governance
  const serverSrc = fs.readFileSync(path.join(root, "cloudflare-os/packages/workshop-backend/src/server.ts"), "utf8");
  assert.ok(
    serverSrc.includes('url.pathname === "/api/ai/openrouter/live-telemetry"') &&
      serverSrc.includes("if (!(await verifyWorkshopAdminAuth(req, db)))"),
    "/api/ai/openrouter/live-telemetry must require verifyWorkshopAdminAuth"
  );
  assert.ok(
    !serverSrc.includes("orGlobalCfg === DEFAULT_GLOBAL_CONFIG") &&
      serverSrc.includes("let orGlobalCfgLoaded = false;"),
    "orGlobalCfg must use boolean loaded flag instead of broken object identity comparison"
  );
  assert.ok(
    serverSrc.includes("code: \"SUBSCRIPTION_BLOCKED\""),
    "workshop-backend must enforce active_subscriptions.status = 'blocked' before AI inference"
  );
  assert.ok(
    !serverSrc.includes('if (modelIdToCheck.toLowerCase().endsWith(":free")) {\n            appModelPaidCreditsOnly = false;'),
    "Unassigned :free models must NOT bypass paid_credits_only"
  );

  // 5. Static P0 guards: dkd-studio-sandbox admin disable & decommissioned studycloud-agent
  const llmProvSrc = fs.readFileSync(path.join(root, "dkd-studio-sandbox/src/llmProvider.ts"), "utf8");
  const modelFacSrc = fs.readFileSync(path.join(root, "dkd-studio-sandbox/src/studioModelFactory.ts"), "utf8");
  const oldAgentSrc = fs.readFileSync(path.join(root, "studycloud-agent/src/server.ts"), "utf8");
  const clientApiSrc = fs.readFileSync(path.join(root, "src/services/api.ts"), "utf8");
  assert.ok(
    llmProvSrc.includes("d1Data?.hasExplicitAssignments || options?.strictDashboardOnly") &&
      modelFacSrc.includes("NO_ENABLED_MODEL_IN_DASHBOARD"),
    "dkd-studio-sandbox must fail closed when admin disables all models in dashboard"
  );
  assert.ok(
    oldAgentSrc.includes("ENDPOINT_DECOMMISSIONED") && oldAgentSrc.includes("status: 410"),
    "Old unauthenticated studycloud-agent worker must return 410 Gone"
  );
  assert.ok(
    !clientApiSrc.includes("${agentUrl}/api/create") && !clientApiSrc.includes("${agentUrl}/api/ai/creation"),
    "Frontend api.ts must no longer route creations to unauthenticated studycloud-agent"
  );

  console.log("PASS: All LOT 1 P0 Security, OpenRouter Governance, Billing & Paystack Production tests passed!");
}

runTests();
