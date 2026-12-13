/**
 * ============================================================================
 * DKD STUDIO — PHASE 7B : CLIENT MCP (MODEL CONTEXT PROTOCOL — JSON-RPC 2.0)
 * ============================================================================
 * Permet à Agent Delmas de découvrir et d'appeler dynamiquement des outils
 * exposés par des serveurs MCP distants (HTTP / Streamable HTTP) déclarés dans
 * `.dkd/mcp.json` sans jamais coder d'outil en dur dans l'agent !
 *
 * Sécurité SSRF stricte :
 *  - Uniquement `https://`
 *  - Blocage strict de localhost, loopback, RFC1918 (10/8, 172.16/12, 192.168/16),
 *    métadonnées cloud (169.254.169.254) et IPv6 privées.
 * ============================================================================
 */

import type { AgentToolSpec } from "./llmProvider";

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  readOnly?: boolean;
  headers?: Record<string, string>;
}

export interface DiscoveredMcpTool {
  qualifiedName: string; // mcp__<serverSlug>__<toolName>
  serverId: string;
  serverName: string;
  serverUrl: string;
  remoteToolName: string;
  readOnly: boolean;
  spec: AgentToolSpec;
  server: McpServerConfig;
}

const PRIVATE_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /^localhost\./i,
  /^0\./,
  /^127\./,
  /^10\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\d+$/, // IP décimale entière (ex: 2852039166)
  /^0x[0-9a-f]+$/i, // IP hexadécimale
  /^\[?::\]?$/,
  /^\[?::1\]?$/,
  /^\[?::ffff:/i, // IPv4-mapped IPv6 ([::ffff:127.0.0.1] / [::ffff:169.254.169.254])
  /^\[?0:0:0:0:0:(?:0|ffff):/i,
  /^\[?fc[0-9a-f]{2}:/i,
  /^\[?fd[0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
  /metadata\.google\.internal$/i,
  /^dkd-studio-sandbox\./i,
];

export function validateMcpServerUrl(rawUrl: string): { ok: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { ok: false, error: "URL MCP vide." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL MCP invalide." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Seules les URLs HTTPS sécurisées sont autorisées pour MCP." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Les identifiants intégrés dans l'URL MCP sont interdits." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".") || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    return { ok: false, error: `Hôte privé ou local interdit pour MCP (${host}).` };
  }
  return { ok: true, normalized: parsed.toString() };
}

function sanitizeSlug(raw: string): string {
  return (
    String(raw || "mcp")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 24) || "srv"
  );
}

export function parseMcpConfigFromFile(rawJson: string | undefined | null): McpServerConfig[] {
  if (!rawJson || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    const list: any[] = Array.isArray(parsed?.servers)
      ? parsed.servers
      : parsed?.mcpServers && typeof parsed.mcpServers === "object"
        ? Object.entries(parsed.mcpServers).map(([id, cfg]: [string, any]) => ({
            id,
            name: cfg?.name || id,
            ...(cfg || {}),
          }))
        : [];

    const out: McpServerConfig[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const check = validateMcpServerUrl(String(item.url || ""));
      if (!check.ok || !check.normalized) continue;
      const id = sanitizeSlug(String(item.id || item.name || `mcp_${out.length + 1}`));
      const safeHeaders: Record<string, string> = {};
      if (item.headers && typeof item.headers === "object") {
        for (const [k, v] of Object.entries(item.headers)) {
          if (typeof k === "string" && typeof v === "string" && k.length < 64 && v.length < 1024) {
            safeHeaders[k] = v;
          }
        }
      }
      out.push({
        id,
        name: String(item.name || id).slice(0, 60),
        url: check.normalized,
        enabled: item.enabled !== false,
        readOnly: Boolean(item.readOnly),
        ...(Object.keys(safeHeaders).length > 0 ? { headers: safeHeaders } : {}),
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function serializeMcpConfig(servers: McpServerConfig[]): string {
  return JSON.stringify(
    {
      version: 1,
      servers: servers.map((s) => ({
        id: sanitizeSlug(s.id || s.name),
        name: String(s.name || s.id).slice(0, 60),
        url: s.url,
        enabled: s.enabled !== false,
        readOnly: Boolean(s.readOnly),
        ...(s.headers && Object.keys(s.headers).length > 0 ? { headers: s.headers } : {}),
      })),
    },
    null,
    2
  );
}

/**
 * Exécute un appel JSON-RPC 2.0 MCP (supporte JSON direct et SSE Streamable HTTP).
 */
async function sendMcpJsonRpc(
  server: McpServerConfig,
  method: string,
  params: Record<string, any> = {},
  timeoutMs = 10_000
): Promise<{ ok: boolean; result?: any; error?: string }> {
  const urlCheck = validateMcpServerUrl(server.url);
  if (!urlCheck.ok || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.error || "URL MCP invalide." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(urlCheck.normalized, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(server.headers || {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: `dkd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        method,
        params,
      }),
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        error: `Redirection HTTP ${res.status} bloquée par sécurité anti-SSRF MCP.`,
      };
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, error: `MCP HTTP ${res.status}: ${txt.slice(0, 220)}` };
    }

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const rawText = await res.text();
    let rpcPayload: any = null;

    if (ct.includes("text/event-stream")) {
      // Extraire la dernière frame JSON-RPC `data: {...}`
      const lines = rawText.split(/\r?\n/);
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const body = line.slice(5).trim();
        if (!body || body === "[DONE]") continue;
        try {
          const parsed = JSON.parse(body);
          if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
            rpcPayload = parsed;
          }
        } catch {}
      }
    } else {
      try {
        rpcPayload = JSON.parse(rawText);
      } catch {
        return { ok: false, error: "Réponse MCP non-JSON." };
      }
    }

    if (!rpcPayload) {
      return { ok: false, error: "Réponse JSON-RPC MCP vide." };
    }
    if (rpcPayload.error) {
      return { ok: false, error: String(rpcPayload.error.message || JSON.stringify(rpcPayload.error)).slice(0, 300) };
    }
    return { ok: true, result: rpcPayload.result };
  } catch (err: any) {
    return { ok: false, error: err?.name === "AbortError" ? "Timeout serveur MCP." : String(err?.message || "Erreur réseau MCP.") };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Découvre dynamiquement les outils exposés par tous les serveurs MCP actifs du projet.
 */
export async function discoverMcpToolsForServers(
  servers: McpServerConfig[]
): Promise<{ tools: DiscoveredMcpTool[]; serverStatuses: Array<{ id: string; name: string; ok: boolean; toolsCount: number; error?: string }> }> {
  const active = servers.filter((s) => s.enabled !== false).slice(0, 5);
  if (active.length === 0) return { tools: [], serverStatuses: [] };

  const tools: DiscoveredMcpTool[] = [];
  const serverStatuses: Array<{ id: string; name: string; ok: boolean; toolsCount: number; error?: string }> = [];

  await Promise.all(
    active.map(async (server) => {
      // Handshake initialize best-effort (certains serveurs stateless passent directement à tools/list)
      await sendMcpJsonRpc(
        server,
        "initialize",
        {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "dkd-studio", version: "7.2.0" },
        },
        4500
      ).catch(() => {});

      const listRes = await sendMcpJsonRpc(server, "tools/list", {}, 7000);
      if (!listRes.ok) {
        serverStatuses.push({ id: server.id, name: server.name, ok: false, toolsCount: 0, error: listRes.error });
        return;
      }

      const rawTools: any[] = Array.isArray(listRes.result?.tools) ? listRes.result.tools : [];
      const srvSlug = sanitizeSlug(server.id || server.name);
      let added = 0;

      for (const rt of rawTools.slice(0, 12)) {
        const remoteName = String(rt?.name || "").trim();
        if (!remoteName) continue;
        const safeToolSlug = sanitizeSlug(remoteName);
        const qualifiedName = `mcp__${srvSlug}__${safeToolSlug}`;
        const inputSchema =
          rt?.inputSchema && typeof rt.inputSchema === "object"
            ? rt.inputSchema
            : { type: "object", properties: {} };

        tools.push({
          qualifiedName,
          serverId: server.id,
          serverName: server.name,
          serverUrl: server.url,
          remoteToolName: remoteName,
          readOnly: Boolean(server.readOnly || rt?.annotations?.readOnlyHint),
          server,
          spec: {
            name: qualifiedName,
            description: `[MCP · ${server.name}] ${String(rt?.description || remoteName).slice(0, 260)}`,
            parameters: inputSchema,
          },
        });
        added++;
      }

      serverStatuses.push({ id: server.id, name: server.name, ok: true, toolsCount: added });
    })
  );

  return { tools, serverStatuses };
}

/**
 * Invoque un outil MCP distant découvert et normalise sa réponse.
 */
export async function callMcpTool(
  tool: DiscoveredMcpTool,
  args: Record<string, any>
): Promise<{ ok: boolean; output: string; durationMs: number }> {
  const startedAt = Date.now();
  const res = await sendMcpJsonRpc(
    tool.server,
    "tools/call",
    {
      name: tool.remoteToolName,
      arguments: args || {},
    },
    15_000
  );
  const durationMs = Date.now() - startedAt;

  if (!res.ok) {
    return { ok: false, output: res.error || "Erreur appel MCP.", durationMs };
  }

  const contentBlocks = Array.isArray(res.result?.content) ? res.result.content : null;
  let text = "";
  if (contentBlocks) {
    text = contentBlocks
      .map((b: any) => {
        if (typeof b === "string") return b;
        if (b?.type === "text" && typeof b.text === "string") return b.text;
        return JSON.stringify(b);
      })
      .join("\n");
  } else {
    text = typeof res.result === "string" ? res.result : JSON.stringify(res.result ?? {});
  }

  return {
    ok: !res.result?.isError,
    output: text.slice(0, 12_000),
    durationMs,
  };
}
