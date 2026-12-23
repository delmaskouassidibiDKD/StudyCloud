/**
 * ============================================================================
 * DKD STUDIO — PHASE 3 : PONT WEBSOCKET NATIF VERS STUDIOAGENT (CLOUDFLARE)
 * ============================================================================
 * Remplace le SSE artisanal + polling HTTP toutes les 2,2 s par les hooks officiels
 * Cloudflare Agents SDK :
 *  - `useAgent<StudioAgentRemoteState>` : WebSocket hibernant, sync d'état DO temps réel,
 *    RPC `@callable()`, et mises à jour MCP live (`onMcpUpdate`)
 *  - `useAgentChat` : persistance SQLite native, streaming résumable après F5 (`resume: true`),
 *    et approbation Human-in-the-Loop native (`addToolApprovalResponse`) pour `needsApproval`
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAgent } from 'agents/react';
import { useAgentChat } from '@cloudflare/ai-chat/react';
import type { UIMessage } from 'ai';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from './sandboxClient';
import {
  mapUIMessagesToStudioView,
  type MappedStudioChatView,
  type StudioAgentRemoteState,
} from './studioAgentMapper';
import type { StudioMcpServerStatus, StudioPermissionMode } from './types';

export interface StudioAgentSendPayload {
  prompt: string;
  mode: 'agent' | 'lite' | 'plan' | 'fix';
  projectName: string;
  template: string;
  modelId: string;
  powerLevel?: 'standard' | 'puissant' | 'ultra';
  permissionMode: StudioPermissionMode;
  designPresetId?: string | null;
  imageDataUrl?: string | null;
}

export interface StudioAgentController {
  projectId: string;
  sendPrompt: (payload: StudioAgentSendPayload) => Promise<void>;
  respondApproval: (params: { approvalId: string; approved: boolean; reason?: string }) => Promise<void>;
  stop: () => Promise<void>;
  clearHistory: () => void;
  syncConfig: (cfg: {
    modelId?: string;
    permissionMode?: StudioPermissionMode;
    designPresetId?: string;
    projectName?: string;
  }) => Promise<void>;
  connectMcpServer: (input: {
    name: string;
    url: string;
    headers?: Record<string, string>;
  }) => Promise<{ ok: boolean; id?: string; state?: string; authUrl?: string; error?: string }>;
  disconnectMcpServer: (id: string) => Promise<{ ok: boolean }>;
  listMcpServers: () => Promise<any>;
}

export interface StudioAgentBridgeSnapshot extends MappedStudioChatView {
  projectId: string;
  connected: boolean;
  isStreaming: boolean;
  isRecovering: boolean;
  remoteState: StudioAgentRemoteState | null;
  connectionError: string | null;
  hasRemoteMessages: boolean;
}

interface StudioAgentBridgeProps {
  projectId: string;
  projectName: string;
  template: string;
  selectedModel: string;
  powerLevel?: 'standard' | 'puissant' | 'ultra';
  permissionMode: StudioPermissionMode;
  designPresetId?: string;
  onControllerChange: (controller: StudioAgentController | null) => void;
  onSnapshot: (snapshot: StudioAgentBridgeSnapshot) => void;
  onFilesRevisionChange: (projectId: string, revision: number) => void;
  onTurnFinished: (projectId: string, outcome: string) => void;
  onMcpUpdate?: (statuses: StudioMcpServerStatus[], toolsCount: number) => void;
  onError?: (message: string) => void;
}

function parseDataUrlMediaType(dataUrl: string): string {
  const m = /^data:([^;,]+);base64,/i.exec(String(dataUrl || ''));
  return m?.[1] || 'image/png';
}

export const StudioAgentBridge: React.FC<StudioAgentBridgeProps> = ({
  projectId,
  projectName,
  template,
  selectedModel,
  powerLevel = 'standard',
  permissionMode,
  designPresetId = 'auto',
  onControllerChange,
  onSnapshot,
  onFilesRevisionChange,
  onTurnFinished,
  onMcpUpdate,
  onError,
}) => {
  const token = useMemo(() => getStudyCloudSessionToken(), [projectId]);
  const [remoteState, setRemoteState] = useState<StudioAgentRemoteState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const lastFilesRevRef = useRef<number>(0);
  const pendingBodyRef = useRef<Record<string, unknown>>({
    projectName,
    template,
    modelId: selectedModel,
    powerLevel,
    permissionMode,
    designPresetId,
    mode: 'agent',
    workerOrigin: SANDBOX_WORKER_URL,
  });

  // Toujours maintenir le body par défaut synchronisé avec la config UI courante
  useEffect(() => {
    pendingBodyRef.current = {
      ...pendingBodyRef.current,
      projectName,
      template,
      modelId: selectedModel,
      powerLevel,
      permissionMode,
      designPresetId,
      workerOrigin: SANDBOX_WORKER_URL,
    };
  }, [projectName, template, selectedModel, powerLevel, permissionMode, designPresetId]);

  const onFilesRevRef = useRef(onFilesRevisionChange);
  onFilesRevRef.current = onFilesRevisionChange;
  const onTurnFinishedRef = useRef(onTurnFinished);
  onTurnFinishedRef.current = onTurnFinished;
  const onMcpUpdateRef = useRef(onMcpUpdate);
  onMcpUpdateRef.current = onMcpUpdate;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  const queryParams = useMemo<Record<string, string> | undefined>(
    () => (token ? { token } : undefined),
    [token]
  );

  const authHeaders = useMemo<Record<string, string> | undefined>(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token]
  );

  const agent = useAgent<StudioAgentRemoteState>({
    agent: 'studio-agent',
    name: projectId,
    host: SANDBOX_WORKER_URL,
    query: queryParams,
    onOpen: () => {
      setWsConnected(true);
    },
    onClose: () => {
      setWsConnected(false);
    },
    onStateUpdate: (nextState) => {
      if (!nextState || typeof nextState !== 'object') return;
      setRemoteState(nextState);
      const rev = Number(nextState.filesRevision || 0);
      if (rev > lastFilesRevRef.current) {
        lastFilesRevRef.current = rev;
        onFilesRevRef.current(projectId, rev);
      }
    },
    onMcpUpdate: (mcpState) => {
      if (!mcpState || !onMcpUpdateRef.current) return;
      const serversObj = (mcpState as any).servers || {};
      const toolsArr = Array.isArray((mcpState as any).tools) ? (mcpState as any).tools : [];
      const statuses: StudioMcpServerStatus[] = Object.entries(serversObj).map(([id, srv]: [string, any]) => {
        const srvTools = toolsArr.filter((t: any) => t?.serverId === id).length;
        const isReady = String(srv?.state || '').toLowerCase() === 'ready';
        return {
          id,
          name: String(srv?.name || id),
          ok: isReady,
          toolsCount: srvTools,
          error: !isReady && srv?.state ? `État : ${srv.state}` : undefined,
        };
      });
      onMcpUpdateRef.current(statuses, toolsArr.length);
    },
    onConnectionError: (err) => {
      setWsConnected(false);
      onErrorRef.current?.(err?.message || 'Connexion WebSocket StudioAgent interrompue.');
    },
  });

  const {
    messages,
    sendMessage,
    stop,
    clearHistory,
    addToolApprovalResponse,
    status,
    isStreaming,
    isRecovering,
    error,
    connectionError,
  } = useAgentChat<StudioAgentRemoteState, UIMessage>({
    agent,
    headers: authHeaders,
    resume: true,
    cancelOnClientAbort: false,
    autoContinueAfterToolResult: true,
    body: () => ({ ...pendingBodyRef.current }),
    onTurnEnd: (ev) => {
      onTurnFinishedRef.current(projectId, ev.outcome);
    },
    onError: (err) => {
      onErrorRef.current?.(err?.message || 'Erreur lors de la réponse StudioAgent.');
    },
  });

  // Exposer le contrôleur impératif à DkdReplitStudio
  const controllerRef = useRef<StudioAgentController | null>(null);
  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  const addApprovalRef = useRef(addToolApprovalResponse);
  addApprovalRef.current = addToolApprovalResponse;
  const stopRef = useRef(stop);
  stopRef.current = stop;
  const clearHistoryRef = useRef(clearHistory);
  clearHistoryRef.current = clearHistory;
  const agentRef = useRef(agent);
  agentRef.current = agent;

  useEffect(() => {
    const ctrl: StudioAgentController = {
      projectId,
      sendPrompt: async (payload) => {
        pendingBodyRef.current = {
          projectName: payload.projectName,
          template: payload.template,
          modelId: payload.modelId,
          powerLevel: payload.powerLevel || powerLevel || 'standard',
          permissionMode: payload.mode === 'plan' ? 'plan' : payload.permissionMode,
          designPresetId: payload.designPresetId || 'auto',
          mode: payload.mode,
          workerOrigin: SANDBOX_WORKER_URL,
        };

        const text = String(payload.prompt || '').trim();
        const files = payload.imageDataUrl
          ? [
              {
                type: 'file' as const,
                mediaType: parseDataUrlMediaType(payload.imageDataUrl),
                url: payload.imageDataUrl,
                filename: 'maquette.png',
              },
            ]
          : undefined;

        await sendMessageRef.current(
          {
            text: text || 'Reproduis fidèlement cette maquette dans une application moderne complète.',
            ...(files ? { files } : {}),
          },
          {
            body: { ...pendingBodyRef.current },
          }
        );
      },
      respondApproval: async ({ approvalId, approved, reason }) => {
        addApprovalRef.current({
          id: approvalId,
          approved,
          ...(reason ? { reason } : {}),
        });
      },
      stop: async () => {
        try {
          await stopRef.current();
        } catch {}
        try {
          await agentRef.current.call('stopActiveTurn', []);
        } catch {}
      },
      clearHistory: () => {
        clearHistoryRef.current();
      },
      syncConfig: async (cfg) => {
        try {
          await agentRef.current.call('setStudioConfig', [cfg]);
        } catch {}
      },
      connectMcpServer: async (input) => {
        try {
          return (await agentRef.current.call('connectMcpServer', [input])) as any;
        } catch (err: any) {
          return { ok: false, error: err?.message || 'Erreur RPC MCP.' };
        }
      },
      disconnectMcpServer: async (id) => {
        try {
          return (await agentRef.current.call('disconnectMcpServer', [{ id }])) as any;
        } catch {
          return { ok: false };
        }
      },
      listMcpServers: async () => {
        try {
          return await agentRef.current.call('listMcpServers', []);
        } catch {
          return null;
        }
      },
    };
    controllerRef.current = ctrl;
    onControllerChange(ctrl);
    return () => {
      controllerRef.current = null;
      onControllerChange(null);
    };
  }, [projectId, onControllerChange]);

  // Synchroniser le snapshot projeté vers DkdReplitStudio à chaque évolution du flux WebSocket
  const effectiveStreaming = isStreaming || status === 'submitted' || status === 'streaming';
  const mappedView = useMemo(
    () =>
      mapUIMessagesToStudioView({
        uiMessages: messages,
        remoteState,
        isStreaming: effectiveStreaming,
        isRecovering,
      }),
    [messages, remoteState, effectiveStreaming, isRecovering]
  );

  useEffect(() => {
    onSnapshotRef.current({
      ...mappedView,
      projectId,
      connected: wsConnected || agent.identified,
      isStreaming: effectiveStreaming,
      isRecovering,
      remoteState,
      connectionError: connectionError?.message || error?.message || null,
      hasRemoteMessages: messages.length > 0,
    });
  }, [
    mappedView,
    projectId,
    wsConnected,
    agent.identified,
    effectiveStreaming,
    isRecovering,
    remoteState,
    connectionError,
    error,
    messages.length,
  ]);

  return null;
};
