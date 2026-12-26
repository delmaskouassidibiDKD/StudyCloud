/**
 * ============================================================================
 * STUDYCLOUD — PONT WEBSOCKET NATIF VERS CREATIONAGENT (CLOUDFLARE AGENTS SDK)
 * ============================================================================
 * Même cerveau Cloudflare Agents SDK (`useAgent` + `useAgentChat`) que DKD Studio,
 * connecté au Durable Object `CreationAgent` pour le Menu de Création :
 *  - Streaming WebSocket temps réel (premiers mots en ~1-2 s, résumable après F5)
 *  - Base documentaire SQLite par conversation (priorité au fichier en tête +
 *    rappel instantané des fichiers passés)
 *  - Outils pédagogiques structurés validés par Zod (QCM, Vrai/Faux, Flashcards,
 *    Carte Mentale, Résumé, Exercices, Devoir, Infographie, PDF)
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAgent } from 'agents/react';
import { useAgentChat } from '@cloudflare/ai-chat/react';
import type { UIMessage } from 'ai';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from './dkd-studio/sandboxClient';
import type {
  CreationAgentArtifact,
  CreationAgentFileSummary,
} from '../services/creationAgentClient';

export interface CreationAgentRemoteState {
  conversationId: string;
  status: 'idle' | 'streaming' | 'error';
  activeModelId: string;
  activeModelName: string;
  language: string;
  files: CreationAgentFileSummary[];
  priorityFileId: string | null;
  creationsCount: number;
  latestCreation: CreationAgentArtifact | null;
  creditsSpentSession: number;
  creditsRemaining: number | null;
  lastError: string | null;
  lastTurnTruncated?: boolean;
  updatedAt: string;
}

export interface CreationAgentController {
  conversationId: string;
  isConnected: () => boolean;
  sendPrompt: (payload: {
    prompt: string;
    modelId?: string;
    powerLevel?: 'standard' | 'puissant' | 'ultra';
    language?: string;
    priorityFileId?: string;
    voiceMode?: boolean;
    imageBase64?: string;
    mimeType?: string;
    documentImages?: Array<{ base64: string; mimeType?: string; name?: string }>;
    focusedPageContext?: {
      page: number;
      totalPages?: number;
      fileId?: string;
      fileName?: string;
      text?: string;
      highlight?: string;
    };
  }) => Promise<void>;
  stop: () => Promise<void>;
  upsertFile: (input: {
    fileId: string;
    fileName: string;
    mimeType?: string;
    extractedText?: string;
    imageBase64?: string;
    documentImages?: Array<{ base64: string; mimeType?: string; name?: string }>;
    pageCount?: number;
    setAsPriority?: boolean;
  }) => Promise<any>;
  setPriorityFile: (fileId: string) => Promise<any>;
  removeFile: (fileId: string) => Promise<any>;
  purgeConversation: () => Promise<any>;
}

interface CreationAgentBridgeProps {
  conversationId: string;
  selectedModel: string;
  powerLevel?: 'standard' | 'puissant' | 'ultra';
  language: string;
  onControllerChange: (controller: CreationAgentController | null) => void;
  onConnectionChange?: (connected: boolean) => void;
  onStreamUpdate?: (update: {
    conversationId: string;
    text: string;
    toolLabel: string;
    isStreaming: boolean;
    modelName: string;
  }) => void;
  onTurnFinished?: (payload: {
    conversationId: string;
    outcome: string;
    finalText: string;
    modelName: string;
    truncated?: boolean;
  }) => void;
  onCreationArtifact?: (artifact: CreationAgentArtifact) => void;
  onFilesState?: (files: CreationAgentFileSummary[], priorityFileId: string | null) => void;
  onError?: (message: string) => void;
}

const TOOL_LABELS: Record<string, string> = {
  list_conversation_files: 'Vérification de vos fichiers...',
  read_file_content: 'Lecture ciblée du fichier invoqué...',
  search_conversation_files: 'Recherche dans vos documents...',
  web_search: 'Recherche sur internet en direct...',
  create_quiz: 'Création du QCM structuré...',
  create_true_false: 'Création du Vrai ou Faux...',
  create_flashcards: 'Création des Cartes Mémoires...',
  create_mindmap: 'Construction de la Carte Mentale...',
  create_summary: 'Rédaction de la Fiche de Résumé...',
  create_exercises: 'Préparation des Exercices...',
  create_infographic: 'Mise en forme de l’Infographie...',
  create_infographic_image: 'Conception de l’Infographie illustrée...',
  create_image: 'Génération de l’Image...',
  create_document: 'Structuration du Document PDF...',
};

function extractNewTurnAssistantTextAndTool(
  messages: UIMessage[],
  baselineAssistantId: string | null,
  baselineAssistantCount: number
): { text: string; toolLabel: string; messageId: string } | null {
  const assistantMsgs = messages.filter((m) => m.role === 'assistant');
  if (assistantMsgs.length === 0) return null;
  const latest = assistantMsgs[assistantMsgs.length - 1];
  // Tant que le nouveau message assistant de CE tour n'a pas encore été créé, ne rien émettre !
  if (assistantMsgs.length <= baselineAssistantCount && latest.id === baselineAssistantId) {
    return null;
  }
  if (latest.id === baselineAssistantId) {
    return null;
  }

  let text = '';
  let toolLabel = '';
  const parts: any[] = Array.isArray((latest as any).parts) ? (latest as any).parts : [];
  for (const p of parts) {
    if (p?.type === 'text' && typeof p.text === 'string') {
      text += p.text;
    } else if (typeof p?.type === 'string' && p.type.startsWith('tool-')) {
      const rawToolName = p.type.slice(5);
      if (p.state === 'input-streaming' || p.state === 'input-available') {
        toolLabel = TOOL_LABELS[rawToolName] || 'Exécution d’un outil pédagogique...';
      }
    }
  }
  return { text, toolLabel, messageId: latest.id };
}

export const CreationAgentBridge: React.FC<CreationAgentBridgeProps> = ({
  conversationId,
  selectedModel,
  powerLevel = 'standard',
  language,
  onControllerChange,
  onConnectionChange,
  onStreamUpdate,
  onTurnFinished,
  onCreationArtifact,
  onFilesState,
  onError,
}) => {
  const token = useMemo(() => getStudyCloudSessionToken(), [conversationId]);
  const [wsConnected, setWsConnected] = useState(false);
  const wsConnectedRef = useRef(false);
  const remoteStateRef = useRef<CreationAgentRemoteState | null>(null);
  const lastCreationIdRef = useRef<string>('');
  const activeTurnRef = useRef<boolean>(false);
  const baselineAssistantIdRef = useRef<string | null>(null);
  const baselineAssistantCountRef = useRef<number>(0);

  const pendingBodyRef = useRef<Record<string, unknown>>({
    modelId: selectedModel || 'auto',
    powerLevel: powerLevel || 'standard',
    language: language || 'fr',
  });

  useEffect(() => {
    pendingBodyRef.current = {
      ...pendingBodyRef.current,
      modelId: selectedModel || 'auto',
      powerLevel: powerLevel || 'standard',
      language: language || 'fr',
    };
  }, [selectedModel, powerLevel, language]);

  const onConnectionRef = useRef(onConnectionChange);
  onConnectionRef.current = onConnectionChange;
  const onStreamRef = useRef(onStreamUpdate);
  onStreamRef.current = onStreamUpdate;
  const onTurnEndRef = useRef(onTurnFinished);
  onTurnEndRef.current = onTurnFinished;
  const onArtifactRef = useRef(onCreationArtifact);
  onArtifactRef.current = onCreationArtifact;
  const onFilesRef = useRef(onFilesState);
  onFilesRef.current = onFilesState;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const queryParams = useMemo<Record<string, string> | undefined>(
    () => (token ? { token } : undefined),
    [token]
  );

  const authHeaders = useMemo<Record<string, string> | undefined>(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token]
  );

  const agent = useAgent<CreationAgentRemoteState>({
    agent: 'creation-agent',
    name: conversationId,
    host: SANDBOX_WORKER_URL,
    query: queryParams,
    onOpen: () => {
      wsConnectedRef.current = true;
      setWsConnected(true);
      onConnectionRef.current?.(true);
    },
    onClose: () => {
      wsConnectedRef.current = false;
      setWsConnected(false);
      onConnectionRef.current?.(false);
    },
    onStateUpdate: (nextState) => {
      if (!nextState || typeof nextState !== 'object') return;
      remoteStateRef.current = nextState;

      if (Array.isArray(nextState.files)) {
        onFilesRef.current?.(nextState.files, nextState.priorityFileId || null);
      }

      const latest = nextState.latestCreation;
      if (latest && latest.id && latest.id !== lastCreationIdRef.current) {
        lastCreationIdRef.current = latest.id;
        // N'émettre que si la création vient d'être produite dans ce tour actif (évite doublons au reconnect)
        if (activeTurnRef.current) {
          onArtifactRef.current?.(latest);
        }
      }
    },
    onConnectionError: () => {
      wsConnectedRef.current = false;
      setWsConnected(false);
      onConnectionRef.current?.(false);
    },
  });

  const messagesRef = useRef<UIMessage[]>([]);

  const {
    messages,
    sendMessage,
    stop,
    isStreaming,
  } = useAgentChat<CreationAgentRemoteState, UIMessage>({
    agent,
    headers: authHeaders,
    resume: true,
    cancelOnClientAbort: false,
    autoContinueAfterToolResult: true,
    body: () => ({ ...pendingBodyRef.current }),
    onTurnEnd: (ev) => {
      if (!activeTurnRef.current) return;
      activeTurnRef.current = false;
      const extracted = extractNewTurnAssistantTextAndTool(
        messagesRef.current,
        baselineAssistantIdRef.current,
        baselineAssistantCountRef.current
      );
      const modelName = remoteStateRef.current?.activeModelName || 'Agent Delmas';
      onTurnEndRef.current?.({
        conversationId,
        outcome: ev?.outcome || 'completed',
        finalText: extracted?.text || '',
        modelName,
        truncated: Boolean(remoteStateRef.current?.lastTurnTruncated),
      });
    },
    onError: (err) => {
      if (!activeTurnRef.current) return;
      activeTurnRef.current = false;
      onErrorRef.current?.(err?.message || 'Erreur CreationAgent.');
    },
  });

  messagesRef.current = messages;

  // Propager UNIQUEMENT le nouveau message assistant de ce tour (zéro répétition du tour précédent)
  useEffect(() => {
    if (!activeTurnRef.current) return;
    const extracted = extractNewTurnAssistantTextAndTool(
      messages,
      baselineAssistantIdRef.current,
      baselineAssistantCountRef.current
    );
    if (!extracted) return;
    const modelName = remoteStateRef.current?.activeModelName || 'Agent Delmas';
    onStreamRef.current?.({
      conversationId,
      text: extracted.text,
      toolLabel: extracted.toolLabel,
      isStreaming,
      modelName,
    });
  }, [messages, isStreaming, conversationId]);

  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  const stopRef = useRef(stop);
  stopRef.current = stop;
  const agentRef = useRef(agent);
  agentRef.current = agent;

  useEffect(() => {
    const controller: CreationAgentController = {
      conversationId,
      isConnected: () => wsConnectedRef.current,
      sendPrompt: async (payload) => {
        // Capturer l'état exact avant ce nouveau tour pour ignorer les anciennes réponses
        const existingAssistants = messagesRef.current.filter((m) => m.role === 'assistant');
        baselineAssistantCountRef.current = existingAssistants.length;
        baselineAssistantIdRef.current =
          existingAssistants.length > 0 ? existingAssistants[existingAssistants.length - 1].id : null;

        let detectedTimeZone = 'UTC';
        try {
          detectedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        } catch {}

        activeTurnRef.current = true;
        pendingBodyRef.current = {
          modelId: payload.modelId || selectedModel || 'auto',
          powerLevel: payload.powerLevel || powerLevel || 'standard',
          language: payload.language || language || 'fr',
          timeZone: detectedTimeZone,
          ...(payload.priorityFileId ? { priorityFileId: payload.priorityFileId } : {}),
          ...(payload.voiceMode ? { voiceMode: true } : {}),
          ...(payload.imageBase64 ? { imageBase64: payload.imageBase64 } : {}),
          ...(payload.mimeType ? { mimeType: payload.mimeType } : {}),
          ...(Array.isArray(payload.documentImages) && payload.documentImages.length > 0
            ? { documentImages: payload.documentImages.slice(0, 4) }
            : {}),
          ...(payload.focusedPageContext ? { focusedPageContext: payload.focusedPageContext } : {}),
        };
        await sendMessageRef.current(
          { text: String(payload.prompt || '').trim() },
          { body: { ...pendingBodyRef.current } }
        );
      },
      stop: async () => {
        activeTurnRef.current = false;
        try {
          stopRef.current();
        } catch {}
        try {
          await (agentRef.current as any).call('stopActiveTurn', []);
        } catch {}
      },
      upsertFile: async (input) => {
        return (agentRef.current as any).call('upsertFile', [input]);
      },
      setPriorityFile: async (fileId) => {
        return (agentRef.current as any).call('setPriorityFile', [{ fileId }]);
      },
      removeFile: async (fileId) => {
        return (agentRef.current as any).call('removeFile', [{ fileId }]);
      },
      purgeConversation: async () => {
        activeTurnRef.current = false;
        return (agentRef.current as any).call('purgeConversation', []);
      },
    };

    onControllerChange(controller);
    return () => {
      onControllerChange(null);
    };
  }, [conversationId, onControllerChange, wsConnected]);

  return null;
};
