import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Globe, Send, ThumbsUp, ThumbsDown, Copy, Check, X, FileText, Sparkles, Loader2, Clock, Plus, Trash2, Search, MessageSquare, ChevronRight, Brain, Presentation, ChevronDown, ChevronUp, Layers, Zap, Palette, HelpCircle, Download, Upload, Square, WifiOff, RotateCw, AlertTriangle, Coins, ArrowRight, Menu, Pin, Eye, AudioLines, Mic, MicOff, Wand2, Undo2, FolderOpen } from 'lucide-react';
import { DnaLogo } from './DnaLogo';
import { DelmasRobot } from './DelmasRobot';
import { FileIconBadge } from './FileIconBadge';
import { SkeletonWaveBox } from './SkeletonWave';
import { MathText, stripAiReasoningScratchpad } from './MathText';
import { sendChatMessageToAi, saveAiReaction, removeAiAttachment, StudyCloudAPI, getGeminiApiKey, safeJsonParse, getWorkerApiUrl, getActiveTokensPerCredit, convertTokensToCredits, formatConsumedCreditsDisplay, getAiBillingConfig, getUserAiCreditsLive, computeEffectiveAiCreditBalance } from '../services/api';
import { getCurrentUserId } from '../services/userSync';
import { aiBackgroundManager } from '../services/aiBackgroundManager';
import { getFileBlob, resolveCleanDocumentBlob } from '../services/localFileStorage';
import { extractDocumentDetails, extractSinglePdfPageOnDemand, isPlaceholderExtractedText, resolveImageBase64 } from '../services/documentTextExtractor';
import { isValidRasterImageBase64 } from '../services/fileTypeValidator';
import {
  MAX_CONVERSATION_ATTACHED_FILES,
  MAX_CONVERSATION_MEMORY_FILES,
  subscribeSessionDocuments,
  getSessionDocumentsSnapshot,
  getPrimarySessionDocument,
  getPrioritySessionFileId,
  setPrioritySessionFileId,
  hydrateSessionDocumentsFromAgent,
  ingestFileIntoSession,
  syncSessionDocumentsFromServer,
  syncSelectionToServer,
  removeSessionDocumentFromMemory,
  setActiveSessionConversationId,
  isDocumentReadyInSession,
  resolveItemStableFileId,
  getCachedSessionExtractedText,
  setCachedSessionExtractedText,
  markSessionDocumentReadyLocally,
  clearSessionDocumentsForConversation,
  type ClientSessionDocument,
} from '../services/sessionDocumentService';
import { CreationAgentBridge, type CreationAgentController } from './CreationAgentBridge';
import { AiModelPowerSelector } from './AiModelPowerSelector';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../services/appAiModelsService';
import { LiveVoiceOverlay } from './LiveVoiceOverlay';
import { generateStudyImage, generateStudyInfographicPoster, stripSandboxImageToken, unlockMobileVoiceAudio, transcribeAudioBlobWithCloudflare, proofreadDictatedText, isNativeSpeechRecognitionSupported } from '../services/liveVoiceEngine';
import { registerImageCreation } from '../services/imageCreationStore';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from './dkd-studio/sandboxClient';
import {
  syncFileToCreationAgent,
  setPriorityFileInCreationAgent,
  removeFileFromCreationAgent,
  listCreationAgentFiles,
  getCreationAgentFileText,
  purgeCreationAgentConversation,
  downloadStudyFileFast,
  type CreationAgentArtifact,
  type CreationAgentFileSummary,
} from '../services/creationAgentClient';
import { useStudyLanguage, tStudy } from '../utils/studyTranslations';
import { sanitizeSvg } from '../utils/sanitizeHtml';
import { ChatInteractiveChartCard, ChatInteractiveVisualCard } from './ChatVisualBlocks';
import { ChatPagePreviewCard, type ChatPagePreviewContext } from './ChatPagePreviewCard';

// Helpers robustes et infaillibles de stockage local pour l'AssistantChat (garantis sans ReferenceError)
const safeGetItem = (key: string, fallback: string = ''): string => {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const val = localStorage.getItem(key);
    return val !== null && val !== undefined ? val : fallback;
  } catch {
    return fallback;
  }
};

const safeSetItem = (key: string, value: string): boolean => {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

const safeLocalStorageRemove = (key: string): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(key);
  } catch { }
};

/**
 * Fusionne équitablement 1 ou 2 documents (50/50 avec redistribution du surplus si un fichier est court)
 * et échantillonne début / milieu / fin lorsqu'un document est très long pour préserver un maximum de contenu.
 */
const sampleBalancedDocumentText = (raw: string, budget: number): string => {
  const clean = String(raw || '').trim();
  if (clean.length <= budget) return clean;
  if (budget < 1200) return clean.slice(0, budget);
  const head = Math.floor(budget * 0.42);
  const mid = Math.floor(budget * 0.33);
  const tail = Math.max(200, budget - head - mid - 70);
  const midStart = Math.max(head, Math.floor((clean.length - mid) / 2));
  const tailStart = Math.max(midStart + mid, clean.length - tail);
  return `${clean.slice(0, head).trim()}\n\n[... EXTRAIT CENTRAL DU DOCUMENT ...]\n\n${clean.slice(midStart, midStart + mid).trim()}\n\n[... FIN DU DOCUMENT ...]\n\n${clean.slice(tailStart).trim()}`;
};

const mergeDocumentsEqually = (
  docs: Array<{ name: string; text: string }>,
  totalBudget = 120_000
): string => {
  if (!Array.isArray(docs) || docs.length === 0) return '';
  if (docs.length === 1) {
    return sampleBalancedDocumentText(docs[0].text, totalBudget);
  }
  const budgets = new Array<number>(docs.length).fill(0);
  let remaining = totalBudget;
  const equalShare = Math.floor(totalBudget / docs.length);
  const longIndices: number[] = [];

  docs.forEach((doc, idx) => {
    const len = doc.text.trim().length;
    if (len <= equalShare) {
      budgets[idx] = len;
      remaining -= len;
    } else {
      longIndices.push(idx);
    }
  });

  if (longIndices.length > 0 && remaining > 0) {
    const shareLong = Math.floor(remaining / longIndices.length);
    for (const idx of longIndices) {
      budgets[idx] = Math.min(docs[idx].text.trim().length, shareLong);
    }
  }

  return docs
    .map((doc, idx) => {
      const sampled = sampleBalancedDocumentText(doc.text, Math.max(1200, budgets[idx]));
      return `═══ [DOCUMENT ${idx + 1}/${docs.length} (TRAITEMENT ÉGAL) : « ${doc.name} »] ═══\n${sampled}`;
    })
    .join('\n\n');
};
import { parseOrBuildAiCreation } from '../services/aiCreationGenerator';
import { AiCreation, AiCreationType, ModuleId } from './ai-creations/types';


export interface SupportedChatLanguage {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  promptInstruction: string;
}

export const SUPPORTED_CHAT_LANGUAGES: SupportedChatLanguage[] = [
  {
    code: 'fr',
    name: 'Français',
    nativeName: 'Français',
    flag: '🇫🇷',
    promptInstruction: 'TU RÉPONDS EXCLUSIVEMENT ET TOTALEMENT EN FRANÇAIS SOIGNÉ, CLAIR ET PÉDAGOGIQUE. Toutes les réponses de discussion et toutes les créations de modules doivent être rédigées à 100% en français.'
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    flag: '🇬🇧',
    promptInstruction: 'YOU MUST RESPOND EXCLUSIVELY AND TOTALLY IN HIGH-QUALITY, PEDAGOGICAL ENGLISH. All chat responses, explanations, problem statements, questions and learning creations must be strictly 100% in English.'
  },
  {
    code: 'zh',
    name: 'Chinois',
    nativeName: '中文',
    flag: '🇨🇳',
    promptInstruction: '你必须完全使用标准、严谨且富有教学性的中文进行回答。所有的对话、解析以及生成的交互式学习模块都必须严格100%使用中文 (All responses and creations must be 100% in Chinese).'
  },
  {
    code: 'ja',
    name: 'Japonais',
    nativeName: '日本語',
    flag: '🇯🇵',
    promptInstruction: 'すべての回答、解説、および生成される学習モジュールは、完全に丁寧でわかりやすい日本語で100%記述してください (All responses and creations must be 100% in Japanese).'
  },
  {
    code: 'de',
    name: 'Allemand',
    nativeName: 'Deutsch',
    flag: '🇩🇪',
    promptInstruction: 'DU MUSST AUSSCHLIESSLICH UND VOLLSTÄNDIG AUF DEUTSCH ANTWORTEN. Alle Antworten, Erklärungen und erstellten interaktiven Lernmodule müssen zu 100% auf Deutsch verfasst sein (All responses and creations must be 100% in German).'
  },
  {
    code: 'es',
    name: 'Espagnol',
    nativeName: 'Español',
    flag: '🇪🇸',
    promptInstruction: 'DEBES RESPONDER EXCLUSIVA Y TOTALMENTE EN ESPAÑOL CLARO Y PEDAGÓGICO. Todas las respuestas, explicaciones y creaciones de aprendizaje deben estar al 100% en español (All responses and creations must be 100% in Spanish).'
  },
  {
    code: 'ar',
    name: 'Arabe',
    nativeName: 'العربية',
    flag: '🇸🇦',
    promptInstruction: 'يجب عليك الإجابة حصرياً وبالكامل باللغة العربية الفصحى الواضحة والتعليمية. جميع الردود والشروحات والوحدات التعليمية التفاعلية المنشأة يجب أن تكون بنسبة 100% باللغة العربية (All responses and creations must be 100% in Arabic).'
  },
  {
    code: 'ru',
    name: 'Russe',
    nativeName: 'Русский',
    flag: '🇷🇺',
    promptInstruction: 'ВЫ ДОЛЖНЫ ОТВЕЧАТЬ ИСКЛЮЧИТЕЛЬНО И ПОЛНОСТЬЮ НА РУССКОМ ЯЗЫКЕ. Все ответы, пояснения и интерактивные учебные модули должны быть строго на 100% на русском языке (All responses and creations must be 100% in Russian).'
  },
  {
    code: 'pt',
    name: 'Portugais',
    nativeName: 'Português',
    flag: '🇵🇹',
    promptInstruction: 'DEVE RESPONDER EXCLUSIVA E TOTALMENTE EM PORTUGUÊS CLARO E PEDAGÓGICO. Todas as respostas, explicações e módulos de estudo devem estar 100% em português (All responses and creations must be 100% in Portuguese).'
  },
  {
    code: 'it',
    name: 'Italien',
    nativeName: 'Italiano',
    flag: '🇮🇹',
    promptInstruction: 'DEVI RISPONDERE ESCLUSIVAMENTE E TOTALMENTE IN ITALIANO CHIARO E PEDAGOGICO. Tutte le risposte, le spiegazioni e i moduli interattivi creati devono essere rigorosamente al 100% in italiano (All responses and creations must be 100% in Italian).'
  }
];

interface Message {
  id: string;
  text: string;
  sender: 'user' | 'ai';
  isStreaming?: boolean;
  reaction?: 'like' | 'dislike' | null;
  attachedFileName?: string;
  imageUrl?: string;
  createdAt?: string;
  model?: string;
  isPowerMode?: boolean;
  isError?: boolean;
  errorType?: 'network' | 'server';
  retryPrompt?: string;
  tokens?: number;
  credits?: number;
  truncated?: boolean;
  usage?: any;
}

interface ConversationItem {
  id: string;
  title: string;
  is_pinned?: boolean | number;
  pinned_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

const sortConversations = (list: ConversationItem[]): ConversationItem[] => {
  return [...list].sort((a, b) => {
    const aPinned = a.is_pinned ? 1 : 0;
    const bPinned = b.is_pinned ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned; // Épinglés toujours en haut
    if (aPinned === 1 && bPinned === 1) {
      const aPinTime = a.pinned_at || '';
      const bPinTime = b.pinned_at || '';
      if (aPinTime !== bPinTime) return bPinTime.localeCompare(aPinTime); // Dernier épinglage en tête
    }
    const aUpd = a.updated_at || a.created_at || '';
    const bUpd = b.updated_at || b.created_at || '';
    return bUpd.localeCompare(aUpd);
  });
};

export function stripWorkerAi(name?: string | null): string {
  if (!name || typeof name !== 'string') return '';
  return name
    .replace(/3\.8\s*flash/gi, '2.0 Flash')
    .replace(/2\.5\s*flash/gi, '2.0 Flash')
    .replace(/\s*\(?\s*workers?\s*ai\s*\)?/gi, '')
    .replace(/\s*\(?\s*cloudflare\s*\)?/gi, '')
    .replace(/\bworkers?\s*ai\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeCreationType(type: string | undefined): ModuleId {
  if (!type) return 'questionnaire';
  const t = type.toLowerCase().trim();
  if (t === 'quiz' || t === 'qcm' || t === 'questionnaire') return 'questionnaire';
  if (t === 'test' || t === 'questionnaire-test') return 'questionnaire-test';
  if (t === 'vrai-ou-faux' || t === 'vrai-faux' || t === 'vf') return 'vrai-ou-faux';
  if (t === 'vrai-ou-faux-test' || t === 'vf-test') return 'vrai-ou-faux-test';
  if (t === 'mindmap' || t === 'carte-mentale' || t === 'mind-map') return 'carte-mentale';
  if (t === 'carte-mentale-2' || t === 'mindmap2') return 'carte-mentale-2';
  if (t === 'carte-memoire' || t === 'flashcard' || t === 'flashcards' || t === 'cartes-memoire') return 'carte-memoire';
  if (t === 'summary' || t === 'resume' || t === 'fiche') return 'resume';
  if (t === 'document' || t === 'pdf') return 'pdf';
  if (t === 'infographic' || t === 'infographie') return 'infographie';
  if (t === 'exercices-ecrits' || t === 'exercices' || t === 'written-exercise') return 'exercices-ecrits';
  if (t === 'devoir-complet' || t === 'devoir' || t === 'exam') return 'devoir-complet';
  return (t as ModuleId) || 'questionnaire';
}

// Helper robuste pour nettoyer tout résidu JSON du chat et garantir un texte pur avec LaTeX + visuels riches intacts
export function cleanChatText(text: string): string {
  if (!text) return '';
  let clean = text.trim();

  // 0. Protéger les blocs visuels riches (page-preview, chart, interactive, svg, mermaid) contre le nettoyage JSON
  const preservedRichBlocks: string[] = [];
  clean = clean.replace(
    /```(?:page-preview|doc-page|chart|graph|interactive|animation|visual|html-widget|widget|svg|mermaid)\b[\s\S]*?```/gi,
    (block) => {
      const idx = preservedRichBlocks.length;
      preservedRichBlocks.push(block);
      return `\n___SC_RICH_KEEP_${idx}___\n`;
    }
  );
  const restoreRichBlocks = (value: string): string => {
    if (preservedRichBlocks.length === 0) return value;
    return value
      .replace(/___SC_RICH_KEEP_(\d+)___/g, (_m, idxStr) => preservedRichBlocks[Number(idxStr)] || '')
      .trim();
  };

  // 1. Extraire chat_message / chat_response si présent
  const msgMatch = clean.match(/"(?:chat_message|chat_response)"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
  if (msgMatch) {
    try {
      const extracted = JSON.parse(`"${msgMatch[1]}"`).trim();
      if (extracted && !extracted.startsWith('{') && !extracted.includes('":')) {
        return restoreRichBlocks(extracted);
      }
    } catch {
      const unescaped = msgMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
      if (unescaped && !unescaped.startsWith('{')) {
        return restoreRichBlocks(unescaped);
      }
    }
  }

  // 2. Supprimer TOUS les blocs ```json ... ``` ou ``` ... ``` contenant du JSON
  clean = clean.replace(/```(?:json)?\s*[\s\S]*?```/gi, '').trim();

  // 3. Supprimer les balises <creation>
  clean = clean.replace(/<creation[^>]*>[\s\S]*?<\/creation>/gi, '').trim();

  // 4. Supprimer tout objet JSON brut complet { ... }
  clean = clean.replace(/\{[\s\S]*?\}(?=\s*$|\n\n)/g, (match) => {
    if (match.includes('":') || match.includes('"title"') || match.includes('"decision"') || match.includes('"connecteurs"') || match.includes('"noeud_central"')) {
      return '';
    }
    return match;
  }).trim();

  if (clean.startsWith('{') && clean.endsWith('}')) {
    clean = '';
  }

  // 5. Supprimer les lignes orphelines de syntaxe JSON résiduelle ("connecteurs": [, "source": ..., "cible": ..., etc.)
  clean = clean
    .split('\n')
    .filter(line => {
      const trimmed = line.trim();
      if (/^["']?(?:connecteurs|noeuds|noeud_central|columns|branches|children|root|cards|questions|affirmations|creation_data|creation_type|decision|mode)["']?\s*:\s*[\[{]/i.test(trimmed)) return false;
      if (/^["']?(?:source|cible|relation|type|pillTitle|description|formula|statement|is_true|explanation|correctAnswer)["']?\s*:\s*["'].*["'],?$/i.test(trimmed)) return false;
      if (/^[\[\]\{\}],?$/.test(trimmed)) return false;
      return true;
    })
    .join('\n')
    .trim();

  return restoreRichBlocks(clean);
}

/**
 * Extrait instantanément (<25ms) le Base64 d'un document image ouvert ou sélectionné.
 * Conforme à la spécification multimodale Google Gemini Cookbook.
 */
async function extractImageBase64FromItem(item: any): Promise<{ base64: string; mimeType: string } | null> {
  if (!item) return null;

  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase();
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();
  const isImage = Boolean(
    item.isImage ||
    category.includes('image') ||
    category.includes('photo') ||
    type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(name) ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext) ||
    name.includes('whatsapp image') ||
    name.includes('image') ||
    name.includes('screenshot') ||
    name.includes('capture') ||
    item.imageUrl ||
    item.thumbnail
  );

  if (!isImage) return null;

  let mimeType = type.startsWith('image/') ? type : 'image/jpeg';
  if (name.endsWith('.png') || ext === 'png') mimeType = 'image/png';
  else if (name.endsWith('.webp') || ext === 'webp') mimeType = 'image/webp';
  else if (name.endsWith('.gif') || ext === 'gif') mimeType = 'image/gif';

  // 0. Cache instantané pré-optimisé
  if (item._preparedImage && typeof item._preparedImage.base64 === 'string' && item._preparedImage.base64.length > 50) {
    return item._preparedImage;
  }

  // 1. Déjà présent en mémoire sous forme Base64
  if (typeof item.base64 === 'string' && item.base64.length > 50) {
    const res = { base64: item.base64, mimeType };
    item._preparedImage = res;
    return res;
  }
  if (typeof item.imageBase64 === 'string' && item.imageBase64.length > 50) {
    const res = { base64: item.imageBase64, mimeType };
    item._preparedImage = res;
    return res;
  }
  if (typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image')) {
    const res = { base64: item.dataUrl, mimeType };
    item._preparedImage = res;
    return res;
  }

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('FileReader non-string'));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  // Traitement d'image optimisé Proposition A :
  // Redimensionne sur Canvas à max 1360px et compresse en JPEG universel < 600 Ko (2-4s sur Cloudflare Vision)
  const CHAT_ATTACHMENT_IMAGE_MAX_EDGE = 1360;
  const CHAT_ATTACHMENT_IMAGE_QUALITY = 0.84;
  const MAX_CHAT_ATTACHMENT_BYTES = 600 * 1024;

  const prepareImageBlob = async (blob: Blob): Promise<{ base64: string; mimeType: string }> => {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        const maxEdge = Math.max(bitmap.width, bitmap.height);
        if (blob.type === "image/jpeg" && blob.size <= MAX_CHAT_ATTACHMENT_BYTES && maxEdge <= CHAT_ATTACHMENT_IMAGE_MAX_EDGE) {
          const b64 = await blobToBase64(blob);
          return { base64: b64, mimeType: "image/jpeg" };
        }

        const scale = Math.min(1, CHAT_ATTACHMENT_IMAGE_MAX_EDGE / maxEdge);
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          const b64 = await blobToBase64(blob);
          return { base64: b64, mimeType: blob.type || "image/jpeg" };
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, 0, 0, width, height);

        const toBlobPromise = (t: string, q: number) => new Promise<Blob | null>(res => canvas.toBlob(res, t, q));
        let quality = CHAT_ATTACHMENT_IMAGE_QUALITY;
        let outBlob = await toBlobPromise("image/jpeg", quality);
        while (outBlob && outBlob.size > MAX_CHAT_ATTACHMENT_BYTES && quality > 0.45) {
          quality -= 0.1;
          outBlob = await toBlobPromise("image/jpeg", quality);
        }
        const finalBlob = outBlob || blob;
        const b64 = await blobToBase64(finalBlob);
        return { base64: b64, mimeType: finalBlob.type || "image/jpeg" };
      } finally {
        bitmap.close();
      }
    } catch (err) {
      console.warn("[AssistantChat] prepareImageBlob fallback:", err);
      const b64 = await blobToBase64(blob);
      return { base64: b64, mimeType: blob.type || "image/jpeg" };
    }
  };

  // 2. Blob ou File direct attaché
  if (item.file instanceof Blob || item.file instanceof File) {
    try {
      const res = await prepareImageBlob(item.file);
      item._preparedImage = res;
      item.imageBase64 = res.base64;
      return res;
    } catch { }
  }
  if (item.blob instanceof Blob) {
    try {
      const res = await prepareImageBlob(item.blob);
      item._preparedImage = res;
      return res;
    } catch { }
  }

  // 3. IndexedDB local via getFileBlob(item.id)
  if (item.id) {
    try {
      const blob = await getFileBlob(item.id);
      if (blob) {
        const res = await prepareImageBlob(blob);
        item._preparedImage = res;
        return res;
      }
    } catch (e) {
      console.warn('[AssistantChat] Erreur lecture binaire IndexedDB:', e);
    }
  }

  // 4. Téléchargement authentifié, décompressé GZIP et vérifié (zéro capture DOM aléatoire)
  const candidateUrl = [item.url, item.fileUrl, item.file_url, item.previewUrl, item.downloadUrl].find(
    (u): u is string => typeof u === 'string' && Boolean(u.trim()) && !u.startsWith('data:') && !u.startsWith('blob:')
  );
  const r2Key = item.r2Key || item.r2_key;
  if (candidateUrl || r2Key || item.id) {
    try {
      const cleanBlob = await resolveCleanDocumentBlob({
        fileId: item.id,
        url: candidateUrl,
        r2Key,
        baseUrl: getWorkerApiUrl(),
        mimeType,
      });
      if (cleanBlob && cleanBlob.size > 50) {
        const res = await prepareImageBlob(cleanBlob);
        item._preparedImage = res;
        return res;
      }
    } catch (e) {
      console.warn('[AssistantChat] Erreur lecture propre image:', e);
    }
  }

  return null;
}

/**
 * Détecte si un élément est une ressource vidéo.
 */
function isVideoItem(item: any): boolean {
  if (!item) return false;
  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase();
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();

  return Boolean(
    item.isVideo ||
    category.includes('video') ||
    category === 'videos' ||
    type.startsWith('video/') ||
    /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ogv|ts)$/i.test(name) ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv', 'm4v', '3gp', 'ogv', 'ts'].includes(ext) ||
    name.includes('whatsapp video') ||
    name.startsWith('vid-') ||
    item.videoUrl
  );
}

/**
 * Extrait les images clés temporelles (keyframes) et/ou le Base64 d'une vidéo
 * pour l'analyse multimodale Gemini (conforme au Google Gemini Cookbook).
 */
async function extractVideoContentFromItem(item: any): Promise<{
  videoBase64?: string;
  videoFrames: Array<{ base64: string; mimeType: string; timestamp: number }>;
  mimeType: string;
} | null> {
  if (!item || !isVideoItem(item)) return null;

  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  let mimeType = type.startsWith('video/') ? type : 'video/mp4';
  if (name.endsWith('.webm')) mimeType = 'video/webm';
  else if (name.endsWith('.mov')) mimeType = 'video/quicktime';
  else if (name.endsWith('.avi')) mimeType = 'video/x-msvideo';

  // 1. Si des frames sont déjà présentes en mémoire
  if (Array.isArray(item.videoFrames) && item.videoFrames.length > 0) {
    return {
      videoFrames: item.videoFrames,
      videoBase64: item.videoBase64 || item.base64,
      mimeType,
    };
  }

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('FileReader non-string'));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  // Helper pour extraire chronologiquement 4 à 6 images clés d'une vidéo via Canvas
  const extractFramesFromSource = async (
    source: Blob | string,
    targetMime: string,
    maxFrames = 6
  ): Promise<{ frames: Array<{ base64: string; mimeType: string; timestamp: number }>; videoBase64?: string }> => {
    return new Promise((resolve) => {
      try {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.crossOrigin = 'anonymous';
        video.preload = 'auto';

        const isBlob = source instanceof Blob;
        const objectUrl = isBlob ? URL.createObjectURL(source) : source;
        video.src = objectUrl;

        const cleanup = () => {
          if (isBlob) {
            try { URL.revokeObjectURL(objectUrl); } catch { }
          }
          video.src = '';
        };

        const timeout = setTimeout(() => {
          cleanup();
          resolve({ frames: [] });
        }, 8000); // 8s de timeout max

        video.onloadedmetadata = async () => {
          try {
            const duration = video.duration || 1;
            const frameCount = Math.min(maxFrames, Math.max(3, Math.floor(duration)));
            const step = duration / (frameCount + 1);
            const timestamps: number[] = [];
            for (let i = 1; i <= frameCount; i++) {
              timestamps.push(Math.round((i * step) * 10) / 10);
            }

            const frames: Array<{ base64: string; mimeType: string; timestamp: number }> = [];
            const canvas = document.createElement('canvas');
            const maxDim = 800; // Résolution optimale pour la vision Gemini Flash
            const width = video.videoWidth || 640;
            const height = video.videoHeight || 360;
            const scale = Math.min(1, maxDim / Math.max(width, height));
            canvas.width = Math.round(width * scale);
            canvas.height = Math.round(height * scale);
            const ctx = canvas.getContext('2d');

            for (const t of timestamps) {
              await new Promise<void>((resSeek) => {
                const onSeeked = () => {
                  video.removeEventListener('seeked', onSeeked);
                  if (ctx) {
                    try {
                      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                      const b64 = canvas.toDataURL('image/jpeg', 0.82);
                      if (b64 && b64.length > 100) {
                        frames.push({
                          base64: b64,
                          mimeType: 'image/jpeg',
                          timestamp: t,
                        });
                      }
                    } catch (e) {
                      console.warn('[extractVideoKeyframes] Erreur capture frame:', e);
                    }
                  }
                  resSeek();
                };
                video.addEventListener('seeked', onSeeked);
                video.currentTime = t;
              });
            }

            // Si la vidéo fait moins de 10MB, on encode aussi le flux complet en base64
            let directBase64: string | undefined = undefined;
            if (isBlob && (source as Blob).size <= 10 * 1024 * 1024) {
              try {
                directBase64 = await blobToBase64(source as Blob);
              } catch { }
            }

            clearTimeout(timeout);
            cleanup();
            resolve({ frames, videoBase64: directBase64 });
          } catch (err) {
            clearTimeout(timeout);
            cleanup();
            resolve({ frames: [] });
          }
        };

        video.onerror = () => {
          clearTimeout(timeout);
          cleanup();
          resolve({ frames: [] });
        };
      } catch {
        resolve({ frames: [] });
      }
    });
  };

  // 2. Blob ou File direct attaché
  let targetBlob: Blob | null = null;
  if (item.file instanceof Blob || item.file instanceof File) {
    targetBlob = item.file;
  } else if (item.blob instanceof Blob) {
    targetBlob = item.blob;
  }

  // 3. IndexedDB local via getFileBlob(item.id)
  if (!targetBlob && item.id) {
    try {
      const b = await getFileBlob(item.id);
      if (b) targetBlob = b;
    } catch (e) {
      console.warn('[AssistantChat] Erreur lecture vidéo IndexedDB:', e);
    }
  }

  // 4. URL accessible (blob:, http:, /api/cloud/...)
  let targetUrl = item.videoUrl || item.url || item.fileUrl || item.previewUrl;
  if (!targetBlob && typeof targetUrl === 'string' && targetUrl.trim()) {
    if (targetUrl.startsWith('/')) {
      const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
      targetUrl = `${baseUrl}${targetUrl}`;
    }
    try {
      const resp = await fetch(targetUrl);
      if (resp.ok) {
        targetBlob = await resp.blob();
      }
    } catch (e) {
      console.warn('[AssistantChat] Erreur fetch blob vidéo:', e);
    }
  }

  // Si on a le blob vidéo (local ou distant), on extrait le Base64 direct (avec son audio) jusqu'à 28 Mo
  let directVideoBase64: string | undefined = undefined;
  if (targetBlob && targetBlob.size <= 28 * 1024 * 1024) {
    try {
      directVideoBase64 = await blobToBase64(targetBlob);
    } catch { }
  }

  const res = await extractFramesFromSource(targetBlob || targetUrl, mimeType);
  if (directVideoBase64 || res.frames.length > 0) {
    return {
      videoFrames: res.frames,
      videoBase64: directVideoBase64 || res.videoBase64,
      mimeType: (targetBlob?.type) || mimeType,
    };
  }

  // 5. Capture directe depuis un élément <video> actif dans le DOM
  try {
    const candidateVideos = Array.from(document.querySelectorAll('video')) as HTMLVideoElement[];
    const videoEl = candidateVideos.find(v =>
      v.readyState >= 2 && (
        v.src.startsWith('blob:') ||
        v.src.includes('/api/cloud/') ||
        v.closest('.document-preview') !== null ||
        v.closest('[data-testid="file-preview"]') !== null ||
        (item.name && v.title && v.title.toLowerCase().includes(item.name.toLowerCase().slice(0, 15)))
      )
    ) || document.querySelector('video');

    if (videoEl && videoEl.readyState >= 2) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(videoEl.videoWidth || 640, 1280);
      canvas.height = Math.round((canvas.width / (videoEl.videoWidth || 640)) * (videoEl.videoHeight || 360));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        if (dataUrl && dataUrl.length > 100) {
          return {
            videoFrames: [{
              base64: dataUrl,
              mimeType: 'image/jpeg',
              timestamp: Math.round((videoEl.currentTime || 0) * 10) / 10,
            }],
            mimeType,
          };
        }
      }
    }
  } catch (e) {
    console.warn('[AssistantChat] Erreur capture vidéo DOM:', e);
  }

  return null;
}

/**
 * Filtre anti-jargon technique pour garantir un langage humain et naturel comme Google Gemini
 */
function cleanTechnicalMediaJargon(text: string): string {
  if (!text) return text;
  return text
    .replace(/^.*(?:j['’]ai bien re[çc]u les \d+ images cl[ée]s|clich[ée]s captur[ée]s au cours de la vid[ée]o).*$/gim, '')
    .replace(/^.*voici une analyse d[ée]taill[ée]e de l['’][ée]volution des sc[èe]nes.*$/gim, '')
    .replace(/^(?:#+\s*)?(?:\d+\.\s*)?Sc[èe]ne\s*[àa]\s*\d+(?:\.\d+)?s\s*:?/gim, '')
    .replace(/^\s*[-*•]\s*Description\s+visuelle\s*:\s*/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Détecte si un élément est une ressource audio (musique, note vocale, podcast, enregistrement)
 */
function isAudioItem(item: any): boolean {
  if (!item) return false;
  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase();
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();

  return Boolean(
    item.isAudio ||
    category.includes('audio') ||
    category === 'audio' ||
    category === 'audios' ||
    type.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|flac|wma|opus|weba|oga)$/i.test(name) ||
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'wma', 'opus', 'weba', 'oga'].includes(ext) ||
    name.includes('whatsapp audio') ||
    name.includes('vocal') ||
    name.includes('voice') ||
    name.includes('enregistrement') ||
    item.audioUrl
  );
}

/**
 * Extrait le Base64 d'un fichier audio (MP3, WAV, M4A, OGG, Vocal WhatsApp, etc.)
 */
async function extractAudioContentFromItem(item: any): Promise<{
  audioBase64: string;
  mimeType: string;
} | null> {
  if (!item || !isAudioItem(item)) return null;

  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  let mimeType = type.startsWith('audio/') ? type : 'audio/mp3';
  if (name.endsWith('.wav')) mimeType = 'audio/wav';
  else if (name.endsWith('.ogg') || name.endsWith('.opus')) mimeType = 'audio/ogg';
  else if (name.endsWith('.m4a') || name.endsWith('.aac')) mimeType = 'audio/m4a';
  else if (name.endsWith('.webm') || name.endsWith('.weba')) mimeType = 'audio/webm';

  if (typeof item.audioBase64 === 'string' && item.audioBase64.length > 50) {
    return { audioBase64: item.audioBase64, mimeType };
  }
  if (typeof item.base64 === 'string' && item.base64.length > 50 && item.base64.startsWith('data:audio')) {
    return { audioBase64: item.base64, mimeType };
  }

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('FileReader non-string'));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  let targetBlob: Blob | null = null;
  if (item.file instanceof Blob || item.file instanceof File) {
    targetBlob = item.file;
  } else if (item.blob instanceof Blob) {
    targetBlob = item.blob;
  }

  if (!targetBlob && item.id) {
    try {
      const b = await getFileBlob(item.id);
      if (b) targetBlob = b;
    } catch { }
  }

  if (!targetBlob) {
    let targetUrl = item.audioUrl || item.url || item.fileUrl || item.previewUrl;
    if (typeof targetUrl === 'string' && targetUrl.trim()) {
      if (targetUrl.startsWith('/')) {
        const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
        targetUrl = `${baseUrl}${targetUrl}`;
      }
      try {
        const resp = await fetch(targetUrl);
        if (resp.ok) {
          targetBlob = await resp.blob();
        }
      } catch { }
    }
  }

  if (targetBlob && targetBlob.size <= 28 * 1024 * 1024) {
    try {
      const b64 = await blobToBase64(targetBlob);
      return { audioBase64: b64, mimeType: targetBlob.type || mimeType };
    } catch { }
  }

  return null;
}

/**
 * Analyse et identifie la nature exacte d'un fichier/média
 */
export function getFileDescriptor(item: any): {
  kind: 'image' | 'video' | 'audio' | 'pdf' | 'word' | 'excel' | 'powerpoint' | 'text' | 'document';
  label: string;
  labelCap: string;
  article: string;
  verb: string;
} {
  if (!item) {
    return {
      kind: 'document',
      label: 'document',
      labelCap: 'Document',
      article: 'ce document',
      verb: 'analyser'
    };
  }

  const name = String(item.name || item.title || item.fileName || item.file?.name || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase().replace(/^\./, '') || (name.includes('.') ? name.split('.').pop() || '' : '');
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();

  // 1. Image
  if (
    type.startsWith('image/') ||
    category === 'image' || category === 'images' || category === 'photo' || category === 'photos' ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'ico', 'tiff'].includes(ext) ||
    /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(name)
  ) {
    return {
      kind: 'image',
      label: 'image',
      labelCap: 'Image',
      article: 'cette image',
      verb: 'observer'
    };
  }

  // 2. Vidéo
  if (
    type.startsWith('video/') ||
    category === 'video' || category === 'vidéo' || category === 'videos' || category === 'vidéos' ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv', 'm4v', '3gp', 'ogv', 'ts'].includes(ext) ||
    /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ogv|ts)$/i.test(name)
  ) {
    return {
      kind: 'video',
      label: 'vidéo',
      labelCap: 'Vidéo',
      article: 'cette vidéo',
      verb: 'visionner'
    };
  }

  // 3. Audio
  if (
    type.startsWith('audio/') ||
    category === 'audio' || category === 'son' || category === 'musique' || category === 'vocal' ||
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'wma', 'opus'].includes(ext) ||
    /\.(mp3|wav|ogg|m4a|aac|flac|wma|opus)$/i.test(name)
  ) {
    return {
      kind: 'audio',
      label: 'enregistrement audio',
      labelCap: 'Audio',
      article: 'cet enregistrement audio',
      verb: 'écouter'
    };
  }

  // 4. PDF
  if (type.includes('pdf') || ext === 'pdf' || /\.pdf$/i.test(name)) {
    return {
      kind: 'pdf',
      label: 'document PDF',
      labelCap: 'Document PDF',
      article: 'ce document PDF',
      verb: 'examiner'
    };
  }

  // 5. Word
  if (type.includes('word') || ['doc', 'docx'].includes(ext) || /\.(docx?)$/i.test(name)) {
    return {
      kind: 'word',
      label: 'document Word',
      labelCap: 'Document Word',
      article: 'ce document Word',
      verb: 'étudier'
    };
  }

  // 6. Excel
  if (type.includes('spreadsheet') || ['xls', 'xlsx', 'csv'].includes(ext) || /\.(xlsx?|csv)$/i.test(name)) {
    return {
      kind: 'excel',
      label: 'feuille de calcul',
      labelCap: 'Feuille de calcul',
      article: 'cette feuille de calcul',
      verb: 'analyser'
    };
  }

  // 7. PowerPoint
  if (type.includes('presentation') || ['ppt', 'pptx'].includes(ext) || /\.(pptx?)$/i.test(name)) {
    return {
      kind: 'powerpoint',
      label: 'présentation',
      labelCap: 'Présentation',
      article: 'cette présentation',
      verb: 'parcourir'
    };
  }

  // 8. Texte brut
  if (type.startsWith('text/') || ['txt', 'md', 'rtf'].includes(ext) || /\.(txt|md|rtf)$/i.test(name)) {
    return {
      kind: 'text',
      label: 'document texte',
      labelCap: 'Document texte',
      article: 'ce document texte',
      verb: 'lire'
    };
  }

  return {
    kind: 'document',
    label: 'document',
    labelCap: 'Document',
    article: 'ce document',
    verb: 'analyser'
  };
}

/**
 * Détecte si un élément est une image
 */
function isImageItem(item: any): boolean {
  if (!item) return false;
  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase();
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();
  return (
    type.startsWith('image/') ||
    category === 'image' ||
    category === 'images' ||
    category === 'photo' ||
    category === 'photos' ||
    /\.(png|jpe?g|webp|gif|bmp|svg|tiff?|ico)$/i.test(name) ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)
  );
}

function isDocumentItem(item: any): boolean {
  if (!item) return false;
  // Les images, vidéos et fichiers audio ne sont JAMAIS des documents texte
  if (isImageItem(item) || isVideoItem(item) || isAudioItem(item)) {
    return false;
  }
  const name = String(item.name || item.title || item.fileName || '').toLowerCase();
  const type = String(item.type || item.mimeType || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase().replace(/^\./, '');
  const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();

  return Boolean(
    item.isDocument ||
    category.includes('doc') ||
    category.includes('pdf') ||
    category.includes('cours') ||
    type.includes('pdf') ||
    type.includes('word') ||
    type.includes('officedocument') ||
    type.includes('presentation') ||
    type.includes('spreadsheet') ||
    type.includes('text/') ||
    /\.(pdf|docx?|txt|md|pptx?|xlsx?|csv|odt|rtf|json|py|js|ts|html|sql)$/i.test(name) ||
    ['pdf', 'doc', 'docx', 'txt', 'md', 'pptx', 'ppt', 'xlsx', 'xls', 'csv', 'odt', 'rtf'].includes(ext)
  );
}

/**
 * Génère une signature unique stable pour un fichier/média (pour détecter si le fichier est identique ou a changé)
 */
function getMediaItemSignature(item: any): string {
  if (!item) return '';
  const id = item.id || item._id || item.r2_key || item.r2Key || item.key || '';
  const name = item.name || item.title || item.fileName || item.file?.name || '';
  const size = item.size || item.fileSize || item.file?.size || item.blob?.size || '';
  const lastMod = item.lastModified || item.file?.lastModified || '';
  return `${id}::${name}::${size}::${lastMod}`.trim();
}

function computeActiveMediaSignature(activeItem: any, attachedList?: any[]): string {
  const allDocs = [
    ...(activeItem ? [activeItem] : []),
    ...(Array.isArray(attachedList) ? attachedList.filter(Boolean) : [])
  ];
  return allDocs
    .map(getMediaItemSignature)
    .filter(sig => sig && sig !== '::::')
    .sort()
    .join('|');
}

// Détermine dynamiquement ce que l'IA réalise en temps réel (à l'instant T) selon le contexte et le délai
// Rédigé avec des messages pédagogiques rassurants, fluides et sans jargon technique
function getLiveAiActivity(prompt: string, docNames: string[], elapsedSec: number, requestedType?: string): string {
  const cleanPrompt = (prompt || '').trim().toLowerCase();
  const mainDoc = docNames && docNames.length > 0 ? docNames[0] : '';
  const hasDoc = Boolean(mainDoc);
  const normType = (requestedType || '').toLowerCase().replace(/_/g, '-');

  const pickReassuringStep = (steps: string[]): string => {
    if (!steps || steps.length === 0) return "Je prépare votre réponse avec soin...";
    const idx = Math.min(Math.floor(elapsedSec / 3), steps.length - 1);
    if (Math.floor(elapsedSec / 3) >= steps.length) {
      const extraIdx = (Math.floor(elapsedSec / 3) - steps.length) % 2;
      return extraIdx === 0
        ? steps[steps.length - 1]
        : "Je peaufine les derniers détails pour vous...";
    }
    return steps[idx];
  };

  // 1. Questionnaire Test (Test noté avec chronomètre)
  if (normType.includes('questionnaire-test') || normType === 'test' || /(questionnaire test|test noté|test chrono|épreuve notée)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je prépare les questions de votre test noté...",
      "J'ajuste le barème, le chronomètre et les critères d'évaluation...",
      "Je formule les explications pédagogiques détaillées pour chaque question...",
      "Tout est bientôt prêt pour votre test noté..."
    ]);
  }

  // 2. Questionnaire / Quiz QCM
  if (normType.includes('questionnaire') || normType.includes('quiz') || /(quiz|qcm|questionnaire)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "J'étudie votre sujet avec attention...",
      "Je sélectionne les questions les plus utiles pour votre révision...",
      "Je formule des explications claires pour vous guider...",
      "Je prépare les options de réponses pour vous entraîner...",
      "Votre questionnaire interactif arrive dans un instant..."
    ]);
  }

  // 3. Carte Conceptuelle (carte-mentale-2)
  if (normType.includes('carte-mentale-2') || normType.includes('mindmap2') || /(carte conceptuelle)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "J'analyse les piliers et relations conceptuelles de votre cours...",
      "Je structure les concepts en blocs hiérarchiques et connecteurs...",
      "Je relie les notions maîtresses pour une vue d'ensemble limpide...",
      "Votre carte conceptuelle est bientôt prête..."
    ]);
  }

  // 4. Carte Mentale (Arborescente)
  if (normType.includes('carte-mentale') || normType.includes('mindmap') || /(carte mentale|mindmap)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "J'organise les idées maîtresses de votre cours...",
      "Je relie les notions entre elles pour simplifier votre compréhension...",
      "Je structure les concepts clés de manière visuelle...",
      "J'harmonise la vue d'ensemble pour faciliter votre révision...",
      "Votre carte mentale est presque prête..."
    ]);
  }

  // 5. Cartes Mémoires / Flashcards
  if (normType.includes('carte-memoire') || normType.includes('flashcard') || /(flashcards?|carte mémoire)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je repère les définitions et notions indispensables...",
      "Je rédige des cartes claires pour stimuler votre mémoire...",
      "Je prépare les explications détaillées au verso...",
      "Je vérifie les réponses pour faciliter votre mémorisation...",
      "Vos cartes mémoires sont bientôt prêtes..."
    ]);
  }

  // 6. Fiche de Résumé / Synthèse
  if (normType.includes('resume') || /(résumé|fiche|synthèse)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je parcours les points clés de votre cours...",
      "Je synthétise les règles majeures pour aller à l'essentiel...",
      "J'organise les points de repère pour vous faire gagner du temps...",
      "Je soigne la clarté et la mise en page...",
      "Votre fiche de synthèse est prête dans un instant..."
    ]);
  }

  // 7. Document PDF
  if (normType.includes('pdf') || /document pdf/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je structure votre document d'étude...",
      "Je rédige un contenu complet, clair et bien expliqué...",
      "J'organise les chapitres pour vous faciliter l'apprentissage...",
      "Je peaufine la mise en page pour une lecture agréable...",
      "Votre document est presque prêt..."
    ]);
  }

  // 8. Vrai ou Faux Test (Épreuve notée)
  if (normType.includes('vrai-ou-faux-test') || normType.includes('vf-test') || /(vrai ou faux test|épreuve vrai faux|test vrai ou faux)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je prépare la série d'affirmations ciblées pour votre épreuve...",
      "Je configure le barème et la notation globale de l'épreuve...",
      "J'ajoute les justifications pédagogiques pour chaque énoncé...",
      "Votre épreuve de vrai ou faux test est presque prête..."
    ]);
  }

  // 9. Vrai ou Faux
  if (normType.includes('vrai') || /vrai ou faux/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je prépare des affirmations ciblées sur votre cours...",
      "Je formule des cas concrets pour consolider vos acquis...",
      "J'ajoute les justifications pédagogiques pour chaque réponse...",
      "Votre série de vrai ou faux est presque prête..."
    ]);
  }

  // 10. Devoir Complet (Examen officiel)
  if (normType.includes('devoir-complet') || /(devoir complet|sujet d'examen|épreuve d'examen|examen officiel)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je conçois un sujet d'examen officiel complet avec plusieurs parties...",
      "J'élabore les énoncés d'application et les questions pas à pas...",
      "Je prépare le barème officiel sur 20 points et le corrigé détaillé...",
      "Votre devoir complet d'examen est bientôt prêt..."
    ]);
  }

  // 11. Exercices Écrits
  if (normType.includes('exercice') || normType.includes('devoir') || /(exercice|devoir|exercices écrits)/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je prépare des exercices progressifs et adaptés à votre niveau...",
      "Je rédige des énoncés limpides et encourageants...",
      "Je détaille la méthode pas à pas pour vous accompagner...",
      "Je vérifie chaque consigne pour vous guider au mieux...",
      "Votre entraînement arrive dans un instant..."
    ]);
  }

  // 12. Infographie
  if (normType.includes('infographie') || /infographie/i.test(cleanPrompt)) {
    return pickReassuringStep([
      "Je regroupe les repères et informations indispensables...",
      "Je mets en valeur les points clés pour une lecture intuitive...",
      "J'harmonise la présentation de votre infographie...",
      "Votre infographie pédagogique est presque prête..."
    ]);
  }

  // 10. Mathématiques, calculs, sciences dures (sans jargon technique)
  const isMathScience = /(calcul|dériv|intégral|équat|formule|résoud|résous|schéma|circuit|aop|filtre|rlc|valeur|\$|\\dfrac|impédance|tension|courant|puissance|théorème|démonstr|vecteur|matrice|harmonique)/i.test(cleanPrompt);
  if (isMathScience) {
    return pickReassuringStep([
      "J'examine attentivement votre énoncé...",
      "Je prépare une explication simple, étape par étape...",
      "Je vérifie chaque résultat pour vous assurer une parfaite compréhension...",
      "Je termine la présentation claire de la solution...",
      "Votre explication détaillée est prête dans un instant..."
    ]);
  }

  // 11. Image d'étude
  const isImageDoc = mainDoc && (isImageItem({ name: mainDoc }) || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(mainDoc));
  if (isImageDoc) {
    return pickReassuringStep([
      `J'observe attentivement votre image « ${mainDoc} »...`,
      "J'analyse visuellement tous les détails, schémas et textes de l'image...",
      "Je repère les éléments clés et les données visibles sur la photo...",
      "Je prépare une explication fidèle et détaillée de ce qui figure sur l'image...",
      "Votre réponse arrive dans un instant..."
    ]);
  }

  // 12. Vidéo d'étude
  const isVideoOrVisual = mainDoc && (isVideoItem({ name: mainDoc }) || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ogv|ts)$/i.test(mainDoc) || /vid[eé]o/i.test(mainDoc));
  if (isVideoOrVisual) {
    return pickReassuringStep([
      `Je visionne la vidéo « ${mainDoc} » et sa piste audio...`,
      "J'examine ce qui se passe et ce qui est dit dans la vidéo...",
      "Je repère les éléments visuels et sonores essentiels...",
      "Je rédige une analyse claire et complète de votre vidéo...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 13. Audio d'étude (vocal, cours oral, podcast)
  const isAudioDoc = mainDoc && (isAudioItem({ name: mainDoc }) || /\.(mp3|wav|ogg|m4a|aac|flac|wma|opus)$/i.test(mainDoc) || /audio|vocal/i.test(mainDoc));
  if (isAudioDoc) {
    return pickReassuringStep([
      `J'écoute attentivement votre enregistrement audio « ${mainDoc} »...`,
      "J'analyse les paroles et le discours prononcé...",
      "Je repère les idées maîtresses et explications orales...",
      "Je prépare une synthèse claire de votre enregistrement audio...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 14. Document PDF d'étude
  const isPdfDoc = mainDoc && (/\.pdf$/i.test(mainDoc) || mainDoc.toLowerCase().includes('pdf'));
  if (isPdfDoc) {
    return pickReassuringStep([
      `J'étudie attentivement votre document PDF « ${mainDoc} »...`,
      "J'analyse les pages, les textes, les schémas et graphiques du PDF...",
      "Je repère les formules, figures et notions clés...",
      "Je prépare une réponse complète et structurée...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 15. Document Word d'étude
  const isWordDoc = mainDoc && (/\.(docx?)$/i.test(mainDoc) || mainDoc.toLowerCase().includes('word'));
  if (isWordDoc) {
    return pickReassuringStep([
      `J'étudie votre document Word « ${mainDoc} »...`,
      "J'analyse le texte rédigé et les illustrations...",
      "Je structure les explications pas-à-pas pour vous...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 16. Feuille de calcul (Excel, CSV)
  const isSpreadsheetDoc = mainDoc && (/\.(xlsx?|csv)$/i.test(mainDoc));
  if (isSpreadsheetDoc) {
    return pickReassuringStep([
      `J'analyse votre feuille de calcul « ${mainDoc} »...`,
      "J'examine les colonnes, les données et les tableaux...",
      "Je calcule et interprète les résultats pertinents...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 17. Document d'étude ouvert ou joint (PDF, Word, etc.)
  const isDocFile = mainDoc && (isDocumentItem({ name: mainDoc }) || /\.(pdf|docx?|pptx?|xlsx?|txt|md)$/i.test(mainDoc));
  if (isDocFile) {
    return pickReassuringStep([
      `J'examine attentivement votre document « ${mainDoc} »...`,
      "J'analyse le texte et j'examine les schémas, dessins et graphiques...",
      "Je repère les formules, figures géométriques et notions clés...",
      "Je prépare une réponse complète intégrant le texte et les schémas...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 18. Fichier général ouvert ou joint
  if (hasDoc) {
    const desc = getFileDescriptor({ name: mainDoc });
    return pickReassuringStep([
      `Je m'appuie sur ${desc.article} « ${mainDoc} »...`,
      "Je sélectionne les passages importants pour répondre au mieux...",
      "Je prépare une réponse claire adaptée à votre cours...",
      "Je peaufine les explications pour vous guider...",
      "Votre réponse est bientôt prête..."
    ]);
  }

  // 12. Cas général (Discussion normale)
  return pickReassuringStep([
    tStudy("analyzing_question", undefined, "J'analyse votre question avec attention..."),
    "Je prépare une explication claire et détaillée...",
    "Je structure la réponse étape par étape...",
    "Je peaufine les conseils pour vous...",
    "Votre réponse arrive dans un instant..."
  ]);
}

// Détection professionnelle des coupures réseau et absence de connexion
export function isNetworkError(err: any): boolean {
  if (err?.isServerUnreachable) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err?.isOffline) return true;
  if (!err) return false;
  const msg = String(err?.message || err || '').toLowerCase();
  if (msg.includes('serveur ia') || msg.includes('injoignable malgré')) return false;
  return (
    msg.includes('network_disconnected') ||
    msg.includes('connexion internet') ||
    msg.includes('hors ligne') ||
    msg.includes('offline') ||
    msg.includes('net::err_internet_disconnected') ||
    msg.includes('net::err_network_changed')
  );
}

function isNetworkErrorMessage(msg: Message): boolean {
  if (msg.errorType === 'network') return true;
  if (!msg.text) return false;
  const t = msg.text.toLowerCase();
  return (
    t.includes('failed to fetch') ||
    t.includes('network_disconnected') ||
    t.includes('connexion internet') ||
    t.includes('hors ligne') ||
    t.includes('networkerror') ||
    t.includes('vérifier votre connexion') ||
    t.includes('vérifier votre réseau')
  );
}

// Carte d'information de connexion (sans texte superflu ni bouton rouge)
function NetworkErrorCard({
  retryPrompt,
  onRetry,
  isRetrying = false,
}: {
  retryPrompt?: string;
  onRetry: () => void;
  isRetrying?: boolean;
}) {
  return (
    <div className="my-2 p-3 sm:p-3.5 rounded-2xl bg-[#1e2026] border border-zinc-700/80 shadow-md w-full max-w-xl transition-all animate-fadeIn">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 shrink-0">
          <WifiOff className="w-4 h-4 text-orange-400" />
        </div>
        <p className="flex-1 text-xs sm:text-[13px] text-zinc-200 leading-relaxed font-medium">
          Veuillez vérifier que votre appareil est bien connecté à Internet (Wi-Fi ou données mobiles).
        </p>
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 hover:text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-60 shrink-0 active:scale-95 shadow-sm"
          title="Réessayer"
        >
          <RotateCw className={`w-3 h-3 text-orange-400 ${isRetrying ? 'animate-spin' : ''}`} />
          <span>{isRetrying ? 'Connexion...' : 'Réessayer'}</span>
        </button>
      </div>
    </div>
  );
}

function ChatRecommendationCard({ recoType }: { recoType: string; key?: any }) {
  const norm = recoType.trim().toLowerCase();
  let cardTitle = 'Fiches & exercices de révision';
  let cardDesc = 'Un ensemble interactif optimisé pour mémoriser rapidement les concepts clés de ce chapitre.';

  if (norm.includes('flashcard') || norm.includes('carte')) {
    cardTitle = 'Flashcards & cartes mémoire';
    cardDesc = 'Un jeu de cartes interactif pour associer rapidement chaque formule et notion essentielle.';
  } else if (norm.includes('diaporama') || norm.includes('présentation')) {
    cardTitle = 'Guide visuel & diaporama';
    cardDesc = 'Une présentation pas-à-pas illustrant les propriétés fondamentales et la méthode de résolution.';
  } else if (norm.includes('quiz') || norm.includes('qcm')) {
    cardTitle = "Quiz d'entraînement interactif";
    cardDesc = 'Testez vos connaissances avec 10 questions corrigées pas à pas.';
  } else if (norm.includes('mindmap') || norm.includes('mentale')) {
    cardTitle = 'Carte mentale synthétique';
    cardDesc = 'Une vue arborescente pour visualiser toutes les connexions entre les théorèmes.';
  }

  return (
    <div className="my-3 p-4 rounded-2xl bg-[#23262d] border border-zinc-700/80 shadow-md flex flex-col gap-2 w-full">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-300">
          <Layers className="w-3.5 h-3.5 text-orange-400" />
          <span className="capitalize">Recommandé : {norm}</span>
        </div>
      </div>
      <h4 className="text-sm font-bold text-white leading-tight">{cardTitle}</h4>
      <p className="text-xs text-zinc-400 leading-relaxed">{cardDesc}</p>
      <div className="pt-1">
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('auto-prompt', {
              detail: { prompt: `Crée une création de type ${norm} sur ce cours` }
            }));
          }}
          className="px-4 py-1.5 rounded-full bg-white text-zinc-900 hover:bg-zinc-200 text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
        >
          Ajouter
        </button>
      </div>
    </div>
  );
}

// sanitizeSvg est importé depuis ../utils/sanitizeHtml (liste blanche stricte DOMParser)

function extractRichVisualBlocks(content: string): {
  cleanText: string;
  chartBlocks: string[];
  interactiveBlocks: string[];
  pagePreviewBlocks: string[];
} {
  const chartBlocks: string[] = [];
  const interactiveBlocks: string[] = [];
  const pagePreviewBlocks: string[] = [];
  let cleanText = content;

  // 1. Extraire D'ABORD les blocs d'animation/simulateur interactif (avant extractSvgBlocks pour ne pas découper les <svg> internes !)
  cleanText = cleanText.replace(
    /```(?:interactive|animation|visual|html-widget|widget)\s*\r?\n([\s\S]*?)```/gi,
    (_match, code) => {
      interactiveBlocks.push(String(code || '').trim());
      return `\n\n__STUDYCLOUD_INTERACTIVE_BLOCK_${interactiveBlocks.length - 1}__\n\n`;
    }
  );

  // 2. Extraire les blocs aperçu de page réelle du document (```page-preview) avec déduplication même page
  const seenPagePreviewKeys = new Set<string>();
  cleanText = cleanText.replace(
    /```(?:page-preview|doc-page)\s*\r?\n([\s\S]*?)```/gi,
    (_match, jsonBody) => {
      const rawBody = String(jsonBody || '').trim();
      let dedupeKey = '';
      try {
        const parsed = JSON.parse(rawBody);
        if (parsed && typeof parsed === 'object') {
          const pName = String(parsed.fileName || '').trim().toLowerCase().replace(/\s+/g, ' ');
          const pId = String(parsed.fileId || '').trim().toLowerCase();
          const pNum = Number(parsed.page || 0);
          const pVis = Number(parsed.visualIndex || 0);
          if (pNum > 0 || pVis > 0) {
            dedupeKey = `${pName || pId || '*'}|p${pNum}|v${pVis}`;
            const pageOnlyKey = `*|p${pNum}|v${pVis}`;
            if (seenPagePreviewKeys.has(dedupeKey) || (!pName && seenPagePreviewKeys.has(pageOnlyKey))) {
              return '';
            }
            seenPagePreviewKeys.add(dedupeKey);
            seenPagePreviewKeys.add(pageOnlyKey);
          }
        }
      } catch {}
      pagePreviewBlocks.push(rawBody);
      return `\n\n__STUDYCLOUD_PAGE_PREVIEW_BLOCK_${pagePreviewBlocks.length - 1}__\n\n`;
    }
  );

  // 3. Extraire les blocs courbes/graphiques Recharts (```chart ou ```graph)
  cleanText = cleanText.replace(
    /```(?:chart|graph)\s*\r?\n([\s\S]*?)```/gi,
    (_match, jsonBody) => {
      chartBlocks.push(String(jsonBody || '').trim());
      return `\n\n__STUDYCLOUD_CHART_BLOCK_${chartBlocks.length - 1}__\n\n`;
    }
  );

  // 4. Pendant le streaming, masquer les blocs non encore refermés pour éviter de flasher du JSON/HTML brut
  cleanText = cleanText.replace(
    /```(?:interactive|animation|visual|html-widget|widget)\s*\r?\n[\s\S]*$/i,
    '\n\n__STUDYCLOUD_STREAMING_INTERACTIVE__\n\n'
  );
  cleanText = cleanText.replace(
    /```(?:page-preview|doc-page)\s*\r?\n[\s\S]*$/i,
    '\n\n__STUDYCLOUD_STREAMING_PAGE_PREVIEW__\n\n'
  );
  cleanText = cleanText.replace(
    /```(?:chart|graph)\s*\r?\n[\s\S]*$/i,
    '\n\n__STUDYCLOUD_STREAMING_CHART__\n\n'
  );

  return { cleanText, chartBlocks, interactiveBlocks, pagePreviewBlocks };
}

function extractSvgBlocks(content: string): { cleanText: string; svgBlocks: string[] } {
  const svgBlocks: string[] = [];
  let cleanText = content;

  // 1. Blocs de code ```svg ... ```
  cleanText = cleanText.replace(/```(?:svg|xml)?\s*(<svg[\s\S]*?<\/svg>)\s*```/gi, (_match, svg) => {
    svgBlocks.push(sanitizeSvg(svg));
    return `\n\n__STUDYCLOUD_SVG_BLOCK_${svgBlocks.length - 1}__\n\n`;
  });

  // 2. Balises brutes <svg ... </svg>
  cleanText = cleanText.replace(/(<svg\b[^>]*>[\s\S]*?<\/svg>)/gi, (match) => {
    svgBlocks.push(sanitizeSvg(match));
    return `\n\n__STUDYCLOUD_SVG_BLOCK_${svgBlocks.length - 1}__\n\n`;
  });

  return { cleanText, svgBlocks };
}

// Formats de création StudyCloud officiels
const CREATION_FORMAT_LABELS: Record<string, string> = {
  'questionnaire': 'Questionnaire Quiz QCM interactif',
  'quiz': 'Questionnaire Quiz QCM interactif',
  'questionnaire-test': 'Questionnaire Test noté avec chronomètre',
  'carte-mentale': 'Carte Mentale arborescente',
  'mindmap': 'Carte Mentale arborescente',
  'carte-mentale-2': 'Carte Conceptuelle',
  'mindmap2': 'Carte Conceptuelle',
  'carte-memoire': 'Cartes Mémoires (Flashcards)',
  'flashcards': 'Cartes Mémoires (Flashcards)',
  'resume': 'Fiche de Résumé structurée',
  'pdf': 'Document PDF polycopié d\'étude',
  'vrai-ou-faux': 'Série Vrai ou Faux interactive',
  'vrai-ou-faux-test': 'Épreuve Vrai ou Faux Test notée',
  'vf-test': 'Épreuve Vrai ou Faux Test notée',
  'exercices-ecrits': 'Série d\'Exercices Écrits d\'application',
  'exercices': 'Série d\'Exercices Écrits d\'application',
  'devoir-complet': 'Devoir Complet d\'examen officiel',
  'devoir': 'Devoir Complet d\'examen officiel',
  'infographie': 'Infographie pédagogique visuelle',
};

const CREATION_NAME_MAP: Record<string, string> = {
  'questionnaire': 'Questionnaire QCM',
  'quiz': 'Questionnaire QCM',
  'qcm': 'Questionnaire QCM',
  'questionnaire-test': 'Questionnaire Test',
  'test': 'Questionnaire Test',
  'carte-mentale': 'Carte Mentale',
  'mindmap': 'Carte Mentale',
  'carte-mentale-2': 'Carte Conceptuelle',
  'mindmap2': 'Carte Conceptuelle',
  'carte-memoire': 'Cartes Mémoires',
  'flashcards': 'Cartes Mémoires',
  'resume': 'Fiche de Résumé',
  'summary': 'Fiche de Résumé',
  'pdf': 'Document PDF',
  'vrai-ou-faux': 'Vrai ou Faux',
  'vrai-ou-faux-test': 'Vrai ou Faux Test',
  'exercices-ecrits': 'Exercices Écrits',
  'exercices': 'Exercices Écrits',
  'devoir-complet': 'Devoir Complet',
  'devoir': 'Devoir Complet',
  'infographie': 'Infographie',
  'infographie-image': 'Infographie',
  'image-generation': 'Image',
  'image-enhance': "Amélioration d'image",
};


// Suggestions de prompts avec sujets concrets selon le format demandé
function getSuggestedPromptsForFormat(formatType: string): string[] {
  const norm = (formatType || '').toLowerCase().replace(/_/g, '-');
  if (norm.includes('carte-mentale-2') || norm.includes('mindmap2')) {
    return [
      'Carte Conceptuelle sur les Fonctions et Dérivées en Mathématiques',
      'Carte Conceptuelle sur l\'Architecture des Systèmes Informatiques',
      'Carte Conceptuelle sur les Réactions d\'Oxydoréduction en Chimie',
      'Carte Conceptuelle sur les Structures de Données et Graphes'
    ];
  }
  if (norm.includes('carte-mentale') || norm.includes('mindmap')) {
    return [
      'Carte Mentale sur les Fonctions et Dérivées en Mathématiques',
      'Carte Mentale sur les Réactions d\'Oxydoréduction en Chimie',
      'Carte Mentale sur la Mitose et la Méiose en Biologie SVT',
      'Carte Mentale sur les Structures de Données et Algorithmes en Informatique'
    ];
  }
  if (norm.includes('carte-memoire') || norm.includes('flashcard')) {
    return [
      'Cartes Mémoires sur les Formules de Trigonométrie et Dérivées',
      'Cartes Mémoires sur le Vocabulaire Anglais du Monde du Travail',
      'Cartes Mémoires sur les Définitions Fondamentales du Droit Constitutionnel',
      'Cartes Mémoires sur la Photosynthèse et la Respiration Cellulaire'
    ];
  }
  if (norm.includes('resume')) {
    return [
      'Fiche de Résumé sur la Thermodynamique et les Transferts Thermiques',
      'Fiche de Résumé sur les Espaces Vectoriels et Matrices en Algèbre',
      'Fiche de Résumé sur les Notions Clés de la Microéconomie',
      'Fiche de Résumé sur l\'Architecture des Processeurs et Mémoires'
    ];
  }
  if (norm.includes('pdf')) {
    return [
      'Document PDF complet sur le Calcul Intégral et Équations Différentielles',
      'Document PDF sur les Principes de la Mécanique Newtonienne',
      'Document PDF sur la Programmation Orientée Objet en Python',
      'Document PDF sur les Institutions de la Ve République'
    ];
  }
  if (norm.includes('vrai-ou-faux-test') || norm.includes('vf-test')) {
    return [
      'Vrai ou Faux Test noté sur les Nombres Complexes et Trigonométrie',
      'Vrai ou Faux Test sur la Génétique et l\'ADN en SVT',
      'Vrai ou Faux Test sur les Lois de Newton et Énergie Mécanique',
      'Vrai ou Faux Test sur les Circuits Électriques et Théorèmes de Kirchhoff'
    ];
  }
  if (norm.includes('vrai-ou-faux')) {
    return [
      'Vrai ou Faux sur les Nombres Complexes et Géométrie dans le Plan',
      'Vrai ou Faux sur la Génétique et les Lois de Mendel en SVT',
      'Vrai ou Faux sur les Notions Fondamentales et Définitions du Cours',
      'Vrai ou Faux sur la Programmation et Complexité Algorithmique'
    ];
  }
  if (norm.includes('exercice')) {
    return [
      'Exercices Écrits corrigés sur les Équations Différentielles du 1er et 2nd ordre',
      'Exercices Écrits sur la Cinématique et Mouvement Rectiligne Uniforme',
      'Exercices Écrits sur les Suites Numériques et Récurrence',
      'Exercices Écrits sur les Arbres Binaires et Parcours en Informatique'
    ];
  }
  if (norm.includes('devoir') || norm.includes('examen')) {
    return [
      'Devoir Complet d\'examen sur les Amplificateurs Opérationnels (AOP en régime linéaire)',
      'Devoir Complet sur les Probabilités, Variables Aléatoires et Lois de Densité',
      'Devoir Complet sur l\'Optique Géométrique et Lentilles Minces',
      'Devoir Complet sur les Bases de Données et Requêtes SQL Avancées'
    ];
  }
  if (norm.includes('infographie')) {
    return [
      'Infographie sur le Cycle Cellulaire et les Phases de la Mitose',
      'Infographie sur le Spectre Électromagnétique et Longueurs d\'Onde',
      'Infographie sur la Chronologie de la Construction Européenne',
      'Infographie sur le Modèle OSI et Protocoles Réseaux'
    ];
  }
  if (norm.includes('test') || norm.includes('questionnaire-test')) {
    return [
      'Questionnaire Test noté sur les Dérivées et Études de Fonctions',
      'Questionnaire Test noté sur les Principes Fondamentaux de la Thermodynamique',
      'Questionnaire Test avec chronomètre sur les Lois de Newton',
      'Questionnaire Test noté sur les Algorithmes de Tri et Recherche'
    ];
  }
  return [
    'Questionnaire QCM sur les Lois de Newton et l\'Énergie Mécanique',
    'Questionnaire QCM sur les Équations du Second Degré en Mathématiques',
    'Questionnaire QCM sur la Révolution Industrielle et Société au XIXe siècle',
    'Questionnaire QCM sur les Listes et Dictionnaires en Python'
  ];
}

// Extraction robuste et universelle du texte d'une affirmation Vrai ou Faux
function extractStatementText(a: any): string {
  let stmt = '';
  if (typeof a === 'string') {
    stmt = a.trim();
  } else if (a && typeof a === 'object') {
    stmt = String(
      a.statement ||
      a.affirmation ||
      a.proposition ||
      a.enonce ||
      a.phrase ||
      a.question ||
      a.claim ||
      a.texte ||
      a.text ||
      a.content ||
      a.item ||
      a.label ||
      a.title ||
      ''
    ).trim();
  }
  const explText = typeof a?.explanation === 'string'
    ? a.explanation
    : (typeof a?.explication === 'string'
      ? a.explication
      : (typeof a?.justification === 'string' ? a.justification : ''));

  if (!stmt || /^Affirmation\s*(?:n°\s*\d+)?$/i.test(stmt)) {
    if (explText && explText.length > 10) {
      stmt = explText;
    }
  }
  return stmt;
}

// Vérificateur de complétude et validité réelle des données de création pour chaque type
const FRONTEND_LEAKED_PROMPT_REGEXES: RegExp[] = [
  /\b(?:r[èe]gle\s+format|protocole\s+(?:commun|de\s+sortie)|consigne\s+(?:commune|sp[eé]cifique)|creation_data|submit_creation_module|unicit[eé]\s+cr[eé]ation)\b/i,
  /\b(?:extrais\s+l['’]ensemble\s+des\s+piliers|con[çc]ois\s+(?:un|une|le\s+support\s+interactif)|langue\s+obligatoire\s*:|r[eé]dige\s+directement\s+un\s+contenu\s+p[eé]dagogique)\b/i,
  /\b(?:pilier\s+conceptuel\s*\d+|sous-concept,\s*m[eé]canisme\s+ou\s+m[eé]thode|mise\s+en\s+situation\s+compl[èe]te\s+issue\s+des\s+paliers|affirmation\s+scientifique\s+pr[eé]cise\s+issue\s+du\s+palier)\b/i,
  /\b(?:proposition\s+[a-d]\s+(?:exacte|erron[eé]e|divergente|non\s+conforme)|[eé]nonc[eé]\s+pr[eé]cis\s+(?:avec\s+formule|de\s+l['’]affirmation)|direction\s+artistique\s*&\s*prompt|prompt\s+g[eé]n[eé]rateur\s+d['’]image|dall-?e|midjourney)\b/i,
  /\b(?:the\s+user\s+wants\s+me\s+to|i\s+need\s+to\s+create|l['’][eé]tudiant\s+a\s+dit|le\s+syst[èe]me\s+me\s+demande|demandez\s+[àa]\s+l['’]ia\s+dans\s+le\s+chat)\b/i,
  /\b(?:augmentation\s+des\s+d[eé]gradations\s+thermiques|sans\s+influence\s+directe\s+sur\s+le\s+rendement\s+global\s+de\s+l['’]installation)\b/i,
];

function hasLeakedCreationInstructions(content: any): boolean {
  let leakCount = 0;
  const walk = (node: any, depth = 0) => {
    if (leakCount >= 1 || depth > 8) return;
    if (typeof node === 'string') {
      const s = node.trim();
      if (s.length >= 6 && FRONTEND_LEAKED_PROMPT_REGEXES.some((re) => re.test(s))) {
        leakCount++;
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'id' || k === 'type' || k === 'status' || k === 'color') continue;
        walk(v, depth + 1);
      }
    }
  };
  walk(content, 0);
  return leakCount >= 1;
}

function hasRealCreationData(type: string, content: any): boolean {
  if (!content || typeof content !== 'object') return false;
  if (hasLeakedCreationInstructions(content)) return false;
  const norm = normalizeCreationType(type as any);

  if (norm === 'vrai-ou-faux' || norm === 'vrai-ou-faux-test') {
    const affs = Array.isArray(content) ? content : (content.affirmations || content.propositions);
    return Array.isArray(affs) && affs.length >= 3 && affs.filter((a: any) => {
      const s = extractStatementText(a);
      return s.length > 8 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(s);
    }).length >= 3;
  }

  if (norm === 'questionnaire' || norm === 'questionnaire-test') {
    const qs = Array.isArray(content) ? content : content.questions;
    if (!Array.isArray(qs) || qs.length < 3) return false;
    const validQuestions = qs.filter((q: any) => {
      const txt = typeof q === 'string' ? q : (q?.question || q?.enonce || q?.title || '');
      const str = String(txt).trim();
      const opts = Array.isArray(q?.options) ? q.options : (Array.isArray(q?.choices) ? q.choices : []);
      return str.length > 5 &&
        opts.length >= 2 &&
        !str.includes("Consulter les explications") &&
        !opts.some((o: any) => String(o).includes("Consulter les explications"));
    });
    return validQuestions.length >= 3;
  }

  if (norm === 'carte-mentale' || norm === 'carte-mentale-2') {
    const topBranches =
      (Array.isArray(content.root?.children) && content.root.children.length > 0 ? content.root.children : null) ||
      (Array.isArray(content.branches) && content.branches.length > 0 ? content.branches : null) ||
      (Array.isArray(content.columns) && content.columns.length > 0 ? content.columns : null) ||
      (Array.isArray(content.piliers) && content.piliers.length > 0 ? content.piliers : null) ||
      (Array.isArray(content.nodes) && content.nodes.length > 0 ? content.nodes : null) ||
      (Array.isArray(content.children) && content.children.length > 0 ? content.children : null) ||
      [];
    return topBranches.length >= 2;
  }

  if (norm === 'exercices-ecrits') {
    const exs = content.written_exercise?.questions || content.exercises || content.exercices || (Array.isArray(content.questions) ? content.questions : null);
    return Boolean(Array.isArray(exs) && exs.length >= 2);
  }

  if (norm === 'devoir-complet') {
    const secs = content.complete_exam?.sections || content.sections || content.devoir?.sections;
    if (!Array.isArray(secs) || secs.length === 0) return false;
    const qTotal = secs.reduce((sum: number, s: any) => sum + (Array.isArray(s?.questions) ? s.questions.length : 0), 0);
    return qTotal >= 3;
  }

  if (norm === 'carte-memoire') {
    const cards = content.cards || content.flashcards || (Array.isArray(content) ? content : null);
    return Boolean(Array.isArray(cards) && cards.length > 0);
  }

  if (norm === 'resume') {
    return Boolean(
      (typeof content.overview === 'string' && content.overview.trim().length > 10) ||
      (Array.isArray(content.key_definitions) && content.key_definitions.length > 0) ||
      (Array.isArray(content.sections) && content.sections.length > 0) ||
      (typeof content.markdown === 'string' && content.markdown.trim().length > 20)
    );
  }

  if (norm === 'infographie') {
    return Boolean(
      content.stats ||
      content.metrics ||
      content.keyConcepts ||
      content.timeline ||
      content.summary_cards
    );
  }

  if (norm === 'pdf') {
    return Boolean(
      (Array.isArray(content.sections) && content.sections.length > 0) ||
      (Array.isArray(content.chapters) && content.chapters.length > 0) ||
      (typeof content.content === 'string' && content.content.trim().length > 20)
    );
  }

  return Object.keys(content).length > 0;
}

// Prompt ciblé et exclusif pour chaque sous-agent afin d'éviter la contamination entre modules
function getSubAgentTargetPrompt(toolType: AiCreationType, docName: string, originalUserText: string): string {
  const norm = normalizeCreationType(toolType);
  const safeDoc = docName || "Document d'étude";
  const userContext = originalUserText ? ` (Demande globale de l'étudiant : "${originalUserText}")` : '';

  switch (norm) {
    case 'vrai-ou-faux':
    case 'vrai-ou-faux-test':
      return `Mission exclusive pour ce sous-agent : Rédige une série complète de 10 à 18 affirmations VRAI OU FAUX rigoureuses pour tester la précision conceptuelle sur : ${safeDoc}.${userContext}
Chaque affirmation DOIT comporter un énoncé textuel précis dans "statement" (sans placeholder comme 'Affirmation 1'), la valeur booléenne (is_true: true ou false) et une justification détaillée. Tu es strictement dédié à ce module Vrai ou Faux.`;

    case 'carte-mentale':
    case 'carte-mentale-2':
      return `Mission exclusive pour ce sous-agent : Conçois une CARTE MENTALE complète, arborescente et hiérarchisée structurant visuellement toutes les notions clés sur : ${safeDoc}.${userContext}
Définit un nœud central (root), des branches principales thématiques, des sous-branches et des détails conceptuels. Tu es strictement dédié à ce module Carte Mentale.`;

    case 'exercices-ecrits':
      return `Mission exclusive pour ce sous-agent : Rédige une série complète d'EXERCICES ÉCRITS d'application progressive avec énoncés détaillés, questions numérotées, démarches guidées et solutions corrigées détaillées pas à pas sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Exercices Écrits.`;

    case 'devoir-complet':
      return `Mission exclusive pour ce sous-agent : Conçois un DEVOIR COMPLET d'examen officiel avec barème sur 20 points, énoncés rigoureux et corrigé type détaillé pas à pas sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Devoir Complet.`;

    case 'carte-memoire':
      return `Mission exclusive pour ce sous-agent : Conçois un jeu de 10 à 20 CARTES MÉMOIRE (flashcards recto/verso avec question ciblée et réponse synthétique) pour la mémorisation active sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Cartes Mémoire.`;

    case 'resume':
      return `Mission exclusive pour ce sous-agent : Rédige une FICHE DE RÉVISION ET SYNTHÈSE complète avec grands points clés, définitions incontournables, formules, pièges d'examen et exemples concrets sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Résumé.`;

    case 'questionnaire':
    case 'questionnaire-test':
      return `Mission exclusive pour ce sous-agent : Conçois un QUESTIONNAIRE (QCM) rigoureux de 10 à 18 questions avec 4 options (A, B, C, D), bonne réponse identifiée et explications détaillées sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Questionnaire QCM.`;

    case 'infographie':
      return `Mission exclusive pour ce sous-agent : Conçois une INFOGRAPHIE PÉDAGOGIQUE synthétique structurant visuellement les repères clés, statistiques et synthèses sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Infographie.`;

    case 'pdf':
      return `Mission exclusive pour ce sous-agent : Rédige un POLYCOPIÉ DE COURS académique complet et structuré, prêt pour l'exportation PDF sur : ${safeDoc}.${userContext}
Tu es strictement dédié à ce module Polycopié PDF.`;

    default:
      return `Mission exclusive pour ce sous-agent : Fabrique le support pédagogique "${toolType}" sur : ${safeDoc}.${userContext}`;
  }
}

// Consigne commune d'analyse approfondie, d'exploitation intégrale du document joint, des zones d'ombre, des formules et de la logique
function getCommonDeepCreationDirective(docName?: string): string {
  const safeDoc = docName ? `« ${docName} »` : 'le document/cours étudié';
  return `══════════════════════════════════════════════════════════════════════════════
[CONSIGNE COMMUNE OBLIGATOIRE POUR TOUS LES AGENTS DE CRÉATION — ANALYSE APPROFONDIE, ZONES D'OMBRE, FORMULES COMPLÈTES & LOGIQUE DU DOCUMENT] :
══════════════════════════════════════════════════════════════════════════════
Tu es un Agent de Conception Académique d'Élite de StudyCloud. Quelle que soit la nature du support que tu fabriques (Carte Mentale, Questionnaire QCM, Questionnaire Test, Vrai ou Faux, Vrai ou Faux Test, Cartes Mémoires, Fiche de Résumé/Révision, Exercices Écrits, Devoir Complet, Infographie ou Polycopié PDF) sur ${safeDoc}, tu dois appliquer ce PROTOCOLE COMMUN D'EXCELLENCE avant et pendant la construction de ton JSON :

1. INTERDICTION ABSOLUE DU TRAVAIL SUPERFICIEL OU EXPÉDITIF (EXPLOITATION À 100 %) :
   - Ne construis JAMAIS un support rapide, générique, survolé ou incomplet.
   - Analyse méticuleusement l'INTÉGRALITÉ du document joint (du premier chapitre jusqu'au dernier exercice ou Travaux Dirigés / TD, y compris les schémas, circuits, courbes, diagrammes de Bode, tableaux et remarques).
   - Extrais TOUTE la substance du document : chaque notion, chaque théorème, chaque montage ou configuration, chaque cas particulier et chaque application. Ce que tu livres à l'étudiant doit être IMPRESSIONNANT de richesse, de précision et de profondeur académique.

2. STRUCTURATION EXCLUSIVE PAR LE CONTENU UTILE — INTERDICTION FORMELLE DE RECOPIER LE PLAN OU LE SOMMAIRE DU COURS ("Grand 1, 2, petit 1, petit 2...") :
   - INTERDICTION STRICTE de recopier le squelette administratif ou la table des matières du document (ex: "Grand 1", "Chapitre I", "A. Généralités", "1. Définition", "2. Rappels", "Introduction").
   - Ne conserve QUE les CONTENUS UTILES, les concepts opérationnels et les compétences réelles d'examen issus DU DOCUMENT RÉEL DE L'ÉTUDIANT.
   - Structure ton support par de VRAIS piliers thématiques portant le nom précis des concepts, lois, règles ou mécanismes du document fourni (quelle que soit la discipline : Sciences, Maths, Physique, Droit, Économie, Biologie, Histoire, Informatique, Gestion, Littérature...).
   - Dans la Carte Mentale, les libellés ("label") des branches et feuilles doivent être des concepts réels du document, JAMAIS des intitulés de sommaire creux.
   - Dans le Résumé, les titres ("heading") des sections doivent être les véritables mécanismes explicatifs et non des numéros de sommaire.

3. ÉCLAIRCISSEMENT SYSTÉMATIQUE DES « ZONES D'OMBRE » (SUBTILITÉS, HYPOTHÈSES CACHÉES & PIÈGES D'EXAMEN) :
   - Dans tout support de cours, il existe des « zones d'ombre » : étapes implicites, conditions de validité d'une loi ou règle, exceptions, distinctions subtiles, cas limites et pièges récurrents en examen.
   - Tu dois DÉBUSQUER et EXPLIQUER clairement toutes ces zones d'ombre issues de CE document dans ton support pour que l'étudiant comprenne ce qui fait la différence en examen.

4. ADAPTATION STRICTE À LA VRAIE DISCIPLINE DU DOCUMENT (FORMULES OU RÈGLES CLÉS) :
   - Si le document est scientifique, mathématique, physique, chimique, technique ou économique quantitatif : extrais TOUTES les formules réellement présentes en LaTeX ($...$ ou $$...$$) avec de vraies fractions verticales \\dfrac{numérateur}{dénominateur} (ZÉRO slash '/'), explique la signification/unité de chaque variable et la logique d'établissement.
   - Si le document est non scientifique (Droit, Histoire, Géographie, Littérature, Philosophie, Biologie descriptive, Management...) : N'INVENTE JAMAIS de formules mathématiques hors sujet ; extrais les définitions officielles, dates/articles/principes clés, typologies, arguments et études de cas réelles du document.

5. MAÎTRISE DE LA LOGIQUE PROFONDE (« LE POURQUOI ET LE COMMENT ») :
   - Fais ressortir la logique interne du cours : liens de cause à effet, mécanismes profonds, comparaisons utiles et réflexes de vérification rapide.

6. EXIGENCE DE DENSITÉ MAXIMALE SELON TON FORMAT INDIVIDUEL :
   - Tout en respectant strictement le schéma JSON propre à ton module individuel :
     * Si tu crées un RÉSUMÉ ('resume') : structure par grands concepts utiles dans 'sections' (5 à 8 grandes sections très développées éclaircissant chaque notion et chaque zone d'ombre sans reprendre le plan "Grand 1, 2..."), inclus toutes les définitions dans 'key_definitions' (8 à 15 concepts), toutes les formules du document avec leurs étapes de démonstration et pièges dans 'formulas' (6 à 12 formules complètes), un tableau comparatif exhaustif dans 'comparison_table', au moins 6 à 8 pièges et astuces méthodologiques dans 'traps_and_tips', et un exercice type complet du document résolu de A à Z dans 'practical_example'.
     * Si tu crées une CARTE MENTALE ('carte-mentale', 'carte-mentale-2') : déploie une arborescence ultra-complète à 4 paliers couvrant tous les chapitres, tous les montages/cas et les TD du document (5 à 7 Grands Piliers thématiques concrets de niveau 1, chacun divisé en 3 à 5 sous-branches de niveau 2, chacune portant 3 à 4 feuilles de niveau 3 riches contenant les formules exactes en LaTeX \\dfrac{}{}, la logique clé et les zones d'ombre éclaircies — ZÉRO étiquette de plan de type 'Grand 1', 'Chapitre 1').
     * Si tu crées un QUESTIONNAIRE QCM ('questionnaire', 'questionnaire-test') ou VRAI/FAUX ('vrai-ou-faux', 'vrai-ou-faux-test') : génère 15 à 18 questions/affirmations de haut niveau couvrant tout le document (concepts, formules canoniques en LaTeX, logique physique, zones d'ombre/pièges d'examen et calculs issus des TD du document). Chaque 'explanation' doit être une véritable mini-leçon détaillée expliquant la logique complète, la formule utilisée avec \\dfrac{}{} et la zone d'ombre ou le piège à éviter.
     * Si tu crées des CARTES MÉMOIRES ('carte-memoire') : génère 15 à 20 flashcards denses couvrant toutes les définitions, toutes les formules canoniques, les méthodes de démonstration et les zones d'ombre du document, avec au verso ('back'/'answer') la réponse complète, la formule LaTeX \\dfrac{}{} et l'explication logique.
     * Si tu crées des EXERCICES ÉCRITS ('exercices-ecrits') ou un DEVOIR COMPLET ('devoir-complet') : exploite directement les montages, schémas et Travaux Dirigés du document pour construire une épreuve complète sur 20 points avec des corrigés pas-à-pas intégralement démontrés (formules littérales avec \\dfrac{}{}, explication de chaque étape logique et résultat encadré \\boxed{}).
══════════════════════════════════════════════════════════════════════════════`;
}

// Spécification formelle du schéma JSON attendu pour chaque sous-agent dans le prompt système
function getTargetJsonInstructions(type: AiCreationType, docName: string, title: string): string {
  const norm = normalizeCreationType(type);
  switch (norm) {
    case 'vrai-ou-faux':
    case 'vrai-ou-faux-test':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "${norm}",
  "creation_title": "${title}",
  "chat_response": "Affirmations Vrai ou Faux prêtes !",
  "creation_data": {
    "affirmations": [
      {
        "id": "vf_1",
        "statement": "Énoncé complet, subtil et précis d'une affirmation scientifique avec formules KaTeX ($...$) ciblant une propriété, une formule ou une zone d'ombre du document",
        "is_true": true,
        "explanation": "Justification pédagogique approfondie démontrant la logique physique/mathématique complète, la formule exacte avec \\\\dfrac{}{} et le piège à éviter"
      }
    ]
  }
}
\`\`\`
RÈGLES CRUCIALES POUR LES VRAI OU FAUX :
- Rédige entre 15 et 18 affirmations distinctes, subtiles et exigeantes couvrant tout le document (chapitres, formules, conditions de validité, zones d'ombre et TD).
- Chaque affirmation DOIT avoir un énoncé textuel complet dans "statement" et une démonstration pédagogique détaillée dans "explanation".
- INTERDICTION FORMELLE d'écrire seulement 'Affirmation 1' ou 'Affirmation n°1' sans énoncé.`;

    case 'carte-mentale':
    case 'carte-mentale-2':
      return `FORMAT JSON ATTENDU (ARBORESCENCE PROFONDE ET EXHAUSTIVE À 4 PALIERS COUVRANT TOUT LE DOCUMENT) :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "${norm}",
  "creation_title": "${title}",
  "chat_response": "Carte mentale générée avec succès !",
  "creation_data": {
    "root": {
      "id": "root-1",
      "label": "${docName}",
      "children": [
        {
          "id": "pilier-1",
          "label": "Pilier Conceptuel 1 issu du document réel",
          "children": [
            {
              "id": "sub-1-1",
              "label": "Sous-concept, méthode ou mécanisme clé du cours",
              "children": [
                { "id": "leaf-1-1-1", "label": "Définition exacte, règle ou formule clé du cours (en LaTeX \\\\dfrac{}{} si scientifique)" },
                { "id": "leaf-1-1-2", "label": "Application concrète ou relation essentielle du document" },
                { "id": "leaf-1-1-3", "label": "Zone d'ombre & Piège d'examen : condition de validité ou subtilité à maîtriser" }
              ]
            }
          ]
        }
      ]
    }
  }
}
\`\`\`
RÈGLES CRUCIALES POUR LA CARTE MENTALE :
- Génère 5 à 7 Grands Piliers principaux (children de root) couvrant 100 % des parties et TD du document.
- Chaque Pilier DOIT comporter 3 à 5 sous-branches, et chaque sous-branche DOIT comporter 3 à 4 feuilles détaillant les définitions, TOUTES les formules en LaTeX avec \\\\dfrac{}{}, la logique physique et les zones d'ombre éclaircies.
- INTERDICTION STRICTE de recopier le sommaire du cours ('Grand 1', 'Chapitre 1', 'A.', 'B.', '1. Définition'). Ne mets QUE les concepts scientifiques réels, les formules exactes et les zones d'ombre éclaircies !`;

    case 'exercices-ecrits':
      return `FORMAT JSON ATTENDU POUR L'ÉPREUVE D'EXERCICES ÉCRITS ('exercices-ecrits') :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "exercices-ecrits",
  "creation_title": "${title}",
  "chat_response": "Votre épreuve d'exercices d'application a été rédigée avec succès !",
  "creation_data": {
    "written_exercise": {
      "title": "${title}",
      "theme": "${docName}",
      "context": "Mise en situation concrète, réaliste et fidèle à la vraie discipline du document étudié : présentation du cas/système, données initiales, hypothèses de travail et éléments clés à analyser. STRICTEMENT EN FRANÇAIS.",
      "questions": [
        {
          "id": "q1",
          "number": 1,
          "text": "1. Énoncé précis et rigoureux de la première question basé sur le document",
          "points": 2.5,
          "sampleAnswer": "Correction officielle exhaustive pas à pas : rappel des principes/formules du cours, démonstration ou argumentation complète (avec \\\\dfrac{}{} et \\\\boxed{...} si scientifique)"
        },
        {
          "id": "q2",
          "number": 2,
          "text": "2. Énoncé précis de la deuxième question progressive",
          "points": 2.5,
          "sampleAnswer": "Développement complet pas à pas et conclusion rigoureuse"
        }
      ],
      "correction": {
        "steps": "Méthode générale de résolution étape par étape et critères de notation...",
        "examples": [
          "Exemple d'application concrète cohérente avec le document",
          "Piège classique d'examen à éviter issu du cours"
        ]
      }
    }
  }
}
\`\`\`
RÈGLES IMPÉRATIVES POUR LES EXERCICES ÉCRITS :
0. LANGUE ET STYLE OBLIGATOIRES :
   - STRICTEMENT ET INTÉGRALEMENT EN FRANÇAIS ACADÉMIQUE SOIGNÉ.
   - INTERDICTION ABSOLUE DE TOUT MOT EN ANGLAIS (pas de 'Theory: ...', pas de 'Types: ...', pas de 'The user wants me to...').
   - AUCUN MONOLOGUE INTERNE, AUCUN SCRATCHPAD OU TEXTE MÉTA DANS LES VALEURS DU JSON.
1. CONCEPTION D'UN NOUVEAU SUJET ORIGINAL ET SÉRIEUX (PAS DE RECOPIE DU DOCUMENT) :
   - INTERDICTION FORMELLE DE RECOPIER LES EXERCICES OU TD DÉJÀ PRÉSENTS DANS LE DOCUMENT DE L'UTILISATEUR.
   - Tu dois concevoir un VRAI NOUVEAU SUJET D'EXAMEN inédit, fidèle à la vraie discipline du document, avec une mise en situation concrète et réaliste.
2. 8 QUESTIONS PROGRESSIVES TOTALISANT STRICTEMENT 20 POINTS (8 questions de 2.5 points chacune).
   - Adapte 100 % des questions à la matière réelle du document (formules LaTeX \\\\dfrac{}{} uniquement si la discipline est scientifique ; zéro formule ou circuit inventé sur un cours non scientifique).
3. CORRIGÉ MODÈLE EXHAUSTIF DANS 'sampleAnswer' pour chaque question.`;

    case 'devoir-complet':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "devoir-complet",
  "creation_title": "${title}",
  "chat_response": "Devoir complet d'examen conçu avec succès !",
  "creation_data": {
    "complete_exam": {
      "exam_title": "${title}",
      "total_points": 20,
      "time_allowed": "2 heures",
      "sections": [
        {
          "title": "Exercice 1 : Problème Majeur & Modélisation Analytique (8 points)",
          "problem_statement": "Mise en situation complète issue du document avec hypothèses et données.",
          "points": 8,
          "questions": [
            { "id": "p1_q1", "number": "1.", "texte": "Énoncé complet de la question avec KaTeX ($...$)", "points": 3, "sampleAnswer": "Démonstration complète pas à pas avec \\\\dfrac{}{} et résultat encadré $$ \\\\boxed{...} $$" }
          ]
        },
        {
          "title": "Exercice 2 : Questionnaire d'Analyse Approfondie QCM (6 points)",
          "points": 6,
          "questions": [
            { "id": "p2_q1", "number": "1.", "texte": "Question d'analyse avec formules KaTeX ($...$)", "points": 1.5, "options": ["Choix A", "Choix B", "Choix C", "Choix D"], "correctIndex": 0, "explication": "Justification théorique et logique détaillée" }
          ]
        },
        {
          "title": "Exercice 3 : Test de Discrimination Conceptuelle Vrai/Faux (6 points)",
          "points": 6,
          "questions": [
            { "id": "p3_q1", "number": "1.", "texte": "Affirmation pointue ciblant une zone d'ombre ou formule du cours", "points": 1.5, "correctValue": true, "explication": "Démonstration pédagogique complète" }
          ]
        }
      ]
    }
  }
}
\`\`\``;

    case 'carte-memoire':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "carte-memoire",
  "creation_title": "${title}",
  "chat_response": "Cartes mémoires prêtes !",
  "creation_data": {
    "cards": [
      {
        "id": "fc_1",
        "front": "Question précise, notion clé, formule ou zone d'ombre au recto ?",
        "back": "Réponse complète au verso : définition rigoureuse, formule en LaTeX avec \\\\dfrac{}{}, logique physique et piège à éviter.",
        "question": "Question précise, notion clé, formule ou zone d'ombre au recto ?",
        "answer": "Réponse complète au verso : définition rigoureuse, formule en LaTeX avec \\\\dfrac{}{}, logique physique et piège à éviter.",
        "hint": "Indice méthodologique ou mnémotechnique",
        "tag": "Chapitre / Thème"
      }
    ]
  }
}
\`\`\`
RÈGLES CRUCIALES POUR LES CARTES MÉMOIRES :
- Génère 15 à 20 flashcards riches couvrant toutes les définitions, toutes les formules canoniques, les démonstrations et les zones d'ombre du document.`;

    case 'resume':
      return `FORMAT JSON ATTENDU (FICHE DE RÉVISION ULTRA-EFFICACE SELON LES 5 CLÉS DE LA MÉMORISATION ACTIVE) :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "resume",
  "creation_title": "${title}",
  "chat_response": "Fiche de synthèse et révision prête !",
  "creation_data": {
    "title": "<Titre académique réel du cours, sans extension .pdf>",
    "theme": "<Discipline ou domaine réel du document>",
    "overview": "<Synthèse globale approfondie en 2 à 3 paragraphes présentant les enjeux et objectifs réels du cours>",
    "key_definitions": [
      { "concept": "<Nom exact du concept>", "definition": "<Définition rigoureuse>", "objective": "<Rôle concret dans le cours>" }
    ],
    "sections": [
      {
        "number": 1,
        "heading": "<Titre conceptuel réel d'un grand mécanisme du document>",
        "body": "<Développement pédagogique détaillé du concept : mécanismes, conditions de validité, raisonnements (formules LaTeX $$...$$ uniquement si la matière est scientifique)>",
        "points": [
          "<Point clé opérationnel 1 tiré du document>",
          "<Point clé opérationnel 2 avec règle ou formule exacte>",
          "<Zone d'ombre éclaircie : nuance ou condition limite essentielle>"
        ]
      }
    ],
    "formulas": [
      {
        "name": "<Intitulé exact de la loi, règle ou formule du cours>",
        "latex": "<Formule ou énoncé synthétique issu du document>",
        "target_goal": "<Ce que cette relation ou règle permet de déterminer>",
        "variables": "<Détail des variables/unités ou conditions d'application>",
        "when_to_use": "<Conditions exactes de validité>",
        "how_to_derive": "<Logique ou méthode pour l'établir>",
        "demonstration_steps": ["<Étape 1>", "<Étape 2>", "<Étape 3>"],
        "exam_trap": "<Piège classique d'examen sur cette notion>"
      }
    ],
    "comparison_table": {
      "headers": ["<Catégorie>", "<Caractéristique clé>", "<Conditions / Limites>", "<Règle ou Formule>", "<Point de vigilance>"],
      "rows": [["<Élément réel 1>", "<Détail>", "<Condition>", "<Règle/Formule>", "<Vigilance>"]]
    },
    "traps_and_tips": [
      { "type": "trap", "title": "ZONE D'OMBRE & PIÈGE D'EXAMEN", "content": "Explication détaillée d'une subtilité cachée du document et comment ne pas se tromper." },
      { "type": "tip", "title": "LOGIQUE & ASTUCE DE VÉRIFICATION", "content": "Méthode rapide pour retrouver ou vérifier les formules sans hésiter." }
    ],
    "practical_example": {
      "statement": "Énoncé complet d'un exercice ou cas pratique tiré directement du document (ou de ses TD)",
      "resolution_steps": ["1. Analyse physique et hypothèses...", "2. Pose du théorème directeur et calcul littéral avec \\\\dfrac{}{}...", "3. Identification canonique et conclusion encadrée."]
    },
    "active_recall": [
      {
        "question": "Question d'auto-évaluation 1 pour tester la compréhension active sans regarder la fiche ?",
        "answer": "Réponse concise et exacte que l'étudiant doit pouvoir énoncer de mémoire."
      },
      {
        "question": "Question d'auto-évaluation 2 sur une formule ou condition de validité ?",
        "answer": "Formule canonique et justification."
      },
      {
        "question": "Question d'auto-évaluation 3 sur un piège classique d'examen ?",
        "answer": "Erreur fréquente et réflexe de vérification."
      }
    ],
    "key_takeaways": [
      "✅ Idée clé n°1 indispensable pour réussir",
      "✅ Idée clé n°2 à mémoriser impérativement",
      "✅ Idée clé n°3 (règle d'or de l'évaluation)"
    ]
  }
}
\`\`\`
RÈGLES CRUCIALES POUR LA FICHE DE RÉSUMÉ / RÉVISION (LES 5 CLÉS DE LA MÉMORISATION ACTIVE) :
1. SÉLECTIONNER L'ESSENTIEL : Zéro verbiage inutile. Ne retiens que les notions charnières, définitions officielles, dates et formules indispensables.
2. SYNTHÉTISER & REFORMULER : Explique la logique avec clarté, ne recopie pas mot à mot.
3. STRUCTURER POUR MÉMORISER : 4 à 6 grandes sections hiérarchisées dans 'sections', 6 à 10 définitions clés dans 'key_definitions', TOUTES les formules (6 à 12) dans 'formulas' avec démonstrations \\\\dfrac{}{}, tableau comparatif pastel dans 'comparison_table'.
4. REPÈRES VISUELS & PIÈGES : 4 à 8 'traps_and_tips' ciblant les zones d'ombre d'examen.
5. MÉMORISATION ACTIVE (OBLIGATOIRE) : Rédige 3 à 5 questions d'auto-évaluation stimulantes avec réponses dans 'active_recall' et 3 à 5 idées maîtresses avec coches dans 'key_takeaways'.`;

    case 'questionnaire':
    case 'questionnaire-test':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "${norm}",
  "creation_title": "${title}",
  "chat_response": "Questionnaire QCM prêt !",
  "creation_data": {
    "questions": [
      {
        "id": "q_1",
        "question": "Énoncé précis et rigoureux de la question (cours, formule en LaTeX $...$, zone d'ombre ou calcul du TD) ?",
        "options": ["Choix A", "Choix B", "Choix C", "Choix D"],
        "correctIndex": 2,
        "correct_index": 2,
        "explanation": "Explication pédagogique complète : démonstration de la formule avec \\\\dfrac{}{}, explication de la logique physique et pourquoi les autres choix sont des pièges."
      }
    ]
  }
}
\`\`\`
RÈGLES CRUCIALES POUR LE QUESTIONNAIRE QCM :
- Génère 15 à 18 questions riches et variées couvrant 100 % du document (définitions, toutes les formules canoniques en LaTeX, logique de démonstration, zones d'ombre/pièges d'examen et exercices/TD du document).
- Répartis aléatoirement "correctIndex" entre 0, 1, 2 et 3.`;

    case 'infographie':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "infographie",
  "creation_title": "${title}",
  "chat_response": "Infographie pédagogique prête !",
  "creation_data": {
    "title": "${title}",
    "subtitle": "Synthèse visuelle complète de ${docName}",
    "metrics": [{ "label": "Repère / Formule clé", "value": "Valeur ou relation" }],
    "keyConcepts": [{ "title": "Concept majeur", "desc": "Explication complète avec formule LaTeX et logique" }],
    "steps": [{ "step_number": 1, "title": "Étape logique 1", "description": "Détail méthodologique" }],
    "highlights": [{ "type": "warning", "title": "Zone d'ombre à maîtriser", "text": "Explication précise" }]
  }
}
\`\`\``;

    case 'pdf':
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "pdf",
  "creation_title": "${title}",
  "chat_response": "Document de cours prêt pour le PDF !",
  "creation_data": {
    "title": "${title}",
    "subtitle": "Polycopié académique complet — ${docName}",
    "sections": [
      {
        "number": 1,
        "heading": "Chapitre I : Fondements, Formules et Démonstrations",
        "title": "Chapitre I : Fondements, Formules et Démonstrations",
        "body": "Développement académique exhaustif du chapitre avec toutes les formules en LaTeX ($$ ... $$ avec \\\\dfrac{}{}), démonstrations et éclaircissement des zones d'ombre.",
        "content": "Développement académique exhaustif du chapitre avec toutes les formules en LaTeX ($$ ... $$ avec \\\\dfrac{}{}), démonstrations et éclaircissement des zones d'ombre.",
        "bulletPoints": ["Point clé 1", "Point clé 2"]
      }
    ]
  }
}
\`\`\``;

    default:
      return `FORMAT JSON ATTENDU :
\`\`\`json
{
  "decision": "creation",
  "mode": "creation",
  "creation_type": "${norm}",
  "creation_title": "${title}",
  "chat_response": "Support prêt !",
  "creation_data": {}
}
\`\`\``;
  }
}

/**
 * Regex exhaustive des outils et supports d'apprentissage avec frontières Unicode
 */
const CREATION_TOOLS_REGEX = /(?<![\p{L}\p{N}])(?:cartes?\s*mentales?|cartes?\s*conceptuelles?|mind\s*-?maps?|mind\s*maps?|qcms?|q\.?c\.?m\.?s?|quizz?|quizzes|questionnaires?|questions?\s+[àa]\s+choix\s+multiples?|questions?\s+qcm|qcu|s[eé]ries?\s+de\s+questions?|questions?\s+d['’]entra[îi]nements?|questions?\s+de\s+(?:r[eé]visions?|quizz?|test)|flash\s*-?cards?|cartes?\s*m[eé]moires?|r[eé]sum[eé]s?|synth[eè]ses?|fiches?\s+de\s+r[eé]visions?|fiches?\s+de\s+synth[eè]ses?|fiches?\s+synth[eè]ses?|fiches?\s+r[eé]visions?|exercices?\s+[eé]crits?|exercices?\s+d['’]applications?|exercices?\s+(?:de\s+)?calculs?|exercices?\s+corrig[eé]s?|exercices?\s+pratiques?|s[eé]ries?\s+d['’]exercices?|(?:un|une|des|quelques|\d+)\s+(?:exercices?|exos?)(?:\s+(?:avec|de|sur|d['’]))?|devoirs?\s+complets?|sujets?\s+d['’]examens?|examens?\s+blancs?|infographies?|fiches?\s+visuelles?|vrai(?:e?s)?\s*(?:ou|\/|-)\s*faux|documents?\s+pdf|polycopi[eé]s?)(?![\p{L}\p{N}])/iu;

/**
 * Détermine si le message de l'étudiant exprime une véritable INTENTION de créer un support,
 * et NON une simple mention, question, explication ou discussion sur un support existant.
 */
export function hasExplicitCreationIntent(userText: string): boolean {
  if (!userText || typeof userText !== 'string') return false;
  const t = userText.trim().toLowerCase();
  if (!t) return false;

  // 1. Verbes et mots d'action impératifs ou déclaratifs de création explicite
  // Inclut aussi les formulations naturelles courantes ("tu peux me faire...", "tu n'as qu'à faire...", "est-ce que tu peux créer...", "réalise...")
  const hasStrongCreationCommand = /(?<![\p{L}\p{N}])(?:cr[eé][eé]r?|cr[eé]es?|cr[eé]ez|cr[eé]ations?|g[eé]n[eé]r(?:er|e|es|ez)?|g[eé]n[eé]rations?|fais(?:-moi|-nous|-en)?|fait(?:-moi)?|faites(?:-moi)?|fass(?:e|es)|con[çc]ois|conception|construi[st]|construisez|fabrique|fabriquer|produi[st]|produisez|pr[eé]pare(?:-moi)?|pr[eé]parez(?:-moi)?|lance(?:-moi|-le|-la)?|lancer|lancez(?:-moi)?|r[eé]dige(?:-moi)?|r[eé]digez(?:-moi)?|r[eé]alise(?:-moi)?|r[eé]aliser|[ée]labore(?:-moi)?|[ée]laborer|dresse(?:-moi)?|donne(?:-moi)?|propose(?:-moi)?|ponds(?:-moi)?|sort(?:-moi)?)(?![\p{L}\p{N}])/iu.test(t) ||
    /\b(?:n['’]a(?:s)?\s+qu['’][àa]|peux-tu|pourrais-tu|tu\s+peux|tu\s+pourrais|est-ce\s+que\s+tu\s+(?:peux|pourrais)|merci\s+de|stp|s['’]il\s+te\s+pla[îi]t)\s+(?:me\s+|nous\s+)?(?:faire|cr[eé]er|g[eé]n[eé]rer|pr[eé]parer|concevoir|construire|fabriquer|produire|lancer|r[eé]aliser|[ée]laborer|sortir|pondre|donner)\b/i.test(t) ||
    /\b(?:je\s+(?:veux|voudrais|souhaite|aimerais)|besoin\s+d['’]?(?:un|une|des|de)?)\s+(?:(?:que\s+tu\s+)?(?:cr[eé]es?|cr[eé]er|g[eé]n[eé]res?|g[eé]n[eé]rer|fasses?|faire|lances?|lancer|avoir)\s+)?(?:un|une|des|\d+)?\b/i.test(t);

  // 2. Détection de questions explicatives / discussions / métas / salutations (JAMAIS une création sauf commande forte sur un outil précis)
  const isDiscussionOrMetaQuery = /^(?:pourquoi|comment|qu['’]est-ce|quand|qui|o[uù]|est-ce\s+que|peux-tu\s+m['’]expliquer|peux-tu\s+m['’]aider|aide-moi\s+[àa]\s+(?:comprendre|r[eé]soudre)|c['’]est\s+quoi|dis-moi|je\s+ne\s+comprends\s+pas|r[eé]sous|d[eé]taille|salut|bonjour|coucou|hello|que\s+penses-tu|donne\s+ton\s+avis|analyse|v[eé]rifie|corrige|j['’]ai\s+une\s+question)\b/i.test(t) ||
    /\b(?:parle(?:-moi)?\s+de|lis\s+(?:la|le)|corrige\s+(?:la|le|mon|ton)|avis\s+sur|que\s+veut\s+dire|signifie|o[uù]\s+est|retrouver|afficher|voir\s+(?:la|le|mon|ton))\b/i.test(t) ||
    /\b(?:j['’]ai\s+une\s+question|ma\s+question|cette\s+question|la\s+question\s+\d+|r[eé]ponds?\s+[àa]\s+(?:la|ma|cette|aux)\s+questions?)\b/i.test(t) ||
    /\b(?:dans\s+le|dans\s+la)\s+(?:qcm|carte|question|exercice|r[eé]sum[eé])\b/i.test(t) ||
    /\b(?:explique(?:-moi)?|r[eé]sous|corrige)\s+(?:l['’]|cet\s+|ce\s+)?(?:exercice|exo)\s*\d*\b/i.test(t) ||
    /\b(?:pourquoi\s+la\s+r[eé]ponse|quelle\s+est\s+la\s+r[eé]ponse|est-ce\s+(?:vrai|faux|juste|correct))\b/i.test(t) ||
    /^(?:explique|expliquer)\s+(?:la|le|les|ce|cette|ces|mon|ton|notre)\b/i.test(t) ||
    /^(?:merci|ok|d['’]?accord|super|merci\s+beaucoup|mercii+|tr[eè]s\s+bien|parfait|cool|yes|oui)\s*[!.?]*$/i.test(t);

  // Si c'est une question de cours ou une demande d'explication sans commande forte de création -> faux
  if (isDiscussionOrMetaQuery && !hasStrongCreationCommand) {
    return false;
  }

  // 3. Commande explicite de création + mention d'au moins un support (y compris "un exercice", "des exercices")
  if (hasStrongCreationCommand && (CREATION_TOOLS_REGEX.test(t) || (/(?<![\p{L}\p{N}])(?:exercices?|exos?)(?![\p{L}\p{N}])/iu.test(t) && !/\b(?:l['’]|cet|ce|dans\s+l['’])\s*(?:exercice|exo)\s*\d*\b/i.test(t)))) {
    return true;
  }

  // 4. Mention directe d'un support de création sans être une discussion/question (ex: "carte mentale", "QCM", "plusieurs exemples QCM", "QCM et carte mentale")
  if (CREATION_TOOLS_REGEX.test(t) && !isDiscussionOrMetaQuery) {
    return true;
  }

  return false;
}

// Détection de tous les formats de création demandés (support multi-agents, zéro doublon, zéro création non demandée)
export function detectAllCreationFormats(
  userText: string,
  requestedType?: string,
  conversationMessages?: Array<{ sender?: string; text?: string; role?: string; content?: string }>
): AiCreationType[] {
  if (requestedType && typeof requestedType === 'string' && requestedType.trim()) {
    return [normalizeCreationType(requestedType) as AiCreationType];
  }
  const t = (userText || '').trim().toLowerCase();
  if (!t) return [];

  // RÈGLE CARDINALE : Un mot-clé seul ne doit JAMAIS déclencher de création si ce n'est pas une demande claire.
  // Seule une véritable INTENTION de création explicite déclenche les agents !
  const hasIntent = hasExplicitCreationIntent(userText);

  // Si l'utilisateur n'a pas formulé d'intention de création directe dans ce message,
  // on vérifie s'il répond à une clarification OU s'il confirme une création proposée par l'IA dans le message précédent
  if (!hasIntent) {
    if (Array.isArray(conversationMessages) && conversationMessages.length >= 1) {
      const nonEmptyMsgs = conversationMessages.filter(m => {
        const txt = String((m as any)?.text || (m as any)?.content || '').trim();
        return txt.length > 0 && !(m as any)?.isError;
      });

      const lastAiMsg = [...nonEmptyMsgs].reverse().find(m => {
        const sender = (m as any)?.sender || (m as any)?.role;
        return sender === 'ai' || sender === 'assistant';
      });

      const lastAiText = String((lastAiMsg as any)?.text || (lastAiMsg as any)?.content || '').trim();
      const isAwaitingDocClarification = lastAiText &&
        /\?|quel(?:le)?s?\s+(?:sujet|cours|chapitre|fichier|document|th[èe]me|mat[iî]ère|partie)|pr[eé]cis(?:er|ez)|joindre|s[eé]lectionner|sur\s+quoi|QUESTIONS_SUGG[EÉ]R[EÉ]ES/i.test(lastAiText);

      // Cas A : L'utilisateur répond spécifiquement par un choix de document ou synthèse globale
      const isClarificationChoice = /^(?:document|doc|chapitre|partie|option|synth[eè]se|tout|l['’]ensemble)\b/i.test(t) ||
        /^(?:1|2|3|le\s+premier|le\s+deuxi[eè]me|les\s+deux|les\s+trois)$/i.test(t);

      if (isAwaitingDocClarification && isClarificationChoice) {
        // Retrouver le format initialement demandé par l'utilisateur juste avant la clarification
        for (let i = nonEmptyMsgs.length - 1; i >= 0; i--) {
          const msgI = nonEmptyMsgs[i];
          const senderI = (msgI as any)?.sender || (msgI as any)?.role;
          const textI = String((msgI as any)?.text || (msgI as any)?.content || '').trim();
          if (senderI === 'user' && textI && hasExplicitCreationIntent(textI)) {
            const prevFormats = detectAllCreationFormats(textI, undefined, undefined);
            if (prevFormats.length > 0) {
              return prevFormats;
            }
          }
        }
      }

      // Cas B : L'IA vient de proposer dans son dernier message de créer/lancer un support (ex: exercices écrits, QCM, résumé...)
      // et l'étudiant accepte ("oui vas-y", "ok lance", "d'accord fais-le avec des calculs", "il n'a qu'à lancer")
      const lastAiProposedCreation =
        lastAiText &&
        /(?:veux-tu|voulez-vous|souhaites-tu|je\s+peux\s+(?:te\s+|vous\s+)?(?:cr[eé]er|g[eé]n[eé]rer|pr[eé]parer|lancer|faire)|je\s+(?:te|vous)\s+propose\s+de\s+(?:cr[eé]er|lancer|faire)|lancer\s+une\s+cr[eé]ation|tu\s+veux\s+que\s+je\s+(?:te\s+)?(?:cr[eé]e|fasse|pr[eé]pare|lance))/i.test(lastAiText);
      const userConfirmsProposal =
        !/\b(?:non|pas\s+besoin|pas\s+maintenant|laisse\s+tomber|annule|jamais)\b/i.test(t) &&
        (/^(?:oui|ouais|ok|okay|d['’]?accord|vas-y|go|parfait|super|bien\s+s[uû]r|volontiers)\b/i.test(t) ||
          /\b(?:lance(?:-le|-la)?|fais(?:-le|-la|-ça)|cr[eé]e(?:-le|-la)?|vas-y|n['’]a(?:s)?\s+qu['’][àa]\s+(?:lancer|faire|cr[eé]er))\b/i.test(t)) &&
        !/^(?:merci|ok\s+merci|oui\s+merci|j['’]ai\s+compris)\s*[!.?]*$/i.test(t);

      if (lastAiProposedCreation && userConfirmsProposal) {
        // Extraire le format proposé dans la dernière phrase / proposition de l'IA
        const tailProposal = lastAiText.slice(-600);
        const proposedFormats = detectAllCreationFormats(`crée ${tailProposal}`, undefined, undefined);
        if (proposedFormats.length > 0) {
          return [proposedFormats[0]];
        }
      }
    }
    // Pas d'intention de création : simple discussion de chat, aucun agent ne sera lancé
    return [];
  }

  const matchedEntries: Array<{ type: AiCreationType; index: number }> = [];

  const addFormat = (type: AiCreationType, regex: RegExp) => {
    const globalRegex = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
    let m: RegExpExecArray | null;
    let found = false;

    while ((m = globalRegex.exec(t)) !== null) {
      const idx = m.index;
      // DÉDUPLICATION STRICTE : Chaque format demandé dans un message est ajouté UNE SEULE FOIS (jamais de 2x carte mentale)
      const existing = matchedEntries.find(e => e.type === type);
      if (!existing) {
        matchedEntries.push({
          type,
          index: idx,
        });
      }
      found = true;
    }
    return found;
  };

  // 1. Vrai ou Faux Test vs Vrai ou Faux
  if (/(?<![\p{L}\p{N}])(?:vrai(?:e?s)?\s*(?:ou|\/|-)\s*faux\s+teste?s?|v\s*\/?\s*f\s+teste?s?|[eé]preuves?\s+vrai(?:e?s)?\s*(?:ou|\/)\s*faux)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('vrai-ou-faux-test', /(?<![\p{L}\p{N}])(?:vrai(?:e?s)?\s*(?:ou|\/|-)\s*faux\s+teste?s?|v\s*\/?\s*f\s+teste?s?|[eé]preuves?\s+vrai(?:e?s)?\s*(?:ou|\/)\s*faux)(?![\p{L}\p{N}])/iu);
  } else if (/(?<![\p{L}\p{N}])(?:vrai(?:e?s)?\s*(?:ou|\/|-)\s*faux|v\/f|affirmations?\s+vrai(?:e?s)?\s*(?:ou|\/)\s*faux)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('vrai-ou-faux', /(?<![\p{L}\p{N}])(?:vrai(?:e?s)?\s*(?:ou|\/|-)\s*faux|v\/f|affirmations?\s+vrai(?:e?s)?\s*(?:ou|\/)\s*faux)(?![\p{L}\p{N}])/iu);
  }

  // 2. Questionnaire Test vs Questionnaire QCM (Détection précise : QCM, Quiz, Questionnaires — JAMAIS le mot isolé "question")
  if (/(?<![\p{L}\p{N}])(?:q[u]?estion+aires?\s+teste?s?|q\.?c\.?m\.?s?\s+teste?s?|quizz?\s+teste?s?|teste?s?\s+not[eé]s?|teste?s?\s+chronos?|[eé]preuves?\s+(?:not[eé]es?|qcm|quizz?))(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('questionnaire-test', /(?<![\p{L}\p{N}])(?:q[u]?estion+aires?\s+teste?s?|q\.?c\.?m\.?s?\s+teste?s?|quizz?\s+teste?s?|teste?s?\s+not[eé]s?|teste?s?\s+chronos?|[eé]preuves?\s+(?:not[eé]es?|qcm|quizz?))(?![\p{L}\p{N}])/iu);
  } else if (/(?<![\p{L}\p{N}])(?:q\.?c\.?m\.?s?|quizz?|quizzes|q[u]?estion+aires?|questions?\s+[àa]\s+choix\s+multiples?|questions?\s+qcm|qcu|s[eé]ries?\s+de\s+questions?|questions?\s+d['’]entra[îi]nements?|questions?\s+de\s+(?:r[eé]visions?|quizz?|test))(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('questionnaire', /(?<![\p{L}\p{N}])(?:q\.?c\.?m\.?s?|quizz?|quizzes|q[u]?estion+aires?|questions?\s+[àa]\s+choix\s+multiples?|questions?\s+qcm|qcu|s[eé]ries?\s+de\s+questions?|questions?\s+d['’]entra[îi]nements?|questions?\s+de\s+(?:r[eé]visions?|quizz?|test))(?![\p{L}\p{N}])/iu);
  }

  // 3. Carte Conceptuelle (carte-mentale-2) vs Carte Mentale arborescente (carte-mentale)
  if (/(?<![\p{L}\p{N}])(?:cartes?\s*conceptuelle?s?|mind\s*-?\s*maps?\s*conceptuelle?s?|cartes?\s*mentale?s?\s*conceptuelle?s?)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('carte-mentale-2', /(?<![\p{L}\p{N}])(?:cartes?\s*conceptuelle?s?|mind\s*-?\s*maps?\s*conceptuelle?s?|cartes?\s*mentale?s?\s*conceptuelle?s?)(?![\p{L}\p{N}])/iu);
  } else if (/(?<![\p{L}\p{N}])(?:cartes?\s*mentale?s?|mind\s*-?\s*maps?|mind\s*maps?|arborescences?|sch[eé]mas?\s*heuristiques?)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('carte-mentale', /(?<![\p{L}\p{N}])(?:cartes?\s*mentale?s?|mind\s*-?\s*maps?|mind\s*maps?|arborescences?|sch[eé]mas?\s*heuristiques?)(?![\p{L}\p{N}])/iu);
  }

  // 4. Cartes Mémoires / Flashcards
  if (/(?<![\p{L}\p{N}])(?:cartes?\s*m[eé]moires?|flash\s*-?\s*cards?|fiches?\s+de\s+m[eé]morisations?|cartes?\s+flash)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('carte-memoire', /(?<![\p{L}\p{N}])(?:cartes?\s*m[eé]moires?|flash\s*-?\s*cards?|fiches?\s+de\s+m[eé]morisations?|cartes?\s+flash)(?![\p{L}\p{N}])/iu);
  }

  // 5. Devoir Complet / Examen
  if (/(?<![\p{L}\p{N}])(?:devoirs?\s+complets?|sujets?\s+d['’]examens?|[eé]preuves?\s+d['’]examens?|devoirs?\s+d['’]examens?|examens?\s+complets?|examens?\s+blancs?|devoirs?\s+surveill[eé]s?)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('devoir-complet', /(?<![\p{L}\p{N}])(?:devoirs?\s+complets?|sujets?\s+d['’]examens?|[eé]preuves?\s+d['’]examens?|devoirs?\s+d['’]examens?|examens?\s+complets?|examens?\s+blancs?|devoirs?\s+surveill[eé]s?)(?![\p{L}\p{N}])/iu);
  }

  // 6. Document PDF (Infographie retirée des outils de création)

  // 7. Document PDF (uniquement si l'utilisateur demande de CRÉER/EXPORTER un PDF,
  // JAMAIS lorsqu'il cible un fichier source existant comme "carte mentale sur le document PDF" !)
  const explicitPdfOutputRegex = /(?<![\p{L}\p{N}])(?:polycopi[eé]s?|polycopies?|export(?:er)?\s+(?:en\s+)?pdf|(?:g[eé]n[eé]r(?:er|e|ez)|cr[eé](?:er|e|ez)|fais(?:-moi)?|faire|produi(?:s|re)|pr[eé]par(?:er|e|ez)|r[eé]dig(?:er|e|ez))\s+(?:un|une|le|mon)?\s*(?:document\s+)?pdf)(?![\p{L}\p{N}])/iu;
  if (explicitPdfOutputRegex.test(t)) {
    addFormat('pdf', explicitPdfOutputRegex);
  }

  // 8. Exercices Écrits
  const hasDevoir = matchedEntries.some(e => e.type === 'devoir-complet');
  if (!hasDevoir) {
    if (/(?<![\p{L}\p{N}])(?:exercices?\s+[eé]crits?|exercices?\s+d['’]applications?|s[eé]ries?\s+d['’]exercices?|exos?\s+[eé]crits?)(?![\p{L}\p{N}])/iu.test(t)) {
      addFormat('exercices-ecrits', /(?<![\p{L}\p{N}])(?:exercices?\s+[eé]crits?|exercices?\s+d['’]applications?|s[eé]ries?\s+d['’]exercices?|exos?\s+[eé]crits?)(?![\p{L}\p{N}])/iu);
    } else if (/(?<![\p{L}\p{N}])(?:exercices?|exos?)(?![\p{L}\p{N}])/iu.test(t) && !/\b(?:exercice|exo)\s+\d+\b/i.test(t)) {
      addFormat('exercices-ecrits', /(?<![\p{L}\p{N}])(?:exercices?|exos?)(?![\p{L}\p{N}])/iu);
    }
  }

  // 9. Résumé / Synthèse / Fiche de Révision
  if (/(?<![\p{L}\p{N}])(?:fiches?\s+de\s+r[eé]visions?|fiches?\s+de\s+r[eé]sum[eé]s?|fiches?\s+de\s+synth[eè]ses?|fiches?\s+de\s+cours|fiches?\s+r[eé]visions?|fiches?\s+synth[eè]ses?)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('resume', /(?<![\p{L}\p{N}])(?:fiches?\s+de\s+r[eé]visions?|fiches?\s+de\s+r[eé]sum[eé]s?|fiches?\s+de\s+synth[eè]ses?|fiches?\s+de\s+cours|fiches?\s+r[eé]visions?|fiches?\s+synth[eè]ses?)(?![\p{L}\p{N}])/iu);
  } else if (/(?<![\p{L}\p{N}])(?:r[eé]sum[eé]s?|synth[eè]ses?)(?![\p{L}\p{N}])/iu.test(t)) {
    addFormat('resume', /(?<![\p{L}\p{N}])(?:r[eé]sum[eé]s?|synth[eè]ses?)(?![\p{L}\p{N}])/iu);
  }

  // Trier selon l'ordre chronologique d'apparition dans le message de l'étudiant
  matchedEntries.sort((a, b) => a.index - b.index);

  // Déplier les formats détectés sans AUCUN doublon
  const detected: AiCreationType[] = [];
  for (const entry of matchedEntries) {
    if (!detected.includes(entry.type)) {
      detected.push(entry.type);
    }
  }

  return detected;
}

// Détection du premier format de création demandé (compatibilité ascendante)
function detectCreationFormat(userText: string, requestedType?: string): string | null {
  const all = detectAllCreationFormats(userText, requestedType);
  return all.length > 0 ? all[0] : null;
}


// Détection si l'utilisateur a choisi un document particulier (par numéro #1/#2/fichier numéro N, ordinal, type, ou nom) ou une synthèse globale
export function detectTargetDocumentChoice(text: string, docs: any[]): { isAllDocs: boolean; targetedDoc: any | null } {
  if (!text || !Array.isArray(docs) || docs.length === 0) return { isAllDocs: false, targetedDoc: null };
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const norm = lower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  // Détection synthèse globale / tous les documents (support multilingue, uniquement si plusieurs fichiers)
  if (
    docs.length > 1 &&
    (
      lower.includes('tous les documents') ||
      lower.includes('tous mes documents') ||
      lower.includes('l\'ensemble des documents') ||
      lower.includes('synthèse transversale') ||
      lower.includes('synthèse globale') ||
      lower.includes('combiner') ||
      lower.includes('combinant tous') ||
      lower.includes('toutes les pièces') ||
      lower.includes('les deux documents') ||
      lower.includes('les 2 documents') ||
      lower.includes('les trois documents') ||
      lower.includes('les 3 documents') ||
      lower.includes('tous les 3') ||
      lower.includes('tous les 2') ||
      lower.includes('sur les 3') ||
      lower.includes('sur les 2') ||
      lower.includes('sur les trois') ||
      lower.includes('sur les deux') ||
      lower.includes('les 3 fichiers') ||
      lower.includes('les 2 fichiers') ||
      lower.includes('tous les fichiers') ||
      lower.includes('tous mes fichiers') ||
      lower.includes('ensemble des fichiers') ||
      lower.includes('all files') ||
      lower.includes('all documents') ||
      lower.includes('global synthesis') ||
      lower.includes('所有文件') ||
      lower.includes('全部文件') ||
      lower.includes('综合总结') ||
      lower.includes('alle dateien') ||
      lower.includes('todos los archivos') ||
      lower.includes('جميع الملفات')
    )
  ) {
    return { isAllDocs: true, targetedDoc: null };
  }

  // 1. Détection par numéro explicite : "#1", "fichier numéro 2", "fichier n° 3", "document 4", "numéro 1", etc.
  const numberPatterns: RegExp[] = [
    /(?:^|[\s(])#(\d{1,2})\b/i,
    /\b(?:fichier|fichiers|document|documents|doc|docs|cours|pdf|file|files)\s*(?:numero|n[°o]?|#|no)?\s*(\d{1,2})\b/i,
    /\b(?:numero|n[°o]|no)\s*(\d{1,2})\b/i,
    /\b(\d{1,2})\s*(?:er|ere|eme|e)\s*(?:fichier|document|doc|cours|pdf)\b/i,
  ];
  for (const rx of numberPatterns) {
    const m = (rx === numberPatterns[0] ? raw : norm).match(rx);
    if (m && m[1]) {
      const idx = Number(m[1]) - 1;
      if (idx >= 0 && idx < docs.length && docs[idx]) {
        return { isAllDocs: false, targetedDoc: docs[idx] };
      }
    }
  }

  // 2. Détection par position ordinale ("premier fichier", "le 1er", "le 2e", ..., "le 10e")
  const ordinalChecks: Array<{ idx: number; rx: RegExp }> = [
    { idx: 0, rx: /\b(?:premier|premiere|1er|1ere|tout premier|first file|first document)\b|第[一1]个/i },
    { idx: 1, rx: /\b(?:deuxieme|second|seconde|2eme|2e|second file|second document)\b|第[二2]个/i },
    { idx: 2, rx: /\b(?:troisieme|3eme|3e|third file|third document)\b|第[三3]个/i },
    { idx: 3, rx: /\b(?:quatrieme|4eme|4e|fourth file|fourth document)\b/i },
    { idx: 4, rx: /\b(?:cinquieme|5eme|5e|fifth file|fifth document)\b/i },
    { idx: 5, rx: /\b(?:sixieme|6eme|6e)\b/i },
    { idx: 6, rx: /\b(?:septieme|7eme|7e)\b/i },
    { idx: 7, rx: /\b(?:huitieme|8eme|8e)\b/i },
    { idx: 8, rx: /\b(?:neuvieme|9eme|9e)\b/i },
    { idx: 9, rx: /\b(?:dixieme|10eme|10e)\b/i },
  ];
  for (const ord of ordinalChecks) {
    if (ord.rx.test(norm) && docs[ord.idx]) {
      return { isAllDocs: false, targetedDoc: docs[ord.idx] };
    }
  }

  // 2b. Détection du "dernier fichier" / "fichier le plus récent"
  if (
    docs.length > 0 &&
    /\b(?:dernier\s+(?:fichier|document|doc|cours|pdf|file)|fichier\s+le\s+plus\s+recent|document\s+le\s+plus\s+recent|last\s+file|latest\s+file)\b/i.test(norm)
  ) {
    return { isAllDocs: false, targetedDoc: docs[docs.length - 1] };
  }

  // 3. Détection explicite d'un ancien fichier ("fichier précédent", "ancien fichier", "celui d'avant")
  if (
    docs.length > 1 &&
    /\b(?:ancien|precedent|precedente|davant|d avant|avant|earlier|previous|older)\s+(?:fichier|document|doc|cours|pdf|file)\b|\b(?:fichier|document|doc|cours)\s+(?:precedent|davant|d avant|envoye avant|plus ancien)\b/i.test(norm)
  ) {
    const nonPriority = docs.filter((d) => !d?.isPriority);
    if (nonPriority.length > 0) {
      return { isAllDocs: false, targetedDoc: nonPriority[nonPriority.length - 1] };
    }
    if (docs[0]) return { isAllDocs: false, targetedDoc: docs[0] };
  }

  // 3b. Détection explicite par TYPE de fichier ("le fichier PDF", "le document Word", "cette image", "l'audio", "la vidéo", "le PowerPoint", "l'Excel")
  if (docs.length > 1) {
    const typeMatchers: Array<{ promptRx: RegExp; fileRx: RegExp; mimePrefix?: string }> = [
      { promptRx: /\b(?:le|ce|du|mon|au|sur\s+le)?\s*(?:fichier\s+|document\s+)?pdf\b/i, fileRx: /\.pdf$/i, mimePrefix: 'application/pdf' },
      { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|document\s+)?(?:word|docx|doc)\b/i, fileRx: /\.(?:docx?|odt|rtf)$/i },
      { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|presentation\s+)?(?:powerpoint|pptx?|diapo|slides?)\b/i, fileRx: /\.(?:pptx?|odp)$/i },
      { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|tableau\s+)?(?:excel|xlsx?|csv)\b/i, fileRx: /\.(?:xlsx?|csv|ods)$/i },
      { promptRx: /\b(?:l|la|cette|mon|ma|sur\s+l|de\s+l)?\s*(?:image|photo|capture|screenshot)\b/i, fileRx: /\.(?:png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i, mimePrefix: 'image/' },
      { promptRx: /\b(?:l|le|ce|mon)?\s*(?:fichier\s+)?(?:audio|mp3|vocal|enregistrement|son)\b/i, fileRx: /\.(?:mp3|wav|ogg|m4a|flac|aac)$/i, mimePrefix: 'audio/' },
      { promptRx: /\b(?:la|cette|ma|le\s+fichier)?\s*(?:video|mp4)\b/i, fileRx: /\.(?:mp4|mov|mkv|avi|webm)$/i, mimePrefix: 'video/' },
    ];
    for (const tm of typeMatchers) {
      if (tm.promptRx.test(norm)) {
        const matchedByType = docs.filter((d) => {
          const fname = String(d?.name || d?.title || d?.fileName || '').trim();
          const mime = String(d?.mimeType || d?.type || '').toLowerCase();
          return tm.fileRx.test(fname) || Boolean(tm.mimePrefix && mime.startsWith(tm.mimePrefix));
        });
        // Si ce type distingue un sous-ensemble des fichiers de la conversation, cibler le plus récent de ce type
        if (matchedByType.length > 0 && matchedByType.length < docs.length) {
          return { isAllDocs: false, targetedDoc: matchedByType[matchedByType.length - 1] };
        }
      }
    }
  }

  // 4. Détection par correspondance exacte ou normalisée du nom de fichier
  for (const doc of docs) {
    const rawName = String(doc.name || doc.title || doc.fileName || '').trim();
    if (!rawName) continue;
    const baseName = rawName.replace(/\.[a-zA-Z0-9]+$/, '').trim();
    const normRaw = rawName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const normBase = baseName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (
      lower.includes(rawName.toLowerCase()) ||
      (baseName.length >= 3 && lower.includes(baseName.toLowerCase())) ||
      (normRaw.length >= 3 && norm.includes(normRaw)) ||
      (normBase.length >= 3 && norm.includes(normBase))
    ) {
      return { isAllDocs: false, targetedDoc: doc };
    }
  }

  // 5. Détection par mot-clé distinctif du nom de fichier (ex: "crée un QCM sur histoire" pour "Cours_Histoire_Chap2.pdf")
  if (docs.length > 1) {
    const genericTokens = new Set(['cours', 'chapitre', 'document', 'fichier', 'notes', 'resume', 'fiche', 'exercices', 'exercice', 'examen', 'devoir', 'partie', 'td', 'tp', 'pdf', 'docx', 'pptx', 'txt', 'image', 'photo', 'scan', 'page', 'pages', 'doc']);
    let bestDoc: any = null;
    let bestScore = 0;
    let isTie = false;
    for (const doc of docs) {
      const rawName = String(doc.name || doc.title || doc.fileName || '').replace(/\.[a-zA-Z0-9]+$/, '').trim();
      const tokens = rawName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !genericTokens.has(w));
      const uniqueTokens = Array.from(new Set(tokens));
      let score = 0;
      for (const tok of uniqueTokens) {
        if (new RegExp(`\\b${tok}\\b`).test(norm)) score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        bestDoc = doc;
        isTie = false;
      } else if (score > 0 && score === bestScore) {
        isTie = true;
      }
    }
    if (bestDoc && bestScore >= 2 && !isTie) {
      return { isAllDocs: false, targetedDoc: bestDoc };
    }
  }

  return { isAllDocs: false, targetedDoc: null };
}

// Détection si le prompt utilisateur spécifie un vrai sujet d'étude
function detectHasSpecificSubject(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const t = text.trim();

  // Phrases des 10 cartes de RightMenu quand aucun document n'est ouvert
  const genericPhrases = [
    'pour tester mes connaissances',
    'des concepts fondamentaux avec branches hiérarchiques',
    'pour réviser et mémoriser les notions clés',
    'avec vue d\'ensemble, points clés, définitions',
    'avec sections, titres et contenu approfondi',
    'avec justifications détaillées et pièges fréquents',
    'avec énoncé pas à pas et correction guidée',
    'avec plusieurs parties, barème de points et corrigé',
    'avec repères visuels, chiffres clés, métriques',
    'pour évaluer mes acquis en conditions réelles',
    'extrais et structure l\'ensemble des',
    'extrais l\'ensemble des',
    'modélisant l\'architecture et les relations',
    'où toutes les réponses sont validées ensemble',
  ];
  for (const gp of genericPhrases) {
    if (t.toLowerCase().includes(gp.toLowerCase())) {
      const m = t.match(/sur\s+«\s*([^»]+)\s*»/i);
      if (m && m[1]?.trim().length > 1) return true;
      return false;
    }
  }

  // Phrases courtes purement génériques ("fais un quiz", etc.)
  const shortGeneric = /^(?:bonjour\s*,?\s*)?(?:s['’]il\s+te\s+pla[îi]t\s*,?\s*)?(?:peux-tu\s+|pourrais-tu\s+|je\s+veux\s+|je\s+voudrais\s+|fais(?:-moi)?\s+|fais\s+|faire\s+|cr[eé]er?\s+|g[eé]n[eé]rer?\s+|conçois\s+|donne-moi\s+|pr[eé]pare\s+|bâtis\s+)?(?:un|une|des)?\s*(?:questionnaire|quiz|qcm|carte\s+mentale|mindmap|cartes?\s+m[eé]moires?|flashcards?|r[eé]sum[eé]|fiche(?:\s+de\s+r[eé]sum[eé])?|document\s+pdf|pdf|polycopi[eé]|vrai\s+ou\s+faux|exercices?(?:\s+[eé]crits?)?|devoir(?:\s+complet)?|examen|infographie|test(?:\s+not[eé])?)\s*(?:s['’]il\s+te\s+pla[îi]t|svp|stp|maintenant|rapide|interactif)?\s*[.!?]?$/i;
  if (shortGeneric.test(t)) {
    return false;
  }

  // Détection de "sur [matière/chapitre]" ou "concernant [notion]" ou "à propos de [notion]"
  const subjectIntro = /\b(?:sur|concernant|portant\s+sur|à\s+propos\s+de|en|d['’]|de)\s+([a-zA-ZÀ-ÿ0-9\s'’-]{3,})/i;
  const match = t.match(subjectIntro);
  if (match) {
    const candidate = match[1].trim().toLowerCase();
    const vaguePhrases = ['mes cours', 'mes connaissances', 'ce cours', 'ce document', 'mon cours', 'mon document', 'la matière', 'mon examen', 'ceci', 'cela', 'ça', 'tout', 'un sujet', 'n\'importe quoi', 'mon niveau'];
    if (!vaguePhrases.includes(candidate) && candidate.length >= 3) {
      return true;
    }
  }

  // Présence de vocabulaire disciplinaire
  const academicTerms = /(math|physique|chimie|svt|biologie|histoire|g[eé]o|droit|économie|gestion|informatique|python|algorithme|code|philosophie|fran[çc]ais|anglais|espagnol|litt[eé]rature|m[eé]canique|optique|thermo|quantique|cellule|mitose|adn|r[eé]action|mol[eé]cule|atome|fonction|d[eé]riv[eé]|int[eé]gral|matrice|vecteur|th[eé]or[eè]me|loi|article|constitution|programme|base\s+de\s+donn[eé]es|sql|r[eé]seau|circuit|aop|courant|tension)/i;
  if (t.length > 30 && academicTerms.test(t)) {
    return true;
  }

  return false;
}

// Détection si la discussion récente porte sur un vrai sujet d'étude
function hasRecentAcademicContext(messages: Array<{ sender: string; text: string }>): boolean {
  if (!Array.isArray(messages) || messages.length === 0) return false;
  const recent = messages.slice(-6);
  for (const m of recent) {
    const text = (m.text || '').trim();
    if (text.length < 25) continue;
    if (/^(bonjour|salut|hello|coucou|merci|de rien|au revoir|comment vas-tu|qui es-tu)/i.test(text) && text.length < 50) {
      continue;
    }
    if (text.includes('$') || text.includes('\\') || text.length > 70) {
      return true;
    }
    if (/(math|physique|chimie|svt|biologie|histoire|droit|économie|informatique|algorithme|cours|chapitre|formule|exercice|problème|théorème)/i.test(text)) {
      return true;
    }
  }
  return false;
}

function extractSuggestedQuestions(content: string): { cleanText: string; questions: string[] } {
  const questions: string[] = [];
  let cleanText = content;

  const markerRegex = /(?:\[QUESTIONS_SUGG[EÉ]R[EÉ]ES\]|###\s*(?:Questions|Pistes)\s*(?:d['’]approfondissement|sugg[eé]r[eé]es|de\s*r[eé]flexion))([\s\S]*?)$/i;
  const match = cleanText.match(markerRegex);

  if (match) {
    const questionsBlock = match[1];
    cleanText = cleanText.replace(markerRegex, '').trim();

    const qLines = questionsBlock.split('\n');
    for (const line of qLines) {
      const qClean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
      const isContinuationPhrase = /(?:calcul\s+est\s+vaste|voulez-vous\s+que\s+je\s+continue|souhaitez-vous\s+la\s+suite|continuer\s+avec\s+la\s+suite|continuer\s*\?)/i.test(qClean);
      if (qClean && qClean.length > 5 && !isContinuationPhrase && !qClean.toLowerCase().startsWith('cliquez') && !qClean.toLowerCase().startsWith('vous pouvez')) {
        questions.push(qClean);
      }
    }
  }

  return { cleanText, questions };
}

function SvgDiagramCard({ svgContent }: { svgContent: string; key?: any }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(svgContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    try {
      const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `schema_studycloud_${Date.now()}.svg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.warn('Erreur téléchargement SVG:', e);
    }
  };

  return (
    <div className="my-4 rounded-2xl bg-[#0f1118] border border-orange-500/35 shadow-xl overflow-hidden w-full max-w-2xl mx-auto">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#171922] border-b border-zinc-800 text-xs">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-orange-400" />
          <span className="font-bold text-white tracking-wide">Schéma technique & Illustration</span>
          <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 font-semibold text-[10px]">
            Dessiné par l'IA
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Copier le code SVG"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Télécharger l'image vectorielle SVG"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div
        className="p-4 sm:p-6 overflow-x-auto custom-scrollbar flex items-center justify-center [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:mx-auto"
        dangerouslySetInnerHTML={{ __html: sanitizeSvg(svgContent) }}
      />
    </div>
  );
}

type ChatParsedBlock =
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'mermaid'; content: string }
  | { type: 'code'; lang: string; content: string }
  | { type: 'ascii_schema'; content: string }
  | { type: 'line'; content: string };

const BOX_DRAWING_REGEX = /[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬╭╮╯╰▼▲►◄]/;

function splitMarkdownTableRow(row: string): string[] {
  let trimmed = row.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isMarkdownTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(t);
}

function parseChatBlocks(text: string): ChatParsedBlock[] {
  const rawLines = text.split('\n');
  const blocks: ChatParsedBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // 1. Fenced code / mermaid / schema blocks
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = (fenceMatch[1] || '').toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith('```')) {
        i++;
      }
      const joined = codeLines.join('\n').trimEnd();
      if (lang === 'mermaid') {
        blocks.push({ type: 'mermaid', content: joined });
      } else if (BOX_DRAWING_REGEX.test(joined) && (!lang || lang === 'text' || lang === 'txt' || lang === 'ascii' || lang === 'schema' || lang === 'tree')) {
        blocks.push({ type: 'ascii_schema', content: joined });
      } else {
        blocks.push({ type: 'code', lang: lang || 'texte', content: joined });
      }
      continue;
    }

    // 2. Markdown Table: header row with '|' + separator row '|---|---|'
    if (
      trimmed.includes('|') &&
      i + 1 < rawLines.length &&
      isMarkdownTableSeparator(rawLines[i + 1])
    ) {
      const headers = splitMarkdownTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < rawLines.length) {
        const rowTrimmed = rawLines[i].trim();
        if (!rowTrimmed || !rowTrimmed.includes('|') || isMarkdownTableSeparator(rowTrimmed)) {
          break;
        }
        const parsedRow = splitMarkdownTableRow(rowTrimmed);
        if (parsedRow.length > 0) {
          rows.push(parsedRow);
        }
        i++;
      }
      if (headers.length >= 2 && rows.length >= 1) {
        blocks.push({ type: 'table', headers, rows });
        continue;
      }
      // Rewind if malformed
      blocks.push({ type: 'line', content: line });
      continue;
    }

    // 3. Unfenced ASCII / box-drawing structured schema (2+ consecutive lines)
    if (BOX_DRAWING_REGEX.test(line)) {
      const schemaLines: string[] = [line];
      let j = i + 1;
      while (j < rawLines.length) {
        const nextLine = rawLines[j];
        const nextTrimmed = nextLine.trim();
        if (
          BOX_DRAWING_REGEX.test(nextLine) ||
          /^[|\s]*[↓↑→←↔↘↙↗↖v^]+[|\s]*$/.test(nextTrimmed) ||
          (/^\s{2,}/.test(nextLine) && nextTrimmed.length > 0 && j + 1 < rawLines.length && BOX_DRAWING_REGEX.test(rawLines[j + 1]))
        ) {
          schemaLines.push(nextLine);
          j++;
        } else {
          break;
        }
      }
      if (schemaLines.length >= 2) {
        blocks.push({ type: 'ascii_schema', content: schemaLines.join('\n') });
        i = j;
        continue;
      }
    }

    // 4. Normal line (replace stray <br> / <br/> tags into separate clean lines)
    if (/<br\s*\/?>/i.test(line)) {
      const subParts = line.split(/<br\s*\/?>/i);
      for (const part of subParts) {
        blocks.push({ type: 'line', content: part });
      }
    } else {
      blocks.push({ type: 'line', content: line });
    }
    i++;
  }

  return blocks;
}

function ChatTableCard({ headers, rows }: { headers: string[]; rows: string[][]; key?: any }) {
  const [copied, setCopied] = useState(false);

  const handleCopyTable = () => {
    const mdLines = [
      `| ${headers.join(' | ')} |`,
      `| ${headers.map(() => '---').join(' | ')} |`,
      ...rows.map((r) => `| ${headers.map((_, cIdx) => (r[cIdx] || '').replace(/<br\s*\/?>/gi, '; ')).join(' | ')} |`),
    ];
    navigator.clipboard.writeText(mdLines.join('\n')).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderCellContent = (cell: string) => {
    const cleanCell = (cell || '').trim();
    if (!cleanCell) return <span className="text-zinc-500">—</span>;
    const segments = cleanCell
      .split(/<br\s*\/?>/i)
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length <= 1) {
      const singleBullet = segments[0]?.match(/^[•\-*]\s+(.*)$/);
      if (singleBullet) {
        return (
          <div className="flex items-start gap-2">
            <span className="text-orange-400 mt-1 text-[10px] shrink-0">●</span>
            <span><MathText text={singleBullet[1]} inline={true} /></span>
          </div>
        );
      }
      return <MathText text={segments[0] || cleanCell} inline={true} />;
    }

    return (
      <div className="flex flex-col gap-1.5">
        {segments.map((seg, sIdx) => {
          const bulletMatch = seg.match(/^[•\-*]\s+(.*)$/);
          if (bulletMatch) {
            return (
              <div key={sIdx} className="flex items-start gap-2 leading-snug">
                <span className="text-orange-400 mt-1 text-[9px] shrink-0">◆</span>
                <span className="flex-1"><MathText text={bulletMatch[1]} inline={true} /></span>
              </div>
            );
          }
          return (
            <div key={sIdx} className="leading-snug">
              <MathText text={seg} inline={true} />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="my-4 rounded-2xl bg-[#11131b] border border-zinc-700/80 shadow-xl overflow-hidden w-full">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#171a24] border-b border-zinc-800/90 text-[11px]">
        <div className="flex items-center gap-2 text-zinc-300 font-semibold">
          <span className="w-2 h-2 rounded-full bg-orange-400" />
          <span>Tableau structuré</span>
          <span className="text-zinc-500 font-mono text-[10px]">
            {rows.length} {rows.length > 1 ? 'lignes' : 'ligne'}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopyTable}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          title="Copier le tableau"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copié' : 'Copier'}</span>
        </button>
      </div>
      <div className="w-full overflow-x-auto custom-scrollbar">
        <table className="w-full border-collapse text-left text-[13.5px] sm:text-[14.5px]">
          <thead>
            <tr className="bg-gradient-to-r from-orange-500/20 via-amber-500/12 to-orange-500/5 border-b border-orange-500/30">
              {headers.map((h, hIdx) => (
                <th
                  key={hIdx}
                  className="px-3.5 py-2.5 font-extrabold text-amber-200 tracking-wide whitespace-nowrap border-r last:border-r-0 border-zinc-800/70"
                >
                  <MathText text={h.replace(/<br\s*\/?>/gi, ' ')} inline={true} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="odd:bg-transparent even:bg-white/[0.025] hover:bg-orange-500/[0.06] transition-colors align-top"
              >
                {headers.map((_, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2.5 border-r last:border-r-0 border-zinc-800/60 leading-relaxed ${
                      cIdx === 0 ? 'font-semibold text-white min-w-[140px]' : 'text-zinc-200 min-w-[180px]'
                    }`}
                  >
                    {renderCellContent(row[cIdx] || '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MermaidDiagramCard({ content }: { content: string; key?: any }) {
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => {
    const rawLines = content.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
    const first = (rawLines[0] || '').trim().toLowerCase();

    // 1. Mindmap tree
    if (first.startsWith('mindmap')) {
      const items = rawLines.slice(1).map((line) => {
        const indent = line.search(/\S/);
        const cleanLabel = line.trim().replace(/^root\(\((.*)\)\)$/i, '$1').replace(/^[\(\[\{\"]+/, '').replace(/[\)\]\}\"]+$/, '').trim();
        return { indent: Math.max(0, indent), label: cleanLabel };
      }).filter((it) => it.label.length > 0);
      if (items.length > 0) {
        const minIndent = Math.min(...items.map((it) => it.indent));
        return { kind: 'mindmap' as const, items: items.map((it) => ({ ...it, depth: Math.min(4, Math.floor((it.indent - minIndent) / 2)) })) };
      }
    }

    // 2. Flowchart / Graph nodes & edges
    const isHorizontal = /\b(lr|rl)\b/i.test(first);
    const nodesMap = new Map<string, { id: string; label: string; shape: 'rect' | 'round' | 'diamond' }>();
    const edges: Array<{ from: string; to: string; label?: string }> = [];

    const parseNodeToken = (tok: string) => {
      const clean = tok.trim();
      const mRect = clean.match(/^([A-Za-z0-9_]+)\s*\[([^\]]+)\]$/);
      if (mRect) return { id: mRect[1], label: mRect[2].replace(/^"|"$/g, '').trim(), shape: 'rect' as const };
      const mRound = clean.match(/^([A-Za-z0-9_]+)\s*\(([^)]+)\)$/);
      if (mRound) return { id: mRound[1], label: mRound[2].replace(/^"|"$/g, '').trim(), shape: 'round' as const };
      const mDiamond = clean.match(/^([A-Za-z0-9_]+)\s*\{([^}]+)\}$/);
      if (mDiamond) return { id: mDiamond[1], label: mDiamond[2].replace(/^"|"$/g, '').trim(), shape: 'diamond' as const };
      const mBare = clean.match(/^([A-Za-z0-9_]+)$/);
      if (mBare) return { id: mBare[1], label: mBare[1], shape: 'rect' as const };
      return null;
    };

    for (const line of rawLines.slice(1)) {
      const t = line.trim();
      if (!t || t.startsWith('%%') || t.startsWith('style ') || t.startsWith('classDef ') || t.startsWith('subgraph') || t === 'end') continue;
      const arrowMatch = t.match(/^(.+?)\s*(?:--+>|==+>|\.\-+>)\s*(?:\|([^|]+)\|\s*)?(.+)$/);
      if (arrowMatch) {
        const fromNode = parseNodeToken(arrowMatch[1]);
        const edgeLabel = arrowMatch[2]?.trim();
        const toNode = parseNodeToken(arrowMatch[3]);
        if (fromNode && toNode) {
          if (!nodesMap.has(fromNode.id) || fromNode.label !== fromNode.id) nodesMap.set(fromNode.id, fromNode);
          if (!nodesMap.has(toNode.id) || toNode.label !== toNode.id) nodesMap.set(toNode.id, toNode);
          edges.push({ from: fromNode.id, to: toNode.id, label: edgeLabel });
        }
      } else {
        const solo = parseNodeToken(t);
        if (solo && solo.label !== solo.id) {
          nodesMap.set(solo.id, solo);
        }
      }
    }

    if (edges.length > 0 && nodesMap.size >= 2) {
      return { kind: 'flow' as const, isHorizontal, nodes: nodesMap, edges };
    }

    return { kind: 'raw' as const };
  }, [content]);

  const handleCopy = () => {
    navigator.clipboard.writeText(content).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const depthColors = [
    'bg-orange-500/20 border-orange-400/60 text-orange-100 font-extrabold',
    'bg-sky-500/15 border-sky-400/50 text-sky-100 font-bold',
    'bg-emerald-500/15 border-emerald-400/45 text-emerald-100 font-semibold',
    'bg-violet-500/15 border-violet-400/40 text-violet-100 font-medium',
    'bg-zinc-800/80 border-zinc-600/50 text-zinc-200',
  ];

  return (
    <div className="my-4 rounded-2xl bg-[#0e111a] border border-sky-500/35 shadow-xl overflow-hidden w-full">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#161a26] border-b border-zinc-800 text-[11px]">
        <div className="flex items-center gap-2">
          <Palette className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-bold text-white tracking-wide">Schéma structuré</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copié' : 'Copier'}</span>
        </button>
      </div>

      {parsed.kind === 'mindmap' ? (
        <div className="p-4 space-y-2 overflow-x-auto custom-scrollbar">
          {parsed.items.map((item, idx) => (
            <div
              key={idx}
              style={{ marginLeft: `${item.depth * 20}px` }}
              className="flex items-center gap-2"
            >
              {item.depth > 0 && <span className="text-zinc-500 font-mono text-xs select-none">└─</span>}
              <div className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm ${depthColors[item.depth] || depthColors[4]}`}>
                <MathText text={item.label} inline={true} />
              </div>
            </div>
          ))}
        </div>
      ) : parsed.kind === 'flow' ? (
        <div className="p-4 overflow-x-auto custom-scrollbar">
          <div className={`flex ${parsed.isHorizontal ? 'flex-row flex-wrap items-center' : 'flex-col'} gap-2.5`}>
            {parsed.edges.map((edge, eIdx) => {
              const fromN = parsed.nodes.get(edge.from);
              const toN = parsed.nodes.get(edge.to);
              return (
                <div
                  key={eIdx}
                  className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-white/[0.025] border border-zinc-800/80"
                >
                  <span className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold ${
                    fromN?.shape === 'diamond'
                      ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                      : 'bg-orange-500/15 border-orange-400/50 text-orange-100'
                  }`}>
                    <MathText text={fromN?.label || edge.from} inline={true} />
                  </span>
                  <div className="flex items-center gap-1.5 text-sky-400 text-xs font-bold shrink-0">
                    <span className="h-[2px] w-4 bg-sky-400/70 rounded-full" />
                    {edge.label && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[10px]">
                        {edge.label}
                      </span>
                    )}
                    <span>➜</span>
                  </div>
                  <span className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold ${
                    toN?.shape === 'diamond'
                      ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                      : 'bg-sky-500/15 border-sky-400/45 text-sky-100'
                  }`}>
                    <MathText text={toN?.label || edge.to} inline={true} />
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <pre className="p-4 overflow-x-auto custom-scrollbar font-mono text-xs sm:text-[13px] leading-relaxed text-sky-100 whitespace-pre">
          {content}
        </pre>
      )}
    </div>
  );
}

function ChatCodeOrSchemaCard({ content, lang, isSchema }: { content: string; lang?: string; isSchema?: boolean; key?: any }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(content).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={`my-3.5 rounded-2xl bg-[#0d1018] border ${isSchema ? 'border-cyan-500/35' : 'border-zinc-700/80'} shadow-lg overflow-hidden w-full`}>
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#151822] border-b border-zinc-800 text-[11px]">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${isSchema ? 'bg-cyan-400' : 'bg-amber-400'}`} />
          <span className="font-bold text-zinc-200 uppercase tracking-wider">
            {isSchema ? 'Schéma structuré' : (lang || 'Code')}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copié' : 'Copier'}</span>
        </button>
      </div>
      <pre className={`p-3.5 sm:p-4 overflow-x-auto custom-scrollbar font-mono text-[12.5px] sm:text-[13.5px] leading-snug whitespace-pre ${isSchema ? 'text-cyan-100' : 'text-zinc-100'}`}>
        {content}
      </pre>
    </div>
  );
}

const ChatMessageText = ({
  text,
  isUser,
  isStreaming,
  onSelectSuggestion,
  pagePreviewContext,
}: {
  text: string;
  isUser: boolean;
  isStreaming?: boolean;
  onSelectSuggestion?: (question: string) => void;
  pagePreviewContext?: ChatPagePreviewContext;
}) => {
  const { t: tStudy, lang: chatLanguage } = useStudyLanguage();
  const [expanded, setExpanded] = useState(false);

  const maxUserPromptLength = 350;
  const isLongUserMsg = isUser && text.length > maxUserPromptLength;
  const displayText = isLongUserMsg && !expanded ? text.slice(0, maxUserPromptLength) + '...' : text;

  if (isUser) {
    return (
      <div className="flex flex-col w-full items-end select-text chat-selectable cursor-text">
        <p className="whitespace-pre-wrap break-words text-left w-full select-text chat-selectable cursor-text">
          {displayText}
        </p>
        {isLongUserMsg && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="mt-1.5 text-[10px] font-bold underline transition-colors cursor-pointer text-orange-200 hover:text-white"
          >
            {expanded ? 'Masquer' : 'Démasquer'}
          </button>
        )}
      </div>
    );
  }

  // 1. Extraction préalable des questions suggérées, des widgets interactifs/courbes (AVANT cleanChatText et SVG!) et des blocs SVG
  const { textWithoutQuestions, suggestedQuestions } = useMemo(() => {
    if (isUser || !displayText) return { textWithoutQuestions: displayText, suggestedQuestions: [] };
    const res = extractSuggestedQuestions(displayText);
    return { textWithoutQuestions: res.cleanText, suggestedQuestions: res.questions };
  }, [displayText, isUser]);

  const { textWithoutRich, chartBlocks, interactiveBlocks, pagePreviewBlocks } = useMemo(() => {
    if (isUser || !textWithoutQuestions) {
      return { textWithoutRich: textWithoutQuestions, chartBlocks: [], interactiveBlocks: [], pagePreviewBlocks: [] };
    }
    const res = extractRichVisualBlocks(textWithoutQuestions);
    return {
      textWithoutRich: res.cleanText,
      chartBlocks: res.chartBlocks,
      interactiveBlocks: res.interactiveBlocks,
      pagePreviewBlocks: res.pagePreviewBlocks,
    };
  }, [textWithoutQuestions, isUser]);

  const { textWithoutSvg, svgBlocks } = useMemo(() => {
    if (isUser || !textWithoutRich) return { textWithoutSvg: textWithoutRich, svgBlocks: [] };
    const res = extractSvgBlocks(textWithoutRich);
    return { textWithoutSvg: res.cleanText, svgBlocks: res.svgBlocks };
  }, [textWithoutRich, isUser]);

  // 2. Normalisation préalable pour KaTeX et nettoyage des résidus JSON
  const normalizedDisplayText = useMemo(() => {
    if (!textWithoutSvg) return '';
    let cleaned = textWithoutSvg;
    if (!isUser) {
      cleaned = stripAiReasoningScratchpad(cleaned);
      if (
        cleaned.includes('"decision"') ||
        cleaned.includes('"creation_data"') ||
        cleaned.includes('```json') ||
        cleaned.includes('"connecteurs"') ||
        cleaned.includes('"noeud_central"') ||
        cleaned.includes('"columns"') ||
        cleaned.includes('"branches"') ||
        cleaned.includes('"questions"') ||
        cleaned.includes('"affirmations"') ||
        (cleaned.includes('{') && cleaned.includes('":'))
      ) {
        cleaned = cleanChatText(cleaned);
        if (!cleaned) {
          cleaned = "✨ Votre création a été générée avec succès dans le volet Création à droite.";
        }
      }
    }
    cleaned = cleaned
      .replace(/\${3,}/g, '$$')
      .replace(/\\\[([\s\S]*?)\\\]/g, '$$$$$1$$$$')
      .replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$');

    // Isoler TOUJOURS les équations en bloc $$ ... $$ sur leur propre ligne avec sauts doubles
    // pour garantir un rendu aéré, clair et lisible sans jamais se coller au texte
    cleaned = cleaned.replace(/\$\$([\s\S]*?)\$\$/g, (_match, eq) => {
      const cleanEq = eq.replace(/\r?\n/g, ' ').trim();
      return `\n\n$$${cleanEq}$$\n\n`;
    });

    // Aérer et décoller les étapes de calculs collées sur une même ligne
    // (tout en préservant intégralement les tableaux Markdown, blocs de code et schémas structurés)
    if (!isUser) {
      let insideCodeFence = false;
      cleaned = cleaned
        .split('\n')
        .map((ln) => {
          const t = ln.trim();
          if (t.startsWith('```')) {
            insideCodeFence = !insideCodeFence;
            return ln;
          }
          if (insideCodeFence || t.startsWith('|') || isMarkdownTableSeparator(t) || BOX_DRAWING_REGEX.test(ln)) {
            return ln;
          }
          return ln
            .replace(/([.;?!])\s*(\b(?:Num[eé]rateur|D[eé]nominateur|Numerator|Denominator|Ratio|Posons|Soit|On a|En rempla[çc]ant|D'o[ùu]|Par cons[eé]quent|Pour la question|Question \d+|[EÉ]tape \d+)\b)/gi, '$1\n\n$2')
            .replace(/([.;])\s*(Noeud\s+[A-Z0-9]+|L'équation|Equation|Soit\b|Or\b|Donc\b|On a\b|En substituant|A substituer|D'après)\b/gi, '$1\n\n$2')
            .replace(/(?<!\n)\s*(=>|\\Rightarrow|⟹)\s*/g, '\n\n$1 ');
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n');
    }

    return cleaned;
  }, [textWithoutSvg, isUser]);

  const parsedBlocks = useMemo(() => parseChatBlocks(normalizedDisplayText), [normalizedDisplayText]);

  return (
    <div className="flex flex-col w-full items-start select-text chat-selectable cursor-text">
      <div className="space-y-2 text-zinc-100 text-left w-full leading-[1.8] font-normal text-[15px] sm:text-[16px] md:text-[17px] [&_.katex]:text-[1.12em] [&_.katex-display]:text-[1.25em] select-text chat-selectable cursor-text">
        {parsedBlocks.map((block, idx) => {
          if (block.type === 'table') {
            return <ChatTableCard key={idx} headers={block.headers} rows={block.rows} />;
          }
          if (block.type === 'mermaid') {
            return <MermaidDiagramCard key={idx} content={block.content} />;
          }
          if (block.type === 'ascii_schema') {
            return <ChatCodeOrSchemaCard key={idx} content={block.content} isSchema={true} />;
          }
          if (block.type === 'code') {
            return <ChatCodeOrSchemaCard key={idx} content={block.content} lang={block.lang} isSchema={false} />;
          }

          const line = block.content;
          const trimmed = line.trim();

          // Espacement aéré pour les lignes vides (évite que tout soit groupé)
          if (!trimmed) {
            return <div key={idx} className="h-2.5 sm:h-3 w-full" aria-hidden="true" />;
          }

          // Détection d'un aperçu visuel direct d'une page du document (PDF surligné / visuel R2 privé + stylo)
          if (trimmed === '__STUDYCLOUD_STREAMING_PAGE_PREVIEW__') {
            return <ChatPagePreviewCard key={idx} rawContent="" isStreaming={true} context={pagePreviewContext} />;
          }
          const pagePreviewMatch = trimmed.match(/^__STUDYCLOUD_PAGE_PREVIEW_BLOCK_(\d+)__$/);
          if (pagePreviewMatch) {
            const pvIndex = parseInt(pagePreviewMatch[1], 10);
            if (pagePreviewBlocks[pvIndex]) {
              return (
                <ChatPagePreviewCard
                  key={idx}
                  rawContent={pagePreviewBlocks[pvIndex]}
                  isStreaming={false}
                  context={pagePreviewContext}
                />
              );
            }
            return null;
          }

          // Détection d'un graphique/courbe interactif (Recharts)
          if (trimmed === '__STUDYCLOUD_STREAMING_CHART__') {
            return <ChatInteractiveChartCard key={idx} rawContent="" isStreaming={true} />;
          }
          const chartTokenMatch = trimmed.match(/^__STUDYCLOUD_CHART_BLOCK_(\d+)__$/);
          if (chartTokenMatch) {
            const chartIndex = parseInt(chartTokenMatch[1], 10);
            if (chartBlocks[chartIndex]) {
              return <ChatInteractiveChartCard key={idx} rawContent={chartBlocks[chartIndex]} isStreaming={isStreaming} />;
            }
            return null;
          }

          // Détection d'une animation / simulateur interactif sécurisé (iframe sandbox)
          if (trimmed === '__STUDYCLOUD_STREAMING_INTERACTIVE__') {
            return <ChatInteractiveVisualCard key={idx} rawCode="" isStreaming={true} />;
          }
          const interactiveTokenMatch = trimmed.match(/^__STUDYCLOUD_INTERACTIVE_BLOCK_(\d+)__$/);
          if (interactiveTokenMatch) {
            const intIndex = parseInt(interactiveTokenMatch[1], 10);
            if (interactiveBlocks[intIndex]) {
              return <ChatInteractiveVisualCard key={idx} rawCode={interactiveBlocks[intIndex]} isStreaming={false} />;
            }
            return null;
          }

          // Détection d'un bloc SVG à insérer
          const svgTokenMatch = trimmed.match(/^__STUDYCLOUD_SVG_BLOCK_(\d+)__$/);
          if (svgTokenMatch) {
            const svgIndex = parseInt(svgTokenMatch[1], 10);
            if (svgBlocks[svgIndex]) {
              return <SvgDiagramCard key={idx} svgContent={svgBlocks[svgIndex]} />;
            }
            return null;
          }

          // Détection d'une carte de recommandation interactive (ex: Recommandé : flashcards)
          const recoMatch = trimmed.match(/^(?:\[?💡?\s*Recommand[ée]\s*:\s*([a-zA-ZÀ-ÿ\s]+)\]?)/i);
          if (recoMatch) {
            return <ChatRecommendationCard key={idx} recoType={recoMatch[1]} />;
          }

          // Grand Titre principal (H1) avec dégradé et icône lumineuse
          if (trimmed.startsWith('# ')) {
            return (
              <div key={idx} className="pt-5 pb-2.5 mt-3 mb-2 border-b border-orange-500/25 w-full">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-orange-400 via-amber-300 to-yellow-200 flex items-center gap-2.5">
                  <span className="p-1 rounded-lg bg-orange-500/10 text-orange-400 text-sm">✦</span>
                  <MathText text={trimmed.slice(2)} inline={true} />
                </h1>
              </div>
            );
          }

          // Titre de section ou question (H2) avec bande latérale orange
          if (trimmed.startsWith('## ')) {
            return (
              <div key={idx} className="pt-4 pb-2 mt-3 mb-1.5 w-full">
                <h2 className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2.5 border-l-4 border-orange-500 pl-3 py-1 bg-gradient-to-r from-orange-500/10 to-transparent rounded-r-xl">
                  <MathText text={trimmed.slice(3)} inline={true} />
                </h2>
              </div>
            );
          }

          // Sous-titre (H3)
          if (trimmed.startsWith('### ')) {
            return (
              <div key={idx} className="pt-2.5 pb-1 mt-2 mb-1 w-full">
                <h3 className="text-base font-bold text-amber-200 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
                  <MathText text={trimmed.slice(4)} inline={true} />
                </h3>
              </div>
            );
          }

          // Commentaires & Remarques (ne doivent JAMAIS être confondus avec des explications ou calculs)
          const commentMatch = trimmed.match(/^(?:>\s*)?(?:\*\*)?(Remarque|Note|Astuce|Attention|Observation|Conseil|Point clé|Rappel)(?:\s+[^:]*?)?(?:\*\*)?\s*[:.-]\s*(.*)$/i) || (trimmed.startsWith('> ') ? [null, 'Remarque', trimmed.slice(2).trim()] : null);
          if (commentMatch) {
            const rawBody = commentMatch[2] || '';
            const normLang = (chatLanguage || 'fr').toLowerCase();
            let commentLabel = commentMatch[1] || 'Remarque';
            
            // Adaptation multilingue intelligente du libellé de remarque / note
            if (normLang.startsWith('zh')) {
              if (rawBody.startsWith('小提示') || commentLabel.toLowerCase().includes('astuce')) commentLabel = '小提示';
              else if (rawBody.startsWith('注意') || commentLabel.toLowerCase().includes('attention')) commentLabel = '注意';
              else if (commentLabel.toLowerCase().includes('rappel')) commentLabel = '重点回顾';
              else commentLabel = '提示';
            } else if (normLang.startsWith('en')) {
              if (commentLabel.toLowerCase().includes('astuce') || commentLabel.toLowerCase().includes('conseil')) commentLabel = 'TIP';
              else if (commentLabel.toLowerCase().includes('attention')) commentLabel = 'ATTENTION';
              else commentLabel = 'NOTE';
            } else if (normLang.startsWith('ja')) {
              commentLabel = commentLabel.toLowerCase().includes('astuce') ? 'ヒント' : 'メモ';
            } else if (normLang.startsWith('de')) {
              commentLabel = commentLabel.toLowerCase().includes('astuce') ? 'TIPP' : 'HINWEIS';
            } else if (normLang.startsWith('es')) {
              commentLabel = commentLabel.toLowerCase().includes('astuce') ? 'CONSEJO' : 'NOTA';
            } else if (normLang.startsWith('ar')) {
              commentLabel = commentLabel.toLowerCase().includes('astuce') ? 'نصيحة' : 'ملاحظة';
            } else if (normLang.startsWith('ru')) {
              commentLabel = commentLabel.toLowerCase().includes('astuce') ? 'СОВЕТ' : 'ПРИМЕЧАНИЕ';
            }

            const cleanCommentBody = rawBody.replace(/^(?:小提示|提示|注意|Remarque|Note|Tip|Astuce)\s*[:：]\s*/i, '');
            return (
              <div key={idx} className="my-3 p-3.5 sm:p-4 rounded-2xl bg-sky-950/25 border-l-4 border-sky-400 text-sky-100 shadow-sm w-full">
                <div className="flex items-center gap-2 mb-1.5 text-xs font-bold text-sky-300">
                  <MessageSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="uppercase tracking-wider">{commentLabel}</span>
                </div>
                <div className="text-[14px] sm:text-[15px] md:text-[16px] text-sky-100/90 leading-relaxed font-normal italic">
                  <MathText text={cleanCommentBody} inline={true} />
                </div>
              </div>
            );
          }

          // Détection d'une Question, Étape ou Exercice -> Carte stylée avec badge
          const stepMatch = trimmed.match(/^(Question\s*\d+|[EÉ]tape\s*\d+|Exercice\s*\d+|Partie\s*[A-Z0-9]+)\s*[:.-]?\s*(.*)$/i);
          if (stepMatch) {
            return (
              <div key={idx} className="my-3 p-3.5 rounded-xl bg-[#1a1c26] border border-orange-500/30 shadow-md w-full">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-black uppercase tracking-wider bg-orange-500 text-black shadow-sm">
                    {stepMatch[1]}
                  </span>
                </div>
                {stepMatch[2] ? (
                  <div className="text-sm sm:text-base font-semibold text-zinc-100 mt-1">
                    <MathText text={stepMatch[2]} inline={true} />
                  </div>
                ) : null}
              </div>
            );
          }

          // Formule bloc isolée ($$ ... $$) -> Encadré mathématique dédié centré
          if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
            return (
              <div key={idx} className="my-3.5 py-3.5 px-4 rounded-2xl bg-[#13151f] border border-zinc-700/60 shadow-inner text-center overflow-x-auto custom-scrollbar w-full">
                <MathText text={trimmed} inline={false} />
              </div>
            );
          }

          // Mise en valeur des conclusions ou déductions (Donc :, Conclusion :, etc.)
          if (/^(Donc|Conclusion|Résultat final|On en déduit|En conclusion)\s*[:.-]/i.test(trimmed)) {
            return (
              <div key={idx} className="my-2.5 p-3 rounded-xl bg-amber-500/10 border-l-4 border-amber-400 text-zinc-100 font-medium">
                <MathText text={line} inline={true} />
              </div>
            );
          }

          // Alinéas pour sous-questions et étapes indentées (ex: a), b), 1), 2), i.)
          const alineaMatch = trimmed.match(/^(?:([a-zA-Z]|\d+|[ivxIVX]+)\)\s+)(.*)$/);
          if (alineaMatch) {
            return (
              <div key={idx} className="ml-3 sm:ml-7 pl-3.5 border-l-2 border-orange-500/40 my-2.5 bg-white/[0.02] rounded-r-xl py-2 flex items-start gap-2.5 w-full">
                <span className="px-2 py-0.5 rounded-md bg-orange-500/15 border border-orange-500/30 text-orange-400 font-bold text-xs shrink-0 select-none">
                  {alineaMatch[1]})
                </span>
                <div className="flex-1 text-zinc-100 leading-relaxed text-[15px] sm:text-[16px] md:text-[17px]">
                  <MathText text={alineaMatch[2]} inline={true} />
                </div>
              </div>
            );
          }

          // Puces de listes avec losange doré et espacement aéré
          const bulletMatch = trimmed.match(/^([-*•])\s+(.*)$/);
          if (bulletMatch) {
            return (
              <div key={idx} className="flex items-start gap-2.5 my-1.5 pl-2 leading-relaxed">
                <span className="text-orange-400 mt-1 select-none text-xs">◆</span>
                <div className="flex-1">
                  <MathText text={bulletMatch[2]} inline={true} />
                </div>
              </div>
            );
          }

          // Ligne normale avec KaTeX
          return (
            <div key={idx} className="whitespace-pre-wrap break-words leading-relaxed text-zinc-200 select-text chat-selectable cursor-text">
              <MathText text={line} inline={true} />
            </div>
          );
        })}
      </div>

      {/* Propositions de questions sous forme de boutons carrés (décidé par l'IA) */}
      {!isStreaming && suggestedQuestions.length > 0 && (
        <div className="mt-6 pt-4 border-t border-zinc-800/80 w-full animate-fadeIn">
          <div className="flex items-center gap-2 mb-3">
            <HelpCircle className="w-4 h-4 text-orange-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-orange-300">
              {tStudy("suggested_questions_title", "Pistes & Questions d'approfondissement proposées")}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
            {suggestedQuestions.map((q, qIdx) => (
              <button
                key={qIdx}
                type="button"
                onClick={() => onSelectSuggestion?.(q)}
                className="group relative p-4 rounded-2xl bg-[#1b1d25] hover:bg-[#252834] border border-zinc-700/80 hover:border-orange-500/60 shadow-md hover:shadow-orange-500/10 transition-all duration-200 cursor-pointer flex flex-col justify-between text-left active:scale-[0.98] min-h-[110px]"
              >
                <div className="flex items-start justify-between gap-2 mb-2 w-full">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-400 text-xs font-black">
                    {qIdx + 1}
                  </span>
                  <Sparkles className="w-3.5 h-3.5 text-zinc-500 group-hover:text-amber-400 transition-colors" />
                </div>
                <div className="text-xs sm:text-sm font-semibold text-zinc-100 group-hover:text-white leading-snug my-1 line-clamp-3">
                  <MathText text={q} inline={true} />
                </div>
                <div className="mt-2 pt-2 border-t border-zinc-800 flex items-center justify-between text-[11px] font-bold text-orange-400/90 group-hover:text-orange-400">
                  <span>{tStudy("ask_this_question", "Poser cette question")}</span>
                  <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// Générateur de messages d'accueil spontanés et chaleureux envoyés en direct par l'IA
function getSpontaneousAiGreeting(modelName: string, activeDocName?: string | null, langCode?: string): { title: string; subtitle: string } {
  const normLang = (langCode || 'fr').toLowerCase();
  const hour = new Date().getHours();

  if (normLang.startsWith('zh')) {
    const titles = [
      "今天感觉怎么样？",
      "今天我们一起学习什么？",
      "很高兴见到你！准备好一起进步了吗？",
      "有什么想探索或复习的内容？",
      "我是您的专属AI助教，今天从哪里开始？"
    ];
    const subtitles = activeDocName ? [
      `已准备好与您一起深入分析《${activeDocName}》。随时向我提问！`,
      `一起探索《${activeDocName}》的核心概念与难点。请随时告诉我您的需求。`,
      `对《${activeDocName}》有任何疑问？我可以为您制作总结、思维导图或详细解答。`
    ] : [
      "向我提问、获取概念讲解、总结要点或辅导课后练习。",
      "提出任何学习疑问，按照您自己的节奏轻松掌握核心知识。",
      "粘贴课程内容或练习题，我们一步步攻克难点。",
      "知识总结、思维导图、测验题库：告诉我您需要什么帮助。"
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('en')) {
    const titles = [
      "How are you doing today?",
      "What are we studying together today?",
      "Great to see you! Ready to make progress?",
      "I'm here for you. What would you like to work on?",
      "Any question, exercise, or concept to explore today?"
    ];
    const subtitles = activeDocName ? [
      `Ready to dive into "${activeDocName}" with you. Ask me anything!`,
      `Let's explore "${activeDocName}" together. What would you like to focus on?`,
      `Ask your questions on "${activeDocName}" or request a clear summary.`
    ] : [
      "Ask me for explanations, detailed summaries, or step-by-step help with your exercises.",
      "Paste a difficult exercise or concept, and let's unlock it together.",
      "Ask any question and master your courses at your own pace.",
      "Summaries, mind maps, quizzes, or flashcards: tell me what you need."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('ja')) {
    const titles = [
      "今日の調子はいかがですか？",
      "今日は何を一緒に勉強しましょうか？",
      "学習へようこそ！どのテーマを進めますか？",
      "疑問や課題を一緒に解決しましょう。"
    ];
    const subtitles = activeDocName ? [
      `「${activeDocName}」の分析準備が整いました。何でもご質問ください。`,
      `「${activeDocName}」の重要ポイントを一緒に確認しましょう。`
    ] : [
      "解説、要約、または問題演習のサポートなど、何でも気軽にお尋ねください。",
      "講義内容や疑問点を入力してください。ステップバイステップで理解を深めましょう。"
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('de')) {
    const titles = [
      "Wie geht es dir heute?",
      "Was lernen wir heute gemeinsam?",
      "Bereit für eine erfolgreiche Lerneinheit?",
      "Ich bin für dich da. Woran möchtest du arbeiten?"
    ];
    const subtitles = activeDocName ? [
      `Bereit, « ${activeDocName} » mit dir zu analysieren. Frage mich einfach!`,
      `Lass uns « ${activeDocName} » zusammen durchgehen.`
    ] : [
      "Frage mich nach Erklärungen, Zusammenfassungen oder Hilfe bei deinen Aufgaben.",
      "Stelle deine Fragen und lerne in deinem eigenen Tempo."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('es')) {
    const titles = [
      "¿Cómo estás hoy?",
      "¿Qué vamos a estudiar juntos hoy?",
      "¡Listo para avanzar hoy en tus estudios?",
      "Estoy aquí para ayudarte. ¿En qué tema quieres avanzar?"
    ];
    const subtitles = activeDocName ? [
      `Listo para analizar « ${activeDocName} » contigo. Hazme cualquier pregunta.`,
      `Exploremos « ${activeDocName} » juntos paso a paso.`
    ] : [
      "Pídeme explicaciones, resúmenes o ayuda paso a paso con tus ejercicios.",
      "Pega un ejercicio o concepto difícil y lo resolveremos juntos."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('ar')) {
    const titles = [
      "كيف حالك اليوم؟",
      "ماذا سندرس معاً اليوم؟",
      "مرحباً بك! هل أنت مستعد للتعلم والتقدم اليوم؟",
      "أنا هنا لمساعدتك، ما هو الموضوع الذي تود البدء به؟"
    ];
    const subtitles = activeDocName ? [
      `أنا جاهز لتحليل « ${activeDocName} » معك. اطرح علي أي سؤال.`,
      `دعنا نستكشف « ${activeDocName} » معاً بكل وضوح.`
    ] : [
      "اطلب مني شروحات وافية، أو ملخصات، أو مساعدة خطوة بخطوة في تمارينك.",
      "اطرح أي سؤال دراسي وتعلم وفق وتيرتك الخاصة بكل ثقة."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('ru')) {
    const titles = [
      "Как дела сегодня?",
      "Что будем изучать вместе сегодня?",
      "Рад вас видеть! Готовы к продуктивной учебе?",
      "С какой темы начнем сегодня?"
    ];
    const subtitles = activeDocName ? [
      `Готов изучить « ${activeDocName} » вместе с вами. Задавайте любые вопросы.`,
      `Давайте разберем « ${activeDocName} » шаг за шагом.`
    ] : [
      "Задавайте вопросы, просите пояснения, конспекты или помощь с упражнениями.",
      "Вставьте сложную тему или задание, и мы разберем всё вместе."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('pt')) {
    const titles = [
      "Como você está hoje?",
      "O que vamos estudar juntos hoje?",
      "Pronto para avançar nos estudos hoje?",
      "Estou aqui para ajudar. Em que deseja focar?"
    ];
    const subtitles = activeDocName ? [
      `Pronto para analisar « ${activeDocName} » com você. Faça qualquer pergunta.`,
      `Vamos explorar « ${activeDocName} » juntos.`
    ] : [
      "Peça-me explicações, resumos detalhados ou ajuda com os seus exercícios.",
      "Cole uma dúvida ou conceito e vamos resolver juntos passo a passo."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  if (normLang.startsWith('it')) {
    const titles = [
      "Come stai oggi?",
      "Cosa studiamo insieme oggi?",
      "Pronto per una sessione di studio produttiva?",
      "Sono qui per te. Da quale argomento iniziamo?"
    ];
    const subtitles = activeDocName ? [
      `Pronto ad analizzare « ${activeDocName} » insieme a te. Fai pure qualsiasi domanda.`,
      `Esploriamo « ${activeDocName} » insieme.`
    ] : [
      "Chiedimi spiegazioni, riassunti o supporto dettagliato per i tuoi esercizi.",
      "Incolla un esercizio o una formula e la analizzeremo passo dopo passo."
    ];
    return {
      title: titles[Math.floor(Math.random() * titles.length)],
      subtitle: subtitles[Math.floor(Math.random() * subtitles.length)]
    };
  }

  // Par défaut : Français
  const timeGreeting = hour >= 5 && hour < 12 ? 'Bonjour !' : hour >= 18 ? 'Bonsoir !' : 'Salut !';
  const friendlyTitles = [
    "Comment vas-tu aujourd'hui ?",
    "On fait quoi aujourd'hui ?",
    "Ravi de te retrouver ! Qu'est-ce qu'on étudie ensemble ?",
    `${timeGreeting} Prêt à progresser aujourd'hui ?`,
    "Comment se passe ta journée d'étude ?",
    "Je suis là pour toi. Sur quoi souhaites-tu travailler ?",
    "Dis-moi tout, sur quel sujet veux-tu avancer ?",
    "Une question, un exercice ou une notion à explorer ?"
  ];

  let subtitles: string[] = [];
  if (activeDocName) {
    subtitles = [
      `Je suis prêt à analyser « ${activeDocName} » avec toi.`,
      `On explore « ${activeDocName} » ensemble ? Pose-moi toutes tes questions.`,
      `Pose ta question sur « ${activeDocName} » ou demande un résumé clair.`,
      `Dis-moi ce que tu souhaites comprendre ou approfondir dans « ${activeDocName} ».`
    ];
  } else {
    subtitles = [
      "Pose ta question, colle ton cours ou explore tes documents.",
      "Je t'accompagne pas à pas pour comprendre et réussir tes cours.",
      "Demande-moi des explications, des résumés ou de l'aide sur tes exercices.",
      "Pose n'importe quelle question, avance à ton propre rythme.",
      "Colle un exercice difficile ou une notion floue, on débloque ça ensemble.",
      "Synthèses, fiches de révision ou quiz : dis-moi ce dont tu as besoin."
    ];
  }

  const title = friendlyTitles[Math.floor(Math.random() * friendlyTitles.length)];
  const subtitle = subtitles[Math.floor(Math.random() * subtitles.length)];
  return { title, subtitle };
}

function formatCreationsSummaryForPrompt(creations: AiCreation[]): string {
  if (!Array.isArray(creations) || creations.length === 0) {
    return "Aucune création précédente n'a été générée dans cette conversation.";
  }

  const sections: string[] = [];

  creations.slice(0, 10).forEach((cr, index) => {
    const num = index + 1;
    const typeLabel = cr.toolType || 'Module';
    const title = cr.title || 'Sans titre';
    const dateStr = cr.createdAt ? new Date(cr.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    let content: any = cr.content;
    if (typeof content === 'string') {
      try { content = JSON.parse(content); } catch {}
    }
    if (content && typeof content === 'object' && !Array.isArray(content) && content.data && typeof content.data === 'object') {
      content = content.data;
    }

    let itemsSummary = '';

    if (content) {
      // 1. Questionnaires / QCM / Quiz
      const questions = Array.isArray(content)
        ? content
        : (Array.isArray(content.questions) ? content.questions : null);

      if (questions && questions.length > 0) {
        const qList = questions.slice(0, 15).map((q: any, qIdx: number) => {
          const qText = q.question || q.title || q.text || `Question ${qIdx + 1}`;
          const qAns = typeof q.answerIndex === 'number' && Array.isArray(q.options)
            ? ` [Réponse: ${q.options[q.answerIndex] || ''}]`
            : (typeof q.correctIndex === 'number' && Array.isArray(q.options)
              ? ` [Réponse: ${q.options[q.correctIndex] || ''}]`
              : '');
          return `     - Q${qIdx + 1} : "${qText}"${qAns}`;
        }).join('\n');
        itemsSummary = `   Questions déjà posées (${questions.length} au total) :\n${qList}`;
      }

      // 2. Vrai ou Faux
      const affirmations = Array.isArray(content.affirmations)
        ? content.affirmations
        : (Array.isArray(content) && content[0]?.statement ? content : null);

      if (!itemsSummary && affirmations && affirmations.length > 0) {
        const affList = affirmations.slice(0, 15).map((a: any, aIdx: number) => {
          const stmt = a.statement || a.text || a.question || `Affirmation ${aIdx + 1}`;
          const rawBool = a.is_true !== undefined ? a.is_true : a.isTrue;
          const truth = rawBool !== undefined ? (rawBool ? '[VRAI]' : '[FAUX]') : '';
          return `     - Affirmation ${aIdx + 1} : "${stmt}" ${truth}`;
        }).join('\n');
        itemsSummary = `   Affirmations déjà traitées (${affirmations.length} au total) :\n${affList}`;
      }

      // 3. Flashcards / Cartes mémoires
      const flashcards = Array.isArray(content.flashcards)
        ? content.flashcards
        : (Array.isArray(content.cards) ? content.cards : (Array.isArray(content) && content[0]?.front ? content : null));

      if (!itemsSummary && flashcards && flashcards.length > 0) {
        const fcList = flashcards.slice(0, 15).map((fc: any, fcIdx: number) => {
          const front = fc.front || fc.term || fc.question || `Carte ${fcIdx + 1}`;
          const back = fc.back || fc.definition || '';
          const shortBack = back.length > 80 ? back.slice(0, 80) + '...' : back;
          return `     - Notion ${fcIdx + 1} : "${front}" -> "${shortBack}"`;
        }).join('\n');
        itemsSummary = `   Notions et cartes mémoires déjà définies (${flashcards.length} au total) :\n${fcList}`;
      }

      // 4. Cartes Mentales
      if (!itemsSummary && (typeLabel.includes('carte-mentale') || typeLabel.includes('mindmap') || content.root || content.branches)) {
        const rootLabel = content.root?.label || content.root_title || content.label || title;
        const branchLabels: string[] = [];
        const extractBranches = (node: any, depth = 0) => {
          if (!node || depth > 2) return;
          if (node.label && depth > 0) branchLabels.push(node.label);
          if (Array.isArray(node.children)) {
            node.children.forEach((c: any) => extractBranches(c, depth + 1));
          }
        };
        if (content.root) extractBranches(content.root);
        else if (Array.isArray(content.children)) content.children.forEach((c: any) => extractBranches(c, 1));

        itemsSummary = `   Arborescence explorée : Thème central "${rootLabel}" | Branches principales : ${branchLabels.slice(0, 12).join(', ') || 'Nœuds généraux'}`;
      }

      // 5. Résumés / Fiches de synthèse
      if (!itemsSummary && (typeLabel.includes('resume') || typeLabel.includes('summary') || content.overview || content.key_definitions)) {
        const defs = (Array.isArray(content.key_definitions) ? content.key_definitions : (Array.isArray(content.definitions) ? content.definitions : []))
          .map((d: any) => d.concept || d.term || d.name).filter(Boolean);
        const forms = (Array.isArray(content.formulas) ? content.formulas : [])
          .map((f: any) => f.name || f.latex).filter(Boolean);
        const secs = (Array.isArray(content.sections) ? content.sections : [])
          .map((s: any) => s.heading || s.title).filter(Boolean);

        const summaryParts: string[] = [];
        if (content.overview) summaryParts.push(`Synthèse : "${content.overview.slice(0, 120)}..."`);
        if (defs.length > 0) summaryParts.push(`Concepts définis : ${defs.slice(0, 10).join(', ')}`);
        if (forms.length > 0) summaryParts.push(`Formules clés : ${forms.slice(0, 8).join(', ')}`);
        if (secs.length > 0) summaryParts.push(`Sections : ${secs.slice(0, 6).join(', ')}`);

        itemsSummary = `   Points abordés dans la fiche :\n${summaryParts.map(p => `     - ${p}`).join('\n')}`;
      }

      // 6. Exercices Écrits / Devoirs
      const exercises = Array.isArray(content.questions)
        ? content.questions
        : (Array.isArray(content.exercises) ? content.exercises : null);

      if (!itemsSummary && exercises && exercises.length > 0 && (typeLabel.includes('exercice') || typeLabel.includes('devoir'))) {
        const exList = exercises.slice(0, 10).map((ex: any, exIdx: number) => {
          const exText = ex.text || ex.question || ex.statement || ex.title || `Exercice ${exIdx + 1}`;
          return `     - Exercice ${exIdx + 1} : "${exText.slice(0, 120)}"`;
        }).join('\n');
        itemsSummary = `   Exercices déjà générés :\n${exList}`;
      }

      // 7. Documents PDF / Poly
      if (!itemsSummary && (typeLabel === 'pdf' || content.chapters || content.sections)) {
        const chaps = (Array.isArray(content.chapters) ? content.chapters : (Array.isArray(content.sections) ? content.sections : []))
          .map((ch: any) => ch.title || ch.heading).filter(Boolean);
        if (chaps.length > 0) {
          itemsSummary = `   Chapitres/Parties abordées : ${chaps.join(', ')}`;
        }
      }
    }

    sections.push(`[CRÉATION #${num} - Type: ${typeLabel.toUpperCase()} | Titre: "${title}"${dateStr ? ` | ${dateStr}` : ''}]
${itemsSummary || '   Contenu général déjà synthétisé.'}`);
  });

  return sections.join('\n\n');
}

export interface AssistantChatProps {
  onClose: () => void;
  onHasMessagesChange?: (has: boolean) => void;
  activePreviewItem?: any;
  attachedResources?: any[];
  setAttachedResources?: any;
  onPreviewFile?: (file: any) => void;
  onClearActiveFile?: (nextFile?: any | null) => void;
  onDeleteStudyFile?: (fileId: string) => void;
  studyMenuFiles?: any[];
  key?: React.Key;
}

export function AssistantChat({
  onClose,
  onHasMessagesChange,
  activePreviewItem,
  attachedResources = [],
  setAttachedResources,
  onPreviewFile,
  onClearActiveFile,
  onDeleteStudyFile,
  studyMenuFiles = [],
}: AssistantChatProps) {
  // Document actif à l'écran (Orange) : prop direct uniquement (ZÉRO restauration locale pour éviter toute rémanence)
  const resolvedActiveItem = activePreviewItem || null;
  const resolvedActiveName = resolvedActiveItem?.name || resolvedActiveItem?.title || resolvedActiveItem?.fileName || undefined;

  // Cerveau natif Cloudflare Agents SDK (`CreationAgent`) pour le Menu de Création
  const creationAgentCtrlRef = useRef<CreationAgentController | null>(null);
  const [creationAgentConnected, setCreationAgentConnected] = useState(false);
  const [agentPriorityFileId, setAgentPriorityFileId] = useState<string | null>(null);
  const [creationAgentFiles, setCreationAgentFiles] = useState<CreationAgentFileSummary[]>([]);
  const [isLinkedFilesPanelOpen, setIsLinkedFilesPanelOpen] = useState(false);
  const [deletingLinkedFileId, setDeletingLinkedFileId] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [importingFileIds, setImportingFileIds] = useState<Record<string, boolean>>({});
  const [dismissedUnsentFileHintKey, setDismissedUnsentFileHintKey] = useState<string>('');
  const [composerSelectionDismissed, setComposerSelectionDismissed] = useState<boolean>(false);
  const [recentlySentFileIds, setRecentlySentFileIds] = useState<Record<string, boolean>>({});
  const importRunTokenRef = useRef<Record<string, number>>({});
  const cancelledImportIdsRef = useRef<Set<string>>(new Set());
  const syncedAgentFilesRef = useRef<Set<string>>(new Set());
  const activeAgentStreamRef = useRef<{ convId: string; aiMsgId: string; userText: string } | null>(null);

  // Traitement / Optimisation Canvas en cours pour les images (Méthode Robot Rouge)
  const [isPreparingAttachment, setIsPreparingAttachment] = useState(false);

  const currentUserId = typeof window !== 'undefined'
    ? (getCurrentUserId() || safeGetItem('unifolder_user_id') || safeGetItem('studycloud_user_id') || 'default-user')
    : 'default-user';

  // Session courante (Style Gemini)
  const [currentConversationId, setCurrentConversationId] = useState<string>(() => {
    const saved = safeGetItem('studycloud_current_conversation_id');
    if (saved && !saved.startsWith('creation-')) return saved;
    const newId = 'conv-' + Date.now();
    safeSetItem('studycloud_current_conversation_id', newId);
    return newId;
  });
  const [currentConversationTitle, setCurrentConversationTitle] = useState<string>('Nouvelle discussion');

  // Tiroir Historique Gemini
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  // Langue active gérée par useStudyLanguage
  const { lang: chatLanguage, setLanguage: setChatLanguage, t: tStudy } = useStudyLanguage();
  const [isDrawerLangMenuOpen, setIsDrawerLangMenuOpen] = useState(false);
  const [isMainLangMenuOpen, setIsMainLangMenuOpen] = useState(false);
  const [langChangeFeedback, setLangChangeFeedback] = useState<string | null>(null);
  const drawerLangMenuRef = useRef<HTMLDivElement>(null);
  const mainLangMenuRef = useRef<HTMLDivElement>(null);

  const currentChatLangObj = useMemo(() => {
    return SUPPORTED_CHAT_LANGUAGES.find(l => l.code === chatLanguage) || SUPPORTED_CHAT_LANGUAGES[0];
  }, [chatLanguage]);

  const handleSelectLanguage = (code: string) => {
    setChatLanguage(code);
    safeSetItem('studycloud_chat_language', code);
    const target = SUPPORTED_CHAT_LANGUAGES.find(l => l.code === code) || SUPPORTED_CHAT_LANGUAGES[0];
    setLangChangeFeedback(`Langue IA : ${target.flag} ${target.name}`);
    setTimeout(() => setLangChangeFeedback(null), 3000);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | PointerEvent) => {
      if (drawerLangMenuRef.current && !drawerLangMenuRef.current.contains(e.target as Node)) {
        setIsDrawerLangMenuOpen(false);
      }
      if (mainLangMenuRef.current && !mainLangMenuRef.current.contains(e.target as Node)) {
        setIsMainLangMenuOpen(false);
      }
    };
    if (isDrawerLangMenuOpen || isMainLangMenuOpen) {
      document.addEventListener('pointerdown', handleClickOutside);
      return () => document.removeEventListener('pointerdown', handleClickOutside);
    }
  }, [isDrawerLangMenuOpen, isMainLangMenuOpen]);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState<boolean>(true);
  const [historySearch, setHistorySearch] = useState('');
  const [openConvMenuId, setOpenConvMenuId] = useState<string | null>(null);

  const [messages, setMessages] = useState<Message[]>(() => {
    const savedId = safeGetItem('studycloud_current_conversation_id');
    if (savedId && !savedId.startsWith('creation-')) {
      const local = safeGetItem(`studycloud_conv_msgs_${savedId}`);
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed
              .filter((m: any) => !(m.sender === 'ai' && (!m.text || !String(m.text).trim()) && !m.isError))
              .map((m: any) => ({ ...m, isStreaming: false }));
          }
        } catch { }
      }
    }
    return [];
  });
  const [inputValue, setInputValue] = useState('');
  const [pendingImageMode, setPendingImageMode] = useState<null | 'image-generation' | 'infographie-image' | 'image-enhance'>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScrollLock = () => {
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (document.body.scrollTop !== 0) {
        document.body.scrollTop = 0;
      }
      if (document.documentElement.scrollTop !== 0) {
        document.documentElement.scrollTop = 0;
      }
    };

    const updateKeyboardMetrics = () => {
      if (window.visualViewport) {
        // En mode interactive-widget=overlays-content :
        // window.innerHeight est la hauteur fixe du viewport
        // visualViewport.height rétrécit exactement de la hauteur du clavier virtuel
        const layoutH = window.innerHeight;
        const visualH = window.visualViewport.height;
        const offsetTop = window.visualViewport.offsetTop || 0;
        const diff = Math.max(0, Math.round(layoutH - visualH - offsetTop));

        if (diff > 75) {
          setKeyboardOffset(diff);
          setIsKeyboardOpen(true);
        } else {
          setKeyboardOffset(0);
          setIsKeyboardOpen(false);
        }
      }
      handleScrollLock();
    };

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', (e: any) => {
          const h = e.target.boundingRect?.height || 0;
          if (h > 75) {
            setKeyboardOffset(Math.round(h));
            setIsKeyboardOpen(true);
          } else {
            setKeyboardOffset(0);
            setIsKeyboardOpen(false);
          }
        });
      } catch {}
    }

    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
    };
  }, []);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [openCreditsMsgIds, setOpenCreditsMsgIds] = useState<Set<string>>(new Set());

  const toggleCreditsVisibility = (msgId: string) => {
    setOpenCreditsMsgIds(prev => {
      const next = new Set(prev);
      if (next.has(msgId)) {
        next.delete(msgId);
      } else {
        next.add(msgId);
      }
      return next;
    });
  };

  const [tokensPerCredit, setTokensPerCredit] = useState<number>(() => getActiveTokensPerCredit());

  useEffect(() => {
    // Synchronisation immédiate du ratio tokens <-> crédits avec la base Cloudflare D1
    getAiBillingConfig().then(res => {
      if (res && res.success && res.config?.tokens_per_credit) {
        setTokensPerCredit(Number(res.config.tokens_per_credit));
      }
    }).catch(() => { });

    const handleConfigUpdate = (e: any) => {
      if (e.detail?.tokens_per_credit) {
        setTokensPerCredit(Number(e.detail.tokens_per_credit));
      }
    };
    window.addEventListener('studycloud_billing_config_updated', handleConfigUpdate);
    return () => window.removeEventListener('studycloud_billing_config_updated', handleConfigUpdate);
  }, []);

  const [isCreditInsufficient, setIsCreditInsufficient] = useState<boolean>(false);

  const verifyHasSufficientCreditsLive = useCallback(async (uidOverride?: string | null): Promise<boolean> => {
    const uid =
      (uidOverride && uidOverride !== 'default-user' ? uidOverride : '') ||
      (currentUserId && currentUserId !== 'default-user' ? currentUserId : '') ||
      getCurrentUserId() ||
      (typeof window !== 'undefined' ? (localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id')) : '') ||
      '';
    if (!uid || uid === 'default-user') {
      setIsCreditInsufficient(false);
      return true;
    }
    try {
      const res = await getUserAiCreditsLive(uid);
      if (res && res.success && res.credits) {
        const bal = computeEffectiveAiCreditBalance(res.credits);
        const exhausted = bal <= 0;
        setIsCreditInsufficient(exhausted);
        return !exhausted;
      }
    } catch {}
    // En cas d'échec réseau transitoire, ne jamais bloquer définitivement l'utilisateur côté client :
    // le serveur D1 vérifiera le solde réel au moment de la requête.
    setIsCreditInsufficient(false);
    return true;
  }, [currentUserId]);

  useEffect(() => {
    const uid =
      (currentUserId && currentUserId !== 'default-user' ? currentUserId : '') ||
      getCurrentUserId() ||
      (typeof window !== 'undefined' ? (localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id')) : '') ||
      '';

    const handleInsufficientCredits = (e: any) => {
      if (e?.detail?.verifiedZero === true) {
        setIsCreditInsufficient(true);
        return;
      }
      // Toujours confirmer contre la table D1 user_ai_credits avant de bloquer l'interface
      if (uid && uid !== 'default-user') {
        getUserAiCreditsLive(uid)
          .then((res) => {
            if (res && res.success && res.credits) {
              const bal = computeEffectiveAiCreditBalance(res.credits);
              setIsCreditInsufficient(bal <= 0);
            }
          })
          .catch(() => {});
      }
    };
    const handleCreditsUpdated = (e: any) => {
      if (typeof e.detail?.remaining_balance === 'number') {
        setIsCreditInsufficient(e.detail.remaining_balance <= 0);
      }
    };
    window.addEventListener('studycloud_insufficient_credits', handleInsufficientCredits);
    window.addEventListener('studycloud_user_credits_updated', handleCreditsUpdated);

    // Contrôle initial du solde de crédits (uniquement si la lecture D1 réussit !)
    if (uid && uid !== 'default-user') {
      getUserAiCreditsLive(uid).then(res => {
        if (res && res.success && res.credits) {
          const bal = computeEffectiveAiCreditBalance(res.credits);
          setIsCreditInsufficient(bal <= 0);
        }
      }).catch(() => {});
    }

    return () => {
      window.removeEventListener('studycloud_insufficient_credits', handleInsufficientCredits);
      window.removeEventListener('studycloud_user_credits_updated', handleCreditsUpdated);
    };
  }, [currentUserId]);

  const handleOpenAiSubscriptions = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_open_ai_subscriptions'));
    }
  };

  const getMessageTokens = (msg: Message): number => {
    if (typeof msg.tokens === 'number' && msg.tokens > 0) return msg.tokens;
    if (typeof (msg as any).usage?.totalTokens === 'number' && (msg as any).usage.totalTokens > 0) return (msg as any).usage.totalTokens;
    if (typeof (msg as any).metadata?.tokens === 'number' && (msg as any).metadata.tokens > 0) return (msg as any).metadata.tokens;
    if (typeof msg.credits === 'number' && msg.credits > 20) return msg.credits;

    // Estimation proportionnelle réaliste au volume textuel (entrées + sorties)
    const textLen = (msg.text || '').length;
    return Math.max(55, Math.ceil(textLen / 3.8));
  };

  const getMessageCreditsDisplay = (msg: Message): string => {
    const rawTokens = getMessageTokens(msg);
    const normLang = (chatLanguage || 'fr').toLowerCase();
    const getUnit = (val: number) => {
      if (normLang.startsWith('zh')) return '积分';
      if (normLang.startsWith('ja')) return 'クレジット';
      if (normLang.startsWith('ar')) return 'رصيد';
      if (normLang.startsWith('en')) return val <= 1 ? 'credit' : 'credits';
      if (normLang.startsWith('de')) return val <= 1 ? 'Credit' : 'Credits';
      if (normLang.startsWith('es')) return val <= 1 ? 'crédito' : 'créditos';
      if (normLang.startsWith('pt')) return val <= 1 ? 'crédito' : 'créditos';
      if (normLang.startsWith('it')) return val <= 1 ? 'credito' : 'crediti';
      if (normLang.startsWith('ru')) return val <= 1 ? 'кредит' : 'кредита';
      return val <= 1 ? 'crédit' : 'crédits';
    };

    // Si des crédits réels explicites ont été déduits par le serveur
    if (typeof (msg as any).credits_deducted === 'number' && (msg as any).credits_deducted > 0) {
      const val = (msg as any).credits_deducted;
      const fmt = val.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${fmt} ${getUnit(val)}`;
    }
    // Si msg.credits est déjà un crédit calculé distinct des tokens
    if (typeof msg.credits === 'number' && msg.credits > 0 && msg.credits < (msg.tokens || Infinity) && msg.credits < 30) {
      const val = msg.credits;
      const fmt = val.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${fmt} ${getUnit(val)}`;
    }
    // Sinon, convertir directement les tokens en crédits selon le paramètre D1 du tableau de bord
    return formatConsumedCreditsDisplay(rawTokens, tokensPerCredit, chatLanguage);
  };

  const [waitingConvIds, setWaitingConvIds] = useState<Record<string, boolean>>({});
  const [typingConvIds, setTypingConvIds] = useState<Record<string, boolean>>({});
  const [aiActivityByConv, setAiActivityByConv] = useState<Record<string, string>>({});
  const [retryingMessageId, setRetryingMessageId] = useState<string | null>(null);
  const inFlightConvsRef = useRef<Record<string, number>>({});
  const lastSendTextRef = useRef<string>('');
  const lastSendTimeRef = useRef<number>(0);

  const isWaitingServer = Boolean(waitingConvIds[currentConversationId]);
  const isTyping = Boolean(typingConvIds[currentConversationId]);
  const isAiBusy = Boolean(isWaitingServer || isTyping);
  const aiActivityText = aiActivityByConv[currentConversationId] || 'Je réfléchis à votre question...';
  // Suivi entreprise des fichiers dont le média brut (image/PDF/audio/vidéo) a DÉJÀ été transmis une fois dans la conversation
  const sentRawMediaKeysRef = useRef<Set<string>>(new Set());

  // Synchroniser l'état "IA répond en direct dans le chat" vers le Studio de Créations (RightMenu)
  useEffect(() => {
    try {
      (window as any).__studycloudChatBusy = isAiBusy;
      window.dispatchEvent(new CustomEvent('studycloud-chat-busy-changed', { detail: { isChatBusy: isAiBusy } }));
    } catch {}
    return () => {
      try {
        (window as any).__studycloudChatBusy = false;
        window.dispatchEvent(new CustomEvent('studycloud-chat-busy-changed', { detail: { isChatBusy: false } }));
      } catch {}
    };
  }, [isAiBusy]);

  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
    fileName?: string;
    retryItem?: any;
    isPrimary?: boolean;
  } | null>(null);
  const importFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showImportFeedback = useCallback(
    (
      next: {
        type: 'success' | 'error' | 'info';
        message: string;
        fileName?: string;
        retryItem?: any;
        isPrimary?: boolean;
      } | null,
      autoHideMs?: number
    ) => {
      if (importFeedbackTimerRef.current) {
        clearTimeout(importFeedbackTimerRef.current);
        importFeedbackTimerRef.current = null;
      }
      setImportFeedback(next);
      if (next && autoHideMs && autoHideMs > 0) {
        importFeedbackTimerRef.current = setTimeout(() => {
          setImportFeedback((curr) => (curr?.message === next.message ? null : curr));
          importFeedbackTimerRef.current = null;
        }, autoHideMs);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (importFeedbackTimerRef.current) {
        clearTimeout(importFeedbackTimerRef.current);
      }
    };
  }, []);

  const setConversationWaiting = useCallback((convId: string, waiting: boolean) => {
    if (!convId) return;
    setWaitingConvIds(prev => {
      if (waiting) {
        if (prev[convId]) return prev;
        return { ...prev, [convId]: true };
      } else {
        if (!prev[convId]) return prev;
        const next = { ...prev };
        delete next[convId];
        return next;
      }
    });
  }, []);

  const setConversationTyping = useCallback((convId: string, typing: boolean) => {
    if (!convId) return;
    setTypingConvIds(prev => {
      if (typing) {
        if (prev[convId]) return prev;
        return { ...prev, [convId]: true };
      } else {
        if (!prev[convId]) return prev;
        const next = { ...prev };
        delete next[convId];
        return next;
      }
    });
  }, []);

  const setConversationActivity = useCallback((convId: string, text: string) => {
    if (!convId) return;
    setAiActivityByConv(prev => ({ ...prev, [convId]: text }));
  }, []);

  const setIsWaitingServer = useCallback((waiting: boolean) => {
    setConversationWaiting(currentConversationIdRef.current, waiting);
  }, [setConversationWaiting]);

  const setIsTyping = useCallback((typing: boolean) => {
    setConversationTyping(currentConversationIdRef.current, typing);
  }, [setConversationTyping]);

  const setAiActivityText = useCallback((text: string) => {
    setConversationActivity(currentConversationIdRef.current, text);
  }, [setConversationActivity]);

  const isChatRequestInFlightRef = {
    get current() {
      return Boolean(inFlightConvsRef.current[currentConversationIdRef.current]);
    },
    set current(val: boolean) {
      if (val) {
        inFlightConvsRef.current[currentConversationIdRef.current] = Date.now();
      } else {
        delete inFlightConvsRef.current[currentConversationIdRef.current];
      }
    }
  };
  const activityTimerRef = useRef<any>(null);
  // Cache de signature des médias analysés par session de discussion (évite de ré-extraire et ré-envoyer 20 Mo à chaque question)
  const analyzedMediaPerConvRef = useRef<Record<string, string>>({});
  const cachedDocumentTextRef = useRef<Record<string, string>>({});
  const cachedPerceptionReportsRef = useRef<Record<string, string>>({});
  const lastAnalyzedDocSignatureRef = useRef<string>('');
  const lastAnalyzedDocNameRef = useRef<string>('');
  const activeMediaSigCacheReset = computeActiveMediaSignature(resolvedActiveItem, attachedResources);
  useEffect(() => {
    cachedPerceptionReportsRef.current = {};
    cachedDocumentTextRef.current = {};
  }, [activeMediaSigCacheReset]);

  // Mémoire de session documentaire (NotebookLM-style, persistée D1 + R2)
  const [sessionDocs, setSessionDocs] = useState<ClientSessionDocument[]>(() =>
    getSessionDocumentsSnapshot(currentConversationId).documents
  );

  const chatPagePreviewContext = useMemo<ChatPagePreviewContext>(
    () => ({
      conversationId: currentConversationId,
      activeItem: resolvedActiveItem,
      attachedResources,
      studyMenuFiles,
      sessionDocs,
      onOpenInViewer: onPreviewFile,
    }),
    [currentConversationId, resolvedActiveItem, attachedResources, studyMenuFiles, sessionDocs, onPreviewFile]
  );

  useEffect(() => {
    const unsubscribe = subscribeSessionDocuments((snap) => {
      if (snap.conversationId === currentConversationIdRef.current) {
        setSessionDocs(snap.documents);
      }
    });
    return unsubscribe;
  }, []);

  // Suivi anti-boucle : mémorise pour quelle conversation on a déjà auto-restauré le fichier principal après rechargement/retour
  const autoRestoredPrimaryConvRef = useRef<string>('');
  const userExplicitlyClearedPrimaryRef = useRef<boolean>(false);

  // Synchronisation serveur au montage / F5 / changement de conversation (D1 + CreationAgent DO SQLite)
  useEffect(() => {
    if (!currentConversationId) return;
    let cancelled = false;
    autoRestoredPrimaryConvRef.current = '';
    userExplicitlyClearedPrimaryRef.current = false;
    setActiveSessionConversationId(currentConversationId);
    setSessionDocs(getSessionDocumentsSnapshot(currentConversationId).documents);
    setCreationAgentFiles([]);
    const persistedPrio = getPrioritySessionFileId(currentConversationId);
    setAgentPriorityFileId(persistedPrio || null);
    setIsLinkedFilesPanelOpen(false);
    if (currentUserId && currentUserId !== 'default-user') {
      syncSessionDocumentsFromServer(currentConversationId, currentUserId).then((docs) => {
        if (cancelled || currentConversationIdRef.current !== currentConversationId) return;
        const primaryDoc = getPrimarySessionDocument(currentConversationId);
        if (primaryDoc?.fileId) {
          setAgentPriorityFileId((prev) => prev || primaryDoc.fileId);
        }
        if (Array.isArray(docs) && docs.length > 0) {
          setSessionDocs(docs);
        }
      }).catch(() => {});
      listCreationAgentFiles(currentConversationId)
        .then((files) => {
          if (cancelled || currentConversationIdRef.current !== currentConversationId) return;
          if (Array.isArray(files) && files.length > 0) {
            setCreationAgentFiles(files);
            // Par défaut : fichier explicitement prioritaire, sinon le DERNIER fichier envoyé dans la conversation
            const prio =
              files.find((f) => f.isPriority)?.fileId ||
              files[files.length - 1]?.fileId ||
              null;
            if (prio) {
              setAgentPriorityFileId(prio);
              setPrioritySessionFileId(currentConversationId, prio);
            }
            hydrateSessionDocumentsFromAgent(currentConversationId, files, prio);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [currentConversationId, currentUserId]);

  // Liste unifiée et chronologique (#1, #2, #3...) de tous les fichiers liés à cette conversation (D1 + CreationAgent DO)
  const linkedConversationFiles = useMemo(() => {
    const persistedPrio = getPrioritySessionFileId(currentConversationId);
    const activePriorityCandidate =
      (resolvedActiveItem ? resolveItemStableFileId(resolvedActiveItem) : '') ||
      agentPriorityFileId ||
      persistedPrio ||
      '';
    const byId = new Map<
      string,
      {
        fileId: string;
        id: string;
        fileName: string;
        name: string;
        title: string;
        mimeType: string;
        status: string;
        charCount: number;
        pageCount: number;
        keywords: string[];
        isPriority: boolean;
        orderTs: number;
        createdAt?: string;
        updatedAt?: string;
      }
    >();
    const seenNameToId = new Map<string, string>();

    const upsert = (entry: {
      fileId: string;
      id?: string;
      fileName: string;
      mimeType?: string;
      status?: string;
      charCount?: number;
      pageCount?: number;
      keywords?: string[];
      isPriority?: boolean;
      orderTs: number;
      createdAt?: string;
      updatedAt?: string;
    }) => {
      const fid = String(entry.fileId || '').trim();
      const fname = String(entry.fileName || '').trim();
      if (!fid || !fname) return;
      const lowerName = fname.toLowerCase();
      const existingKey = byId.has(fid) ? fid : seenNameToId.get(lowerName);
      if (existingKey && byId.has(existingKey)) {
        const cur = byId.get(existingKey)!;
        byId.set(existingKey, {
          ...cur,
          mimeType: cur.mimeType || entry.mimeType || '',
          status: cur.status === 'ready' ? 'ready' : entry.status || cur.status,
          charCount: Math.max(cur.charCount || 0, entry.charCount || 0),
          pageCount: Math.max(cur.pageCount || 0, entry.pageCount || 0),
          keywords: cur.keywords.length > 0 ? cur.keywords : entry.keywords || [],
          isPriority: Boolean(cur.isPriority || entry.isPriority),
          orderTs: Math.min(cur.orderTs, entry.orderTs),
          createdAt: cur.createdAt || entry.createdAt,
          updatedAt: entry.updatedAt || cur.updatedAt,
        });
        return;
      }
      byId.set(fid, {
        fileId: fid,
        id: entry.id || fid,
        fileName: fname,
        name: fname,
        title: fname,
        mimeType: entry.mimeType || '',
        status: entry.status || 'ready',
        charCount: Number(entry.charCount || 0),
        pageCount: Number(entry.pageCount || 0),
        keywords: Array.isArray(entry.keywords) ? entry.keywords : [],
        isPriority: Boolean(entry.isPriority),
        orderTs: entry.orderTs,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      });
      seenNameToId.set(lowerName, fid);
    };

    // 1. Fichiers stockés dans CreationAgent DO SQLite (déjà ordonnés chronologiquement par added_at ASC)
    creationAgentFiles.forEach((f, i) => {
      const ts = Number(f.addedAt || 0) || (1000 + i);
      upsert({
        fileId: f.fileId,
        fileName: f.fileName,
        mimeType: f.mimeType || '',
        status: 'ready',
        charCount: Number(f.charCount || 0),
        pageCount: Number(f.pageCount || 0),
        keywords: Array.isArray(f.keywords) ? f.keywords : [],
        isPriority: Boolean(f.isPriority),
        orderTs: ts,
      });
    });

    // 2. Fichiers persistés en D1 (conversation_documents) — UNIQUEMENT ceux réellement envoyés et prêts (status === 'ready')
    sessionDocs.forEach((d, i) => {
      if (d.status !== 'ready') return;
      const fid = String(d.fileId || d.id || '').trim();
      if (fid && importingFileIds[fid]) return;
      const parsedTs = Date.parse(d.createdAt || d.updatedAt || '') || (2000 + i);
      upsert({
        fileId: fid,
        id: d.id,
        fileName: d.fileName,
        mimeType: d.mimeType || '',
        status: d.status,
        charCount: Number(d.charCount || 0),
        pageCount: Number(d.pageCount || 0),
        keywords: Array.isArray(d.keywords) ? d.keywords : [],
        isPriority: Boolean(d.isSelected && (!activePriorityCandidate || activePriorityCandidate === d.fileId)),
        orderTs: parsedTs,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      });
    });

    const ordered = Array.from(byId.values())
      .sort((a, b) => a.orderTs - b.orderTs)
      .slice(0, MAX_CONVERSATION_MEMORY_FILES);

    // Garantir qu'il y a TOUJOURS exactement 1 fichier principal actif dès que la conversation a >= 1 fichier lié :
    // priorité au fichier explicitement sélectionné/prioritaire, sinon au DERNIER fichier envoyé !
    let resolvedPriorityKey = '';
    if (ordered.length > 0) {
      if (activePriorityCandidate) {
        const directMatch = ordered.find(
          (it) =>
            it.fileId === activePriorityCandidate ||
            it.id === activePriorityCandidate ||
            it.fileName.toLowerCase() === activePriorityCandidate.toLowerCase()
        );
        if (directMatch) resolvedPriorityKey = directMatch.fileId;
      }
      if (!resolvedPriorityKey) {
        const flagged = [...ordered].reverse().find((it) => it.isPriority);
        resolvedPriorityKey = flagged ? flagged.fileId : ordered[ordered.length - 1].fileId;
      }
    }

    return ordered.map((item, idx) => ({
      ...item,
      index: idx + 1,
      isPriority: Boolean(resolvedPriorityKey && item.fileId === resolvedPriorityKey),
    }));
  }, [creationAgentFiles, sessionDocs, resolvedActiveItem, agentPriorityFileId, importingFileIds, currentConversationId]);

  // Fichier principal actif de la conversation (prioritaire explicite ou dernier fichier envoyé)
  const primaryLinkedConversationFile = useMemo(() => {
    if (linkedConversationFiles.length === 0) return null;
    return (
      linkedConversationFiles.find((f) => f.isPriority) ||
      linkedConversationFiles[linkedConversationFiles.length - 1] ||
      null
    );
  }, [linkedConversationFiles]);

  // Auto-restauration du fichier principal après rechargement (F5) ou retour dans une conversation existante :
  // tant que la conversation contient un fichier lié, il reste actif et coché comme fichier principal !
  useEffect(() => {
    if (!currentConversationId || !primaryLinkedConversationFile) return;
    if (resolvedActiveItem) {
      autoRestoredPrimaryConvRef.current = currentConversationId;
      return;
    }
    if (userExplicitlyClearedPrimaryRef.current) return;

    // Toujours synchroniser l'ID prioritaire dans sessionDocumentService (pour RightMenu et AssistantChat)
    if (agentPriorityFileId !== primaryLinkedConversationFile.fileId) {
      setAgentPriorityFileId(primaryLinkedConversationFile.fileId);
    }
    if (getPrioritySessionFileId(currentConversationId) !== primaryLinkedConversationFile.fileId) {
      setPrioritySessionFileId(currentConversationId, primaryLinkedConversationFile.fileId);
    }

    // Si on retrouve le fichier dans le panneau Fichiers à gauche, le re-cocher automatiquement une fois
    if (autoRestoredPrimaryConvRef.current !== currentConversationId && onPreviewFile && Array.isArray(studyMenuFiles) && studyMenuFiles.length > 0) {
      const matchedStudyFile = studyMenuFiles.find(
        (sf: any) =>
          String(sf?.id || '') === primaryLinkedConversationFile.fileId ||
          String(sf?.name || '').trim().toLowerCase() === primaryLinkedConversationFile.fileName.trim().toLowerCase()
      );
      if (matchedStudyFile) {
        autoRestoredPrimaryConvRef.current = currentConversationId;
        onPreviewFile(matchedStudyFile);
      }
    }
  }, [
    currentConversationId,
    primaryLinkedConversationFile,
    resolvedActiveItem,
    studyMenuFiles,
    onPreviewFile,
    agentPriorityFileId,
  ]);

  // Nettoyer recentlySentFileIds dès qu'un fichier quitte la sélection active (ainsi sa re-sélection future déclenche bien l'alerte doublon rouge)
  useEffect(() => {
    if (resolvedActiveItem || (attachedResources && attachedResources.length > 0)) {
      setComposerSelectionDismissed(false);
    }
    const currentSelectedKeys = new Set<string>();
    if (resolvedActiveItem) {
      const aid = resolveItemStableFileId(resolvedActiveItem);
      const aname = String(resolvedActiveItem.name || resolvedActiveItem.title || resolvedActiveItem.fileName || '').trim().toLowerCase();
      if (aid) currentSelectedKeys.add(aid);
      if (aname) currentSelectedKeys.add(`name:${aname}`);
    }
    (attachedResources || []).forEach((r: any) => {
      if (!r) return;
      const rid = resolveItemStableFileId(r);
      const rname = String(r.name || r.title || r.fileName || '').trim().toLowerCase();
      if (rid) currentSelectedKeys.add(rid);
      if (rname) currentSelectedKeys.add(`name:${rname}`);
    });
    setRecentlySentFileIds((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const k of keys) {
        if (currentSelectedKeys.has(k)) {
          next[k] = true;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [resolvedActiveItem, attachedResources]);

  // Supprimer un fichier spécifique directement de la base de données de cette conversation (l'IA l'oublie immédiatement, sans toucher à "Fichiers importés")
  const handleDeleteLinkedConversationFile = useCallback(async (linkedFile: { fileId: string; id?: string; fileName: string }) => {
    const convId = String(currentConversationIdRef.current || currentConversationId || '').trim();
    const fid = String(linkedFile?.fileId || linkedFile?.id || '').trim();
    if (!convId || !fid) return;

    setDeletingLinkedFileId(fid);
    try {
      // 1. Supprimer de la mémoire D1 (ai_session_documents) + cache RAM
      await removeSessionDocumentFromMemory(convId, fid, currentUserId).catch(() => false);
      if (linkedFile.id && linkedFile.id !== fid) {
        await removeSessionDocumentFromMemory(convId, linkedFile.id, currentUserId).catch(() => false);
      }

      // 2. Supprimer du Durable Object CreationAgent SQLite (WebSocket + HTTP REST)
      syncedAgentFilesRef.current.delete(`${convId}::${fid}`);
      if (creationAgentCtrlRef.current?.isConnected()) {
        await creationAgentCtrlRef.current.removeFile(fid).catch(() => {});
      }
      await removeFileFromCreationAgent(convId, fid).catch(() => {});

      // 3. Mettre à jour immédiatement l'état local des fichiers liés
      setCreationAgentFiles((prev) =>
        prev.filter(
          (f) =>
            f.fileId !== fid &&
            f.fileName.trim().toLowerCase() !== String(linkedFile.fileName || '').trim().toLowerCase()
        )
      );

      // 4. Si ce fichier est attaché en pastille dans le chat, le détacher de la conversation (SANS jamais supprimer de "Fichiers importés")
      if (typeof setAttachedResources === 'function') {
        setAttachedResources((prev: any[]) =>
          Array.isArray(prev)
            ? prev.filter((item) => {
                const itemStable = resolveItemStableFileId(item);
                const itemName = String(item?.name || item?.title || item?.fileName || '').trim().toLowerCase();
                return itemStable !== fid && itemName !== String(linkedFile.fileName || '').trim().toLowerCase();
              })
            : prev
        );
      }

      if (agentPriorityFileId === fid) {
        setAgentPriorityFileId(null);
      }

      // 5. Retirer aussi de recentlySentFileIds pour qu'il ne soit plus considéré comme envoyé
      const lowerDeletedName = String(linkedFile.fileName || '').trim().toLowerCase();
      setRecentlySentFileIds((prev) => {
        const next = { ...prev };
        delete next[fid];
        if (lowerDeletedName) delete next[`name:${lowerDeletedName}`];
        return next;
      });
    } finally {
      setDeletingLinkedFileId(null);
    }
  }, [currentConversationId, currentUserId, setAttachedResources, agentPriorityFileId]);

  // Annulation immédiate d'une importation / envoi de fichier en cours vers l'IA
  const cancelFileImport = useCallback((stableId: string, item?: any) => {
    const convId = String(currentConversationIdRef.current || currentConversationId || '').trim();
    const fid = String(stableId || (item ? resolveItemStableFileId(item) : '') || '').trim();
    if (!fid) return;

    cancelledImportIdsRef.current.add(fid);
    importRunTokenRef.current[fid] = (importRunTokenRef.current[fid] || 0) + 1;

    setImportingFileIds((prev) => {
      const next = { ...prev };
      delete next[fid];
      if (Object.keys(next).length === 0) {
        setIsPreparingAttachment(false);
      }
      return next;
    });

    if (convId) {
      syncedAgentFilesRef.current.delete(`${convId}::${fid}`);
      removeSessionDocumentFromMemory(convId, fid, currentUserId).catch(() => {});
      removeFileFromCreationAgent(convId, fid).catch(() => {});
    }
  }, [currentConversationId, currentUserId]);

  // Retirer un fichier sélectionné / en cours d'importation depuis la pastille du chat
  // Si le fichier principal est retiré et qu'il y a un 2e fichier, le 2e devient le fichier principal ; sinon tout est retiré.
  const handleDismissStagedFile = useCallback((
    targetItem: any,
    options: { isPrimary: boolean; isProcessing: boolean; secondaryFiles?: any[] },
    e?: React.MouseEvent
  ) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!targetItem) return;

    const targetId = resolveItemStableFileId(targetItem);
    const targetName = String(targetItem?.name || targetItem?.title || targetItem?.fileName || '').trim().toLowerCase();

    // Si en cours d'importation : annuler immédiatement l'import
    if (options.isProcessing && targetId) {
      cancelFileImport(targetId, targetItem);
    }

    setRecentlySentFileIds((prev) => {
      const next = { ...prev };
      if (targetId) delete next[targetId];
      if (targetName) delete next[`name:${targetName}`];
      return next;
    });

    if (options.isPrimary) {
      const remainingSecondaries = (options.secondaryFiles || []).filter((r: any) => {
        if (!r) return false;
        const rId = resolveItemStableFileId(r);
        const rName = String(r?.name || r?.title || r?.fileName || '').trim().toLowerCase();
        return (!targetId || rId !== targetId) && (!targetName || rName !== targetName);
      });
      const nextPrimary = remainingSecondaries[0] || null;
      if (nextPrimary) {
        const nextPrimaryId = resolveItemStableFileId(nextPrimary);
        const nextPrimaryName = String(nextPrimary?.name || nextPrimary?.title || nextPrimary?.fileName || '').trim().toLowerCase();
        setAttachedResources?.((prev: any[]) =>
          Array.isArray(prev)
            ? prev.filter((r: any) => {
                const rId = resolveItemStableFileId(r);
                const rName = String(r?.name || r?.title || r?.fileName || '').trim().toLowerCase();
                return (!nextPrimaryId || rId !== nextPrimaryId) && (!nextPrimaryName || rName !== nextPrimaryName);
              })
            : prev
        );
        onClearActiveFile?.(nextPrimary);
      } else {
        setComposerSelectionDismissed(true);
        setAttachedResources?.([]);
        onClearActiveFile?.(null);
      }
      return;
    }

    // Retrait d'un fichier secondaire
    setAttachedResources?.((prev: any[]) =>
      Array.isArray(prev)
        ? prev.filter((r: any) => {
            const rId = resolveItemStableFileId(r);
            const rName = String(r?.name || r?.title || r?.fileName || '').trim().toLowerCase();
            return (!targetId || rId !== targetId) && (!targetName || rName !== targetName) && r?.id !== targetItem?.id;
          })
        : prev
    );
  }, [cancelFileImport, onClearActiveFile, setAttachedResources]);

  // IMPORTANT : AUCUNE ingestion/traitement automatique lors de la simple sélection ou navigation dans le panneau gauche.
  // L'utilisateur peut parcourir ses fichiers librement ; le fichier est traité/envoyé à l'IA UNIQUEMENT lorsqu'il clique
  // sur la flèche d'import/envoi sur la pastille dans le chat, ou lorsqu'il envoie un message dans la conversation.
  const importAndSyncFileToAi = useCallback(async (
    it: any,
    options?: { isHead?: boolean; force?: boolean; conversationIdOverride?: string }
  ): Promise<boolean> => {
    const convId = String(options?.conversationIdOverride || currentConversationId || '').trim();
    if (!it || !convId) return false;
    const stableId = resolveItemStableFileId(it);
    if (!stableId) return false;
    const fileName = String(it.name || it.title || it.fileName || 'Fichier').trim();

    const runToken = (importRunTokenRef.current[stableId] || 0) + 1;
    importRunTokenRef.current[stableId] = runToken;
    cancelledImportIdsRef.current.delete(stableId);
    const isCancelled = () =>
      cancelledImportIdsRef.current.has(stableId) || importRunTokenRef.current[stableId] !== runToken;

    const cleanupCancelled = async () => {
      syncedAgentFilesRef.current.delete(`${convId}::${stableId}`);
      await Promise.allSettled([
        removeSessionDocumentFromMemory(convId, stableId, currentUserId),
        removeFileFromCreationAgent(convId, stableId),
      ]);
    };

    const isImgItem = (item: any) => {
      if (!item) return false;
      const name = String(item.name || item.title || item.fileName || '').toLowerCase();
      const type = String(item.type || item.mimeType || '').toLowerCase();
      const ext = String(item.extension || '').toLowerCase();
      const category = String(item.category || item.fileType || item.file_category || '').toLowerCase();
      return Boolean(
        item.isImage ||
        category.includes('image') ||
        category.includes('photo') ||
        type.startsWith('image/') ||
        /\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(name) ||
        ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)
      );
    };

    const isHead = Boolean(options?.isHead);
    const force = Boolean(options?.force);
    const itemIsImage = isImgItem(it);
    const preSyncKey = `${convId}::${stableId}`;

    // Architecture entreprise : si le fichier est DÉJÀ importé et prêt dans cette conversation, ne jamais le réimporter/réenvoyer !
    if (!force && isDocumentReadyInSession(convId, it) && syncedAgentFilesRef.current.has(preSyncKey)) {
      sentRawMediaKeysRef.current.add(preSyncKey);
      return true;
    }

    setImportingFileIds((prev) => ({ ...prev, [stableId]: true }));
    setIsPreparingAttachment(true);

    try {
      let preparedImg: { base64: string; mimeType: string } | null = null;
      if (itemIsImage) {
        preparedImg =
          (it as any)._preparedImage && typeof (it as any)._preparedImage?.base64 === 'string'
            ? (it as any)._preparedImage
            : await extractImageBase64FromItem(it);
        if (isCancelled()) {
          await cleanupCancelled();
          return false;
        }
        if (!preparedImg?.base64) {
          showImportFeedback({
            type: 'error',
            message: `Impossible de lire l'image « ${fileName} » depuis votre espace. Réessayez ou réimportez-la.`,
            fileName,
            retryItem: it,
            isPrimary: isHead,
          });
          return false;
        }
      }

      const syncKey = `${convId}::${stableId}`;
      const canUseAgent = Boolean(currentUserId && currentUserId !== 'default-user');
      let extractedText =
        getCachedSessionExtractedText(convId, stableId) ||
        String((it as any)?.textContent || (it as any)?.content || (it as any)?.rawText || '').trim();
      let documentImagesPayload: Array<{ base64: string; mimeType?: string; name?: string; pageNumber?: number }> | undefined;
      let agentVisionSucceeded = false;
      let agentVisionError = '';

      // 1. VOIE RAPIDE VISION DIRECTE VIA CREATIONAGENT (uniquement si "Envoi direct fichiers & vision" est activé pour ce modèle dans le Tableau de Bord)
      const allowDirectFileVision = activeModelDirectFileModeRef.current;
      if (itemIsImage && preparedImg?.base64 && canUseAgent && allowDirectFileVision) {
        const visionPayload = {
          fileId: stableId,
          fileName,
          mimeType: preparedImg.mimeType || String(it.type || it.mimeType || 'image/jpeg'),
          extractedText: extractedText || '',
          imageBase64: preparedImg.base64,
          pageCount: 1,
          setAsPriority: isHead,
        };
        try {
          let agentRes: any = null;
          if (creationAgentCtrlRef.current?.isConnected()) {
            agentRes = await creationAgentCtrlRef.current.upsertFile(visionPayload);
            if (agentRes?.ok) {
              agentVisionSucceeded = true;
              if (typeof agentRes.extractedText === 'string' && agentRes.extractedText.trim()) {
                extractedText = agentRes.extractedText.trim();
              }
              if (Array.isArray(agentRes.files) && !isCancelled()) {
                setCreationAgentFiles(agentRes.files);
              }
            } else if (typeof agentRes?.error === 'string') {
              agentVisionError = agentRes.error;
            }
          } else {
            agentRes = await syncFileToCreationAgent(convId, visionPayload);
            if (agentRes?.success) {
              agentVisionSucceeded = true;
              if (typeof agentRes.extractedText === 'string' && agentRes.extractedText.trim()) {
                extractedText = agentRes.extractedText.trim();
              }
              if (Array.isArray(agentRes.files) && !isCancelled()) {
                setCreationAgentFiles(agentRes.files);
              }
            } else if (typeof agentRes?.error === 'string') {
              agentVisionError = agentRes.error;
            }
          }
        } catch (visionErr: any) {
          agentVisionError = visionErr?.message || 'Erreur lors de la lecture visuelle';
        }

        if (isCancelled()) {
          await cleanupCancelled();
          return false;
        }

        if (agentVisionSucceeded) {
          syncedAgentFilesRef.current.add(syncKey);
          sentRawMediaKeysRef.current.add(syncKey);
          if (extractedText) {
            setCachedSessionExtractedText(convId, stableId, extractedText);
            try {
              (it as any).textContent = extractedText;
            } catch {}
          }
          markSessionDocumentReadyLocally({
            conversationId: convId,
            userId: currentUserId,
            item: it,
            extractedText: extractedText || `[Image visuelle prête : ${fileName}]`,
            isSelected: true,
          });
          // Synchroniser D1 en arrière-plan SANS bloquer sur l'OCR Cloudflare lent
          ingestFileIntoSession({
            conversationId: convId,
            userId: currentUserId,
            item: extractedText ? { ...it, textContent: extractedText } : it,
            isSelected: true,
            force,
          }).catch(() => {});
        }
      }

      // 2. VOIE STANDARD / REPLI (documents PDF/Word/texte OU repli si Vision CreationAgent indisponible)
      if (!agentVisionSucceeded) {
        if (!itemIsImage && (!extractedText || extractedText.length < 60)) {
          try {
            (it as any)._needsCanvas = true;
            const details = await extractDocumentDetails(it);
            const candidate = String(details?.textContent || '').trim();
            if (candidate && !isPlaceholderExtractedText(candidate)) {
              extractedText = candidate;
            }
            if (Array.isArray(details?.documentImages) && details.documentImages.length > 0) {
              documentImagesPayload = details.documentImages.slice(0, 8).map((img: any, idx: number) => ({
                base64: String(img?.base64 || ''),
                mimeType: String(img?.mimeType || 'image/jpeg'),
                name: String(img?.name || `${fileName} - page ${idx + 1}`),
                ...(Number.isFinite(Number(img?.pageNumber)) ? { pageNumber: Number(img.pageNumber) } : {}),
              })).filter((img) => img.base64.length > 50);
            }
          } catch {}
        } else if (!itemIsImage && !documentImagesPayload && Array.isArray((it as any)?.documentImages) && (it as any).documentImages.length > 0) {
          // Même pour les documents riches en texte (PDF avec schémas, Word, PowerPoint),
          // transmettre les visuels/schémas extraits afin que l'agent puisse les inspecter à la demande (sans coût tant qu'il ne les ouvre pas).
          documentImagesPayload = (it as any).documentImages.slice(0, 8).map((img: any, idx: number) => ({
            base64: String(img?.base64 || ''),
            mimeType: String(img?.mimeType || 'image/jpeg'),
            name: String(img?.name || `${fileName} - visuel ${idx + 1}`),
            ...(Number.isFinite(Number(img?.pageNumber)) ? { pageNumber: Number(img.pageNumber) } : {}),
          })).filter((img: any) => img.base64.length > 50);
        }

        if (isCancelled()) {
          await cleanupCancelled();
          return false;
        }

        // Si PDF scanné avec images de pages et peu de texte, passer par CreationAgent Vision d'abord UNIQUEMENT si Envoi direct est coché
        if (!itemIsImage && extractedText.length < 60 && documentImagesPayload && documentImagesPayload.length > 0 && canUseAgent && allowDirectFileVision) {
          const docVisionPayload = {
            fileId: stableId,
            fileName,
            mimeType: String(it.type || it.mimeType || 'application/pdf'),
            extractedText: extractedText || '',
            documentImages: documentImagesPayload,
            pageCount: Number((it as any)?.pageCount || (it as any)?.totalPages || documentImagesPayload.length),
            setAsPriority: isHead,
          };
          try {
            const res = creationAgentCtrlRef.current?.isConnected()
              ? await creationAgentCtrlRef.current.upsertFile(docVisionPayload)
              : await syncFileToCreationAgent(convId, docVisionPayload);
            if (res?.ok || res?.success) {
              syncedAgentFilesRef.current.add(syncKey);
              if (typeof res.extractedText === 'string' && res.extractedText.trim()) {
                extractedText = res.extractedText.trim();
                setCachedSessionExtractedText(convId, stableId, extractedText);
              }
              if (Array.isArray(res.files) && !isCancelled()) {
                setCreationAgentFiles(res.files);
              }
            }
          } catch {}
        }

        let ingestedDoc: ClientSessionDocument | null = null;
        if (force || !isDocumentReadyInSession(convId, it)) {
          ingestedDoc = await ingestFileIntoSession({
            conversationId: convId,
            userId: currentUserId,
            item: extractedText ? { ...it, textContent: extractedText } : it,
            isSelected: true,
            force,
          });
        }
        if (isCancelled()) {
          await cleanupCancelled();
          return false;
        }

        if (ingestedDoc && ingestedDoc.status === 'error') {
          const errDetail =
            agentVisionError ||
            ingestedDoc.errorMessage ||
            `Impossible d'analyser « ${fileName} ». Vérifiez le fichier ou réessayez.`;
          showImportFeedback({
            type: 'error',
            message: errDetail,
            fileName,
            retryItem: it,
            isPrimary: isHead,
          });
          return false;
        }

        if (canUseAgent && (force || !syncedAgentFilesRef.current.has(syncKey))) {
          const finalText =
            getCachedSessionExtractedText(convId, stableId) ||
            extractedText ||
            String((it as any)?.textContent || (it as any)?.content || (it as any)?.rawText || '').trim();
          if (finalText || preparedImg?.base64 || (documentImagesPayload && documentImagesPayload.length > 0)) {
            syncedAgentFilesRef.current.add(syncKey);
            const payload = {
              fileId: stableId,
              fileName,
              mimeType: String(preparedImg?.mimeType || it.type || it.mimeType || ''),
              extractedText: finalText,
              imageBase64: allowDirectFileVision ? preparedImg?.base64 : undefined,
              documentImages: documentImagesPayload,
              pageCount: Number((it as any)?.pageCount || (it as any)?.totalPages || 0),
              setAsPriority: isHead,
            };
            if (creationAgentCtrlRef.current?.isConnected()) {
              const upRes = await creationAgentCtrlRef.current.upsertFile(payload).catch(() => null);
              if (!upRes?.ok) {
                syncedAgentFilesRef.current.delete(syncKey);
              } else if (Array.isArray(upRes.files) && !isCancelled()) {
                setCreationAgentFiles(upRes.files);
              }
            } else {
              const ok = await syncFileToCreationAgent(convId, payload);
              if (!ok.success) {
                syncedAgentFilesRef.current.delete(syncKey);
              } else if (Array.isArray(ok.files) && !isCancelled()) {
                setCreationAgentFiles(ok.files);
              }
            }
          }
        }
      }

      if (isCancelled()) {
        await cleanupCancelled();
        return false;
      }

      // Synchroniser la sélection active (strictement 2 fichiers max en sélection) tout en conservant les anciens fichiers en mémoire de conversation
      const currentDocs = getSessionDocumentsSnapshot(convId).documents;
      const keepIds = Array.from(
        new Set([stableId, ...currentDocs.filter((d) => d.isSelected).map((d) => d.fileId || d.id)].filter(Boolean))
      ).slice(0, MAX_CONVERSATION_ATTACHED_FILES);
      const evictedIds = await syncSelectionToServer(convId, currentUserId, keepIds).catch(() => [] as string[]);
      if (isCancelled()) {
        await cleanupCancelled();
        return false;
      }
      if (Array.isArray(evictedIds) && evictedIds.length > 0) {
        for (const evictedId of evictedIds) {
          syncedAgentFilesRef.current.delete(`${convId}::${evictedId}`);
          removeFileFromCreationAgent(convId, evictedId).catch(() => {});
        }
      }

      // Le dernier fichier envoyé/importé devient automatiquement le fichier principal actif de la conversation !
      userExplicitlyClearedPrimaryRef.current = false;
      setAgentPriorityFileId(stableId);
      setPrioritySessionFileId(convId, stableId);
      if (creationAgentCtrlRef.current?.isConnected()) {
        creationAgentCtrlRef.current.setPriorityFile(stableId).catch(() => {});
      } else if (canUseAgent) {
        setPriorityFileInCreationAgent(convId, stableId).catch(() => {});
      }

      const lowerSentName = fileName.toLowerCase();
      sentRawMediaKeysRef.current.add(syncKey);
      setRecentlySentFileIds((prev) => ({
        ...prev,
        [stableId]: true,
        ...(lowerSentName ? { [`name:${lowerSentName}`]: true } : {}),
      }));

      return true;
    } catch (err: any) {
      console.warn('[AssistantChat] Manual file import/sync error:', err);
      showImportFeedback({
        type: 'error',
        message: err?.message || `Échec de l'envoi de « ${fileName} ». Réessayez.`,
        fileName,
        retryItem: it,
        isPrimary: isHead,
      });
      return false;
    } finally {
      setImportingFileIds((prev) => {
        const next = { ...prev };
        delete next[stableId];
        if (Object.keys(next).length === 0) {
          setIsPreparingAttachment(false);
        }
        return next;
      });
    }
  }, [currentConversationId, currentUserId, agentPriorityFileId, showImportFeedback]);

  const handleImportSingleFileToAi = useCallback(async (
    item: any,
    e?: React.MouseEvent,
    isHead: boolean = false,
    force: boolean = false
  ) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!item || isAiBusy) return;
    await importAndSyncFileToAi(item, { isHead, force });
  }, [importAndSyncFileToAi, isAiBusy]);
  // Barre de propositions collée au clavier
  const [showProposalBar, setShowProposalBar] = useState(true);

  // Création active suivie pour modification et itération continue
  const [activeCreation, setActiveCreation] = useState<AiCreation | null>(null);

  // Mémoire des créations générées et enregistrées pour CETTE session de conversation uniquement
  const [sessionCreations, setSessionCreations] = useState<AiCreation[]>(() => {
    const savedId = safeGetItem('studycloud_current_conversation_id');
    if (savedId && !savedId.startsWith('creation-')) {
      const local = safeGetItem(`studycloud_conv_creations_${savedId}`);
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch { }
      }
      try {
        const genCache = safeGetItem('studycloud_saved_creations_cache');
        if (genCache) {
          const list = JSON.parse(genCache);
          if (Array.isArray(list)) {
            const filtered = list.filter((c: any) => c.conversationId === savedId);
            if (filtered.length > 0) return filtered;
          }
        }
      } catch { }
    }
    return [];
  });

  // Cache des modèles IA actifs pour éviter tout clignotement / disparition à l'écran
  const getCachedActiveModels = (): Array<{
    id: string;
    name: string;
    nickname?: string;
    rawName?: string;
    provider: string;
    model_id?: string;
    requires_paid_credits?: boolean;
    billing_mode?: string;
    tokens_per_credit?: number;
    min_credits_per_call?: number;
    fixed_credits_per_call?: number;
  }> => {
    try {
      const raw = safeGetItem('studycloud_active_ai_models_v2', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((m: any) => ({
            ...m,
            name: stripWorkerAi(m.nickname || m.name || m.id),
            nickname: stripWorkerAi(m.nickname || ''),
            rawName: stripWorkerAi(m.rawName || m.name || m.id)
          }));
        }
      }
    } catch (e) { }
    return [];
  };

  // Identité unique de l'agent dans le Menu de création (routeur intelligent Option B côté serveur)
  const AGENT_DELMAS_MODEL_ID = 'agent-delmas';

  // Mode Discussion Vocale en Direct (Option 1 : voix personnalisable du navigateur + streaming temps réel)
  const [isLiveVoiceOpen, setIsLiveVoiceOpen] = useState<boolean>(false);

  // Dictée vocale directe dans le champ de saisie + Correction rapide en 1 clic
  const [isDictating, setIsDictating] = useState<boolean>(false);
  const [isTranscribingDictation, setIsTranscribingDictation] = useState<boolean>(false);
  const [isProofreadingInput, setIsProofreadingInput] = useState<boolean>(false);
  const [proofreadFeedback, setProofreadFeedback] = useState<'corrected' | 'already_clean' | null>(null);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [preProofreadText, setPreProofreadText] = useState<string | null>(null);
  const dictationRecRef = useRef<any>(null);
  const dictationMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationChunksRef = useRef<Blob[]>([]);
  const dictationBaseTextRef = useRef<string>('');
  const dictationFinalTranscriptRef = useRef<string>('');
  const dictationErrorTimerRef = useRef<number | null>(null);
  const proofreadFeedbackTimerRef = useRef<number | null>(null);

  const showTransientDictationError = useCallback((msg: string) => {
    setDictationError(msg);
    if (dictationErrorTimerRef.current) {
      window.clearTimeout(dictationErrorTimerRef.current);
    }
    dictationErrorTimerRef.current = window.setTimeout(() => {
      setDictationError(null);
    }, 4200);
  }, []);

  const releaseDictationStream = useCallback(() => {
    if (dictationStreamRef.current) {
      try {
        dictationStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {}
      dictationStreamRef.current = null;
    }
  }, []);

  const stopDictation = useCallback(() => {
    if (dictationRecRef.current) {
      try {
        dictationRecRef.current.onend = null;
        dictationRecRef.current.onerror = null;
        dictationRecRef.current.onresult = null;
        dictationRecRef.current.stop();
      } catch {}
      dictationRecRef.current = null;
      setIsDictating(false);
    }
    if (dictationMediaRecorderRef.current && dictationMediaRecorderRef.current.state !== 'inactive') {
      try {
        dictationMediaRecorderRef.current.stop();
      } catch {
        releaseDictationStream();
        setIsDictating(false);
      }
      return;
    }
    releaseDictationStream();
    setIsDictating(false);
  }, [releaseDictationStream]);

  const startWhisperFallbackDictation = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showTransientDictationError("Votre navigateur ne permet pas l'accès au micro.");
      setIsDictating(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      dictationStreamRef.current = stream;
      dictationChunksRef.current = [];

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      dictationMediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          dictationChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = dictationChunksRef.current.slice();
        dictationChunksRef.current = [];
        dictationMediaRecorderRef.current = null;
        releaseDictationStream();
        setIsDictating(false);

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: chosenMime || 'audio/webm' });
        if (blob.size < 250) return;

        setIsTranscribingDictation(true);
        try {
          const langHint = typeof chatLanguage === 'string' ? chatLanguage : 'fr';
          const res = await transcribeAudioBlobWithCloudflare(blob, langHint);
          const transcript = String(res?.text || '').trim();
          if (transcript) {
            const base = dictationBaseTextRef.current.trim();
            setInputValue(base ? `${base} ${transcript}` : transcript);
            setPreProofreadText(null);
            setTimeout(() => textareaRef.current?.focus(), 40);
          } else {
            showTransientDictationError("Aucune parole détectée. Réessayez plus près du micro.");
          }
        } catch {
          showTransientDictationError("Transcription vocale momentanément indisponible.");
        } finally {
          setIsTranscribingDictation(false);
        }
      };

      setIsDictating(true);
      recorder.start(250);
    } catch {
      releaseDictationStream();
      setIsDictating(false);
      showTransientDictationError("Autorisez l'accès au micro dans votre navigateur pour dicter.");
    }
  }, [releaseDictationStream, showTransientDictationError]);

  const toggleDictation = useCallback(() => {
    if (isTranscribingDictation) return;
    if (isDictating) {
      stopDictation();
      return;
    }

    setDictationError(null);
    setPreProofreadText(null);
    dictationBaseTextRef.current = inputValue;
    dictationFinalTranscriptRef.current = '';

    if (isNativeSpeechRecognitionSupported()) {
      try {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        const rec = new SpeechRec();
        const langCode = String(chatLanguage || 'fr').toLowerCase();
        rec.lang = langCode.startsWith('en') ? 'en-US' : langCode.startsWith('es') ? 'es-ES' : 'fr-FR';
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev: any) => {
          let finalPart = '';
          let interimPart = '';
          for (let i = 0; i < ev.results.length; i++) {
            const segment = String(ev.results[i]?.[0]?.transcript || '');
            if (ev.results[i]?.isFinal) {
              finalPart += segment;
            } else {
              interimPart += segment;
            }
          }
          dictationFinalTranscriptRef.current = finalPart.trim();
          const spoken = `${finalPart}${interimPart}`.replace(/\s+/g, ' ').trim();
          const base = dictationBaseTextRef.current.trim();
          setInputValue(base ? (spoken ? `${base} ${spoken}` : base) : spoken);
        };

        rec.onerror = (ev: any) => {
          const errCode = String(ev?.error || '');
          dictationRecRef.current = null;
          if (errCode === 'not-allowed' || errCode === 'permission-denied') {
            setIsDictating(false);
            showTransientDictationError("Autorisez l'accès au micro dans votre navigateur pour dicter.");
            return;
          }
          if (errCode === 'service-not-allowed' || errCode === 'network' || errCode === 'audio-capture') {
            // Bascule automatique transparente vers Whisper Cloudflare
            startWhisperFallbackDictation();
            return;
          }
          setIsDictating(false);
        };

        rec.onend = () => {
          dictationRecRef.current = null;
          setIsDictating(false);
          setTimeout(() => textareaRef.current?.focus(), 40);
        };

        dictationRecRef.current = rec;
        setIsDictating(true);
        rec.start();
        return;
      } catch {
        dictationRecRef.current = null;
      }
    }

    // Repli universel via MediaRecorder + Whisper Cloudflare
    startWhisperFallbackDictation();
  }, [isDictating, isTranscribingDictation, inputValue, stopDictation, startWhisperFallbackDictation, showTransientDictationError]);

  const handleProofreadInput = useCallback(async () => {
    const raw = inputValue.trim();
    if (raw.length < 2 || isProofreadingInput || isDictating || isTranscribingDictation) return;
    setDictationError(null);
    setProofreadFeedback(null);
    setIsProofreadingInput(true);
    try {
      const langHint = typeof chatLanguage === 'string' ? chatLanguage : 'fr';
      const res = await proofreadDictatedText(raw, langHint);
      if (proofreadFeedbackTimerRef.current) {
        window.clearTimeout(proofreadFeedbackTimerRef.current);
      }
      if (res.correctedText && res.correctedText !== raw) {
        setPreProofreadText(inputValue);
        setInputValue(res.correctedText);
        setProofreadFeedback('corrected');
      } else {
        setProofreadFeedback('already_clean');
      }
      proofreadFeedbackTimerRef.current = window.setTimeout(() => {
        setProofreadFeedback(null);
      }, 2200);
    } catch (err: any) {
      showTransientDictationError(err?.message || "Correction momentanément indisponible.");
    } finally {
      setIsProofreadingInput(false);
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [inputValue, chatLanguage, isProofreadingInput, isDictating, isTranscribingDictation, showTransientDictationError]);

  useEffect(() => {
    return () => {
      stopDictation();
      if (dictationErrorTimerRef.current) {
        window.clearTimeout(dictationErrorTimerRef.current);
      }
      if (proofreadFeedbackTimerRef.current) {
        window.clearTimeout(proofreadFeedbackTimerRef.current);
      }
    };
  }, [stopDictation]);

  // Modèles IA actifs chargés en arrière-plan pour l'orchestration interne d'Agent Delmas
  const [availableModels, setAvailableModels] = useState<Array<{
    id: string;
    name: string;
    nickname?: string;
    rawName?: string;
    provider: string;
    model_id?: string;
    requires_paid_credits?: boolean;
    billing_mode?: string;
    tokens_per_credit?: number;
    min_credits_per_call?: number;
    fixed_credits_per_call?: number;
  }>>(() => getCachedActiveModels());

  const [paidCreditsModal, setPaidCreditsModal] = useState<{
    open: boolean;
    purchasedRemaining: number;
    giftRemaining: number | null;
    modelName?: string;
    message?: string;
  }>({ open: false, purchasedRemaining: 0, giftRemaining: null });

  const isOpenRouterModelId = (modelId?: string): boolean => {
    if (!modelId) return false;
    const found = availableModels.find((m) => m.id === modelId || m.model_id === modelId);
    if (found) return found.provider === 'openrouter' || Boolean(found.requires_paid_credits);
    return modelId.includes('/') && !modelId.startsWith('@cf/') && !modelId.startsWith('@hf/');
  };

  const [creationAppModels, setCreationAppModels] = useState<AppAiModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    const saved = safeGetItem('studycloud_selected_ai_model');
    return saved && saved.trim() ? saved.trim() : AGENT_DELMAS_MODEL_ID;
  });
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>('standard');
  const [livePurchasedCredits, setLivePurchasedCredits] = useState<number>(0);
  const [liveGiftCredits, setLiveGiftCredits] = useState<number | null>(null);

  const activeCreationModelObj = useMemo(() => {
    if (!creationAppModels.length) return null;
    return (
      creationAppModels.find((m) => m.id === selectedModel || m.model_id === selectedModel) ||
      creationAppModels.find((m) => Number(m.is_default) === 1) ||
      creationAppModels[0] ||
      null
    );
  }, [creationAppModels, selectedModel]);

  const activeModelDirectFileMode = useMemo(() => {
    if (activeCreationModelObj) return Boolean(activeCreationModelObj.direct_file_mode);
    return true;
  }, [activeCreationModelObj]);

  const activeModelDirectFileModeRef = useRef<boolean>(true);
  activeModelDirectFileModeRef.current = activeModelDirectFileMode;

  const activeModelPaidOnly = useMemo(() => {
    if (activeCreationModelObj) return Boolean(activeCreationModelObj.paid_credits_only);
    return false;
  }, [activeCreationModelObj]);

  useEffect(() => {
    safeSetItem('studycloud_selected_ai_model', selectedModel || AGENT_DELMAS_MODEL_ID);
  }, [selectedModel]);

  const livePurchasedCreditsRef = useRef<number>(livePurchasedCredits);
  livePurchasedCreditsRef.current = livePurchasedCredits;

  // Charger en direct le catalogue dédié de "creation-ia" depuis le Tableau de Bord (multi-modèles + étoile par défaut + puissance/vision/crédits)
  useEffect(() => {
    let cancelled = false;
    const loadCreationModels = () => {
      fetchAppAiModels('creation-ia', { force: true })
        .then((list) => {
          if (cancelled || !Array.isArray(list) || list.length === 0) return;
          setCreationAppModels(list);
          const resolved = resolveInitialAppAiSelection(
            'creation-ia',
            list,
            livePurchasedCreditsRef.current > 0
          );
          if (resolved.model) {
            setSelectedModel(resolved.model.model_id || resolved.model.id);
          }
          setPowerLevel(resolved.powerLevel);
        })
        .catch(() => {});
    };
    loadCreationModels();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') loadCreationModels();
    };
    window.addEventListener('focus', loadCreationModels);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', loadCreationModels);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  // Synchroniser le solde live (crédits achetés vs gratuits) pour afficher correctement le cadenas sur les modèles réservés aux crédits payants
  useEffect(() => {
    if (!currentUserId || currentUserId === 'default-user') return;
    let cancelled = false;
    const syncLiveBal = () => {
      getUserAiCreditsLive(currentUserId)
        .then((liveRes) => {
          if (cancelled || !liveRes?.success || !liveRes.credits) return;
          const paid = Math.max(0, Number(liveRes.credits.purchased_remaining ?? 0));
          const rawGift = liveRes.credits.gift_remaining;
          const gift = typeof rawGift === 'number'
            ? Math.max(0, rawGift)
            : Math.max(0, computeEffectiveAiCreditBalance(liveRes.credits) - paid);
          setLivePurchasedCredits(paid);
          setLiveGiftCredits(gift);
        })
        .catch(() => {});
    };
    syncLiveBal();
    const onCreditsChanged = () => syncLiveBal();
    window.addEventListener('studycloud-credits-updated', onCreditsChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('studycloud-credits-updated', onCreditsChanged);
    };
  }, [currentUserId]);

  // Chargement silencieux du pool de modèles actifs en arrière-plan (orchestration interne)
  useEffect(() => {
    StudyCloudAPI.getRobotRougeConfig()
      .then((res: any) => {
        if (res && res.success && Array.isArray(res.models)) {
          const active = res.models
            .filter((m: any) => m.is_active === 1 || m.is_active === true || m.is_active === '1' || m.enabled === 1 || m.enabled === true)
            .filter((m: any) => {
              if (m.provider === 'openrouter') return true;
              const mid = ((m.id || m.model_id) || '').toLowerCase();
              return !mid.includes('gemini') && m.provider !== 'google';
            });
          if (active.length > 0) {
            const cleaned = active.map((m: any) => {
              let id = m.id || m.model_id;
              if (id === '@cf/meta/llama-3.3-70b-instruct') id = AGENT_DELMAS_MODEL_ID;

              const cleanNick = (m.nickname && typeof m.nickname === 'string') ? stripWorkerAi(m.nickname) : '';
              const rawName = stripWorkerAi(m.name || id);
              const displayName = cleanNick.length > 0 ? cleanNick : rawName;
              const isOr = m.provider === 'openrouter' || Boolean(m.requires_paid_credits);

              return {
                id,
                name: displayName,
                rawName: rawName,
                nickname: cleanNick,
                provider: m.provider || 'cloudflare',
                model_id: id,
                api_token: m.api_token,
                requires_paid_credits: isOr,
                billing_mode: m.billing_mode,
                tokens_per_credit: m.tokens_per_credit,
                min_credits_per_call: m.min_credits_per_call,
                fixed_credits_per_call: m.fixed_credits_per_call,
              };
            });
            const dedupedCleaned: any[] = [];
            for (const item of cleaned) {
              const existingIdx = dedupedCleaned.findIndex((x: any) => x.id === item.id);
              if (existingIdx === -1) {
                dedupedCleaned.push(item);
              } else if (!dedupedCleaned[existingIdx].nickname && item.nickname) {
                dedupedCleaned[existingIdx] = {
                  ...dedupedCleaned[existingIdx],
                  nickname: item.nickname,
                  name: item.nickname,
                };
              }
            }
            setAvailableModels(dedupedCleaned);
            safeSetItem('studycloud_active_ai_models_v2', JSON.stringify(dedupedCleaned));
          } else {
            setAvailableModels([]);
            safeSetItem('studycloud_active_ai_models_v2', JSON.stringify([]));
          }
        }
      })
      .catch((err) => {
        console.warn('[AssistantChat] Erreur chargement modèles IA:', err);
      });
  }, []);

  // Nom d'affichage dynamique du modèle sélectionné (ou Agent Delmas par défaut)
  const currentModelDisplay = useMemo(() => {
    if (activeCreationModelObj?.name) {
      return activeCreationModelObj.name;
    }
    const agentEntry = availableModels.find(
      (m) => (m.id === selectedModel || m.model_id === selectedModel) && (m.nickname || m.name)
    );
    if (agentEntry?.nickname || agentEntry?.name) {
      const nick = stripWorkerAi(agentEntry.nickname || agentEntry.name)
        .replace(/\(?\s*chef\s+multi[- ]?ia\s*\)?/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (nick.toLowerCase() === 'agent delmas') return 'Agent Delmas';
      if (nick.length > 0) return nick;
    }
    return 'Agent Delmas';
  }, [activeCreationModelObj, availableModels, selectedModel]);

  // Message d'accueil spontané et dynamique envoyé de manière instantanée et fluide par l'IA sélectionnée
  const [welcomeGreeting, setWelcomeGreeting] = useState<{ title: string; subtitle: string }>(() =>
    getSpontaneousAiGreeting(currentModelDisplay, resolvedActiveName, chatLanguage)
  );
  const [displayedWelcomeTitle, setDisplayedWelcomeTitle] = useState<string>('');
  const [displayedWelcomeSubtitle, setDisplayedWelcomeSubtitle] = useState<string>('');
  const [isTypingWelcome, setIsTypingWelcome] = useState<boolean>(true);
  const welcomeAnimTimeoutRef = useRef<any[]>([]);

  useEffect(() => {
    // Nettoyer toute animation précédente
    welcomeAnimTimeoutRef.current.forEach(clearTimeout);
    welcomeAnimTimeoutRef.current = [];

    // Ne s'active que si la conversation est vide
    if (messages.length > 0) return;

    const newGreeting = getSpontaneousAiGreeting(currentModelDisplay, resolvedActiveName, chatLanguage);
    setWelcomeGreeting(newGreeting);
    setDisplayedWelcomeTitle('');
    setDisplayedWelcomeSubtitle('');
    setIsTypingWelcome(true);

    const titleText = newGreeting.title;
    const subtitleText = newGreeting.subtitle;

    // Frappe instantanée et fluide du titre (18ms par caractère)
    for (let i = 1; i <= titleText.length; i++) {
      const t = setTimeout(() => {
        setDisplayedWelcomeTitle(titleText.slice(0, i));
      }, i * 18);
      welcomeAnimTimeoutRef.current.push(t);
    }

    // Le sous-titre commence à s'écrire juste après la fin du titre (12ms par caractère)
    const titleDuration = titleText.length * 18 + 70;
    for (let j = 1; j <= subtitleText.length; j++) {
      const t = setTimeout(() => {
        setDisplayedWelcomeSubtitle(subtitleText.slice(0, j));
        if (j === subtitleText.length) {
          setIsTypingWelcome(false);
        }
      }, titleDuration + j * 12);
      welcomeAnimTimeoutRef.current.push(t);
    }

    return () => {
      welcomeAnimTimeoutRef.current.forEach(clearTimeout);
      welcomeAnimTimeoutRef.current = [];
    };
  }, [selectedModel, currentConversationId, messages.length === 0, resolvedActiveName, currentModelDisplay]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimerRef = useRef<any>(null);
  const watchdogTimerRef = useRef<any>(null);
  const isUserScrolledUpRef = useRef<boolean>(false);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const currentConversationIdRef = useRef<string>(currentConversationId);
  const messagesOwnerConvIdRef = useRef<string>(currentConversationId);
  useEffect(() => {
    currentConversationIdRef.current = currentConversationId;
  }, [currentConversationId]);

  const activeControllersByConvRef = useRef<Record<string, AbortController>>({});
  const activeRequestIdsByConvRef = useRef<Record<string, number>>({});
  const lastSendTimestampRef = useRef<number>(0);
  const messagesRef = useRef<Message[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Nettoyage impératif lors du démontage pour éviter les timers orphelins
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) {
        clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
    };
  }, []);

  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    const distanceFromBottom = scrollHeight - (scrollTop + clientHeight);
    const isScrolledUp = distanceFromBottom > 90;
    isUserScrolledUpRef.current = isScrolledUp;
    setShowScrollBottomBtn(isScrolledUp);
  };

  const scrollToBottom = (smooth = true) => {
    if (scrollContainerRef.current) {
      isUserScrolledUpRef.current = false;
      setShowScrollBottomBtn(false);
      scrollContainerRef.current.scrollTo({
        top: scrollContainerRef.current.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto'
      });
    }
  };

  // Annuler / interrompre la tâche IA pour une conversation spécifique (par défaut la conversation courante)
  // switchingToNewTask: si vrai, une nouvelle tâche prend immédiatement le relais dans cette conversation
  const handleCancelTask = (convIdToCancel?: string | boolean, switchingToNewTask = false) => {
    const isSwitching = typeof convIdToCancel === 'boolean' ? convIdToCancel : switchingToNewTask;
    const targetId = typeof convIdToCancel === 'string' ? convIdToCancel : currentConversationIdRef.current;

    // Protection anti-clic fantôme : si l'envoi a eu lieu il y a moins de 800ms, ignorer l'annulation
    if (!isSwitching && Date.now() - lastSendTimestampRef.current < 800) {
      console.warn("[AssistantChat] handleCancelTask ignoré car déclenché trop vite après l'envoi (clic fantôme).");
      return;
    }

    if (activeControllersByConvRef.current[targetId]) {
      try {
        activeControllersByConvRef.current[targetId].abort();
      } catch { }
      delete activeControllersByConvRef.current[targetId];
    }
    if (activeAgentStreamRef.current?.convId === targetId) {
      activeAgentStreamRef.current = null;
      creationAgentCtrlRef.current?.stop().catch(() => {});
    }
    delete inFlightConvsRef.current[targetId];
    setConversationWaiting(targetId, false);
    setConversationTyping(targetId, false);
    // aiBackgroundManager.clearTask(targetId);

    if (targetId === currentConversationIdRef.current) {
      if (typingTimerRef.current) {
        clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
      if (activityTimerRef.current) {
        clearInterval(activityTimerRef.current);
        activityTimerRef.current = null;
      }

      if (!isSwitching) {
        activeRequestIdsByConvRef.current[targetId] = (activeRequestIdsByConvRef.current[targetId] || 0) + 1;
        isChatRequestInFlightRef.current = false;
        setIsWaitingServer(false);
        setIsTyping(false);
        setRetryingMessageId(null);
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
          detail: { phase: 'idle', isLoading: false, isCancelled: true, resetToPrompts: true }
        }));
      }

      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last && last.sender === 'ai' && last.isStreaming) {
          return prev.map((m, i) => i === prev.length - 1 ? {
            ...m,
            isStreaming: false,
            text: m.text ? `${m.text}\n\n*(Génération interrompue par l'utilisateur)*` : "*(Tâche annulée)*"
          } : m);
        }
        return prev;
      });
    }
  };

  // Sauvegarde ID de session courante (uniquement si ce n'est pas une création directe)
  useEffect(() => {
    if (!currentConversationId.startsWith('creation-')) {
      safeSetItem('studycloud_current_conversation_id', currentConversationId);
    }
  }, [currentConversationId]);

  // Sauvegarde automatique du fil de discussion actif (LOT 4 : garde stricte messagesOwnerConvIdRef anti-écrasement convA -> convB)
  useEffect(() => {
    if (
      currentConversationId &&
      !currentConversationId.startsWith('creation-') &&
      messagesOwnerConvIdRef.current === currentConversationId &&
      messages.length > 0
    ) {
      const nonEmptyMsgs = messages.filter(m => !(m.sender === 'ai' && (!m.text || !String(m.text).trim()) && !m.isError));
      safeSetItem(`studycloud_conv_msgs_${currentConversationId}`, JSON.stringify(nonEmptyMsgs));
    }
  }, [messages, currentConversationId]);

  useEffect(() => {
    onHasMessagesChange?.(messages.length > 0);
  }, [messages.length, onHasMessagesChange]);

  useEffect(() => {
    // Défilement automatique fluide UNIQUEMENT si l'utilisateur n'a pas délibérément défilé vers le haut
    if (scrollContainerRef.current && !isUserScrolledUpRef.current) {
      scrollContainerRef.current.scrollTo({ top: scrollContainerRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, isTyping, isWaitingServer]);

  const persistedConvIdsRef = useRef<Set<string>>(new Set());

  // Enregistre la conversation dans Cloudflare D1 UNIQUEMENT lorsqu'il y a une vraie activité
  // (message écrit dans le chat OU création lancée dans cette session). Jamais à vide.
  const ensureConversationPersisted = useCallback(
    async (convId: string, titleHint: string) => {
      if (!convId || convId.startsWith('creation-') || !currentUserId) return;
      const cleanTitle = (titleHint || '').replace(/\s+/g, ' ').trim();
      const resolvedTitle = cleanTitle
        ? cleanTitle.slice(0, 48) + (cleanTitle.length > 48 ? '...' : '')
        : 'Discussion';

      const alreadyPersisted = persistedConvIdsRef.current.has(convId);
      const shouldUpgradeTitle =
        currentConversationIdRef.current === convId &&
        currentConversationTitle === 'Nouvelle discussion' &&
        resolvedTitle !== 'Nouvelle discussion';

      if (alreadyPersisted && !shouldUpgradeTitle) return;

      persistedConvIdsRef.current.add(convId);
      if (currentConversationIdRef.current === convId && (shouldUpgradeTitle || !alreadyPersisted)) {
        setCurrentConversationTitle(resolvedTitle);
      }

      try {
        await StudyCloudAPI.createAiConversation({
          id: convId,
          userId: currentUserId,
          title: resolvedTitle,
        });
      } catch {
        persistedConvIdsRef.current.delete(convId);
      }
    },
    [currentUserId, currentConversationTitle]
  );

  // Chargement en direct de la liste des conversations depuis Cloudflare D1 (zéro cache figé multi-comptes)
  const loadConversations = useCallback(async () => {
    const isValidNonEmptyConversation = (c: any): boolean => {
      if (!c || !c.id) return false;
      if (c.user_id && currentUserId && String(c.user_id) !== String(currentUserId)) return false;
      if (String(c.id).startsWith('creation-')) return false;
      if (String(c.title || '').startsWith('Conçois un ')) return false;
      if (typeof c.message_count === 'number' && c.message_count <= 0) return false;
      return true;
    };
    try {
      localStorage.removeItem('studycloud_conversations_cache');
    } catch {}
    if (!currentUserId || currentUserId === 'default-user') {
      setConversations([]);
      setIsLoadingConversations(false);
      return;
    }
    setIsLoadingConversations(true);
    try {
      const res = await StudyCloudAPI.getAiConversations(currentUserId);
      if (res && res.success && Array.isArray(res.data)) {
        // Filtrer strictement les conversations réelles du chat appartenant à cet utilisateur
        const filtered = sortConversations(res.data.filter(isValidNonEmptyConversation));
        persistedConvIdsRef.current = new Set(filtered.map((c: any) => String(c.id)));
        setConversations(filtered);
      }
    } catch {
      // Ne jamais restaurer un cache local non vérifié pour garantir une isolation stricte entre comptes
    } finally {
      setIsLoadingConversations(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    setConversations([]);
    loadConversations();
    const handleRestore = () => {
      loadConversations();
    };
    window.addEventListener('unifolder_data_restored', handleRestore);
    return () => window.removeEventListener('unifolder_data_restored', handleRestore);
  }, [currentUserId, loadConversations]);

  // Recharger en direct avec squelettes animés dès que l'utilisateur ouvre le tiroir Discussions
  useEffect(() => {
    if (isHistoryDrawerOpen) {
      loadConversations();
    }
  }, [isHistoryDrawerOpen, loadConversations]);

  // Chargement des messages de la conversation active
  const loadConversationMessages = async (convId: string) => {
    if (!convId || convId.startsWith('creation-')) {
      messagesOwnerConvIdRef.current = convId || '';
      setMessages([]);
      return;
    }
    const isThisConvInFlight = Boolean(inFlightConvsRef.current[convId]);

    // 1. Chargement instantané du cache local (zéro latence — réinitialise TOUJOURS même si vide pour éviter toute fuite convA -> convB)
    const local = safeGetItem(`studycloud_conv_msgs_${convId}`);
    let localParsed: Message[] = [];
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) {
          localParsed = isThisConvInFlight
            ? parsed
            : parsed.filter((m: any) => !(m.sender === 'ai' && (!m.text || !String(m.text).trim()) && !m.isError));
        }
      } catch { }
    }
    messagesOwnerConvIdRef.current = convId;
    setMessages(localParsed);

    if (isThisConvInFlight) {
      setConversationWaiting(convId, true);
      setConversationTyping(convId, true);
    } else {
      // Si aucune requête de chat en cours pour cette conversation, s'assurer que les messages ne restent pas figés en streaming
      if (localParsed.length > 0 && localParsed[localParsed.length - 1]?.isStreaming) {
        localParsed = localParsed.map((m, idx) => idx === localParsed.length - 1 ? { ...m, isStreaming: false } : m);
        setMessages(localParsed);
        safeSetItem(`studycloud_conv_msgs_${convId}`, JSON.stringify(localParsed));
      }
      setConversationWaiting(convId, false);
      setConversationTyping(convId, false);
    }

    try {
      // 2. Synchronisation en arrière-plan avec la base Cloudflare D1
      const res = await StudyCloudAPI.getAiConversationMessages(convId);
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        const loaded: Message[] = res.data.map((row: any) => {
          let attachedFileName = undefined;
          let modelName = undefined;
          let tokens = undefined;
          if (row.metadata) {
            try {
              const meta = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata;
              const rawName = meta?.attachedFileName;
              if (rawName && rawName !== 'Document d\'étude' && rawName !== 'Document source' && rawName !== 'null' && rawName !== 'undefined') {
                attachedFileName = rawName;
              }
              modelName = meta?.model;
              tokens = meta?.tokens || meta?.credits;
            } catch { }
          }
          return {
            id: row.id,
            text: row.content,
            sender: (row.role === 'user' ? 'user' : 'ai') as 'user' | 'ai',
            attachedFileName,
            model: modelName || row.model,
            createdAt: row.created_at,
            tokens,
            credits: tokens,
          };
        }).filter((m) => {
          if (String(m.id || '').startsWith('ai-bg-') || String(m.id || '').startsWith('agent-')) return false;
          if (m.sender === 'user' && String(m.text || '').startsWith('Conçois immédiatement le module interactif complet')) return false;
          if (m.sender === 'ai') {
            const rawTxt = String(m.text || '').trim();
            if (!rawTxt) return false;
            const cleanedTxt = cleanChatText(stripAiReasoningScratchpad(rawTxt)).trim();
            if (!cleanedTxt) return false;
          }
          return true;
        });

        // Tri déterministe absolu : Chronologique par createdAt (normalisé ISO), et en cas d'égalité, le message utilisateur passe toujours AVANT l'IA
        loaded.sort((a, b) => {
          const normDate = (d?: string) => d ? new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z').getTime() : 0;
          const timeA = normDate(a.createdAt);
          const timeB = normDate(b.createdAt);
          if (timeA !== timeB) return timeA - timeB;
          if (a.sender === 'user' && b.sender === 'ai') return -1;
          if (a.sender === 'ai' && b.sender === 'user') return 1;
          return 0;
        });

        // Si l'utilisateur est toujours sur cette conversation, mettre à jour la vue sans jamais écraser les messages envoyés localement ou en cours de streaming
        if (currentConversationIdRef.current === convId) {
          messagesOwnerConvIdRef.current = convId;
          let mergedForStorage = loaded;
          setMessages(prev => {
            const loadedIds = new Set(loaded.map(m => m.id));
            const convInFlight = Boolean(inFlightConvsRef.current[convId]);
            const pendingLocal = prev.filter(m =>
              !loadedIds.has(m.id) &&
              (m.isStreaming || m.isError || (convInFlight && m.sender === 'user'))
            );
            if (pendingLocal.length === 0) return loaded;
            mergedForStorage = [...loaded, ...pendingLocal];
            return mergedForStorage;
          });
          safeSetItem(`studycloud_conv_msgs_${convId}`, JSON.stringify(mergedForStorage));
        } else {
          safeSetItem(`studycloud_conv_msgs_${convId}`, JSON.stringify(loaded));
        }
      }

      // Recharger également les créations associées à cette conversation
      try {
        // 1. D'abord depuis le cache local pour réactivité instantanée
        const localConvCreasRaw = safeGetItem(`studycloud_conv_creations_${convId}`);
        let localCreas: AiCreation[] = [];
        if (localConvCreasRaw) {
          try { localCreas = JSON.parse(localConvCreasRaw) || []; } catch { }
        }
        if (localCreas.length === 0) {
          const genCache = safeGetItem('studycloud_saved_creations_cache');
          if (genCache) {
            try {
              const parsedGen = JSON.parse(genCache);
              if (Array.isArray(parsedGen)) {
                localCreas = parsedGen.filter((c: any) => c.conversationId === convId);
              }
            } catch { }
          }
        }
        if (localCreas.length > 0 && currentConversationIdRef.current === convId) {
          setSessionCreations(localCreas);
          setActiveCreation(localCreas[0]);
        } else if (currentConversationIdRef.current === convId) {
          setSessionCreations([]);
        }

        // 2. Synchronisation en arrière-plan avec la table Cloudflare D1 ai_creations
        const crRes = await StudyCloudAPI.getAiConversationCreations(convId);
        if (crRes && crRes.success && Array.isArray(crRes.data)) {
          const mappedFromD1: AiCreation[] = crRes.data.map((c: any) => {
            let contentParsed = c.content;
            if (typeof contentParsed === 'string') {
              try { contentParsed = JSON.parse(contentParsed); } catch { }
            }
            return {
              id: c.id,
              userId: currentUserId,
              conversationId: convId,
              toolType: c.type,
              title: c.title || 'Création IA',
              content: contentParsed,
              createdAt: c.created_at,
            };
          });

          // Fusion sans doublons avec les créations locales de cette conversation
          const mergedMap = new Map<string, AiCreation>();
          mappedFromD1.forEach(item => mergedMap.set(item.id, item));
          localCreas.forEach(item => {
            if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
          });
          const mergedList = Array.from(mergedMap.values());
          if (currentConversationIdRef.current === convId) {
            setSessionCreations(mergedList);
            if (mergedList.length > 0) {
              setActiveCreation(mergedList[0]);
            }
          }
          safeSetItem(`studycloud_conv_creations_${convId}`, JSON.stringify(mergedList));
        }
      } catch (err) {
        console.warn('[AssistantChat] Erreur chargement créations conversation:', err);
      }
    } catch (e) {
      console.warn('[AssistantChat] Erreur chargement messages:', e);
    }
  };

  useEffect(() => {
    loadConversationMessages(currentConversationId);
  }, [currentConversationId]);

  // Écoute des événements d'arrière-plan et vérification de reprise post-rechargement
  useEffect(() => {
    const handleTaskCompleted = (e: any) => {
      const { conversationId, creation } = e.detail || {};
      if (conversationId === currentConversationIdRef.current) {
        if (!creation) {
          loadConversationMessages(conversationId);
          setIsWaitingServer(false);
          setIsTyping(false);
        }
      }
    };

    const handleTaskStarted = (e: any) => {
      const { conversationId, isCreation, creationId, toolType } = e.detail || {};
      // Les créations d'arrière-plan ne doivent JAMAIS bloquer le chat !
      if (isCreation || creationId || toolType) return;
      if (conversationId === currentConversationIdRef.current) {
        setIsWaitingServer(true);
        setIsTyping(true);
      }
    };

    window.addEventListener('studycloud-ai-task-completed', handleTaskCompleted as any);
    window.addEventListener('studycloud-ai-task-started', handleTaskStarted as any);

    return () => {
      window.removeEventListener('studycloud-ai-task-completed', handleTaskCompleted as any);
      window.removeEventListener('studycloud-ai-task-started', handleTaskStarted as any);
    };
  }, []);

  // Synchronisation avec les créations actives du panneau droit et persistance D1 (LOT 4 : isolée par conversation + 0 écriture D1 redondante)
  useEffect(() => {
    const handleReady = (e: any) => {
      const creation = e.detail?.creation;
      if (!creation) return;

      const targetConvId = creation.conversationId || currentConversationIdRef.current || currentConversationId;
      const creationWithConv: AiCreation = {
        ...creation,
        conversationId: targetConvId,
      };
      const alreadyPersisted = Boolean((creation as any)?.persistedToCloud);

      // Mettre à jour le cache local de LA VRAIE conversation propriétaire (jamais une autre conversation affichée à l'écran)
      try {
        const rawConvCreas = safeGetItem(`studycloud_conv_creations_${targetConvId}`);
        const prevConvCreas: AiCreation[] = rawConvCreas ? (JSON.parse(rawConvCreas) || []) : [];
        const updatedConvCreas = [creationWithConv, ...prevConvCreas.filter(c => c.id !== creationWithConv.id)];
        safeSetItem(`studycloud_conv_creations_${targetConvId}`, JSON.stringify(updatedConvCreas));
      } catch {}

      if (targetConvId === currentConversationIdRef.current) {
        if (e.detail?.isFromChat) {
          setActiveCreation(creationWithConv);
        }
        setSessionCreations(prev => [creationWithConv, ...prev.filter(c => c.id !== creationWithConv.id)]);
      }

      if (!alreadyPersisted) {
        if (e.detail?.isFromChat) {
          StudyCloudAPI.saveAiCreationRecord({
            id: creationWithConv.id,
            conversationId: targetConvId,
            type: creationWithConv.toolType,
            title: creationWithConv.title,
            content: creationWithConv.content,
          }).catch(() => { });
        }

        // Sauvegarde D1 uniquement si le backend / appelant ne l'a pas déjà persistée
        if (currentUserId && currentUserId !== 'default-user') {
          StudyCloudAPI.saveAiContent({
            id: creationWithConv.id,
            userId: currentUserId,
            fileId: creationWithConv.fileId || null,
            conversationId: targetConvId,
            toolType: creationWithConv.toolType || (creationWithConv as any).type || 'creation',
            title: creationWithConv.title || 'Création Studio',
            contentJson: creationWithConv.content || (creationWithConv as any).data,
            sourceFileName: creationWithConv.sourceFileName || undefined,
            isPinned: Boolean(creationWithConv.isPinned),
          }).then(() => {
            window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: creationWithConv.id, creation: creationWithConv } }));
          }).catch(err => {
            console.warn('[AssistantChat] Erreur sauvegarde D1 (handleReady):', err);
          });
        }
      }
    };

    const handleUpdate = (e: any) => {
      if (e.detail?.updatedContent && activeCreation) {
        const updated = { ...activeCreation, content: e.detail.updatedContent };
        setActiveCreation(updated);
        setSessionCreations(prev => {
          const list = prev.map(c => c.id === updated.id ? updated : c);
          safeSetItem(`studycloud_conv_creations_${currentConversationId}`, JSON.stringify(list));
          return list;
        });

        try {
          const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
          let currentList = cachedRaw ? JSON.parse(cachedRaw) : [];
          if (Array.isArray(currentList)) {
            const updatedGlobal = currentList.map((c: any) => c.id === updated.id ? { ...c, content: updated.content, data: updated.content } : c);
            localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedGlobal));
            localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedGlobal));
          }
        } catch { }

        if (e.detail?.isFromChat) {
          StudyCloudAPI.saveAiCreationRecord({
            id: activeCreation.id,
            conversationId: currentConversationId,
            type: activeCreation.toolType,
            title: activeCreation.title,
            content: e.detail.updatedContent,
          }).catch(() => { });
        }

        // Mise à jour dans la base D1
        if (currentUserId && currentUserId !== 'default-user') {
          StudyCloudAPI.saveAiContent({
            id: activeCreation.id,
            userId: currentUserId,
            fileId: activeCreation.fileId || null,
            conversationId: currentConversationId,
            toolType: activeCreation.toolType || (activeCreation as any).type || 'creation',
            title: activeCreation.title || 'Création Studio',
            contentJson: e.detail.updatedContent,
            sourceFileName: activeCreation.sourceFileName || undefined,
          }).then(() => {
            window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: activeCreation.id, creation: updated } }));
          }).catch(err => {
            console.warn('[AssistantChat] Erreur mise à jour création D1:', err);
          });
        }
      }
    };
    window.addEventListener('ai-creation-ready', handleReady as any);
    window.addEventListener('ai-creation-update', handleUpdate as any);
    return () => {
      window.removeEventListener('ai-creation-ready', handleReady as any);
      window.removeEventListener('ai-creation-update', handleUpdate as any);
    };
  }, [activeCreation, currentConversationId, currentUserId]);

  // Nettoyage des timers d'animation et d'activité
  useEffect(() => {
    if (!isWaitingServer && activityTimerRef.current) {
      clearInterval(activityTimerRef.current);
      activityTimerRef.current = null;
    }
  }, [isWaitingServer]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearInterval(typingTimerRef.current);
      if (activityTimerRef.current) clearInterval(activityTimerRef.current);
    };
  }, []);

  // Création d'une nouvelle session de discussion
  const handleStartNewConversation = (keepDrawerOpen: boolean | any = false) => {
    const newId = 'conv-' + Date.now();
    currentConversationIdRef.current = newId;
    messagesOwnerConvIdRef.current = newId;
    setCurrentConversationId(newId);
    setCurrentConversationTitle('Nouvelle discussion');
    setMessages([]);
    setActiveCreation(null);
    setSessionCreations([]);
    setRetryingMessageId(null);
    delete inFlightConvsRef.current[newId];
    setConversationWaiting(newId, false);
    setConversationTyping(newId, false);
    if (keepDrawerOpen !== true) {
      setIsHistoryDrawerOpen(false);
    }
    setShowProposalBar(true);

    // DÉTACHEMENT STRICT : aucun document de la session précédente ne doit persister dans la nouvelle conversation
    setAttachedResources?.([]);
    setActiveSessionConversationId(newId);
    setSessionDocs([]);
    window.dispatchEvent(new CustomEvent('studycloud_new_conversation'));

    // Réinitialisation des caches locaux uniquement (sans purger les perceptions des autres conversations de l'utilisateur)
    cachedPerceptionReportsRef.current = {};
    analyzedMediaPerConvRef.current = {};
    cachedDocumentTextRef.current = {};

    safeSetItem('studycloud_current_conversation_id', newId);
    safeLocalStorageRemove(`studycloud_conv_msgs_${newId}`);
    safeLocalStorageRemove(`studycloud_conv_creations_${newId}`);
    safeLocalStorageRemove(`studycloud_analyzed_media_${currentUserId}_${newId}`);
    delete analyzedMediaPerConvRef.current[`${currentUserId}_${newId}`];

    // RÈGLE STRICTE : Ne JAMAIS enregistrer une nouvelle conversation vide en base D1.
    // Elle reste un brouillon en mémoire jusqu'à ce qu'un message soit écrit ou qu'une création soit lancée.
    persistedConvIdsRef.current.delete(newId);
  };

  // Épingler / Désépingler une session (liée à l'utilisateur en base D1, le dernier épinglage passe en tête)
  const handleTogglePinConversation = async (conv: ConversationItem) => {
    const currentlyPinned = Boolean(conv.is_pinned);
    const nextPinned = !currentlyPinned;
    const nextPinnedAt = nextPinned ? new Date().toISOString() : null;

    // Mise à jour optimiste instantanée + tri immédiat (épinglés en haut, dernier épinglé en tête)
    setConversations(prev => {
      const updated = prev.map(c =>
        c.id === conv.id ? { ...c, is_pinned: nextPinned ? 1 : 0, pinned_at: nextPinnedAt } : c
      );
      return sortConversations(updated);
    });

    try {
      const res = await StudyCloudAPI.pinAiConversation({
        id: conv.id,
        userId: currentUserId,
        isPinned: nextPinned,
        title: conv.title,
      });
      if (res && res.success && res.data) {
        setConversations(prev => {
          const updated = prev.map(c =>
            c.id === conv.id ? { ...c, is_pinned: res.data.is_pinned, pinned_at: res.data.pinned_at } : c
          );
          return sortConversations(updated);
        });
      }
    } catch (err) {
      console.warn('[AssistantChat] Erreur épinglage conversation:', err);
    }
  };

  // Suppression TOTALE d'une conversation + cascade complète sur tous ses fichiers (D1 + R2 + DO CreationAgent + perceptions)
  const handleDeleteConversation = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (activeControllersByConvRef.current[convId]) {
        try { activeControllersByConvRef.current[convId].abort(); } catch { }
        delete activeControllersByConvRef.current[convId];
      }
      if (activeAgentStreamRef.current?.convId === convId) {
        activeAgentStreamRef.current = null;
        creationAgentCtrlRef.current?.stop().catch(() => {});
      }

      // Retrait immédiat côté UI pour réactivité optimale
      // RÈGLE STRICTE : Supprimer une conversation de chat ne supprime JAMAIS les fichiers de "Fichiers importés".
      setConversations(prev => prev.filter(c => c.id !== convId));
      safeLocalStorageRemove(`studycloud_conv_msgs_${convId}`);
      safeLocalStorageRemove(`studycloud_conv_creations_${convId}`);
      safeLocalStorageRemove(`studycloud_analyzed_media_${currentUserId}_${convId}`);
      delete analyzedMediaPerConvRef.current[`${currentUserId}_${convId}`];
      clearSessionDocumentsForConversation(convId);
      for (const k of Array.from(syncedAgentFilesRef.current)) {
        if (k.startsWith(`${convId}::`)) syncedAgentFilesRef.current.delete(k);
      }

      if (currentConversationId === convId) {
        handleStartNewConversation(true);
      }

      // Suppression côté serveurs (Conversation D1 + Perceptions + Mémoire DO CreationAgent uniquement — jamais les fichiers importés)
      await Promise.allSettled([
        StudyCloudAPI.deleteAiConversation(convId),
        StudyCloudAPI.clearAiFilePerceptions(currentUserId, { conversationId: convId }),
        purgeCreationAgentConversation(convId),
      ]);
    } catch (err) {
      console.warn('[AssistantChat] Erreur suppression session:', err);
    }
  };

  const handleReaction = async (messageId: string, reaction: 'like' | 'dislike') => {
    setMessages(prev => prev.map(m => {
      if (m.id === messageId) {
        const next = m.reaction === reaction ? null : reaction;
        return { ...m, reaction: next };
      }
      return m;
    }));

    if (currentUserId) {
      await saveAiReaction({
        userId: currentUserId,
        messageId,
        reaction,
      });
    }
  };

  const handleRemoveAttachment = async (res: any) => {
    setAttachedResources?.((prev: any[]) => prev.filter((r: any) => r.id !== res.id));
    const stableId = resolveItemStableFileId(res);
    if (currentConversationId && stableId) {
      syncedAgentFilesRef.current.delete(`${currentConversationId}::${stableId}`);
      await Promise.allSettled([
        removeSessionDocumentFromMemory(currentConversationId, stableId, currentUserId),
        removeFileFromCreationAgent(currentConversationId, stableId),
      ]);
    }
    if (currentUserId && res.id) {
      await removeAiAttachment({
        userId: currentUserId,
        fileId: res.id,
        r2Key: res.r2_key || res.r2Key,
      });
    }
  };

  const handleRemoveSessionDoc = async (doc: ClientSessionDocument) => {
    if (!currentConversationId) return;
    const targetId = doc.fileId || doc.id;
    syncedAgentFilesRef.current.delete(`${currentConversationId}::${targetId}`);
    await Promise.allSettled([
      removeSessionDocumentFromMemory(currentConversationId, targetId, currentUserId),
      removeFileFromCreationAgent(currentConversationId, targetId),
    ]);
    // Si ce document était aussi dans attachedResources, le détacher proprement
    setAttachedResources?.((prev: any[]) =>
      prev.filter((r: any) => resolveItemStableFileId(r) !== targetId && r?.id !== doc.fileId)
    );
  };

  const handleInspectIndividualFile = (fileLike: any) => {
    if (!fileLike) return;
    const targetId = resolveItemStableFileId(fileLike);
    const targetName = String(fileLike.name || fileLike.fileName || fileLike.title || '').toLowerCase();
    // Résoudre l'objet fichier complet depuis studyMenuFiles ou attachedResources si on clique sur une pastille mémoire
    const resolvedFullFile =
      (resolvedActiveItem && resolveItemStableFileId(resolvedActiveItem) === targetId ? resolvedActiveItem : null) ||
      (attachedResources || []).find((r: any) => resolveItemStableFileId(r) === targetId) ||
      (studyMenuFiles || []).find(
        (f: any) =>
          (targetId && (String(f.id) === targetId || resolveItemStableFileId(f) === targetId)) ||
          (targetName && String(f.name || '').toLowerCase() === targetName)
      ) ||
      fileLike;

    if (onPreviewFile && resolvedFullFile) {
      onPreviewFile(resolvedFullFile);
    }
    if (currentConversationId && targetId) {
      setAgentPriorityFileId(targetId);
      if (creationAgentCtrlRef.current?.isConnected()) {
        creationAgentCtrlRef.current.setPriorityFile(targetId).catch(() => {});
      } else {
        setPriorityFileInCreationAgent(currentConversationId, targetId).catch(() => {});
      }
    }
  };

  const handleFastDownloadIndividualFile = async (fileLike: any, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const targetId = resolveItemStableFileId(fileLike);
    const targetName = String(fileLike?.name || fileLike?.fileName || fileLike?.title || 'document');
    const resolvedFull =
      (studyMenuFiles || []).find(
        (f: any) =>
          (targetId && (String(f.id) === targetId || resolveItemStableFileId(f) === targetId)) ||
          String(f.name || '').toLowerCase() === targetName.toLowerCase()
      ) || fileLike;
    setDownloadingFileId(targetId || targetName);
    try {
      await downloadStudyFileFast({
        id: resolvedFull?.id || targetId,
        fileId: targetId,
        name: targetName,
        url: resolvedFull?.url || resolvedFull?.file_url,
        downloadUrl: resolvedFull?.downloadUrl || resolvedFull?.download_url,
        type: resolvedFull?.type || resolvedFull?.mimeType,
        size: resolvedFull?.size || resolvedFull?.sizeBytes,
      });
    } finally {
      setDownloadingFileId(null);
    }
  };

  // Callbacks temps réel du cerveau Cloudflare Agents SDK (`CreationAgentBridge`)
  const handleCreationAgentController = useCallback((ctrl: CreationAgentController | null) => {
    creationAgentCtrlRef.current = ctrl;
  }, []);

  const handleCreationAgentArtifact = useCallback((artifact: CreationAgentArtifact) => {
    if (!artifact || !artifact.id) return;
    if ((artifact as any)?.content?.imageUrl && typeof (artifact as any).content.imageUrl === 'string') {
      const rawImgUrl: string = (artifact as any).content.imageUrl;
      const imgIdx = rawImgUrl.indexOf('/api/images/');
      if (imgIdx >= 0 && !rawImgUrl.includes('?token=')) {
        const imgTok = getStudyCloudSessionToken();
        (artifact as any).content = {
          ...(artifact as any).content,
          imageUrl: `${SANDBOX_WORKER_URL}${rawImgUrl.slice(imgIdx).split('?')[0]}?token=${encodeURIComponent(imgTok || '')}`,
        };
      }
    }
    const convId = artifact.conversationId || currentConversationIdRef.current;
    const newCreation: AiCreation = {
      id: artifact.id,
      userId: currentUserId,
      fileId: activePreviewItem?.id,
      conversationId: convId,
      toolType: artifact.toolType as AiCreationType,
      title: artifact.title || 'Création StudyCloud',
      content: artifact.content,
      sourceFileName: artifact.sourceFileName || resolvedActiveName || undefined,
      createdAt: artifact.createdAt || new Date().toISOString(),
      version: 1,
      status: 'ready',
    };

    try {
      const localConvRaw = safeGetItem(`studycloud_conv_creations_${convId}`);
      const localConvCreas: AiCreation[] = localConvRaw ? JSON.parse(localConvRaw) || [] : [];
      const updatedConvCreas = [newCreation, ...localConvCreas.filter((c) => c.id !== newCreation.id)];
      safeSetItem(`studycloud_conv_creations_${convId}`, JSON.stringify(updatedConvCreas));

      const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
      const currentList = cachedRaw ? JSON.parse(cachedRaw) : [];
      const updatedList = [newCreation, ...(Array.isArray(currentList) ? currentList.filter((c: any) => c.id !== newCreation.id) : [])].slice(0, 50);
      localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedList));
      localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedList));
      localStorage.setItem('studycloud_active_creation', JSON.stringify(newCreation));

      if (currentConversationIdRef.current === convId) {
        setActiveCreation(newCreation);
        setSessionCreations(updatedConvCreas);
      }
    } catch {}

    const creationWithCloudFlag = { ...newCreation, persistedToCloud: true };
    StudyCloudAPI.saveAiCreationRecord({
      id: newCreation.id,
      conversationId: convId,
      type: newCreation.toolType,
      title: newCreation.title,
      content: newCreation.content,
    }).catch(() => {});

    if (currentUserId && currentUserId !== 'default-user') {
      StudyCloudAPI.saveAiContent({
        id: newCreation.id,
        userId: currentUserId,
        fileId: activePreviewItem?.id || null,
        conversationId: convId,
        toolType: newCreation.toolType,
        title: newCreation.title,
        contentJson: newCreation.content,
        sourceFileName: newCreation.sourceFileName,
        isPinned: false,
      })
        .then(() => {
          window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: newCreation.id, creation: creationWithCloudFlag } }));
        })
        .catch(() => {});
    }

    window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', { detail: { creationId: newCreation.id, status: 'ready', creation: creationWithCloudFlag } }));
    window.dispatchEvent(new CustomEvent('ai-creation-ready', { detail: { creation: creationWithCloudFlag } }));
    window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false } }));
  }, [currentUserId, activePreviewItem, resolvedActiveName]);

  const handleCreationAgentStreamUpdate = useCallback((update: {
    conversationId: string;
    text: string;
    toolLabel: string;
    isStreaming: boolean;
    modelName: string;
  }) => {
    const active = activeAgentStreamRef.current;
    if (!active || active.convId !== update.conversationId) return;
    if (update.toolLabel) {
      setAiActivityText(update.toolLabel);
    }
    const cleanedText = stripAiReasoningScratchpad(update.text || '');
    if (cleanedText && currentConversationIdRef.current === update.conversationId) {
      setConversationWaiting(update.conversationId, false);
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === active.aiMsgId
            ? { ...m, text: cleanedText, isStreaming: update.isStreaming, model: update.modelName || m.model }
            : m
        );
        messagesRef.current = next;
        return next;
      });
    }
  }, []);

  const handleCreationAgentTurnFinished = useCallback((payload: {
    conversationId: string;
    outcome: string;
    finalText: string;
    modelName: string;
    truncated?: boolean;
  }) => {
    const active = activeAgentStreamRef.current;
    if (!active || active.convId !== payload.conversationId) return;
    activeAgentStreamRef.current = null;
    delete inFlightConvsRef.current[payload.conversationId];
    setConversationWaiting(payload.conversationId, false);
    setConversationTyping(payload.conversationId, false);
    setRetryingMessageId(null);

    const incomingClean = stripAiReasoningScratchpad(payload.finalText || '').trim();
    const isTruncated = Boolean(payload.truncated);
    let persistedFinal = incomingClean;

    if (currentConversationIdRef.current === payload.conversationId) {
      setMessages((prev) => {
        const next = prev.map((m) => {
          if (m.id !== active.aiMsgId) return m;
          const resolvedText = incomingClean || (m.text || '').trim() || "Je vous écoute.";
          persistedFinal = resolvedText;
          return { ...m, text: resolvedText, isStreaming: false, isError: false, model: payload.modelName || m.model, truncated: isTruncated };
        });
        messagesRef.current = next;
        safeSetItem(`studycloud_conv_msgs_${payload.conversationId}`, JSON.stringify(next));
        return next;
      });
    }

    if (persistedFinal) {
      StudyCloudAPI.saveAiMessage({
        id: active.aiMsgId,
        conversationId: payload.conversationId,
        role: 'assistant',
        content: persistedFinal,
        created_at: new Date().toISOString(),
      }).catch(() => {});
    }

    if (currentUserId && currentUserId !== 'default-user') {
      getUserAiCreditsLive(currentUserId).catch(() => {});
    }
  }, [currentUserId]);

  const handleCreationAgentFilesState = useCallback((files: CreationAgentFileSummary[], priorityId: string | null) => {
    const safeFiles = Array.isArray(files) ? files : [];
    setCreationAgentFiles(safeFiles);
    const effectivePrio =
      priorityId ||
      safeFiles.find((f) => f.isPriority)?.fileId ||
      (safeFiles.length > 0 ? safeFiles[safeFiles.length - 1].fileId : null);
    setAgentPriorityFileId(effectivePrio || null);
    const convId = currentConversationIdRef.current;
    if (convId && safeFiles.length > 0) {
      hydrateSessionDocumentsFromAgent(convId, safeFiles, effectivePrio);
    }
  }, []);

  const handleSelectPriorityLinkedFile = useCallback((f: { fileId: string; fileName: string }) => {
    const convId = currentConversationIdRef.current;
    if (!convId || !f?.fileId) return;
    userExplicitlyClearedPrimaryRef.current = false;
    setAgentPriorityFileId(f.fileId);
    setPrioritySessionFileId(convId, f.fileId);
    if (creationAgentCtrlRef.current?.isConnected()) {
      creationAgentCtrlRef.current.setPriorityFile(f.fileId).catch(() => {});
    } else if (currentUserId && currentUserId !== 'default-user') {
      setPriorityFileInCreationAgent(convId, f.fileId).catch(() => {});
    }
    if (currentUserId && currentUserId !== 'default-user') {
      syncSelectionToServer(convId, currentUserId, [f.fileId]).catch(() => {});
    }
    const matchedStudyFile = (studyMenuFiles || []).find(
      (sf: any) =>
        String(sf?.id || '') === f.fileId ||
        String(sf?.name || '').trim().toLowerCase() === String(f.fileName || '').trim().toLowerCase()
    );
    if (matchedStudyFile && onPreviewFile) {
      onPreviewFile(matchedStudyFile);
    }
  }, [currentUserId, studyMenuFiles, onPreviewFile]);

  const handleCreationAgentError = useCallback((errMsg: string) => {
    const active = activeAgentStreamRef.current;
    if (!active) return;
    activeAgentStreamRef.current = null;
    delete inFlightConvsRef.current[active.convId];
    setConversationWaiting(active.convId, false);
    setConversationTyping(active.convId, false);
    if (currentConversationIdRef.current === active.convId) {
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === active.aiMsgId
            ? {
                ...m,
                text: errMsg || "Erreur de connexion avec l'agent. Réessayez.",
                isStreaming: false,
                isError: true,
                retryPrompt: active.userText,
              }
            : m
        );
        messagesRef.current = next;
        safeSetItem(`studycloud_conv_msgs_${active.convId}`, JSON.stringify(next));
        return next;
      });
    }
  }, []);

  /**
   * Exécuteur de tâche de création en arrière-plan
   * Appelé par le gestionnaire de file d'attente aiBackgroundManager (Max 3 requêtes en simultané)
   */
  const executeCreationApiCall = async (params: {
    userText: string;
    targetConvId: string;
    targetUserId: string;
    explicitToolType: AiCreationType;
    mainDocName: string;
    creationId: string;
    creationTitle: string;
    allDocs: any[];
    messages: Message[];
    selectedModel: string;
    availableModels: any[];
    currentConversationId: string;
    sessionCreations: AiCreation[];
    resolvedActiveItem: any;
    attachedResources: any[];
    activePreviewItem: any;
    currentModelDisplay: string;
    activeDocumentInfo?: any;
    activeImageInfo?: any;
    activeAudioInfo?: { audioBase64: string; mimeType: string } | null;
    activeVideoInfo?: { videoBase64?: string; videoFrames: Array<{ base64: string; mimeType: string; timestamp: number }>; mimeType: string } | null;
    sourceMode?: 'file' | 'custom';
    userPrompt?: string;
    customImageBase64?: string;
    explicitTargetOnly?: boolean;
  }): Promise<{ response?: string; creation?: any; async?: boolean; status?: string }> => {
    let activeImageInfo: { base64: string; mimeType: string } | null = params.activeImageInfo || null;
    let activeAudioInfo: { audioBase64: string; mimeType: string } | null = params.activeAudioInfo || null;
    let activeVideoInfo: { videoBase64?: string; videoFrames: Array<{ base64: string; mimeType: string; timestamp: number }>; mimeType: string } | null = params.activeVideoInfo || null;
    let activeDocumentInfo: {
      textContent: string;
      documentBase64?: string;
      documentMimeType?: string;
      documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
      fileName?: string;
    } | null = params.activeDocumentInfo || null;

    aiBackgroundManager.reportProgress(params.creationId, {
      stage: 1,
      progressPercent: 14,
      progressText: 'Analyse du sujet et lecture des documents sources…',
    });

    if (!activeDocumentInfo && !activeImageInfo && !activeAudioInfo && !activeVideoInfo) {
      if (params.resolvedActiveItem && (params.resolvedActiveItem.name || params.resolvedActiveItem.title || params.resolvedActiveItem.fileName)) {
        if (isVideoItem(params.resolvedActiveItem)) {
          activeVideoInfo = await extractVideoContentFromItem(params.resolvedActiveItem);
        } else if (isAudioItem(params.resolvedActiveItem)) {
          activeAudioInfo = await extractAudioContentFromItem(params.resolvedActiveItem);
        } else if (isDocumentItem(params.resolvedActiveItem)) {
          (params.resolvedActiveItem as any)._needsCanvas = true;
          activeDocumentInfo = await extractDocumentDetails(params.resolvedActiveItem);
        } else {
          activeImageInfo = await extractImageBase64FromItem(params.resolvedActiveItem);
        }
      }

      if (Array.isArray(params.attachedResources)) {
        for (const res of params.attachedResources) {
          if (!activeVideoInfo && isVideoItem(res)) {
            activeVideoInfo = await extractVideoContentFromItem(res);
          } else if (!activeAudioInfo && isAudioItem(res)) {
            activeAudioInfo = await extractAudioContentFromItem(res);
          } else if (!activeDocumentInfo && isDocumentItem(res)) {
            (res as any)._needsCanvas = true;
            activeDocumentInfo = await extractDocumentDetails(res);
          } else if (!isVideoItem(res) && !isAudioItem(res) && !isDocumentItem(res)) {
            const extraImg = await extractImageBase64FromItem(res);
            if (extraImg?.base64) {
              if (!activeImageInfo) {
                activeImageInfo = extraImg;
              } else {
                const existingDocImgs = activeDocumentInfo?.documentImages || [];
                activeDocumentInfo = {
                  textContent: activeDocumentInfo?.textContent || '',
                  ...(activeDocumentInfo || {}),
                  documentImages: [
                    ...existingDocImgs,
                    {
                      base64: extraImg.base64,
                      mimeType: extraImg.mimeType,
                      name: res.name || res.title || res.fileName || 'Image jointe 2',
                    },
                  ],
                };
              }
            }
          }
        }
      }
    }

    const agentMediaSig = computeActiveMediaSignature(params.resolvedActiveItem, params.attachedResources || []);
    const agentPerception = (agentMediaSig ? cachedPerceptionReportsRef.current[agentMediaSig] : '') || '';

    // Collecte textuelle ET visuelle exhaustive de tous les documents disponibles (principal, ressources jointes, allDocs)
    const collectedDocsList: Array<{ name: string; text: string }> = [];
    const collectedCreationImages: Array<{ base64: string; mimeType: string; name?: string }> = [];
    const pushDocImages = (imgs?: Array<{ base64: string; mimeType: string; name?: string }>) => {
      if (!Array.isArray(imgs)) return;
      for (const img of imgs) {
        if (collectedCreationImages.length >= 8) break;
        if (img?.base64 && img.base64.length > 50 && !collectedCreationImages.some((x) => x.base64.slice(0, 120) === img.base64.slice(0, 120))) {
          collectedCreationImages.push(img);
        }
      }
    };

    if (activeDocumentInfo?.textContent && !isPlaceholderExtractedText(activeDocumentInfo.textContent)) {
      collectedDocsList.push({
        name: activeDocumentInfo.fileName || params.mainDocName || 'Document Principal',
        text: activeDocumentInfo.textContent.trim()
      });
    }
    pushDocImages(activeDocumentInfo?.documentImages);

    if (Array.isArray(params.attachedResources)) {
      for (const res of params.attachedResources) {
        if (isDocumentItem(res)) {
          try {
            (res as any)._needsCanvas = true;
            const extraDoc = await extractDocumentDetails(res);
            pushDocImages(extraDoc?.documentImages);
            if (extraDoc?.textContent && !isPlaceholderExtractedText(extraDoc.textContent)) {
              const docName = res.name || res.title || res.fileName || 'Ressource jointe';
              if (!collectedDocsList.some(d => d.text.slice(0, 200) === extraDoc.textContent.trim().slice(0, 200))) {
                collectedDocsList.push({ name: docName, text: extraDoc.textContent.trim() });
              }
            }
          } catch (e) {
            console.warn('[executeCreationApiCall] Erreur extraction ressource jointe:', e);
          }
        }
      }
    }

    if (Array.isArray(params.allDocs)) {
      for (const doc of params.allDocs) {
        if (isDocumentItem(doc)) {
          try {
            (doc as any)._needsCanvas = true;
            const extraDoc = await extractDocumentDetails(doc);
            pushDocImages(extraDoc?.documentImages);
            if (extraDoc?.textContent && !isPlaceholderExtractedText(extraDoc.textContent)) {
              const docName = doc.name || doc.title || doc.fileName || 'Document de la session';
              if (!collectedDocsList.some(d => d.text.slice(0, 200) === extraDoc.textContent.trim().slice(0, 200))) {
                collectedDocsList.push({ name: docName, text: extraDoc.textContent.trim() });
              }
            }
          } catch (e) {
            console.warn('[executeCreationApiCall] Erreur extraction allDocs:', e);
          }
        }
      }
    }

    // Si l'utilisateur a ciblé explicitement un fichier de la conversation (ou en mode création directe sur le fichier principal) :
    // récupérer son texte intégral depuis le cache RAM -> CreationAgent DO SQLite -> studyMenuFiles -> perception D1, SANS mélanger les autres fichiers !
    if (params.explicitTargetOnly || collectedDocsList.length === 0) {
      const fallbackPrimary = primaryLinkedConversationFile || null;
      const targetItem = params.resolvedActiveItem || (Array.isArray(params.allDocs) ? params.allDocs[0] : null) || fallbackPrimary;
      const targetFileId = targetItem ? resolveItemStableFileId(targetItem) : '';
      const targetFileName = String(targetItem?.name || targetItem?.title || targetItem?.fileName || params.mainDocName || 'Document ciblé').trim();
      if (collectedDocsList.length === 0 && (targetFileId || targetFileName)) {
        let targetText =
          (params.targetConvId && targetFileId
            ? getCachedSessionExtractedText(params.targetConvId, targetFileId)
            : '') || '';

        if ((!targetText || targetText.trim().length < 40) && params.targetConvId && targetFileId) {
          try {
            const agentFile = await getCreationAgentFileText(params.targetConvId, targetFileId);
            if (agentFile?.found && typeof agentFile.content === 'string' && agentFile.content.trim().length >= 20) {
              targetText = agentFile.content.trim();
              setCachedSessionExtractedText(params.targetConvId, targetFileId, targetText);
            }
          } catch {}
        }

        if (!targetText || targetText.trim().length < 40) {
          const matchedStudyFile = (studyMenuFiles || []).find(
            (f: any) =>
              (targetFileId && String(f?.id || '') === String(targetFileId)) ||
              String(f?.name || '').trim().toLowerCase() === targetFileName.toLowerCase()
          );
          if (matchedStudyFile) {
            try {
              const extracted = await extractDocumentDetails(matchedStudyFile);
              pushDocImages(extracted?.documentImages);
              if (extracted?.textContent && !isPlaceholderExtractedText(extracted.textContent)) {
                targetText = extracted.textContent.trim();
                if (params.targetConvId && targetFileId) {
                  setCachedSessionExtractedText(params.targetConvId, targetFileId, targetText);
                }
              }
            } catch {}
          }
        }

        if ((!targetText || targetText.trim().length < 40) && params.targetUserId && params.targetUserId !== 'default-user' && targetFileName) {
          try {
            const pText = await StudyCloudAPI.getAiFilePerception(params.targetUserId, targetFileName);
            if (typeof pText === 'string' && pText.trim().length > 40) {
              targetText = pText.trim();
            }
          } catch {}
        }

        if (targetText && targetText.trim().length >= 20) {
          collectedDocsList.push({ name: targetFileName, text: targetText.trim() });
        }
      }
    }
    if (!params.explicitTargetOnly && collectedDocsList.length === 0 && Array.isArray(sessionDocs) && sessionDocs.length > 0) {
      // Collecte de repli des fichiers actuellement sélectionnés / en mémoire (le plus récent en priorité)
      const selectedOnly = sessionDocs.filter((d) => d.isSelected);
      const docsToCollect = (selectedOnly.length > 0 ? selectedOnly : sessionDocs.slice(-MAX_CONVERSATION_ATTACHED_FILES)).slice().reverse();
      for (const sDoc of docsToCollect) {
        if (!sDoc?.fileId && !sDoc?.fileName) continue;
        const sName = String(sDoc.fileName || 'Document en mémoire').trim();
        const alreadyNamed = collectedDocsList.some(
          (d) => d.name.toLowerCase() === sName.toLowerCase()
        );
        if (alreadyNamed) continue;

        let memText =
          (params.targetConvId && sDoc.fileId
            ? getCachedSessionExtractedText(params.targetConvId, sDoc.fileId)
            : '') || '';

        if ((!memText || memText.trim().length < 40) && params.targetConvId && sDoc.fileId) {
          try {
            const agentFile = await getCreationAgentFileText(params.targetConvId, sDoc.fileId);
            if (agentFile?.found && typeof agentFile.content === 'string' && agentFile.content.trim().length >= 20) {
              memText = agentFile.content.trim();
            }
          } catch {}
        }

        if (!memText || memText.trim().length < 40) {
          const matchedStudyFile = (studyMenuFiles || []).find(
            (f: any) =>
              (sDoc.fileId && String(f?.id || '') === String(sDoc.fileId)) ||
              String(f?.name || '').toLowerCase() === sName.toLowerCase()
          );
          const extractTarget = matchedStudyFile || {
            id: sDoc.fileId,
            name: sName,
            mimeType: sDoc.mimeType,
            type: sDoc.mimeType,
            r2Key: (sDoc as any).r2Key,
            url: (sDoc as any).url,
          };
          try {
            const extracted = await extractDocumentDetails(extractTarget);
            pushDocImages(extracted?.documentImages);
            if (extracted?.textContent && !isPlaceholderExtractedText(extracted.textContent)) {
              memText = extracted.textContent.trim();
            }
          } catch {}
        }

        if ((!memText || memText.trim().length < 40) && params.targetUserId && params.targetUserId !== 'default-user') {
          try {
            const pText = await StudyCloudAPI.getAiFilePerception(params.targetUserId, sName);
            if (typeof pText === 'string' && pText.trim().length > 40) {
              memText = pText.trim();
            }
          } catch {}
        }

        if (memText && memText.trim().length >= 20) {
          const cleanMem = memText.trim();
          if (!collectedDocsList.some((d) => d.text.slice(0, 200) === cleanMem.slice(0, 200))) {
            collectedDocsList.push({ name: sName, text: cleanMem });
          }
        }
      }
    }

    let resolvedAttachedText = '';
    if (collectedDocsList.length >= 1) {
      resolvedAttachedText = mergeDocumentsEqually(collectedDocsList, 120_000);
    } else {
      resolvedAttachedText =
        (agentMediaSig ? cachedDocumentTextRef.current[agentMediaSig] : '') ||
        (params.resolvedActiveItem as any)?.content ||
        (params.resolvedActiveItem as any)?.text ||
        (params.resolvedActiveItem as any)?.rawText ||
        '';
    }

    // Extraction live ciblée si la création porte sur une page précise (mentionnée dans la demande ou dans l'échange chat juste avant)
    try {
      const promptPageMatch = String(params.userText || '').match(
        /\b(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(?:n[°o]\s*)?(\d{1,3})\b/i
      );
      const recentHistoryJoined = Array.isArray(params.messages)
        ? params.messages
            .slice(-5, -1)
            .map((m) => String((m as any)?.text || (m as any)?.content || ''))
            .join('\n')
        : '';
      const historyPageMatch = !promptPageMatch
        ? recentHistoryJoined.match(/\b(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(?:n[°o]\s*)?(\d{1,3})\b/i)
        : null;
      const targetCreationPageNum = Number(promptPageMatch?.[1] || historyPageMatch?.[1] || 0);
      if (targetCreationPageNum >= 1 && targetCreationPageNum <= 5000) {
        const rawCandidate =
          params.resolvedActiveItem ||
          (Array.isArray(params.allDocs) ? params.allDocs[0] : null) ||
          primaryLinkedConversationFile ||
          null;
        const matchedStudyCandidate = rawCandidate
          ? (studyMenuFiles || []).find(
              (f: any) =>
                String(f?.id || '') === String(resolveItemStableFileId(rawCandidate) || (rawCandidate as any)?.fileId || (rawCandidate as any)?.id || '') ||
                String(f?.name || '').toLowerCase() === String((rawCandidate as any)?.name || (rawCandidate as any)?.fileName || '').toLowerCase()
            )
          : null;
        const pageCandidate = matchedStudyCandidate || rawCandidate;
        if (pageCandidate) {
          const livePage = await extractSinglePdfPageOnDemand(pageCandidate, targetCreationPageNum, {
            includeImage: false,
          }).catch(() => null);
          if (livePage?.text && livePage.text.trim().length >= 20) {
            const pageHeader = `[🎯 CONTENU EXACT DE LA PAGE ${livePage.page}/${livePage.totalPages} CIBLÉE PAR L'ÉTUDIANT — CONCENTRE LE SUJET ET LES CALCULS SUR CETTE PAGE]\n[--- Page ${livePage.page} ---]\n${livePage.text.trim().slice(0, 22_000)}`;
            resolvedAttachedText = resolvedAttachedText
              ? `${pageHeader}\n\n${resolvedAttachedText}`.slice(0, 130_000)
              : pageHeader;
          }
        }
      }
    } catch {}

    // --- Créations IMAGE / INFOGRAPHIE-IMAGE / RETOUCHE PHOTO ---
    // Même circuit agent que les autres créations (même tâche en arrière-plan,
    // même enregistrement lié compte+conversation, même ID de tâche pour que
    // le menu remplace l'élément « en cours »), mais le rendu est une IMAGE
    // générée après analyse du document par le modèle sélectionné. Sans
    // fichier inclus ni sujet précis : on demande d'abord, jamais de
    // génération au hasard (le nom de fichier seul n'est pas un sujet).
    const rawExplicitType = String((params.explicitToolType as any) || '').replace(/_/g, '-');
    if (rawExplicitType === 'image-generation' || rawExplicitType === 'infographie-image' || rawExplicitType === 'image-enhance') {
      const resolvedAccountUserId =
        (params.targetUserId && params.targetUserId !== 'default-user' ? params.targetUserId : '') ||
        getCurrentUserId() ||
        safeGetItem('studycloud_user_id', '') ||
        safeGetItem('unifolder_user_id', '');

      const finishImageBranchCreation = async (content: any, title: string) => {
        aiBackgroundManager.reportProgress(params.creationId, {
          stage: 4,
          progressPercent: 97,
          progressText: 'Finalisation et enregistrement…',
        });
        const branchCreation: AiCreation = {
          id: params.creationId,
          userId: resolvedAccountUserId || params.targetUserId,
          fileId: params.sourceMode === 'custom' ? undefined : params.activePreviewItem?.id,
          conversationId: params.targetConvId,
          toolType: rawExplicitType as any,
          title,
          content,
          sourceFileName: params.sourceMode === 'custom' ? undefined : params.mainDocName,
          createdAt: new Date().toISOString(),
          version: 1,
          status: 'ready',
        };
        try {
          const localConvCreasRaw = safeGetItem(`studycloud_conv_creations_${params.targetConvId}`);
          let localConvCreas: AiCreation[] = [];
          if (localConvCreasRaw) {
            try { localConvCreas = JSON.parse(localConvCreasRaw) || []; } catch { }
          }
          safeSetItem(`studycloud_conv_creations_${params.targetConvId}`, JSON.stringify([branchCreation, ...localConvCreas.filter(c => c.id !== branchCreation.id)]));
          const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
          let currentList = cachedRaw ? JSON.parse(cachedRaw) : [];
          if (!Array.isArray(currentList)) currentList = [];
          const updatedList = [branchCreation, ...currentList.filter((c: any) => c.id !== branchCreation.id)].slice(0, 50);
          localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedList));
          localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedList));
        } catch { }
        const branchWithMeta = { ...branchCreation, persistedToCloud: true } as AiCreation & { persistedToCloud?: boolean };
        StudyCloudAPI.saveAiCreationRecord({
          id: branchCreation.id,
          conversationId: params.targetConvId,
          type: rawExplicitType,
          title,
          content,
        }).catch(() => { });
        if (resolvedAccountUserId && resolvedAccountUserId !== 'default-user') {
          await StudyCloudAPI.saveAiContent({
            id: branchCreation.id,
            userId: resolvedAccountUserId,
            fileId: params.sourceMode === 'custom' ? null : params.activePreviewItem?.id || null,
            conversationId: params.targetConvId,
            toolType: rawExplicitType,
            title,
            contentJson: content,
            sourceFileName: params.sourceMode === 'custom' ? undefined : params.mainDocName || undefined,
            isPinned: false,
          }).catch(() => { });
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: branchCreation.id, creation: branchWithMeta } }));
          window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', { detail: { creationId: branchCreation.id, status: 'ready', creation: branchWithMeta } }));
          window.dispatchEvent(new CustomEvent('ai-creation-ready', { detail: { creation: branchWithMeta } }));
        }
        return { response: 'Création terminée', creation: branchWithMeta };
      };

      if (rawExplicitType === 'image-enhance') {
        const isImgCandidate = (d: any) => {
          if (!d) return false;
          const mime = String(d.mimeType || d.type || '').toLowerCase();
          const name = String(d.fileName || d.name || d.title || '').toLowerCase();
          if (mime.includes('svg') || /\.svg$/i.test(name)) return false;
          return Boolean(
            (mime.startsWith('image/') && !mime.includes('svg')) ||
              /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(name)
          );
        };
        let enhanceSourceB64 = params.customImageBase64 || activeImageInfo?.base64 || '';
        if (!enhanceSourceB64) {
          const candidates: any[] = [
            params.resolvedActiveItem,
            params.activePreviewItem,
            ...(Array.isArray(params.attachedResources) ? params.attachedResources : []),
            ...(Array.isArray(sessionDocs) ? sessionDocs : []),
            ...(Array.isArray(studyMenuFiles)
              ? studyMenuFiles.filter(
                  (f: any) =>
                    isImgCandidate(f) &&
                    (!params.mainDocName ||
                      String(f?.name || '').toLowerCase() === String(params.mainDocName || '').toLowerCase())
                )
              : []),
          ].filter(isImgCandidate);
          for (const candidate of candidates) {
            const matchedStudy = (studyMenuFiles || []).find(
              (f: any) =>
                (candidate?.fileId && String(f?.id || '') === String(candidate.fileId)) ||
                (candidate?.id && String(f?.id || '') === String(candidate.id)) ||
                String(f?.name || '').toLowerCase() === String(candidate?.fileName || candidate?.name || '').toLowerCase()
            );
            const resolved = await resolveImageBase64(matchedStudy || candidate).catch(() => '');
            if (resolved && isValidRasterImageBase64(resolved)) {
              enhanceSourceB64 = resolved;
              break;
            }
          }
        }
        if (!enhanceSourceB64) {
          throw new Error("Pour améliorer une photo, sélectionnez d'abord une vraie image (JPG, PNG ou WebP) dans l'écran de vérification.");
        }
        if (!isValidRasterImageBase64(enhanceSourceB64)) {
          throw new Error("Fichier non compatible : l'amélioration de photo accepte uniquement une vraie image (JPG, PNG, WebP, GIF ou BMP).");
        }
        aiBackgroundManager.reportProgress(params.creationId, {
          stage: 2,
          progressPercent: 34,
          progressText: 'Préparation de la photo pour retouche HD…',
        });
        const enhancedUrl = await generateStudyImage({
          prompt: params.userText,
          mode: 'enhance',
          imageBase64: enhanceSourceB64,
          creationId: params.creationId,
        });
        return await finishImageBranchCreation(
          { imageUrl: stripSandboxImageToken(enhancedUrl), prompt: params.userText, kind: 'enhance' },
          'Photo retouchée HD'
        );
      }

      const isCustomFreeMode = params.sourceMode === 'custom';
      const docTextForImage = isCustomFreeMode ? '' : (resolvedAttachedText || '').trim();
      const subjectMatch = String(params.userText || '').match(/Sujet\s*:\s*([\s\S]+)/i);
      const explicitSubject = (subjectMatch?.[1] || '').trim();
      const freeUserDescription = (
        explicitSubject ||
        String(params.userText || '')
          .replace(/^Cr[ée]e\s+une?\s+(?:image|infographie(?:\s+EN\s+IMAGE)?)\.?\s*/i, '')
          .trim()
      ).trim();
      const hasAnyKnownFileName = !isCustomFreeMode && Boolean(
        collectedDocsList.length > 0 ||
          (sessionDocs && sessionDocs.length > 0) ||
          (params.mainDocName && params.mainDocName.trim())
      );
      const isFilenameOnlySubject = isCustomFreeMode
        ? freeUserDescription.length < 2
        : !explicitSubject ||
          (Boolean(params.mainDocName) && explicitSubject === params.mainDocName) ||
          /^DOC-/i.test(explicitSubject);
      if (isCustomFreeMode ? freeUserDescription.length < 2 : !docTextForImage && isFilenameOnlySubject && !hasAnyKnownFileName) {
        throw new Error(
          rawExplicitType === 'infographie-image'
            ? "Avant de créer l'infographie, sélectionnez d'abord votre document de cours ou précisez le sujet exact dans l'écran de vérification."
            : "Avant de générer l'image, décrivez précisément le sujet souhaité dans l'écran de vérification."
        );
      }

      // ------------------------------------------------------------------
      // BRANCHE MAÎTRE : GRANDE AFFICHE D'INFOGRAPHIE ILLUSTRÉE (IMAGE HD)
      // Lit TOUS les fichiers du cours (ou le sujet libre vérifié), nettoie
      // les marqueurs de pages PDF, puis génère UNE VRAIE grande affiche HD
      // 1024×1408 sur Cloudflare Workers AI (Lucid Origin / FLUX.2).
      // ------------------------------------------------------------------
      if (rawExplicitType === 'infographie-image') {
        const allFileNames = isCustomFreeMode
          ? []
          : Array.from(
              new Set(
                [
                  ...collectedDocsList.map((d) => d.name),
                  ...(sessionDocs || []).map((d) => d.fileName),
                  params.mainDocName,
                ].filter((n): n is string => Boolean(n && String(n).trim()))
              )
            );

        const stripPdfPageMarkers = (raw: string): string =>
          String(raw || '')
            .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, '\n')
            .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, ' ')
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const sampleDocSpan = (raw: string, budget: number): string => {
          const clean = stripPdfPageMarkers(raw);
          if (clean.length <= budget) return clean;
          const head = Math.floor(budget * 0.42);
          const mid = Math.floor(budget * 0.32);
          const tail = budget - head - mid;
          const midStart = Math.max(head, Math.floor((clean.length - mid) / 2));
          const tailStart = Math.max(midStart + mid, clean.length - tail);
          return `${clean.slice(0, head)}\n\n[... SUITE DU COURS ...]\n\n${clean.slice(midStart, midStart + mid)}\n\n[... FIN DU COURS ...]\n\n${clean.slice(tailStart)}`;
        };

        let multiFileContext = '';
        if (!isCustomFreeMode) {
          if (collectedDocsList.length > 1) {
            multiFileContext = mergeDocumentsEqually(
              collectedDocsList.map((d) => ({ name: d.name, text: stripPdfPageMarkers(d.text) })),
              40_000
            );
          } else {
            multiFileContext = sampleDocSpan(docTextForImage, 32_000);
          }
        }

        const subjectForPoster =
          explicitSubject && (!isFilenameOnlySubject || isCustomFreeMode)
            ? explicitSubject
            : allFileNames[0] || params.mainDocName || params.creationTitle || 'Infographie du cours';

        aiBackgroundManager.reportProgress(params.creationId, {
          stage: 1,
          progressPercent: 20,
          progressText: 'Analyse approfondie du cours et des illustrations…',
        });
        const poster = await generateStudyInfographicPoster({
          prompt: subjectForPoster,
          context: multiFileContext || undefined,
          images: !isCustomFreeMode && collectedCreationImages.length > 0 ? collectedCreationImages.slice(0, 3) : undefined,
          creationId: params.creationId,
        });

        const cleanFallbackTitle = String(
          poster.title ||
            (explicitSubject && (!isFilenameOnlySubject || isCustomFreeMode) ? explicitSubject : '') ||
            (allFileNames[0] && !/^DOC-\d/i.test(allFileNames[0])
              ? allFileNames[0].replace(/\.[a-z0-9]{1,6}$/i, '')
              : '') ||
            'Infographie du cours'
        )
          .trim()
          .slice(0, 140);

        return await finishImageBranchCreation(
          {
            imageUrl: poster.url,
            kind: 'infographic',
            posterOnly: true,
            sourceFiles: allFileNames,
            modelUsed: poster.modelUsed,
          },
          cleanFallbackTitle
        );
      }

      // ------------------------------------------------------------------
      // BRANCHE IMAGE SIMPLE (image-generation : Création libre uniquement)
      // ------------------------------------------------------------------
      const cleanImageInstructionWrapper = (raw: string): string =>
        String(raw || '')
          .replace(/^Cr[ée]e\s+une?\s+image(?:\s+fid[èe]le\s+au\s+fichier\s+[«"].*?[»"])?\.?\s*/i, '')
          .replace(/^(?:G[ée]n[èe]re|Fais(?:-moi)?|Dessine|Cr[ée]er?)\s+une?\s+(?:image|photo|illustration)(?:\s+(?:de|du|des|sur|d['’]))?\s*/i, '')
          .replace(/^Sujet\s*:\s*/i, '')
          .trim();

      const explicitUserPromptParam = String(params.userPrompt || '').trim();
      const exactUserImageDesc = (
        explicitUserPromptParam ||
        (explicitSubject && !isFilenameOnlySubject ? explicitSubject : '') ||
        cleanImageInstructionWrapper(freeUserDescription || params.userText || '')
      ).trim();

      if (exactUserImageDesc.length < 2) {
        throw new Error("Décrivez précisément l'image souhaitée en création libre.");
      }

      const branchTitle = (exactUserImageDesc || params.creationTitle || 'Image IA').slice(0, 120);
      const imagePrompt = `${exactUserImageDesc}. High quality, crisp professional visual composition, vibrant natural lighting, rich details, no watermark.`;

      aiBackgroundManager.reportProgress(params.creationId, {
        stage: 2,
        progressPercent: 38,
        progressText: 'Préparation de la scène visuelle…',
      });
      const generatedUrl = await generateStudyImage({
        prompt: imagePrompt,
        kind: 'image',
        creationId: params.creationId,
      });
      return await finishImageBranchCreation(
        { imageUrl: stripSandboxImageToken(generatedUrl), prompt: imagePrompt, kind: 'image' },
        branchTitle
      );
    }

    const getAgentRoleDescription = (type: string): string => {
      switch (type) {
        case 'resume':
          return "Tu es le Sous-Agent Spécialiste de la Synthèse et des Fiches de Révision Masterclass. Ton rôle exclusif est d'analyser l'intégralité du document joint et de rédiger une fiche de révision d'une richesse exceptionnelle : toutes les définitions, toutes les formules avec \\dfrac{}{} et étapes de démonstration, la logique profonde et toutes les zones d'ombre éclaircies.";
        case 'questionnaire':
        case 'questionnaire-test':
          return "Tu es le Sous-Agent Spécialiste de la Docimologie et des Évaluations Formatives (QCM). Ton rôle exclusif est de créer 15 à 18 questions d'excellence couvrant tout le document (concepts, formules canoniques en LaTeX, logique, zones d'ombre et calculs de TD) avec des explications détaillées.";
        case 'vrai-ou-faux':
        case 'vrai-ou-faux-test':
          return "Tu es le Sous-Agent Spécialiste de l'Analyse Critique et des Épreuves Vrai/Faux. Ton rôle exclusif est de tester la précision conceptuelle de l'étudiant sur toutes les subtilités, conditions de validité, formules et zones d'ombre du document.";
        case 'carte-mentale':
        case 'carte-mentale-2':
          return "Tu es le Sous-Agent Cartographe Conceptuel. Ton rôle exclusif est de décomposer l'intégralité du cours et de ses TD en une arborescence profonde à 4 paliers avec toutes les formules en LaTeX, la logique et les zones d'ombre.";
        case 'carte-memoire':
          return "Tu es le Sous-Agent Spécialiste de la Mémorisation Active et Répétition Espacée. Ton rôle exclusif est de fabriquer 15 à 20 cartes mémoires (flashcards) ultra-riches couvrant toutes les définitions, formules, démonstrations et zones d'ombre du document.";
        case 'devoir-complet':
          return "Tu es le Sous-Agent Concepteur d'Épreuves d'Examen et Concours. Ton rôle exclusif est de rédiger un devoir complet sur 20 points exploitant tout le document et ses TD, avec corrigé type démontré pas à pas.";
        case 'exercices-ecrits':
          return "Tu es le Sous-Agent Rédacteur d'Exercices d'Application. Ton rôle exclusif est de concevoir 8 à 10 exercices progressifs sur 20 points basés sur le cours et les TD du document avec solutions démontrées étape par étape.";
        case 'infographie':
          return "Tu es le Sous-Agent Infographiste Pédagogique. Ton rôle exclusif est de structurer toutes les notions, formules, étapes logiques et zones d'ombre du document sous forme de tableau de bord visuel complet.";
        case 'pdf':
          return "Tu es le Sous-Agent Rédacteur Académique. Ton rôle exclusif est de rédiger un polycopié complet, structuré et approfondi couvrant tout le document et prêt pour l'exportation PDF.";
        default:
          return `Tu es le Sous-Agent Pédagogique Spécialisé pour le support "${type}".`;
      }
    };

    const normTypeEarly = normalizeCreationType(params.explicitToolType);
    const activeChatLangCode = safeGetItem('studycloud_chat_language', 'fr');
    const activeCreationLang = SUPPORTED_CHAT_LANGUAGES.find(l => l.code === activeChatLangCode) || SUPPORTED_CHAT_LANGUAGES[0];

    // Mémoire compacte des créations déjà enregistrées dans cette conversation (anti-répétition uniquement).
    // Source unique côté serveur : on n'envoie PLUS de méga-prompt ni de copie en double du document dans messages[0]
    // -> -65 % de jetons d'entrée, zéro contradiction JSON vs Tool-Calling !
    let relevantCreations: AiCreation[] = Array.isArray(params.sessionCreations) ? [...params.sessionCreations] : [];
    try {
      const seenIds = new Set(relevantCreations.map((c: any) => c?.id).filter(Boolean));
      const rawLocal = safeGetItem(`studycloud_conv_creations_${params.targetConvId}`);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && (!item.id || !seenIds.has(item.id))) {
              if (item.id) seenIds.add(item.id);
              relevantCreations.push(item);
            }
          }
        }
      }
      // Inclure aussi les créations récentes sur le même document ou du même format depuis le cache global (anti-répétition inter-sessions)
      const globalSavedRaw = safeGetItem('studycloud_saved_creations_cache');
      if (globalSavedRaw) {
        const parsedGlobal = JSON.parse(globalSavedRaw);
        if (Array.isArray(parsedGlobal)) {
          const normDoc = (params.mainDocName || '').trim().toLowerCase();
          for (const item of parsedGlobal) {
            if (!item || (item.id && seenIds.has(item.id))) continue;
            const sameDoc = normDoc && String(item.sourceFileName || '').trim().toLowerCase() === normDoc;
            const sameType = normalizeCreationType(item.toolType || item.type) === normTypeEarly;
            if (sameDoc || (sameType && !normDoc)) {
              if (item.id) seenIds.add(item.id);
              relevantCreations.push(item);
            }
          }
        }
      }
    } catch { }

    let compactSessionMemory = '';
    if (relevantCreations && relevantCreations.length > 0) {
      // Prioriser les créations du même format en tête pour maximiser la diversité
      const prioritized = [...relevantCreations].sort((a: any, b: any) => {
        const aSame = normalizeCreationType(a?.toolType || a?.type) === normTypeEarly ? 0 : 1;
        const bSame = normalizeCreationType(b?.toolType || b?.type) === normTypeEarly ? 0 : 1;
        return aSame - bSame;
      });
      const formattedCreationsContext = formatCreationsSummaryForPrompt(prioritized);
      compactSessionMemory = `[MÉMOIRE DES CRÉATIONS DÉJÀ GÉNÉRÉES — ANTI-RÉPÉTITION STRICTE] :
${formattedCreationsContext}

DIRECTIVES STRICTES DE VARIÉTÉ ET NON-RÉPÉTITION :
- Interdiction formelle de répéter ou simplement reformuler les mêmes questions, affirmations, cartes ou exercices déjà présents ci-dessus.
- Explore d'autres passages, subtilités, pièges, exemples et angles du cours, et varie l'ordre ainsi que le style de formulation.`;
    }

    const formatDisplayTitle = CREATION_NAME_MAP[normTypeEarly] || CREATION_FORMAT_LABELS[normTypeEarly] || normTypeEarly;

    const isPurelyConversational = /^(?:merci|ok|d['’]?accord|bonjour|salut|super|merci\s+beaucoup|mercii+|tr[eè]s\s+bien|parfait|cool|yes|oui)\s*[!.?]*$/i.test((params.userText || '').trim());
    const studentInstructionPrompt = (!isPurelyConversational && params.userText && params.userText.trim().length > 3 && !params.userText.toLowerCase().includes('lancer_agents'))
      ? `Consigne spécifique de l'étudiant : "${params.userText.trim()}".`
      : '';

    // Nettoyer le titre pour qu'il soit un vrai thème académique et pas un nom de fichier brut
    const cleanDocTitle = (params.mainDocName || '')
      .replace(/\.(?:pdf|docx|pptx|txt|xlsx)\b/gi, '')
      .replace(/\s*\(\d+\)/g, '')
      .replace(/[_]/g, ' ')
      .replace(/^CH(?:\s*[0-9IVXLCDM]+)?\s*[:\s\-–—]\s*/i, '')
      .replace(/^CHAPITRE\s*[0-9IVXLCDM]+\s*[:\s\-–—]\s*/i, '')
      .trim();
    const effectiveThemeTitle = cleanDocTitle && cleanDocTitle.length > 2 ? cleanDocTitle : 'Cours et Synthèse';

    // Fusionner proprement le texte extrait et l'éventuelle perception locale sans doublon
    const combinedCleanAttachedText = [
      resolvedAttachedText && resolvedAttachedText.trim() ? resolvedAttachedText.trim() : '',
      agentPerception && agentPerception.trim() && agentPerception.trim() !== (resolvedAttachedText || '').trim()
        ? `[OBSERVATIONS VISUELLES COMPLÉMENTAIRES] :\n${agentPerception.trim().slice(0, 20000)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const agentExplicitPrompt = [
      `Conçois le support interactif « ${formatDisplayTitle} » (format : "${normTypeEarly}") sur le thème « ${effectiveThemeTitle} »${params.mainDocName ? ` à partir du document « ${params.mainDocName} »` : ''}.`,
      `LANGUE OBLIGATOIRE : ${activeCreationLang.name} (${activeCreationLang.nativeName}) — ${activeCreationLang.promptInstruction}`,
      studentInstructionPrompt,
      `Rédige directement un contenu pédagogique original, profond et fidèle à la vraie discipline du document (titre thématique propre, zéro texte méta).`,
    ]
      .filter(Boolean)
      .join('\n');

    // Conserver jusqu'à 4 tours récents du chat quand la création s'appuie sur le contexte de discussion (sans texte documentaire joint)
    const recentChatContext = !combinedCleanAttachedText && Array.isArray(params.messages)
      ? params.messages
          .filter((m) => m && !m.isError && String(m.text || '').trim().length > 0)
          .slice(-5, -1)
          .map((m) => ({
            role: m.sender === 'ai' ? 'assistant' : 'user',
            content: String(m.text || '').trim().slice(0, 800),
          }))
      : [];
    const chatHistory = [
      ...recentChatContext,
      { role: 'user', content: agentExplicitPrompt }
    ];

    const detectedCreationMediaType = activeVideoInfo
      ? 'video'
      : activeAudioInfo
      ? 'audio'
      : activeDocumentInfo
      ? 'document'
      : activeImageInfo
      ? 'image'
      : undefined;

    aiBackgroundManager.reportProgress(params.creationId, {
      stage: 1,
      progressPercent: 18,
      progressText: 'Analyse du sujet et des sources…',
    });

    const aiResult = await sendChatMessageToAi({
      messages: chatHistory,
      prompt: agentExplicitPrompt,
      message: agentExplicitPrompt,
      sessionMemory: compactSessionMemory || undefined,
      userId: params.targetUserId,
      sessionId: params.targetConvId,
      conversationId: params.targetConvId,
      userMsgId: Date.now().toString(),
      aiMsgId: 'ai-bg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      creationId: params.creationId,
      creationTitle: params.creationTitle,
      model: params.selectedModel,
      selectedModel: params.selectedModel,
      powerLevel,
      delmasMode: isOpenRouterModelId(params.selectedModel) ? 'powerful' : 'standard',
      apiKey: getGeminiApiKey() || undefined,
      requested_type: normTypeEarly,
      isAgentCreationTask: true,
      async: false,
      isBackground: false,
      skipChatHistory: true,
      mode: 'agent_creation',
      attachedFileId:
        resolveItemStableFileId(params.resolvedActiveItem || params.allDocs?.[0]) ||
        primaryLinkedConversationFile?.fileId ||
        getPrimarySessionDocument(params.targetConvId)?.fileId ||
        undefined,
      attachedFileName: params.mainDocName || primaryLinkedConversationFile?.fileName || undefined,
      attachedFileContent: combinedCleanAttachedText,
      primaryFileId:
        resolveItemStableFileId(params.resolvedActiveItem || params.allDocs?.[0]) ||
        primaryLinkedConversationFile?.fileId ||
        getPrimarySessionDocument(params.targetConvId)?.fileId ||
        undefined,
      primaryFileName: params.mainDocName || primaryLinkedConversationFile?.fileName || undefined,
      preferPrimaryOnly: Boolean(
        params.explicitTargetOnly ||
        ((!params.attachedResources || params.attachedResources.length === 0) &&
        (!params.allDocs || params.allDocs.length <= 1) &&
        collectedDocsList.length <= 1)
      ),
      sessionDocumentIds: Array.from(
        new Set([
          ...linkedConversationFiles.map((d) => d.fileId),
          ...sessionDocs.filter((d) => d.status === 'ready').map((d) => d.fileId),
        ].filter(Boolean))
      ),
      perceptionReport: undefined,
      imageBase64: activeImageInfo?.base64,
      mimeType: activeImageInfo?.mimeType,
      audioBase64: activeAudioInfo?.audioBase64,
      audioMimeType: activeAudioInfo?.mimeType,
      videoBase64: activeVideoInfo?.videoBase64,
      videoFrames: activeVideoInfo?.videoFrames,
      videoMimeType: activeVideoInfo?.mimeType,
      documentBase64: activeDocumentInfo?.documentBase64,
      documentMimeType: activeDocumentInfo?.documentMimeType,
      documentImages: collectedCreationImages.length > 0 ? collectedCreationImages : activeDocumentInfo?.documentImages,
      mediaType: detectedCreationMediaType,
    });

    if ((aiResult as any)?.code === 'INSUFFICIENT_CREDITS' || (aiResult as any)?.status === 402 || (aiResult as any)?.isInsufficientCredits) {
      const creditErr = new Error((aiResult as any)?.error || "Crédit IA insuffisant");
      (creditErr as any).isInsufficientCredits = true;
      (creditErr as any).code = 'INSUFFICIENT_CREDITS';
      (creditErr as any).status = 402;
      throw creditErr;
    }

    if (
      (aiResult as any)?.code === 'EMPTY_SOURCE_DOCUMENT' ||
      ((aiResult as any)?.refunded === true && !aiResult.creation_data)
    ) {
      const rejectMsg =
        (aiResult as any)?.error ||
        aiResult.chat_response ||
        aiResult.response ||
        "Impossible de générer un support fiable à partir de ce document (aucun crédit prélevé).";
      const rejectErr = new Error(rejectMsg);
      (rejectErr as any).code = (aiResult as any)?.code || 'CREATION_REJECTED_REFUNDED';
      (rejectErr as any).refunded = true;
      throw rejectErr;
    }

    // LOT 4 : Gestion propre du mode asynchrone serveur (`ctx.waitUntil`) — ne jamais rejeter comme création vide !
    if ((aiResult as any)?.async === true || (aiResult as any)?.status === 'generating') {
      return {
        async: true,
        status: 'generating',
        response: aiResult.response || aiResult.chat_response || 'Création en cours sur nos serveurs...',
      };
    }

    aiBackgroundManager.reportProgress(params.creationId, {
      stage: 3,
      progressPercent: 76,
      progressText: 'Mise en forme et contrôle qualité du contenu…',
    });

    const rawResponseText = (aiResult as any).raw_response || (aiResult as any).rawResponse || aiResult.response || "";
    let finalContent: any = aiResult.creation_data;

    // Extraction JSON robuste multi-tentatives
    if (!finalContent) {
      // Tentative 1 : bloc ```json ... ``` ou ```...```
      const codeBlockMatch = rawResponseText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
      if (codeBlockMatch) {
        const parsedBlock = safeJsonParse(codeBlockMatch[1]);
        if (parsedBlock && typeof parsedBlock === 'object') {
          finalContent = parsedBlock.creation_data || (parsedBlock.questions || parsedBlock.affirmations || parsedBlock.cards || parsedBlock.root || parsedBlock.branches || parsedBlock.overview || parsedBlock.exercises || parsedBlock.complete_exam || parsedBlock.written_exercise ? parsedBlock : null);
        }
      }
    }
    if (!finalContent) {
      // Tentative 2 : premier grand objet JSON dans le texte (glouton)
      const allBraces = rawResponseText.match(/\{[\s\S]*\}/);
      if (allBraces) {
        const parsedBraces = safeJsonParse(allBraces[0]);
        if (parsedBraces && typeof parsedBraces === 'object') {
          finalContent = parsedBraces.creation_data || (parsedBraces.questions || parsedBraces.affirmations || parsedBraces.cards || parsedBraces.root || parsedBraces.branches || parsedBraces.overview || parsedBraces.exercises || parsedBraces.complete_exam || parsedBraces.written_exercise ? parsedBraces : null) || (Object.keys(parsedBraces).length > 0 ? parsedBraces : null);
        }
      }
    }
    if (!finalContent) {
      // Tentative 3 : tableau JSON brut (ex: [{...}, {...}])
      const arrayMatch = rawResponseText.match(/\[[\s\S]*\]/);
      if (arrayMatch) {
        try {
          const parsedArr = JSON.parse(arrayMatch[0]);
          if (Array.isArray(parsedArr) && parsedArr.length > 0) finalContent = parsedArr;
        } catch { }
      }
    }
    const normType = normalizeCreationType(params.explicitToolType);
    if (normType === 'vrai-ou-faux' || normType === 'vrai-ou-faux-test') {
      const rawAffs = Array.isArray(finalContent)
        ? finalContent
        : (finalContent?.affirmations || finalContent?.questions || finalContent?.items || finalContent?.statements || finalContent?.propositions || finalContent?.data);
      if (Array.isArray(rawAffs) && rawAffs.length > 0) {
        const mappedAffs = rawAffs.map((a: any, idx: number) => {
          let isTrue = true;
          if (typeof a.is_true === 'boolean') isTrue = a.is_true;
          else if (typeof a.isTrue === 'boolean') isTrue = a.isTrue;
          else if (typeof a.reponse === 'boolean') isTrue = a.reponse;
          else if (typeof a.correctAnswer === 'boolean') isTrue = a.correctAnswer;
          else if (typeof a.correct === 'boolean') isTrue = a.correct;
          else if (typeof a.is_correct === 'boolean') isTrue = a.is_correct;
          else if (typeof a.is_true === 'string') isTrue = a.is_true.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
          else if (typeof a.isTrue === 'string') isTrue = a.isTrue.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
          else if (typeof a.reponse === 'string') isTrue = a.reponse.toLowerCase() === 'true' || a.reponse.toLowerCase() === 'vrai';
          else if (typeof a.correctAnswer === 'string') isTrue = a.correctAnswer.toLowerCase() === 'true' || a.correctAnswer.toLowerCase() === 'vrai';

          const stmt = extractStatementText(a);
          const explText = typeof a?.explanation === 'string'
            ? a.explanation
            : (typeof a?.explication === 'string'
              ? a.explication
              : (typeof a?.justification === 'string' ? a.justification : ''));

          return {
            id: a?.id || `vf_${idx + 1}`,
            statement: stmt,
            is_true: isTrue,
            isTrue,
            explanation: explText
          };
        }).filter((a: any) => a.statement && a.statement.length > 0 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(a.statement));

        if (mappedAffs.length > 0) {
          finalContent = { affirmations: mappedAffs.slice(0, 18) };
        } else {
          finalContent = null;
        }
      }
    } else if (normType === 'questionnaire' || normType === 'questionnaire-test') {
      const rawQs = Array.isArray(finalContent) ? finalContent : finalContent?.questions;
      if (Array.isArray(rawQs) && rawQs.length > 0) {
        finalContent = {
          ...(typeof finalContent === 'object' && !Array.isArray(finalContent) ? finalContent : {}),
          questions: rawQs.slice(0, 18).map((q: any, idx: number) => {
            const opts = Array.isArray(q?.options) ? q.options : (Array.isArray(q?.choices) ? q.choices : []);
            const rawIdx = q?.correct_index !== undefined
              ? q.correct_index
              : (q?.correctIndex !== undefined
                ? q.correctIndex
                : (q?.answerIndex !== undefined
                  ? q.answerIndex
                  : (q?.correctAnswer !== undefined ? q.correctAnswer : 0)));
            let corrIdx = Number(rawIdx);
            if (isNaN(corrIdx) || corrIdx < 0 || (opts.length > 0 && corrIdx >= opts.length)) corrIdx = 0;
            return {
              ...q,
              id: q?.id || `q_${idx + 1}`,
              question: q?.question || q?.texte || q?.title || `Question ${idx + 1}`,
              options: opts,
              correct_index: corrIdx,
              correctIndex: corrIdx,
              answerIndex: corrIdx,
              correctAnswer: corrIdx,
              explanation: q?.explanation || q?.explication || ''
            };
          })
        };
      }
    } else if (normType === 'carte-memoire') {
      const rawCards = Array.isArray(finalContent) ? finalContent : (finalContent?.cards || finalContent?.flashcards || finalContent?.data);
      if (Array.isArray(rawCards) && rawCards.length > 0) {
        finalContent = {
          cards: rawCards.map((c: any, idx: number) => {
            const qText = typeof c === 'string' ? c : (c?.question || c?.front || c?.recto || c?.terme || c?.term || `Concept ${idx + 1}`);
            const aText = typeof c === 'string' ? '' : (c?.answer || c?.back || c?.verso || c?.definition || c?.explication || '');
            const hText = typeof c === 'object' ? (c?.hint || c?.indice || '') : '';
            const tText = typeof c === 'object' ? (c?.tag || c?.theme || c?.chapitre || 'Général') : 'Général';
            return {
              id: c?.id || `card_${idx + 1}`,
              front: qText,
              back: aText,
              question: qText,
              answer: aText,
              hint: hText,
              tag: tText
            };
          })
        };
      }
    } else if (normType === 'exercices-ecrits') {
      if (finalContent && typeof finalContent === 'object') {
        const we = finalContent.written_exercise || finalContent;
        const rawExs = Array.isArray(we.questions) ? we.questions : (Array.isArray(we.exercises) ? we.exercises : (Array.isArray(we.exercices) ? we.exercices : (Array.isArray(finalContent) ? finalContent : null)));
        if (Array.isArray(rawExs) && rawExs.length > 0) {
          // Nettoyage rigoureux du titre
          const rawTitle = we.title || params.creationTitle || effectiveThemeTitle;
          const cleanTitle = rawTitle
            .replace(/\.(?:pdf|docx|pptx|txt|xlsx)\b/gi, '')
            .replace(/\s*\(\d+\)/g, '')
            .replace(/[_]/g, ' ')
            .replace(/^Exercices\s+[EÉ]crits\s*:\s*/i, '')
            .replace(/^CH(?:\s*[0-9IVXLCDM]+)?\s*[:\s\-–—]\s*/i, '')
            .replace(/^CHAPITRE\s*[0-9IVXLCDM]+\s*[:\s\-–—]\s*/i, '')
            .trim() || effectiveThemeTitle;

          // Nettoyage du contexte pour éliminer tout scratchpad anglais ou texte méta
          let cleanCtx = String(we.context || we.enonce || '').trim();
          cleanCtx = cleanCtx
            .replace(/(?:```|""")(?:json)?[\s\S]*?(?:```|""")/gi, '')
            .replace(/^(?:the\s+user\s+wants\s+me\s+to|i\s+need\s+to\s+create|i\s+will\s+create|based\s+on\s+the\s+document)[^\n]*\n*/gi, '')
            .replace(/^(?:the\s+user\s+wants[\s\S]*?(?:exploiting|points[^\n:]*:)[:\s]*)/gi, '')
            .replace(/^(?:l['’]étudiant\s+a\s+dit|le\s+système\s+me\s+demande|l['’]utilisateur\s+(?:veut|demande))[^\n]*\n*/gi, '')
            .trim();

          if (/^the\s+user\s+wants/i.test(cleanCtx) || /^i\s+(?:need|will)\s+/i.test(cleanCtx)) {
            cleanCtx = "";
          }

          finalContent = {
            written_exercise: {
              title: cleanTitle,
              theme: effectiveThemeTitle,
              context: cleanCtx,
              questions: rawExs,
              correction: we.correction || undefined
            }
          };
        }
      }
    } else if (normType === 'devoir-complet') {
      if (finalContent && typeof finalContent === 'object') {
        const ce = finalContent.complete_exam || finalContent;
        if (Array.isArray(ce.sections) && ce.sections.length > 0) {
          finalContent = {
            complete_exam: {
              exam_title: ce.exam_title || ce.title || params.creationTitle,
              title: ce.title || ce.exam_title || params.creationTitle,
              total_points: ce.total_points || ce.baremeTotal || 20,
              baremeTotal: ce.baremeTotal || ce.total_points || 20,
              time_allowed: ce.time_allowed || ce.duree || '2 heures',
              duree: ce.duree || ce.time_allowed || '2h00',
              sections: ce.sections
            }
          };
        }
      }
    } else if (normType === 'carte-mentale' || normType === 'carte-mentale-2') {
      if (finalContent && typeof finalContent === 'object') {
        const rootNode = finalContent.root || finalContent;
        const rawChildren = Array.isArray(rootNode?.children)
          ? rootNode.children
          : (Array.isArray(finalContent.branches) ? finalContent.branches : (Array.isArray(finalContent.nodes) ? finalContent.nodes : (Array.isArray(finalContent.columns) ? finalContent.columns : (Array.isArray(finalContent.children) ? finalContent.children : []))));
        const rootLabel = rootNode?.label || rootNode?.title || finalContent.title || params.mainDocName || params.creationTitle;
        if (rawChildren.length > 0 || finalContent.root) {
          finalContent = {
            ...finalContent,
            root: {
              id: rootNode?.id || 'root-1',
              label: rootLabel,
              details: rootNode?.details || 'Thème central',
              children: rawChildren
            },
            root_title: rootLabel,
            columns: rawChildren
          };
        }
      }
    } else if (normType === 'resume') {
      const rObj = finalContent?.summary || finalContent?.creation_data || finalContent;
      if (rObj && typeof rObj === 'object') {
        const rawFormulas = Array.isArray(rObj.formulas) ? rObj.formulas : [];
        const normFormulas = rawFormulas.map((f: any) => ({
          ...f,
          name: f?.name || f?.title || 'Relation fondamentale',
          latex: String(f?.latex || f?.formula || '').replace(/(?<!\\)\$/g, '').trim(),
          formula: f?.formula || f?.latex || '',
          variables: f?.variables || f?.meaning || f?.units || '',
          meaning: f?.meaning || f?.variables || '',
          target_goal: f?.target_goal || f?.when_to_use || '',
          when_to_use: f?.when_to_use || f?.target_goal || '',
          how_to_derive: f?.how_to_derive || '',
          demonstration_steps: Array.isArray(f?.demonstration_steps) ? f.demonstration_steps : [],
          exam_trap: f?.exam_trap || f?.trap || ''
        }));
        const rawTraps = Array.isArray(rObj.traps_and_tips) ? rObj.traps_and_tips : [];
        const normTraps = rawTraps.map((t: any, idx: number) =>
          typeof t === 'string'
            ? { type: idx % 2 === 0 ? 'trap' : 'tip', title: idx % 2 === 0 ? "ZONE D'OMBRE & PIÈGE D'EXAMEN" : 'ASTUCE MÉTHODOLOGIQUE', content: t }
            : {
              type: t?.type || 'trap',
              title: t?.title || (t?.type === 'tip' ? 'ASTUCE MÉTHODOLOGIQUE' : "ZONE D'OMBRE & PIÈGE D'EXAMEN"),
              content: t?.content || t?.text || t?.description || ''
            }
        );
        finalContent = {
          title: rObj.title || params.creationTitle,
          theme: rObj.theme || rObj.domaine || '',
          overview: typeof rObj.overview === 'string' ? rObj.overview : '',
          key_definitions: Array.isArray(rObj.key_definitions) ? rObj.key_definitions : (Array.isArray(rObj.definitions) ? rObj.definitions : []),
          formulas: normFormulas,
          comparison_table: rObj.comparison_table || null,
          traps_and_tips: normTraps,
          practical_example: rObj.practical_example || null,
          sections: Array.isArray(rObj.sections) ? rObj.sections : [],
          markdown: typeof rObj.markdown === 'string' ? rObj.markdown : '',
        };
      }
    }

    // Filet de sécurité absolu : Si finalContent est incomplet ou invalide pour le type demandé,
    // appel de secours à parseOrBuildAiCreation avec le normType strict
    if (!hasRealCreationData(normType, finalContent)) {
      try {
        const built = parseOrBuildAiCreation(normType as any, rawResponseText, params.mainDocName, params.userText);
        if (built?.content && hasRealCreationData(normType, built.content)) {
          finalContent = built.content;
        }
      } catch (_fallbackErr) { }
    }

    // Vérification stricte : Si finalContent ne contient pas de vraies données (ex: moins de 3 questions réelles),
    // échouer proprement sans enregistrer de création vide ni facturer de crédits à l'étudiant.
    if (!finalContent || !hasRealCreationData(normType, finalContent)) {
      console.warn('[executeCreationApiCall] Échec validation contenu réel pour', normType);
      throw new Error(`La génération du support (${normType}) n'a pas produit de questions ou d'éléments valides à partir de votre document. Aucun crédit n'a été décompté.`);
    }

    const activeTpc = getActiveTokensPerCredit();
    const respTokens = Number(aiResult?.tokens || (aiResult as any)?.usage?.totalTokens || 0) || Math.max(120, Math.ceil((rawResponseText.length + (resolvedAttachedText || '').slice(0, 4000).length) / 3.8));
    const respCredits = Number(aiResult?.credits_deducted || aiResult?.credits || (aiResult as any)?.usage?.creditsDeducted || 0) || convertTokensToCredits(respTokens, activeTpc);

    if (finalContent && typeof finalContent === 'object' && !Array.isArray(finalContent)) {
      finalContent.tokens = respTokens;
      finalContent.credits = respCredits;
    }

    const newCreation: AiCreation = {
      id: params.creationId,
      userId: params.targetUserId,
      fileId: params.activePreviewItem?.id,
      conversationId: params.targetConvId,
      toolType: normType,
      title: params.creationTitle,
      content: finalContent,
      sourceFileName: params.mainDocName,
      createdAt: new Date().toISOString(),
      version: 1,
      status: 'ready',
      tokens: respTokens,
      credits: respCredits,
    };

    try {
      const localConvCreasRaw = safeGetItem(`studycloud_conv_creations_${params.targetConvId}`);
      let localConvCreas: AiCreation[] = [];
      if (localConvCreasRaw) {
        try { localConvCreas = JSON.parse(localConvCreasRaw) || []; } catch { }
      }
      const updatedConvCreas = [newCreation, ...localConvCreas.filter(c => c.id !== newCreation.id)];
      safeSetItem(`studycloud_conv_creations_${params.targetConvId}`, JSON.stringify(updatedConvCreas));

      const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
      let currentList = cachedRaw ? JSON.parse(cachedRaw) : [];
      if (!Array.isArray(currentList)) currentList = [];
      const updatedList = [newCreation, ...currentList.filter((c: any) => c.id !== newCreation.id)].slice(0, 50);
      localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedList));
      localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedList));
    } catch { }

    aiBackgroundManager.reportProgress(params.creationId, {
      stage: 4,
      progressPercent: 94,
      progressText: 'Contrôle final et enregistrement…',
    });

    // LOT 4 : Déduplication des écritures D1 (le backend persiste déjà dans ai_creations + ai_generated_contents)
    const serverAlreadyPersisted = Boolean((aiResult as any)?.persistedToCloud);
    const creationWithMeta = { ...newCreation, persistedToCloud: true } as AiCreation & { persistedToCloud?: boolean };

    if (!serverAlreadyPersisted) {
      StudyCloudAPI.saveAiCreationRecord({
        id: newCreation.id,
        conversationId: params.targetConvId,
        type: normType,
        title: newCreation.title,
        content: newCreation.content,
      }).catch(() => { });

      if (params.targetUserId && params.targetUserId !== 'default-user') {
        await StudyCloudAPI.saveAiContent({
          id: newCreation.id,
          userId: params.targetUserId,
          fileId: params.activePreviewItem?.id || null,
          conversationId: params.targetConvId,
          toolType: normType,
          title: newCreation.title,
          contentJson: newCreation.content,
          sourceFileName: params.mainDocName || undefined,
          isPinned: false,
        }).catch(() => { });
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: newCreation.id, creation: creationWithMeta } }));
      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', { detail: { creationId: newCreation.id, status: 'ready', creation: creationWithMeta } }));
      window.dispatchEvent(new CustomEvent('ai-creation-ready', { detail: { creation: creationWithMeta } }));
    }

    return { response: "Création terminée", creation: creationWithMeta };
  };

  const sendMessage = async (textToSend: string, requestedTypeOverride?: string, options?: { isContinuation?: boolean; forceReanalysis?: boolean; source?: string; voiceLanguage?: string }) => {
    const userText = (textToSend || '').trim();
    if (!userText) return;

    // Protection anti-rebond et anti-doublon (empêche tout double lancement accidentel par double-clic ou répétition instantanée)
    const now = Date.now();
    // Fixer la conversation cible de manière immuable pour cette requête
    const targetConvId = currentConversationIdRef.current;
    const targetUserId = currentUserId;

    // RÈGLE CONFIGURABLE PAR MODÈLE (Tableau de Bord -> Applications IA -> "Crédits payants uniquement")
    if (activeModelPaidOnly) {
      let paidBal = livePurchasedCredits;
      let giftBal: number | null = liveGiftCredits;
      let verifiedLiveCredits = false;
      if (targetUserId && targetUserId !== 'default-user') {
        try {
          const liveRes = await getUserAiCreditsLive(targetUserId);
          if (liveRes?.success && liveRes.credits) {
            verifiedLiveCredits = true;
            paidBal = Math.max(0, Number(liveRes.credits.purchased_remaining ?? 0));
            const rawGift = liveRes.credits.gift_remaining;
            giftBal = typeof rawGift === 'number'
              ? Math.max(0, rawGift)
              : Math.max(0, computeEffectiveAiCreditBalance(liveRes.credits) - paidBal);
            setLivePurchasedCredits(paidBal);
            setLiveGiftCredits(giftBal);
          }
        } catch {}
      }
      if (verifiedLiveCredits && paidBal <= 0) {
        setPaidCreditsModal({
          open: true,
          purchasedRemaining: paidBal,
          giftRemaining: giftBal,
          modelName: activeCreationModelObj?.name || currentModelDisplay,
          message: `Le modèle « ${activeCreationModelObj?.name || currentModelDisplay} » nécessite des crédits IA payants. Votre solde acheté est actuellement à 0.`,
        });
        return;
      }
    }

    const inFlightSince = Number(inFlightConvsRef.current[targetConvId] || 0);
    if (inFlightSince && now - inFlightSince < 90_000) {
      console.warn(`[AssistantChat] Une requête est déjà en cours de traitement pour la conversation ${targetConvId}, envoi ignoré.`);
      return;
    }
    if (inFlightSince) {
      // Requête précédente coincée (>90s sans réponse) : on débloque proprement
      // au lieu d'ignorer silencieusement tous les envois suivants.
      delete inFlightConvsRef.current[targetConvId];
    }
    if (userText === lastSendTextRef.current && (now - lastSendTimeRef.current) < 1200) {
      console.warn('[AssistantChat] Double soumission détectée dans un intervalle < 1200ms, envoi ignoré.');
      return;
    }
    lastSendTimeRef.current = now;
    lastSendTextRef.current = userText;
    lastSendTimestampRef.current = now;
    inFlightConvsRef.current[targetConvId] = now;
    setConversationWaiting(targetConvId, true);
    setConversationTyping(targetConvId, true);

    const newUserMsgId = Date.now().toString();
    const newUserMsg: Message = { id: newUserMsgId, text: userText, sender: 'user' };

    // Récupérer les messages existants de la conversation cible (en filtrant toute bulle IA vide)
    let convBaseMessages: Message[] = [];
    if (currentConversationIdRef.current === targetConvId && messagesRef.current.length > 0) {
      convBaseMessages = messagesRef.current.filter(m => !(m.sender === 'ai' && (!m.text || !String(m.text).trim()) && !m.isError));
    } else {
      const local = safeGetItem(`studycloud_conv_msgs_${targetConvId}`);
      if (local) {
        try {
          const parsed = JSON.parse(local) || [];
          convBaseMessages = Array.isArray(parsed)
            ? parsed.filter((m: any) => !(m.sender === 'ai' && (!m.text || !String(m.text).trim()) && !m.isError))
            : [];
        } catch { }
      }
    }

    const directFormatsInText = detectAllCreationFormats(userText, requestedTypeOverride, undefined);
    const detectedFormats = detectAllCreationFormats(userText, requestedTypeOverride, convBaseMessages);
    const isInheritedFromClarification = directFormatsInText.length === 0 && detectedFormats.length > 0;
    const isCreationIntent = detectedFormats.length > 0;
    const detectedFormat = detectedFormats.length > 0 ? detectedFormats[0] : null;
    const effectiveRequestedType = requestedTypeOverride || (isCreationIntent ? (detectedFormat as any) : undefined);
    const isExplicitCreationRequest = isCreationIntent;

    let abortSignal: AbortSignal;
    const controller = new AbortController();
    abortSignal = controller.signal;
    activeControllersByConvRef.current[targetConvId] = controller;

    // Réinitialise le défilement pour suivre le nouveau prompt
    isUserScrolledUpRef.current = false;
    setShowScrollBottomBtn(false);

    const aiMsgId = 'ai-msg-' + (Date.now() + 1).toString();
    const creationId = 'crea-' + (Date.now() + 2).toString();
    const initialAiMsg: Message = {
      id: aiMsgId,
      text: '',
      sender: 'ai',
      isStreaming: true,
      model: currentModelDisplay,
    };

    const updatedMessages = [...convBaseMessages, newUserMsg];
    const updatedMessagesWithPending = [...updatedMessages, initialAiMsg];
    safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(updatedMessages));
    inFlightConvsRef.current[targetConvId] = now;

    if (currentConversationIdRef.current === targetConvId) {
      messagesRef.current = updatedMessages;
      setMessages(updatedMessagesWithPending);
      setInputValue('');
      setConversationTyping(targetConvId, true);
      setConversationWaiting(targetConvId, true);
    }

    // Enregistrer la conversation en base D1 uniquement maintenant qu'il y a une vraie écriture utilisateur,
    // puis sauvegarder le message utilisateur et rafraîchir l'historique.
    const needsPersistForUserMsg = convBaseMessages.length === 0 || !persistedConvIdsRef.current.has(targetConvId);
    const persistThenSaveUserMsg = async () => {
      if (needsPersistForUserMsg) {
        const generatedTitle = userText.slice(0, 38).trim() + (userText.length > 38 ? '...' : '');
        await ensureConversationPersisted(targetConvId, generatedTitle);
      }
      await StudyCloudAPI.saveAiMessage({
        id: newUserMsgId,
        conversationId: targetConvId,
        role: 'user',
        content: userText,
        created_at: new Date(Date.now() - 50).toISOString(),
      });
      if (needsPersistForUserMsg) {
        loadConversations();
      }
    };
    persistThenSaveUserMsg().catch(() => { });

    // Génération d'image / infographie en image / amélioration de photo :
    // flux dédié (menu Création ou demande directe dans le message), sans
    // passer par les créations structurées. Demande vague => on demande des
    // précisions au lieu de générer au hasard.
    const attachedImgItemForImage: any = (attachedResources || []).find((it: any) => {
      if (!it) return false;
      const mime = String(it.type || it.mimeType || '').toLowerCase();
      const name = String(it.name || it.fileName || '').toLowerCase();
      if (mime.includes('svg') || /\.svg$/i.test(name)) return false;
      return Boolean((mime.startsWith('image/') && !mime.includes('svg')) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(name));
    });
    const directTextImageKind: 'image-generation' | 'image-enhance' | null = (() => {
      if (/\b(génère|genere|crée|cree|dessine)\b[^.]{0,30}\b(image|illustration|visuel)\b/i.test(userText)) return 'image-generation';
      if (/\b(améliore|améliorer|corrige|embellis|retouche)\b[^.]{0,40}\b(photo|image)\b/i.test(userText) && attachedImgItemForImage) return 'image-enhance';
      return null;
    })();
    const activeImageMode =
      requestedTypeOverride === 'image-generation' || requestedTypeOverride === 'image-enhance'
        ? requestedTypeOverride
        : pendingImageMode && pendingImageMode !== 'infographie-image'
        ? pendingImageMode
        : directTextImageKind;
    if (activeImageMode) {
      try {
        const strippedPrompt = userText
          .replace(/^(?:peux-tu\s+|pourrais-tu\s+|je\s+veux\s+|je\s+voudrais\s+)?(?:tu\s+)?(?:génère|genere|crée|cree|dessine|fais|faire|produis|améliore|ameliore|retouche|corrige)(?:-moi)?\s+(?:une\s+|un\s+|l['’]\s*|ma\s+|cette\s+)?(?:image|illustration|infographie|visuel|photo)(?:\s+(?:de|du|des|sur|pour))?\s*/i, '')
          .trim();
        const primaryAttached: any = (attachedResources || [])[0];
        const sessionPrimaryDoc: any = (sessionDocs || []).find((d: any) => d?.isSelected) || (sessionDocs || [])[0];
        const docContextName = primaryAttached?.name || (activePreviewItem as any)?.name || sessionPrimaryDoc?.fileName || '';
        const hasLoadedCourseDoc = Boolean(docContextName || (sessionDocs && sessionDocs.length > 0));
        const hasExplicitText = strippedPrompt.length >= 3 && !/^(une|un|la|le)?\s*(image|illustration|visuel|infographie|photo)$/i.test(strippedPrompt);

        // VÉRIFICATION OBLIGATOIRE : ne jamais lancer automatiquement une génération
        // d'image ou de retouche photo depuis le chat sans confirmation !
        const suggestedSourceMode: 'file' | 'custom' =
          activeImageMode === 'image-enhance'
            ? 'file'
            : hasExplicitText && !/\b(cours|fichier|document|pdf)\b/i.test(userText)
            ? 'custom'
            : hasLoadedCourseDoc
            ? 'file'
            : 'custom';

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('studycloud-open-visual-verify', {
              detail: {
                toolType: activeImageMode,
                initialPrompt: hasExplicitText ? strippedPrompt : '',
                sourceMode: suggestedSourceMode,
              },
            })
          );
          window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
        }

        let finalText = '';
        if (activeImageMode === 'image-enhance') {
          finalText = "Par sécurité avant de retoucher votre photo, j'ai ouvert l'écran de vérification dans le Studio de Créations : choisissez ou confirmez la photo à retoucher ainsi que les améliorations voulues, puis cliquez sur « Confirmer et retoucher ».";
        } else {
          finalText = !hasExplicitText
            ? "Voulez-vous créer une image à partir d'une idée libre (imaginaire, produit, scène…) ou basée sur le fichier joint ? J'ai ouvert l'écran de vérification dans le Studio de Créations pour choisir et confirmer avant de générer."
            : "Par sécurité avant de générer l'image, j'ai pré-rempli l'écran de vérification dans le Studio de Créations : vérifiez si elle doit porter sur une idée libre ou sur le fichier joint, puis cliquez sur « Confirmer et générer l’image ».";
        }
        setPendingImageMode(null);

        const finalMessages = messagesRef.current.map((m) => (m.id === aiMsgId ? { ...m, text: finalText, isStreaming: false } : m));
        messagesRef.current = finalMessages;
        if (currentConversationIdRef.current === targetConvId) {
          setMessages(finalMessages);
        }
        safeSetItem(
          `studycloud_conv_msgs_${targetConvId}`,
          JSON.stringify(finalMessages.filter((m) => !(m.sender === 'ai' && !String(m.text || '').trim() && !m.isError)))
        );
        StudyCloudAPI.saveAiMessage({ id: aiMsgId, conversationId: targetConvId, role: 'assistant', content: finalText, created_at: new Date().toISOString() }).catch(() => {});
      } catch (e: any) {
        const errText = e?.message || "Je n'ai pas pu préparer la vérification pour le moment. Réessayez dans quelques instants.";
        const finalMessages = messagesRef.current.map((m) => (m.id === aiMsgId ? { ...m, text: errText, isStreaming: false } : m));
        messagesRef.current = finalMessages;
        if (currentConversationIdRef.current === targetConvId) {
          setMessages(finalMessages);
        }
      } finally {
        delete inFlightConvsRef.current[targetConvId];
        delete activeControllersByConvRef.current[targetConvId];
        setConversationWaiting(targetConvId, false);
        setConversationTyping(targetConvId, false);
      }
      return;
    }

    // Détection immédiate hors ligne avant envoi réseau
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      delete inFlightConvsRef.current[targetConvId];
      setConversationWaiting(targetConvId, false);
      setConversationTyping(targetConvId, false);
      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        text: "Veuillez vérifier que votre appareil est bien connecté à Internet (Wi-Fi ou données mobiles).",
        sender: 'ai',
        isStreaming: false,
        isError: true,
        errorType: 'network',
        retryPrompt: userText,
      };
      const reverted = convBaseMessages.concat([newUserMsg, errorMsg]);
      safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(reverted));
      if (currentConversationIdRef.current === targetConvId) {
        setRetryingMessageId(null);
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
          detail: { phase: 'idle', isLoading: false, isError: true, resetToPrompts: true }
        }));
        setMessages(reverted);
      }
      return;
    }

    try {
      // 1. Rassemblement et vérification préalable de tous les documents
      // PRIORITÉ : Document ouvert à l'écran (orange) EN PREMIER, puis pièces jointes additionnelles (bleu),
      // puis AUTOMATICALLY le fichier principal lié à la conversation (dernier envoyé ou coché prioritaire) si l'écran vient de recharger !
      const allDocs: any[] = [];
      const hasValidActiveItem = Boolean(
        resolvedActiveItem &&
        resolvedActiveName &&
        resolvedActiveName.trim().length > 0
      );
      if (hasValidActiveItem && resolvedActiveItem) {
        allDocs.push({ ...resolvedActiveItem, isOrangeActive: true });
      }
      if (Array.isArray(attachedResources)) {
        for (const res of attachedResources) {
          if (allDocs.length >= MAX_CONVERSATION_ATTACHED_FILES) break;
          if (res && (res.name || res.title || res.fileName)) {
            const alreadyIn = allDocs.some(d =>
              (d.id && res.id && d.id === res.id) ||
              (d.name && res.name && d.name === res.name) ||
              (d.title && res.title && d.title === res.title)
            );
            if (!alreadyIn) {
              allDocs.push({ ...res, isOrangeActive: false, isAttachedChat: true });
            }
          }
        }
      }
      // Si aucun fichier n'est ouvert à l'écran (ex. après rechargement F5 ou retour sur la conversation),
      // promouvoir automatiquement le fichier principal lié à la conversation (prioritaire ou dernier envoyé) !
      if (allDocs.length === 0 && primaryLinkedConversationFile) {
        const matchedStudy = (studyMenuFiles || []).find(
          (f: any) =>
            String(f?.id || '') === primaryLinkedConversationFile.fileId ||
            String(f?.name || '').trim().toLowerCase() === primaryLinkedConversationFile.fileName.trim().toLowerCase()
        );
        allDocs.push({
          ...(matchedStudy || {}),
          id: matchedStudy?.id || primaryLinkedConversationFile.fileId,
          fileId: primaryLinkedConversationFile.fileId,
          name: primaryLinkedConversationFile.fileName,
          fileName: primaryLinkedConversationFile.fileName,
          title: primaryLinkedConversationFile.fileName,
          mimeType: matchedStudy?.type || matchedStudy?.mimeType || primaryLinkedConversationFile.mimeType || '',
          type: matchedStudy?.type || primaryLinkedConversationFile.mimeType || '',
          isPriority: true,
          isSessionRestoredPrimary: true,
        });
      }

      // Traitement / importation à la demande uniquement au moment de l'envoi du message si un fichier sélectionné n'a pas encore été envoyé
      // (sauf pour une simple salutation informelle afin d'éviter toute analyse silencieuse inutile)
      const isSimpleCasualMsg = /^(salut|slt|bonjour|bjr|bonsoir|bsr|coucou|cc|hello|hi|hey|yo|ca va|ça va|merci|ok|okay|d'accord|super|parfait|cool|oui|non)[\s!?.]*$/i.test(
        String(userText || '').trim()
      );
      if (!isSimpleCasualMsg) {
        for (let docIdx = 0; docIdx < allDocs.length; docIdx++) {
          const docItem = allDocs[docIdx];
          if (!isDocumentReadyInSession(targetConvId, docItem)) {
            await importAndSyncFileToAi(docItem, {
              isHead: docIdx === 0,
              conversationIdOverride: targetConvId,
            }).catch(() => {});
          }
        }
      }

      // Document principal actif et son descripteur précis
      const primaryDoc = allDocs[0] || null;
      const primaryDocDesc = getFileDescriptor(primaryDoc);

      // Signature stable des médias présents dans ce tour pour la session active
      const currentMediaSignature = allDocs
        .map(getMediaItemSignature)
        .filter(sig => sig && sig !== '::::')
        .sort()
        .join('|');

      // Détection formelle d'un changement de fichier dans la même conversation
      const isFileChangedInConversation = Boolean(
        lastAnalyzedDocSignatureRef.current &&
        currentMediaSignature &&
        lastAnalyzedDocSignatureRef.current !== currentMediaSignature
      );

      // Clé unique liée au userId ET à la conversation active pour une isolation totale par utilisateur
      const convCacheKey = `${currentUserId}_${currentConversationId}`;
      const sessionMediaSig = analyzedMediaPerConvRef.current[convCacheKey];

      // Détection si l'utilisateur demande EXPLICITEMENT une réanalyse visuelle ou un réexamen complet
      const isExplicitReanalysisRequested = /(?:r[ée]-?analyse|r[ée]examine|re-?regarde|regarde\s+[àa]\s*nouveau|refais\s+(?:l'|une\s+)?analyse|nouvelle\s+analyse|analyse\s+encore|inspecte\s+[àa]\s*nouveau|scanne\s+[àa]\s*nouveau|re-?v[ée]rifie)/i.test(userText);

      // Uniquement pour de vrais éléments graphiques/photos (NE PLUS déclencher sur les mots banals "fichier" ou "document" !)
      const isVisualSpecificDetailRequested = /(?:sch[ée]ma|diagramme|circuit|figure|graphique|dessin|courbe|photo|planche)/i.test(userText) &&
        /(?:zoom|d[ée]tail\s+visuel|regarde\s+la\s+photo|dans\s+l'image|sur\s+la\s+photo|lis\s+le\s+sch[ée]ma)/i.test(userText);

      // Si la situation ou la question nécessite une nouvelle analyse approfondie
      const requiresFreshAnalysis = Boolean(
        options?.forceReanalysis ||
        isExplicitReanalysisRequested ||
        isVisualSpecificDetailRequested
      );

      // NE JAMAIS effacer tout le cache des anciens fichiers lors d'un changement de fichier :
      // chaque fichier garde son cache par signature afin de pouvoir y revenir en 0 ms !
      let existingPerception = (currentMediaSignature ? cachedPerceptionReportsRef.current[currentMediaSignature] : '') ||
        (currentMediaSignature ? cachedDocumentTextRef.current[currentMediaSignature] : '');

      // Récupération asynchrone sécurisée depuis la base D1 (cache durable 30 jours) si non présente en mémoire vive
      if (!existingPerception && currentMediaSignature && currentUserId && currentUserId !== 'default-user' && !requiresFreshAnalysis) {
        try {
          const d1Perception = await StudyCloudAPI.getAiFilePerception(currentUserId, currentMediaSignature);
          if (d1Perception) {
            existingPerception = d1Perception;
            cachedPerceptionReportsRef.current[currentMediaSignature] = d1Perception;
          }
        } catch { }
      }

      // Détection formelle d'un fichier image (les images doivent toujours être analysées visuellement)
      const isImageFile = allDocs.some(d => isImageItem(d) || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(d?.name || d?.title || d?.fileName || ''));

      // Nettoyage impératif de toute perception corrompue ou obsolète (anti-hallucination filtre analogique)
      const currentMainDocName = (resolvedActiveName || '').trim();
      const isElectronicsDoc = /filtre|aop|millman|bode|ampli|rlc|électronique/i.test(currentMainDocName);
      const isCorruptedPerception = Boolean(
        existingPerception &&
        !isElectronicsDoc &&
        /filtre|aop|millman|bode|amplificateur opérationnel/i.test(existingPerception)
      );
      if (isCorruptedPerception) {
        existingPerception = '';
        if (currentMediaSignature) {
          delete cachedPerceptionReportsRef.current[currentMediaSignature];
        }
      }

      // Le média est considéré comme déjà analysé si texte déjà en cache/session (évite toute double extraction !)
      const isMediaAlreadyAnalyzed = Boolean(!requiresFreshAnalysis && !isImageFile && currentMediaSignature && (sessionMediaSig === currentMediaSignature || Boolean(existingPerception)));

      const hasAttachedDoc = allDocs.length > 0;

      // Pré-extraction RAPIDE : lit d'abord le cache instantané de sessionDocumentService (0 ms) sans jamais forcer Canvas !
      let activeVideoInfo: {
        videoBase64?: string;
        videoFrames: Array<{ base64: string; mimeType: string; timestamp: number }>;
        mimeType: string;
      } | null = null;
      let activeAudioInfo: {
        audioBase64: string;
        mimeType: string;
      } | null = null;
      let activeImageInfo: { base64: string; mimeType: string } | null = null;
      let activeDocumentInfo: {
        textContent: string;
        documentBase64?: string;
        documentMimeType?: string;
        documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
        fileName?: string;
      } | null = null;

      const extractedMultiDocParts: Array<{ name: string; text: string }> = [];
      if (hasAttachedDoc) {
        if (primaryDoc) {
          const pStableId = resolveItemStableFileId(primaryDoc);
          let cachedSessionText = pStableId ? getCachedSessionExtractedText(targetConvId, pStableId) : '';
          // Si le cache RAM est vide (après F5), hydrater immédiatement depuis CreationAgent DO SQLite (< 5 ms)
          if ((!cachedSessionText || cachedSessionText.length < 40) && pStableId && targetConvId && !requiresFreshAnalysis) {
            try {
              const agentTxt = await getCreationAgentFileText(targetConvId, pStableId);
              if (agentTxt?.found && typeof agentTxt.content === 'string' && agentTxt.content.trim().length >= 20) {
                cachedSessionText = agentTxt.content.trim();
                setCachedSessionExtractedText(targetConvId, pStableId, cachedSessionText);
              }
            } catch {}
          }
          if (isVideoItem(primaryDoc)) {
            activeVideoInfo = await extractVideoContentFromItem(primaryDoc);
          } else if (isAudioItem(primaryDoc)) {
            activeAudioInfo = await extractAudioContentFromItem(primaryDoc);
          } else if (isDocumentItem(primaryDoc) || Boolean(cachedSessionText && cachedSessionText.length >= 20)) {
            if (cachedSessionText && !requiresFreshAnalysis) {
              activeDocumentInfo = {
                textContent: cachedSessionText,
                fileName: primaryDoc.name || primaryDoc.title || primaryDoc.fileName || 'Document principal',
              };
            } else {
              (primaryDoc as any)._needsCanvas = Boolean(requiresFreshAnalysis);
              activeDocumentInfo = await extractDocumentDetails(primaryDoc);
            }
            if (activeDocumentInfo?.textContent && !isPlaceholderExtractedText(activeDocumentInfo.textContent)) {
              extractedMultiDocParts.push({
                name: primaryDoc.name || primaryDoc.title || primaryDoc.fileName || 'Document principal',
                text: activeDocumentInfo.textContent.trim(),
              });
            }
          } else if (isImageItem(primaryDoc) || (!isVideoItem(primaryDoc) && !isAudioItem(primaryDoc) && !isDocumentItem(primaryDoc))) {
            activeImageInfo = await extractImageBase64FromItem(primaryDoc);
          }
        }
        for (const doc of allDocs.slice(1)) {
          const dStableId = resolveItemStableFileId(doc);
          const cachedText = dStableId ? getCachedSessionExtractedText(targetConvId, dStableId) : '';
          if (!activeVideoInfo && isVideoItem(doc)) {
            const foundVid = await extractVideoContentFromItem(doc);
            if (foundVid) activeVideoInfo = foundVid;
          } else if (!activeAudioInfo && isAudioItem(doc)) {
            const foundAud = await extractAudioContentFromItem(doc);
            if (foundAud) activeAudioInfo = foundAud;
          } else if (isDocumentItem(doc)) {
            const foundDoc = cachedText && !requiresFreshAnalysis
              ? { textContent: cachedText, fileName: doc.name || doc.title || doc.fileName }
              : await (() => {
                  (doc as any)._needsCanvas = Boolean(requiresFreshAnalysis);
                  return extractDocumentDetails(doc);
                })();
            if (foundDoc?.textContent && !isPlaceholderExtractedText(foundDoc.textContent)) {
              const docLabel = doc.name || doc.title || doc.fileName || 'Document joint';
              if (!extractedMultiDocParts.some((p) => p.text.slice(0, 180) === foundDoc.textContent.trim().slice(0, 180))) {
                extractedMultiDocParts.push({ name: docLabel, text: foundDoc.textContent.trim() });
              }
            }
            if (!activeDocumentInfo && foundDoc) {
              activeDocumentInfo = foundDoc;
            } else if (activeDocumentInfo && (foundDoc as any)?.documentImages?.length) {
              activeDocumentInfo = {
                ...activeDocumentInfo,
                documentImages: [
                  ...(activeDocumentInfo.documentImages || []),
                  ...(foundDoc as any).documentImages,
                ].slice(0, 4),
              };
            }
          } else if (isImageItem(doc) || (!isVideoItem(doc) && !isAudioItem(doc) && !isDocumentItem(doc))) {
            const foundImg = await extractImageBase64FromItem(doc);
            if (foundImg?.base64) {
              if (!activeImageInfo) {
                activeImageInfo = foundImg;
              } else {
                const existingImgs = activeDocumentInfo?.documentImages || [];
                activeDocumentInfo = {
                  textContent: activeDocumentInfo?.textContent || '',
                  ...(activeDocumentInfo || {}),
                  documentImages: [
                    ...existingImgs,
                    {
                      base64: foundImg.base64,
                      mimeType: foundImg.mimeType,
                      name: doc.name || doc.title || doc.fileName || 'Image jointe 2',
                    },
                  ].slice(0, 6),
                };
              }
            }
          }
        }

        if (extractedMultiDocParts.length > 1 && activeDocumentInfo) {
          const mergedText = mergeDocumentsEqually(extractedMultiDocParts, 120_000);
          activeDocumentInfo = {
            ...activeDocumentInfo,
            textContent: mergedText,
          };
        }
        if (activeDocumentInfo?.textContent && currentMediaSignature) {
          cachedDocumentTextRef.current[currentMediaSignature] = activeDocumentInfo.textContent;
        }
      }

      const resolvedAttachedText = hasAttachedDoc ? (
        activeDocumentInfo?.textContent ||
        (currentMediaSignature ? cachedDocumentTextRef.current[currentMediaSignature] : '') ||
        (primaryDoc as any)?.content ||
        (primaryDoc as any)?.text ||
        (primaryDoc as any)?.rawText ||
        (resolvedActiveItem as any)?.content ||
        (resolvedActiveItem as any)?.text ||
        (resolvedActiveItem as any)?.rawText ||
        ''
      ) : '';
      const hasPromptSubject = detectHasSpecificSubject(userText);
      const hasConversationContext = hasRecentAcademicContext(messages);

      // Vérification multi-documents & ciblage d'un ancien fichier de la conversation (#1, #2, "fichier numéro 1", ou par son nom)
      const isFromRightMenuCard = options?.source === 'right-menu-cards';
      const targetableConversationDocs: any[] = [];
      const seenTargetDocIds = new Set<string>();
      for (const lf of linkedConversationFiles) {
        const matchedLocal =
          allDocs.find((d: any) => resolveItemStableFileId(d) === lf.fileId) ||
          (studyMenuFiles || []).find(
            (f: any) =>
              String(f?.id || '') === lf.fileId ||
              String(f?.name || '').trim().toLowerCase() === lf.fileName.trim().toLowerCase()
          );
        const enriched = matchedLocal
          ? { ...matchedLocal, fileId: lf.fileId, fileName: lf.fileName, name: lf.fileName, isPriority: lf.isPriority, index: lf.index }
          : { ...lf };
        targetableConversationDocs.push(enriched);
        seenTargetDocIds.add(lf.fileId);
      }
      for (const d of allDocs) {
        const fid = resolveItemStableFileId(d);
        if (fid && !seenTargetDocIds.has(fid)) {
          targetableConversationDocs.push(d);
          seenTargetDocIds.add(fid);
        }
      }
      const docChoice = isFromRightMenuCard && resolvedActiveItem
        ? { isAllDocs: false, targetedDoc: resolvedActiveItem }
        : detectTargetDocumentChoice(userText, targetableConversationDocs);
      // RÈGLE PRODUIT STUDYCLOUD :
      // Même s'il y a plusieurs fichiers dans la conversation, le FICHIER PRINCIPAL ACTIF (dernier envoyé ou coché prioritaire)
      // est TOUJOURS utilisé automatiquement par défaut, sans jamais bloquer la création !
      // Si l'utilisateur précise explicitement un autre fichier (#2, 2e/3e fichier, type PDF/Word/image, nom),
      // docChoice.targetedDoc cible ce fichier exact. Si il demande "tous les fichiers", docChoice.isAllDocs combine tout.
      const needsMultiDocClarification = false;

      // Détection d'un document actif, joint ou mémorisé dans cette session de conversation
      const readySessionMemoryDocs = sessionDocs.filter((d) => d.status === 'ready');
      const hasSessionMemoryDoc = readySessionMemoryDocs.length > 0 || linkedConversationFiles.length > 0;
      const hasRealAttachedDoc = allDocs.length > 0 || hasSessionMemoryDoc || Boolean(docChoice.targetedDoc);

      const hasRealDocContent = Boolean(
        hasSessionMemoryDoc ||
        (allDocs.length > 0 && (
          (resolvedAttachedText && resolvedAttachedText.trim().length > 0) ||
          Boolean(activeDocumentInfo?.documentBase64) ||
          Boolean(activeDocumentInfo?.textContent && activeDocumentInfo.textContent.trim().length > 0) ||
          Boolean(activeImageInfo?.base64) ||
          Boolean(activeAudioInfo?.audioBase64) ||
          Boolean(activeVideoInfo?.videoBase64) ||
          Boolean((resolvedActiveItem as any)?.content) ||
          Boolean((resolvedActiveItem as any)?.text) ||
          Boolean((resolvedActiveItem as any)?.rawText) ||
          Boolean(resolvedActiveName && resolvedActiveName.trim().length > 0) ||
          allDocs.length > 0
        ))
      );

      // 2. Le prompt contient-il un sujet précis ou un texte de cours collé ?
      const hasPastedCourseContent = userText.trim().length >= 100 && !/^(?:bonjour|salut|peux-tu|fais-moi|crée|conçois)/i.test(userText.trim().slice(0, 15));
      const hasSpecificTopic = hasPromptSubject || hasPastedCourseContent;

      // Contexte éducatif suffisant : document actif/joint/mémorisé OU sujet précis dans le prompt OU contexte de discussion / réponse à clarification
      const isMeaningfulClarificationAnswer = isInheritedFromClarification && userText.trim().length >= 3 && !/^(?:oui|ok|d'accord|vas-y|lance|fais-le)$/i.test(userText.trim());
      const hasEducationalContext = hasRealDocContent || hasSpecificTopic || hasConversationContext || isMeaningfulClarificationAnswer;

      // Si création demandée sans document actif/joint et sans sujet précis : l'IA sélectionnée demandera naturellement de préciser !
      const needsSubjectClarification = isCreationIntent && !hasEducationalContext;

      if (activityTimerRef.current) clearInterval(activityTimerRef.current);
      const startTimestamp = Date.now();
      const latestSessionDoc =
        primaryLinkedConversationFile ||
        getPrimarySessionDocument(targetConvId) ||
        readySessionMemoryDocs[readySessionMemoryDocs.length - 1] ||
        null;
      const activeDocName = primaryDoc
        ? (primaryDoc.name || primaryDoc.title || primaryDoc.fileName || '')
        : (resolvedActiveItem?.name || resolvedActiveItem?.title || latestSessionDoc?.fileName || '');
      const initialDocNames: string[] = allDocs.length > 0
        ? allDocs.map((d: any) => d?.name || d?.title || d?.fileName).filter(Boolean)
        : latestSessionDoc?.fileName
        ? [latestSessionDoc.fileName]
        : readySessionMemoryDocs.map((d) => d.fileName).filter(Boolean);
      const docNames = initialDocNames;
      const attachedFileName = initialDocNames.join(', ');
      const mainDocName = hasAttachedDoc
        ? (primaryDoc?.name || primaryDoc?.title || primaryDoc?.fileName || resolvedActiveName || undefined)
        : (latestSessionDoc?.fileName || undefined);

      // ══════════════════════════════════════════════════════════════════════════
      // ORCHESTRATION PAR L'IA SÉLECTIONNÉE & POOL DES 3 AGENTS EN PARALLÈLE
      // - Si ce n'est pas une création : l'IA sélectionnée répond directement.
      // - Si c'est une création SANS contexte ni fichier : l'IA sélectionnée demande naturellement à l'étudiant de préciser.
      // - Si c'est une création AVEC contexte ou fichier joint/actif :
      //   1 tâche -> 1 Agent | 2 tâches -> 2 Agents | 3 tâches -> 3 Agents max
      //   4ème tâche et + -> En attente (prise automatiquement dès qu'un agent finit)
      //   Et l'IA sélectionnée vient discuter avec l'utilisateur pendant que les agents travaillent !
      // ══════════════════════════════════════════════════════════════════════════
      let orchestratorMode: '' | 'agents_launched' | 'clarify_subject' | 'clarify_multidoc' = '';
      let orchestratorInstruction = '';
      let hasDispatchedAgents = false;

      const dispatchAgentsForFormats = (
        formatsToDispatch: AiCreationType[]
      ): Array<{ id: string; title: string; toolType: string; formatLabel: string; isQueued: boolean }> => {
        if (hasDispatchedAgents || !Array.isArray(formatsToDispatch) || formatsToDispatch.length === 0) {
          return [];
        }
        hasDispatchedAgents = true;
        orchestratorMode = 'agents_launched';

        // DÉDUPLICATION STRICTE ABSOLUE : Chaque format demandé est instancié EXACTEMENT 1 fois
        const uniqueFormats: AiCreationType[] = [];
        for (const f of formatsToDispatch) {
          if (!uniqueFormats.includes(f)) {
            uniqueFormats.push(f);
          }
        }

        const dispatchedTasks: Array<{ id: string; title: string; toolType: string; formatLabel: string; isQueued: boolean }> = [];

        // Respect strict du document ciblé par l'étudiant (ex: "Fais une carte mentale sur le 2e fichier" ou "sur le fichier PDF"),
        // sinon utilisation automatique du FICHIER PRINCIPAL ACTIF (= dernier fichier envoyé ou coché prioritaire) !
        const defaultPrimaryForAgent = primaryDoc || latestSessionDoc || null;
        const chosenTargetDoc = docChoice?.isAllDocs
          ? null
          : (docChoice?.targetedDoc || defaultPrimaryForAgent);
        const effectiveTargetDocs = docChoice?.isAllDocs
          ? (targetableConversationDocs.length > 0 ? targetableConversationDocs : allDocs)
          : (chosenTargetDoc ? [chosenTargetDoc] : allDocs);
        const effectiveTargetDocName = chosenTargetDoc
          ? (chosenTargetDoc.name || chosenTargetDoc.title || chosenTargetDoc.fileName || mainDocName || '')
          : (mainDocName || '');
        const isSameTargetAsPrimary = !chosenTargetDoc || (
          primaryDoc &&
          ((resolveItemStableFileId(chosenTargetDoc) && resolveItemStableFileId(chosenTargetDoc) === resolveItemStableFileId(primaryDoc)) ||
            (chosenTargetDoc.name && primaryDoc.name && chosenTargetDoc.name === primaryDoc.name))
        );

        // Ancrage contextuel : si l'étudiant fait référence à la partie/page discutée dans le chat
        // ("sur cette partie", "avec des calculs", "oui vas-y", "lance-le"), transmettre le contexte récent à l'agent spécialisé !
        let effectiveAgentPrompt = userText;
        const refersToChatContext =
          /\b(?:cette\s+partie|ce\s+sujet|ce\s+chapitre|cette\s+page|l[àa]-dessus|dessus|avec\s+des\s+calculs|oui|ok|d['’]?accord|vas-y|lance(?:-le|-la)?|fais(?:-le|-la|-ça))\b/i.test(
            userText
          ) && !/\b(?:pages?|p\.)\s*\d{1,3}\b/i.test(userText);
        if (refersToChatContext && Array.isArray(updatedMessages) && updatedMessages.length >= 2) {
          const recentExchange = updatedMessages
            .slice(-5, -1)
            .map((m) => {
              const raw = String((m as any)?.text || (m as any)?.content || '')
                .replace(/```[\s\S]*?```/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
              if (!raw) return '';
              const roleLabel = m.sender === 'user' ? 'Étudiant' : 'Assistant';
              return `${roleLabel}: ${raw.slice(0, 320)}`;
            })
            .filter(Boolean)
            .join('\n');
          if (recentExchange) {
            effectiveAgentPrompt = `${userText}\n\n[PORTÉE EXACTE DISCUTÉE JUSTE AVANT DANS LE CHAT — CONCENTRE 100 % DU SUJET, DES DONNÉES ET DES CALCULS SUR CETTE PARTIE PRÉCISE]\n${recentExchange}`;
          }
        }

        for (let idx = 0; idx < uniqueFormats.length; idx++) {
          const fmt = uniqueFormats[idx];
          const formatTitle = CREATION_NAME_MAP[fmt] || CREATION_FORMAT_LABELS[fmt] || "Support d'apprentissage";
          const currentCreationId = 'crea-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 6);
          const currentTaskId = 'task-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 6);
          const cTitle = effectiveTargetDocName ? `${formatTitle} : ${effectiveTargetDocName}` : `${formatTitle} : ${userText.slice(0, 35).trim() || "Thème d'étude"}`;
          const willQueuePreview = aiBackgroundManager.getRunningCount() >= 3;

          // Notifier immédiatement le menu de droite AVANT d'enfiler pour que la carte apparaisse sans course critique
          window.dispatchEvent(new CustomEvent('studycloud-creation-enqueued', {
            detail: {
              id: currentCreationId,
              conversationId: targetConvId,
              title: cTitle,
              toolType: fmt,
              sourceFileName: effectiveTargetDocName || undefined,
              createdAt: new Date(Date.now() + idx).toISOString(),
              status: willQueuePreview ? 'queued' : 'generating',
              progressText: willQueuePreview ? 'En attente...' : 'Création en cours...',
              isBackground: !requestedTypeOverride,
            }
          }));

          const enqRes = aiBackgroundManager.enqueueCreationTask({
            taskId: currentTaskId,
            conversationId: targetConvId,
            userId: targetUserId,
            creationId: currentCreationId,
            title: cTitle,
            toolType: fmt,
            prompt: effectiveAgentPrompt,
            mainDocName: effectiveTargetDocName || undefined,
          }, async () => {
            return await executeCreationApiCall({
              userText: effectiveAgentPrompt,
              targetConvId,
              targetUserId,
              explicitToolType: fmt,
              mainDocName: effectiveTargetDocName,
              creationId: currentCreationId,
              creationTitle: cTitle,
              allDocs: effectiveTargetDocs,
              messages: updatedMessages,
              selectedModel,
              availableModels,
              currentConversationId: targetConvId,
              sessionCreations,
              resolvedActiveItem: chosenTargetDoc || resolvedActiveItem,
              attachedResources: chosenTargetDoc ? [] : attachedResources,
              activePreviewItem: chosenTargetDoc || activePreviewItem,
              currentModelDisplay,
              activeDocumentInfo: isSameTargetAsPrimary ? activeDocumentInfo : undefined,
              activeImageInfo: isSameTargetAsPrimary ? activeImageInfo : undefined,
              activeAudioInfo: isSameTargetAsPrimary ? activeAudioInfo : undefined,
              activeVideoInfo: isSameTargetAsPrimary ? activeVideoInfo : undefined,
              explicitTargetOnly: Boolean(chosenTargetDoc && !docChoice?.isAllDocs),
            });
          });

          dispatchedTasks.push({
            id: currentCreationId,
            title: cTitle,
            toolType: fmt,
            formatLabel: formatTitle,
            isQueued: enqRes.isQueued,
          });
        }

        if (requestedTypeOverride && dispatchedTasks.length === 1 && !dispatchedTasks[0].isQueued) {
          window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
            detail: {
              phase: 'creating',
              isCreating: true,
              isLoading: true,
              isCreation: true,
              toolType: dispatchedTasks[0].toolType,
              statusText: "L'IA conçoit votre support d'apprentissage..."
            }
          }));
        }

        return dispatchedTasks;
      };

      if (isExplicitCreationRequest && detectedFormats.length > 0) {
        const requestedLabels = detectedFormats.map(f => CREATION_NAME_MAP[f] || CREATION_FORMAT_LABELS[f] || f).join(', ');

        if (needsMultiDocClarification) {
          orchestratorMode = 'clarify_multidoc';
          const primaryFormat = detectedFormats[0] || 'creation';
          const formatLabel = CREATION_NAME_MAP[primaryFormat] || CREATION_FORMAT_LABELS[primaryFormat] || "Support d'apprentissage";
          const docList = allDocs.map((d, i) => `${i + 1}. « ${d.name || d.title || `Document ${i + 1}`} »`).join('\n');

          orchestratorInstruction = `══════════════════════════════════════════════════════════════════════════════
[ORCHESTRATION MULTI-DOCUMENTS : DEMANDE DE PRÉCISION ET ORIENTATION PÉDAGOGIQUE] :
L'étudiant a demandé la création de : "${requestedLabels}".
Il y a actuellement ${allDocs.length} documents joints dans son espace d'étude (maximum 3) :
${docList}

AUCUN AGENT DE CRÉATION N'A ENCORE ÉTÉ LANCÉ AFIN DE RESPECTER LE CHOIX DE L'ÉTUDIANT.
TA MISSION ABSOLUE DANS LE CHAT :
1. Réponds chaleureusement et avec bienveillance dans la langue active (${currentChatLangObj.name}).
2. Indique que tu as bien identifié ses ${allDocs.length} documents joints, et demande-lui s'il souhaite que la création (${formatLabel}) porte sur un fichier spécifique en particulier ou sur l'ensemble des ${allDocs.length} fichiers (synthèse globale transversale).
3. ORIENTE ET AIDE L'ÉTUDIANT À PRENDRE LA MEILLEURE DÉCISION PÉDAGOGIQUE :
   - Explique les atouts de la synthèse globale : si les documents sont des chapitres complémentaires ou liés, combiner les ${allDocs.length} fichiers permet d'obtenir une vue d'ensemble riche et d'interconnecter les concepts clés.
   - Explique les atouts du document spécifique : si l'un des fichiers correspond à une révision ciblée, un devoir précis ou un chapitre prioritaire, se concentrer dessus permettra d'aller au bout des détails.
   - Rapproche-toi de lui en affirmant que c'est lui qui décide et que tu appliqueras scrupuleusement son choix dès sa réponse.
4. Termine OBLIGATOIREMENT ta réponse par le bloc [QUESTIONS_SUGGÉRÉES] avec les options cliquables suivantes :
[QUESTIONS_SUGGÉRÉES]
${allDocs.map((d, i) => `- Créer ${formatLabel} sur « ${d.name || d.title || `Document ${i + 1}`} »`).join('\n')}
- Créer ${formatLabel} en synthèse globale sur les ${allDocs.length} fichiers
5. INTERDICTION STRICTE : N'écris AUCUN bloc JSON et ne génère pas de faux contenu de cours ici.
══════════════════════════════════════════════════════════════════════════════`;
        } else if (needsSubjectClarification) {
          orchestratorMode = 'clarify_subject';
          const suggestions = getSuggestedPromptsForFormat(detectedFormats[0]);
          orchestratorInstruction = `══════════════════════════════════════════════════════════════════════════════
[ORCHESTRATION : AUCUN FICHIER JOINT NI SUJET PRÉCISÉ - DEMANDE DE PRÉCISION PAR L'IA] :
L'étudiant souhaite créer : ${requestedLabels}.
Cependant, aucun fichier n'est actuellement sélectionné ou joint dans l'espace d'étude, et l'étudiant n'a précisé aucun cours, chapitre ou sujet dans son message ni dans la discussion.
Aucun agent de création n'a été lancé pour ne pas créer dans le vide.
TA MISSION :
1. Réponds directement, naturellement et chaleureusement avec tes propres mots pour demander à l'étudiant de préciser sur quel cours, sujet ou chapitre il souhaite créer ce support (${requestedLabels}), ou invite-le à sélectionner/joindre son fichier de cours.
2. Termine ta réponse par le bloc [QUESTIONS_SUGGÉRÉES] avec 3 ou 4 exemples d'idées :
[QUESTIONS_SUGGÉRÉES]
${suggestions.map(s => `- ${s}`).join('\n')}
3. N'écris AUCUN bloc JSON.
══════════════════════════════════════════════════════════════════════════════`;
        } else {
          const dispatchedTasks = dispatchAgentsForFormats(detectedFormats);
          const activeAgentTasks = dispatchedTasks.filter(t => !t.isQueued);
          const queuedAgentTasks = dispatchedTasks.filter(t => t.isQueued);
          const activeListStr = activeAgentTasks.map((t, i) => `Agent ${i + 1} : "${t.formatLabel}" (En cours)`).join(', ');
          const queuedListStr = queuedAgentTasks.length > 0
            ? ` | En file d'attente (démarrage automatique dès qu'un agent termine) : ${queuedAgentTasks.map(t => `"${t.formatLabel}" (En attente)`).join(', ')}`
            : '';

          const dispatchedDocLabel =
            (docChoice?.targetedDoc
              ? String(docChoice.targetedDoc.name || docChoice.targetedDoc.title || docChoice.targetedDoc.fileName || '').trim()
              : '') || mainDocName;

          orchestratorInstruction = `══════════════════════════════════════════════════════════════════════════════
[ORCHESTRATION : LANCEMENT EFFECTIF DES AGENTS DE CRÉATION EN ARRIÈRE-PLAN] :
L'étudiant a demandé ${dispatchedTasks.length} création(s) (${dispatchedTasks.map(t => t.formatLabel).join(', ')}) sur ${dispatchedDocLabel ? `le document « ${dispatchedDocLabel} »` : `le sujet « ${userText} »`}.
Tu viens de lancer automatiquement les agents spécialisés en arrière-plan (maximum 3 agents en parallèle) :
- Agents au travail maintenant (${activeAgentTasks.length} agent(s)) : ${activeListStr}${queuedListStr}
- L'étudiant voit dès maintenant ces créations marquées "En cours" (et "En attente" le cas échéant) dans son menu "Mes Créations" à droite.
TA MISSION DANS LE CHAT :
1. Réponds directement, naturellement et chaleureusement avec tes propres mots (en 2 à 4 phrases courtes) pour confirmer à l'étudiant que tu viens de lancer ${activeAgentTasks.length === 1 ? "un agent" : `${activeAgentTasks.length} agents en parallèle`} sur ${dispatchedDocLabel ? `son fichier « ${dispatchedDocLabel} »` : "son sujet"} pour préparer ${dispatchedTasks.map(t => t.formatLabel).join(' et ')}${queuedAgentTasks.length > 0 ? ` (en précisant que ${queuedAgentTasks.map(t => t.formatLabel).join(', ')} est en attente et sera pris en charge dès qu'un agent aura fini)` : ''}.
2. Dis-lui qu'il peut surveiller l'avancement dans "Mes Créations" et que tu es disponible immédiatement pour continuer à discuter du cours, répondre à ses questions ou lancer d'autres tâches avec lui.
3. INTERDICTION FORMELLE : Ne génère AUCUN bloc JSON et ne rédige PAS le contenu du quiz, de la carte mentale ou du résumé dans le chat ! Les agents en arrière-plan s'en chargent intégralement.
══════════════════════════════════════════════════════════════════════════════`;
        }
      }

      const initialLiveStatus = (requiresFreshAnalysis && hasAttachedDoc
        ? "Nouvelle analyse approfondie en cours..."
        : (isMediaAlreadyAnalyzed
          ? "Je réfléchis à votre question..."
          : getLiveAiActivity(userText, initialDocNames, 0, effectiveRequestedType)));
      setAiActivityText(initialLiveStatus);

      // Persistance garantie si le titre n'a pas encore été enregistré
      if (!persistedConvIdsRef.current.has(targetConvId)) {
        const generatedTitle = userText.slice(0, 38).trim() + (userText.length > 38 ? '...' : '');
        ensureConversationPersisted(targetConvId, generatedTitle).catch(() => {});
      }

      const isHesitating = /(je ne sais pas|que (peux|doit|puis)-tu|propose|id[eé]es|aide-moi à (choisir|r[eé]viser)|quelles options|que me conseilles-tu|conseille-moi|que faire)/i.test(userText);
      if (isHesitating) {
        setShowProposalBar(true);
      }

      const isExplicitOverride = Boolean(requestedTypeOverride);
      const explicitToolType = requestedTypeOverride as AiCreationType | undefined;

      const activeAiDisplayName = currentModelDisplay || 'Agent Delmas';
      let systemContent = `Tu es **${activeAiDisplayName}**, l'intelligence pédagogique centrale autonome de StudyCloud.
IDENTITÉ OBLIGATOIRE : Ton nom officiel affiché dans cette application est « ${activeAiDisplayName} ». Quand l'utilisateur te demande qui tu es, comment tu t'appelles ou que tu te présentes, réponds TOUJOURS avec ce nom exact (« Je suis ${activeAiDisplayName} » / « Je m'appelle ${activeAiDisplayName} »). N'utilise JAMAIS un autre nom (comme « Agent Delmas », « Delmas IA », « ChatGPT », « Gemini », « Claude », « Llama » ou « Gemma ») sauf si « ${activeAiDisplayName} » est précisément ce nom.
Tu es directement connectée à l'espace d'étude de l'étudiant en mode CHAT, RAISONNEMENT ET ORCHESTRATION PÉDAGOGIQUE DIRECTE.

CONSIGNES STRICTES POUR TA RÉPONSE DE CHAT :
1. Tu réponds DIRECTEMENT, NATURELLEMENT ET CHALEUREUSEMENT à l'étudiant en texte Markdown fluide avec ton propre raisonnement.
2. Si l'étudiant discute, pose une question de cours, demande une explication, une méthode, une formule, ou la résolution pas à pas d'un exercice : réponds avec clarté, bienveillance et rigueur pédagogique complète.
3. Formules mathématiques et scientifiques rédigées impérativement en syntaxe LaTeX standard ($...$ en ligne, $...$ en bloc centré avec \\dfrac{num}{den}).
4. N'inclus JAMAIS de bloc JSON brut dans le chat : toutes les créations de supports interactifs sont gérées par les 3 agents spécialisés en arrière-plan dans "Mes Créations".
5. Parle directement à l'étudiant comme un excellent professeur tuteur.`;

      if (orchestratorInstruction) {
        systemContent += "\n\n" + orchestratorInstruction;
      } else if (hasEducationalContext && !needsMultiDocClarification) {
        systemContent += `\n\n[RÈGLE D'ORCHESTRATION DES AGENTS DE CRÉATION] :
- Si le message de l'étudiant est une question de cours, un exercice à résoudre ou une discussion normale : réponds directement et pédagogiquement sans parler de création.
- Si l'étudiant te demande de créer un ou plusieurs supports interactifs (Carte Mentale, Questionnaire QCM, Questionnaire Test, Vrai ou Faux, Vrai ou Faux Test, Cartes Mémoires, Fiche de Résumé / Révision, Exercices Écrits, Devoir Complet, Document PDF), confirme-lui chaleureusement le lancement de ses supports sur ${mainDocName ? `son document actif « ${mainDocName} »` : 'son sujet'} et ajoute OBLIGATOIREMENT à la toute fin de ta réponse la balise :
[LANCER_AGENTS: format1, format2]
(valeurs possibles : carte-mentale, carte-mentale-2, questionnaire, questionnaire-test, vrai-ou-faux, vrai-ou-faux-test, carte-memoire, resume, exercices-ecrits, devoir-complet, pdf).`;
      }

      const activeChatLangObj = SUPPORTED_CHAT_LANGUAGES.find(l => l.code === chatLanguage) || SUPPORTED_CHAT_LANGUAGES[0];

      systemContent += `\n\nRÈGLES D'EXCELLENCE POUR LA MISE EN PAGE, LA CONCISION, LES TABLEAUX ET LES SCHÉMAS :
0. LANGUE CIBLE, CONCISION INTELLIGENTE (ÉCONOMIE DE CRÉDITS) ET ZÉRO MONOLOGUE INTERNE :
   - ${activeChatLangObj.promptInstruction}
   - LANGUE SÉLECTIONNÉE PAR L'ÉTUDIANT : ${activeChatLangObj.name} (${activeChatLangObj.nativeName}). Tu DOIS répondre exclusivement et par défaut dans cette langue.
   - IL EST STRICTEMENT INTERDIT D'AFFICHER UN MONOLOGUE DE RÉFLEXION INTERNE ('Let\'s think', 'Waitcheck', 'Hmm', 'Actually', etc.).
   - ADAPTE TA LONGUEUR À LA DEMANDE POUR ÉCONOMISER LES CRÉDITS DE L'ÉTUDIANT :
     * Pour une salutation, un remerciement ou une question simple/factuelle : réponds DIRECTEMENT en 1 à 5 phrases courtes, naturelles et précises, SANS grands titres (# / ##), SANS remplissage et SANS [QUESTIONS_SUGGÉRÉES] inutiles.
     * Pour un exercice à résoudre, une démonstration, une analyse approfondie, un tableau ou un schéma : déploie toute la structure pédagogique complète.
   - ANTI-RÉPÉTITION FICHIER : Ne commence JAMAIS tes messages par la formule répétitive « J'ai bien sous les yeux votre document/image... ». Si le document a déjà été vu dans la discussion, réponds DIRECTEMENT à la nouvelle question sans jamais re-présenter le fichier !

1. FRACTIONS & NOTATIONS SCIENTIFIQUES (UNIQUEMENT EN MATIÈRES SCIENTIFIQUES) :
   - En mathématiques/physique/électronique : écris TOUTE fraction avec \\dfrac{numérateur}{dénominateur} (jamais de slash '/') et utilise les vrais symboles (\\omega_0, \\pi, \\tau, \\alpha, \\beta, \\Omega).
   - N'invente JAMAIS d'AOP, de filtres analogiques, de Millman ou de Bode si le fichier traite d'un autre thème.

2. STRUCTURE AÉRÉE (QUAND LA DEMANDE EST COMPLEXE OU ACADÉMIQUE) :
   - Pour les résolutions d'exercices et cours complexes : utilise des titres clairs (#, ##, ###), de vrais sauts de ligne entre chaque étape, des blocs centrés $$ ... $$ pour les formules majeures et $$ \\boxed{...} $$ pour les résultats finaux.

3. GESTION DES EXERCICES LONGS (ZÉRO COUPURE BRUTALE) :
   - Résous méthodiquement chaque question jusqu'au bout sans te couper en plein calcul. Si l'étudiant dit "oui" / "continue", enchaîne directement avec la suite sans rien répéter.

4. TABLEAUX STRUCTURÉS, SCHÉMAS & DESSINS VECTORIELS :
   - TABLEAUX : Pour tout tableau comparatif, récapitulatif ou plan structuré, utilise un VRAI tableau Markdown standard :
     | Colonne 1 | Colonne 2 |
     |---|---|
     | Contenu clair | Élément 1<br>• Élément 2 |
     StudyCloud le transforme automatiquement en un véritable tableau graphique soigné.
   - SCHÉMAS & DIAGRAMMES : Quand l'étudiant demande un schéma, un circuit, un organigramme, un cycle ou une structure visuelle dans le chat :
     * Pour un circuit, figure géométrique, schéma bloc ou illustration technique : dessine-le en vectoriel dans un bloc \`\`\`svg ... \`\`\` (<svg viewBox="0 0 600 280" xmlns="http://www.w3.org/2000/svg">, fond #0f1118, traits #f97316 / #38bdf8, labels blancs lisibles #f3f4f6).
     * Pour un organigramme, processus ou arborescence structurée : tu peux aussi utiliser \`\`\`mermaid (flowchart TD / flowchart LR / mindmap), rendu nativement en schéma graphique dans le chat !

5. QUESTIONS SUGGÉRÉES (UNIQUEMENT SI PERTINENT SUR UN SUJET COMPLEXE) :
   - Uniquement après un exercice, une analyse approfondie ou une demande de clarification, tu peux ajouter en fin de réponse :
[QUESTIONS_SUGGÉRÉES]
- Piste concrète 1
- Piste concrète 2
   - Ne mets JAMAIS [QUESTIONS_SUGGÉRÉES] sur un simple salut, un merci ou une question courte.

6. ALINÉAS & REMARQUES :
   - Pour les remarques ou astuces importantes : utilise \`> **Remarque :** ...\` ou \`> **Note :** ...\`.
   - Ne mentionne jamais de termes techniques internes ("outil de vision", "rapport OCR").
- DANS LES CRÉATIONS (Questionnaires, QCM, Cartes, Exercices) : Toute formule dans l'énoncé et dans CHAQUE option de réponse DOIT impérativement être entourée de dollars, par exemple : "$T(j\\omega) = \\dfrac{T_0}{1 + j\\dfrac{\\omega}{\\omega_0}}$".

6.bis RÉSOLUTION COMPLÈTE ET DIRECTE DES EXERCICES SUR IMAGES ET DOCUMENTS (ANTI-SURVOL & ZÉRO FUITE D'OUTILS) :
   - Quand l'étudiant demande de résoudre un exercice (qu'il provienne d'une image, d'un devoir ou d'un document) :
     * IL EST STRICTEMENT INTERDIT de te contenter de lister des étapes théoriques ou d'expliquer la méthode de loin sans résoudre ("Étape 1 : poser la formule...").
     * TU DOIS RÉSOUDRE EFFECTIVEMENT ET COMPLÈTEMENT CHAQUE QUESTION : énonce la formule, remplace par les vraies valeurs numériques de l'exercice, mène le calcul jusqu'au bout et encadre impérativement le résultat final avec unité : $$ \\boxed{\\text{Résultat avec unité}} $$.
     * IL EST FORMELLEMENT INTERDIT de mentionner des termes techniques internes tels que "outil de vision", "expert vision", "rapport OCR", etc. Parle directement à l'étudiant comme un professeur naturel ("Pour l'exercice 1 :", etc.).

7. RÈGLE FONDAMENTALE DE DÉCISION — OBLIGATION D'UN SUJET D'ÉTUDE POUR TOUTE CRÉATION :
   - IL EST STRICTEMENT INTERDIT de concevoir ou créer un module d'apprentissage (QCM, carte mentale, résumé, devoir, flashcards, exercices, infographie, etc.) « DANS LE VIDE », sans sujet, sans cours, ou sans contexte !
   - Si l'étudiant te demande une création (ou a cliqué sur un bouton de création) MAIS qu'il n'a joint AUCUN document, n'a précisé AUCUN sujet de cours dans son message, ET que la discussion précédente ne porte sur aucun sujet d'étude précis :
     -> TU NE DOIS EN AUCUN CAS PRODUIRE D'OBJET JSON DE CRÉATION NI CRÉER DANS LE VIDE.
     -> TU DOIS IMPÉRATIVEMENT L'INTERPELLER DANS LE CHAT en lui demandant avec bienveillance d'indiquer la matière ou le chapitre précis qu'il souhaite réviser, ou de joindre son fichier de cours.
     -> TU DOIS OBLIGATOIREMENT terminer ta réponse par le bloc [QUESTIONS_SUGGÉRÉES] avec 4 exemples concrets de prompts de création portant sur des matières variées (Maths, Physique, SVT, Informatique, etc.) sous forme de boutons cliquables.

7.bis GESTION DES DOCUMENTS JOINTS/ACTIFS (1 DOCUMENT VS PLUSIEURS DOCUMENTS) :
   - RÈGLE ABSOLUE SI 1 SEUL DOCUMENT EST JOINT OU ACTIF :
     -> Lorsque l'étudiant a 1 seul document sélectionné ou joint dans son espace (ex: PDF, Word, image), IL EST STRICTEMENT INTERDIT de lui demander sur quel document, cours ou chapitre il souhaite travailler !
     -> Toute demande de l'étudiant porte AUTOMATIQUEMENT et DIRECTEMENT sur ce document unique joint/actif.
   - Si l'étudiant a joint PLUSIEURS documents distincts (>= 2) et que sa demande est générale ou non ciblée sur un fichier précis :
     -> Ne choisis pas un document au hasard et ne produis pas de création confuse à l'aveugle.
     -> Présente brièvement les documents joints et demande-lui clairement dans le chat sur quel document il souhaite se concentrer, ou s'il préfère une synthèse globale croisée de l'ensemble des documents.
     -> Termine OBLIGATOIREMENT par le bloc [QUESTIONS_SUGGÉRÉES] proposant chaque document en bouton cliquable direct.
   - UNIQUEMENT SI AUCUN DOCUMENT N'EST JOINT (0 document) et qu'aucun sujet n'est précisé dans le message ni dans la conversation :
     -> Pose des questions de clarification pédagogiques et propose 3 à 4 options d'angles d'attaque claires sous [QUESTIONS_SUGGÉRÉES].`;

      if (docNames.length > 0) {
        systemContent += `\n\nDOCUMENTS FOURNIS PAR L'ÉTUDIANT :\nL'utilisateur a ouvert ${docNames.length} document(s) d'étude : ${docNames.map(n => `"${n}"`).join(', ')}. Tu as un accès direct et complet au contenu textuel de ces documents.${docNames.length === 1 ? ` Ce document unique (« ${docNames[0]} ») est la source directe de travail : ne demande JAMAIS à l'étudiant de confirmer s'il veut travailler dessus.` : ''}`;
      }

      const isContinuation = Boolean(
        options?.isContinuation ||
        /^(?:oui\s*,?\s*)?(?:continue|la suite|poursuis|poursuivre|encha[îi]ne|suite\s+s'il\s+te\s+pla[îi]t)/i.test(userText)
      );

      // 4. Préparation et sanitarisation de l'historique complet pour garantir une alternance user <-> assistant
      const sanitizedHistory: Array<{ role: string; content: string }> = [];
      const recentMsgs = updatedMessages.slice(-20);
      for (let i = 0; i < recentMsgs.length; i++) {
        const m = recentMsgs[i];
        if (!m || !m.text) continue;
        const role = m.sender === 'user' ? 'user' : 'assistant';
        const lastInHistory = sanitizedHistory[sanitizedHistory.length - 1];

        if (lastInHistory && lastInHistory.role === role) {
          if (role === 'user') {
            // L'étudiant a enchaîné ou interrompu une consigne par une nouvelle : on retient la consigne active
            lastInHistory.content = m.text;
          } else {
            lastInHistory.content = `${lastInHistory.content}\n\n${m.text}`;
          }
        } else {
          sanitizedHistory.push({ role, content: m.text });
        }
      }

      let effectiveSystemContent = systemContent;

      if (hasAttachedDoc && requiresFreshAnalysis && mainDocName) {
        effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[NOUVELLE ANALYSE APPROFONDIE DU FICHIER « ${mainDocName} » DEMANDÉE] :
L'étudiant a formulé une consigne nécessitant une NOUVELLE analyse minutieuse (ou réexamen visuel ciblé) du document « ${mainDocName} ».
Observe et inspecte à nouveau avec une attention maximale tous les éléments demandés (texte, formules, schémas, graphiques, figures ou audio/vidéo).
Réponds précisément et rigoureusement avec bienveillance et clarté.
══════════════════════════════════════════════════════════════════════════════`;
      } else if (hasAttachedDoc && isMediaAlreadyAnalyzed && mainDocName) {
        effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[SUITE DE DISCUSSION SUR LE FICHIER « ${mainDocName} » DÉJÀ ANALYSÉ] :
Tu as DÉJÀ analysé et assimilé le document/média « ${mainDocName} » lors du premier tour de cette discussion.
Voici ce qui a été observé et extrait de ce fichier :
${existingPerception}

CONSIGNES STRICTES :
1. RÉPONSE DIRECTE ET IMMÉDIATE :
   - Réponds directement, précisément et pédagogiquement à la question de l'étudiant.
   - Si l'élève te demande si tu as vu son image, sa photo ou son document (ex: "Tu as vu mon image ?"), réponds OUI IMMÉDIATEMENT et cite les éléments précis visibles sur l'image ci-dessus ! Ne dis JAMAIS que tu ne vois pas d'image.
   - Ne dis JAMAIS "Bonjour", "D'après votre document", "J'ai bien reçu votre fichier", ou toute formule d'introduction robotique.
   - Ne réanalyse pas le document depuis le début.
2. DIALOGUE NATUREL :
   - Poursuis la discussion de manière fluide comme un professeur bienveillant qui est déjà en train de travailler sur le cours avec son élève.
══════════════════════════════════════════════════════════════════════════════`;
      } else if (hasAttachedDoc && mainDocName) {
        effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[FICHIER D'ÉTUDE EN COURS : ${primaryDocDesc.labelCap.toUpperCase()} « ${mainDocName} »]
Type exact : ${primaryDocDesc.label} (${primaryDocDesc.article}).

CONSIGNES STRICTES :
1. DÉTECTION DU TYPE EXACT :
   - Désigne ce fichier par son type réel (${primaryDocDesc.article} ou "${primaryDocDesc.label}") uniquement lorsque c'est utile.
   - Ne qualifie JAMAIS tout de simple "document" lorsqu'il s'agit d'une image, d'une vidéo ou d'un fichier audio.
2. RÉPONSE DIRECTE ET NATURELLE (ZÉRO FORMULE RÉPÉTITIVE) :
   - Réponds directement à la question de l'étudiant en t'appuyant sur le contenu réel de ${primaryDocDesc.article}.
   - Ne répète JAMAIS des formules mécaniques du type « J'ai bien sous les yeux... » ou « Je vois votre document... ».
3. FIDÉLITÉ ABSOLUE AU CONTENU RÉEL :
   - Réponds rigoureusement aux questions de l'élève en te basant UNIQUEMENT sur ce qui figure dans ${primaryDocDesc.article} (et les documents mémorisés dans la session si pertinents).
   - INTERDICTION STRICTE D'INVENTER : N'invente AUCUNE formule, AUCUN exercice et AUCUN concept absent du cours fourni.
${isFileChangedInConversation ? `4. CHANGEMENT DE FICHIER DANS LA CONVERSATION :
   - L'étudiant vient de sélectionner un nouveau fichier actif (${primaryDocDesc.article} « ${mainDocName} »). Donne-lui la priorité immédiate.` : `4. CONCENTRATION SUR LE COURS :
   - Appuie-toi en priorité sur ${primaryDocDesc.article} « ${mainDocName} ».`}
5. RÉPONSE DIRECTE ET IMMÉDIATE :
   - Ne dis JAMAIS que tu ne vois pas d'image ou de document et ne demande JAMAIS de renvoyer le document.
══════════════════════════════════════════════════════════════════════════════`;
      } else if (!hasAttachedDoc) {
        const readyMemDocs = sessionDocs.filter((d) => d.status === 'ready');
        if (readyMemDocs.length > 0) {
          effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[MÉMOIRE DOCUMENTAIRE DE SESSION ACTIVE (${readyMemDocs.length} document(s))] :
Documents déjà indexés et disponibles dans cette conversation : ${readyMemDocs.map((d) => `« ${d.fileName} »`).join(', ')}.
- Même si l'étudiant a désélectionné un fichier ou rechargé la page, tu disposes toujours de leur contenu intégral transmis par le serveur.
- Réponds directement et précisément à partir de ces documents mémorisés sans jamais prétendre qu'aucun document n'est joint.
══════════════════════════════════════════════════════════════════════════════`;
        } else {
          effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[AUCUN FICHIER NI IMAGE JOINT DANS CETTE DISCUSSION] :
L'étudiant n'a sélectionné ni mémorisé aucun document dans cette session de conversation.
CONSIGNES STRICTES :
1. SI L'ÉTUDIANT FAIT RÉFÉRENCE À UN FICHIER JOINT (ex: "Tu as vu mon image ?", "Résous l'exercice sur la photo", "Qu'est-ce que tu penses de mon document ?") :
   - Réponds-lui poliment et clairement :
     "Aucun document n'est encore indexé dans cette conversation. Sélectionnez ou importez votre fichier depuis le panneau Fichiers à gauche pour que je puisse l'analyser !"
   - Ne prétends JAMAIS que tu as un fichier sous les yeux et ne tente pas de deviner un document absent.
2. INTERDICTION FORMELLE DE SIMULER OU D'INVENTER :
   - N'évoque JAMAIS de formules ni de documents sortis de nulle part.
3. Si la question de l'élève est générale, théorique ou conversationnelle (sans prétendre avoir joint un fichier), réponds-y directement avec clarté et pédagogie.
══════════════════════════════════════════════════════════════════════════════`;
        }
      }

      if (isContinuation) {
        const lastAssistant = sanitizedHistory.slice().reverse().find(m => m.role === 'assistant');
        const stopExcerpt = lastAssistant ? lastAssistant.content.slice(-400) : '';

        effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[ORDRE DE CONTINUATION DIRECTE - STRICT ET NON NÉGOCIABLE] :
L'étudiant a cliqué sur "Poursuivre la suite" pour continuer ta réponse précédente.
Tu as DÉJÀ rédigé la première partie dans le message précédent (fin du message précédent : "...${stopExcerpt.replace(/\n+/g, ' ')}").

CONSIGNES STRICTES DE CONTINUATION :
1. INTERDICTION FORMELLE DE RECOMMENCER DU DÉBUT :
   - Ne dis JAMAIS "Bonjour", ne présente pas le cours, ne réanalyse pas le document depuis le début.
   - Ne répète AUCUNE des questions, formules ou explications déjà fournies plus haut.
2. ENCHAÎNEMENT DIRECT ET IMMÉDIAT :
   - Reprends EXACTEMENT là où s'arrête ton message précédent.
   - Si tu t'es arrêté après la Question 2, commence DIRECTEMENT par "## Question 3 : ...".
   - Si tu étais au milieu d'un calcul ou d'une démonstration, poursuis immédiatement les étapes suivantes.
3. COMMENCE DIRECTEMENT PAR LE CONTENU UTILE :
   - La toute première ligne de ta réponse doit être le titre ou la formule de la suite immédiate (ex: "## Question 3 : ..."). Zéro bavardage préliminaire.
4. COHÉRENCE TOTALE :
   - Utilise les mêmes notations, les mêmes variables et les résultats déjà établis précédemment sans les recalculer.
══════════════════════════════════════════════════════════════════════════════`;
      }

      // Injection de la mémoire des créations enregistrées strictement issues de CETTE session de conversation
      let relevantCreations: AiCreation[] = sessionCreations;
      if (!relevantCreations || relevantCreations.length === 0) {
        try {
          const rawLocal = safeGetItem(`studycloud_conv_creations_${currentConversationId}`);
          if (rawLocal) {
            const parsed = JSON.parse(rawLocal);
            if (Array.isArray(parsed)) relevantCreations = parsed;
          }
          if (!relevantCreations || relevantCreations.length === 0) {
            const genCache = safeGetItem('studycloud_saved_creations_cache');
            if (genCache) {
              const list = JSON.parse(genCache);
              if (Array.isArray(list)) {
                relevantCreations = list.filter((c: any) => c.conversationId === currentConversationId);
              }
            }
          }
        } catch { }
      }

      if (relevantCreations && relevantCreations.length > 0) {
        const formattedCreationsContext = formatCreationsSummaryForPrompt(relevantCreations);
        effectiveSystemContent += `\n\n══════════════════════════════════════════════════════════════════════════════
[MÉMOIRE DES CRÉATIONS ENREGISTRÉES DANS CETTE CONVERSATION (SESSION : ${currentConversationId})] :
Tu as un accès exclusif aux modules et contenus pédagogiques déjà générés et enregistrés dans la base de données au cours de CETTE session de conversation actuelle :

${formattedCreationsContext}

DIRECTIVES STRICTES DE NON-RÉPÉTITION ET DE RENOUVELLEMENT :
1. PÉRIMÈTRE STRICT À CETTE CONVERSATION :
   Tu as UNIQUEMENT accès aux créations de cette conversation ci-dessus. Aucune création d'une autre discussion ne doit interférer.
2. INTERDICTION FORMELLE DE RÉPÉTER LES MÊMES CRÉATIONS OU LES MÊMES QUESTIONS :
   Si l'utilisateur te demande à nouveau une création (ex: nouveau questionnaire, autre QCM, nouvelles cartes mémoires, autre carte mentale, nouveaux exercices, nouveau résumé, etc.) sur le même cours, le même document ou le même sujet :
   - TU NE DOIS EN AUCUN CAS RÉPÉTER LES MÊMES QUESTIONS, LES MÊMES ITEMS OU LES MÊMES ÉNONCÉS que ceux listés ci-dessus.
   - L'utilisateur ne doit JAMAIS recevoir un questionnaire ou un module identique ou redondant.
3. EXPLORATION DE NOUVELLES INFORMATIONS ET FORMULATION DE NOUVELLES IDÉES :
   - Va chercher d'autres éléments dans le document ou cours : d'autres notions, théorèmes, définitions, cas particuliers, démonstrations, schémas ou exemples d'application qui n'ont pas encore été interrogés.
   - Formule des questions sous de nouveaux angles (ex: questions d'analyse, cas limites, pièges courants, calculs inverses, applications concrètes).
4. RÈGLE PÉDAGOGIQUE DES 1 À 2 QUESTIONS DE RAPPEL (MÉMORISATION ESPACÉE) :
   - Pour favoriser l'ancrage mémoriel et la rétention, tu peux réintégrer AU MAXIMUM 1 ou 2 questions clés de rappel issues des créations précédentes.
   - TOUT LE RESTE DU QUESTIONNAIRE OU DU MODULE (80% à 90% minimum) DOIT ÊTRE ENTIÈREMENT NOUVEAU ET INÉDIT.
5. APPLICATION UNIFORME À TOUS LES TYPES DE CRÉATION :
   - QCM / Questionnaire : Nouvelles questions avec nouveaux choix et nouvelles explications (max 1-2 questions de révision).
   - Vrai ou Faux : Nouvelles affirmations explorant d'autres nuances ou pièges du cours.
   - Flashcards : Nouveaux termes, formules et notions du cours pas encore synthétisés.
   - Carte Mentale : Développer d'autres branches, sous-branches plus fines ou perspectives transversales.
   - Résumé : Mettre l'accent sur d'autres chapitres, sections ou subtilités du cours.
   - Exercices Écrits / Devoirs : Nouveaux énoncés d'exercices, nouvelles données numériques et cas d'application originaux.
══════════════════════════════════════════════════════════════════════════════`;
      }

      const chatHistory = [
        { role: 'system', content: effectiveSystemContent },
        ...sanitizedHistory,
      ];

      // 5. Appel au moteur d'IA officiel StudyCloud (Cloudflare Workers AI)
      const selectedModelObj = availableModels.find(m => m.id === selectedModel || m.model_id === selectedModel);
      const rawConfiguredToken = (selectedModelObj as any)?.api_token;
      const isWorkerModel = selectedModelObj?.provider === 'cloudflare';
      const isDeadKey = Boolean(rawConfiguredToken && (rawConfiguredToken.startsWith('AIzaSyDKct') || rawConfiguredToken.length < 25));
      const configuredToken = (isWorkerModel || isDeadKey) ? undefined : rawConfiguredToken;

      // Les médias (Vidéo, Audio, Image ou Document PDF/Word) ont déjà été pré-extraits en amont dans ce même appel.
      const hasMedia = Boolean(
        activeImageInfo ||
        (activeVideoInfo && (activeVideoInfo.videoFrames.length > 0 || activeVideoInfo.videoBase64)) ||
        (activeAudioInfo && activeAudioInfo.audioBase64) ||
        (activeDocumentInfo && (activeDocumentInfo.documentBase64 || (activeDocumentInfo.documentImages && activeDocumentInfo.documentImages.length > 0)))
      );
      // Le modèle sélectionné par l'utilisateur répond directement dans son propre style.
      const effectiveModelToSend = selectedModel;

      const detectedMediaType = activeVideoInfo ? 'video' : (activeAudioInfo ? 'audio' : (activeImageInfo ? 'image' : 'document'));

      const primaryDocStableId = primaryDoc ? resolveItemStableFileId(primaryDoc) : '';
      const primarySyncKey = primaryDocStableId ? `${targetConvId}::${primaryDocStableId}` : '';
      const primaryAlreadyIndexed = Boolean(
        primaryDoc && isDocumentReadyInSession(targetConvId, primaryDoc)
      );
      const primaryAlreadySyncedOrSent = Boolean(
        primarySyncKey &&
          (sentRawMediaKeysRef.current.has(primarySyncKey) ||
            (primaryAlreadyIndexed && syncedAgentFilesRef.current.has(primarySyncKey)))
      );
      // Envoyer le binaire/base64 du fichier UNE SEULE FOIS lors de la 1re ingestion ou sur demande explicite de réanalyse.
      // Ensuite le fichier reste en mémoire de conversation (SQLite CreationAgent + D1) sans jamais être ré-uploadé à chaque message !
      const hasUsableIndexedText = Boolean(
        resolvedAttachedText && resolvedAttachedText.trim().length >= 40 && !isPlaceholderExtractedText(resolvedAttachedText)
      );
      const shouldSendRawMediaThisTurn = Boolean(
        hasAttachedDoc &&
          (requiresFreshAnalysis || !primaryAlreadySyncedOrSent || (!primaryAlreadyIndexed && !hasUsableIndexedText))
      );
      const shouldSendRawDocBase64 = Boolean(
        shouldSendRawMediaThisTurn &&
        activeDocumentInfo?.documentBase64 &&
        (!primaryAlreadyIndexed || requiresFreshAnalysis)
      );

      // ══════════════════════════════════════════════════════════════════════════
      // VOIE RAPIDE NATIVE CLOUDFLARE AGENTS SDK (`CreationAgent`) :
      // Streaming WebSocket temps réel + outils structurés Zod + mémoire SQLite
      // multi-fichiers (priorité fichier en tête + rappel à la demande des anciens).
      // Utilisé automatiquement dès que connecté et hors média binaire brut (image/audio/vidéo).
      // ══════════════════════════════════════════════════════════════════════════
      const hasRawBinaryMediaNeedingVision = Boolean(
        activeVideoInfo?.videoBase64 ||
        (activeVideoInfo && activeVideoInfo.videoFrames.length > 0) ||
        activeAudioInfo?.audioBase64 ||
        shouldSendRawDocBase64
      );
      const agentCtrl = creationAgentCtrlRef.current;
      // IMPORTANT : Jamais envoyer une demande explicite de création (carte mentale, QCM, fiche, etc.) dans le flux chat
      // WebSocket CreationAgent : les créations doivent TOUJOURS passer par le vrai pipeline d'agents spécialisés !
      const canUseNativeCreationAgent = Boolean(
        agentCtrl &&
        agentCtrl.conversationId === targetConvId &&
        agentCtrl.isConnected() &&
        !hasRawBinaryMediaNeedingVision &&
        !hasDispatchedAgents &&
        !isExplicitCreationRequest &&
        !isExplicitOverride
      );

      // ══════════════════════════════════════════════════════════════════════════
      // EXTRACTION LIVE À LA DEMANDE D'UNE PAGE PRÉCISE (EX: "Explique la page 62")
      // Fonctionne sur n'importe quel PDF (même 300 pages ou importé avant cette session)
      // en ~120 ms côté navigateur -> texte exact + visuel JPEG si schéma/scan + carte page-preview garantie.
      // ══════════════════════════════════════════════════════════════════════════
      let liveFocusedPageContext:
        | {
            page: number;
            totalPages?: number;
            fileId?: string;
            fileName?: string;
            text?: string;
            highlight?: string;
          }
        | undefined;
      let livePageVisualBase64: string | undefined;
      if (!isExplicitCreationRequest && options?.source !== 'live-voice') {
        const explicitPageMatch = userText.match(
          /\b(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(?:n[°o]\s*)?(\d{1,3})\b/i
        );
        const requestedLivePageNum = explicitPageMatch ? Number(explicitPageMatch[1]) : 0;
        if (requestedLivePageNum >= 1 && requestedLivePageNum <= 5000) {
          const topMemCandidate =
            primaryLinkedConversationFile ||
            getPrimarySessionDocument(targetConvId) ||
            sessionDocs.filter((d) => d.status === 'ready').slice(-1)[0] ||
            sessionDocs[sessionDocs.length - 1];
          const matchedStudyForLivePage = topMemCandidate
            ? (studyMenuFiles || []).find(
                (f: any) =>
                  String(f?.id || '') === String(topMemCandidate.fileId || '') ||
                  String(f?.name || '').toLowerCase() === String(topMemCandidate.fileName || '').toLowerCase()
              )
            : null;
          const pageTargetCandidate =
            docChoice?.targetedDoc ||
            primaryDoc ||
            matchedStudyForLivePage ||
            (topMemCandidate
              ? {
                  id: topMemCandidate.fileId,
                  fileId: topMemCandidate.fileId,
                  name: topMemCandidate.fileName,
                  fileName: topMemCandidate.fileName,
                  mimeType: topMemCandidate.mimeType,
                  type: topMemCandidate.mimeType,
                  r2Key: (topMemCandidate as any).r2Key,
                  url: (topMemCandidate as any).url,
                }
              : null);
          if (pageTargetCandidate) {
            const candidateFileId =
              resolveItemStableFileId(pageTargetCandidate) ||
              primaryDocStableId ||
              String((pageTargetCandidate as any)?.fileId || (pageTargetCandidate as any)?.id || '');
            const candidateFileName = String(
              (pageTargetCandidate as any)?.name ||
                (pageTargetCandidate as any)?.fileName ||
                (pageTargetCandidate as any)?.title ||
                mainDocName ||
                'Document'
            ).trim();
            try {
              const livePage = await extractSinglePdfPageOnDemand(pageTargetCandidate, requestedLivePageNum, {
                includeImage: true,
              });
              if (livePage) {
                liveFocusedPageContext = {
                  page: livePage.page,
                  totalPages: livePage.totalPages,
                  fileId: candidateFileId || undefined,
                  fileName: candidateFileName,
                  text: livePage.text.slice(0, 18000),
                  highlight: livePage.highlightHint,
                };
                const userWantsVisualDetail =
                  /\b(sch[eé]ma|figure|diagramme|circuit|tableau|graphique|image|courbe|dessin|visuel|photo|illustration)\b/i.test(
                    userText
                  );
                if (
                  livePage.imageBase64 &&
                  (livePage.hasVisual || livePage.text.trim().length < 140 || userWantsVisualDetail)
                ) {
                  livePageVisualBase64 = livePage.imageBase64;
                }
              }
            } catch (livePageErr) {
              console.warn('[AssistantChat] Extraction live de page ignorée (non-PDF ou indisponible):', livePageErr);
            }
          }
        }
      }

      if (canUseNativeCreationAgent && agentCtrl) {
        try {
          // 1. Synchroniser le fichier actif (orange) OU les fichiers en mémoire (émeraude) dans SQLite DO
          let effectivePriorityId = primaryDocStableId || agentPriorityFileId || '';
          const normalizedDocImages = Array.isArray(activeDocumentInfo?.documentImages)
            ? activeDocumentInfo.documentImages
                .filter((img: any) => typeof img?.base64 === 'string' && img.base64.length > 50)
                .slice(0, 4)
                .map((img: any, idx: number) => ({
                  base64: String(img.base64),
                  mimeType: String(img.mimeType || 'image/jpeg'),
                  name: String(img.name || `${mainDocName || 'Image'} ${idx + 1}`),
                }))
            : undefined;

          if (primaryDoc && primaryDocStableId && (resolvedAttachedText || activeImageInfo?.base64 || (normalizedDocImages && normalizedDocImages.length > 0))) {
            const syncKey = `${targetConvId}::${primaryDocStableId}`;
            if (!syncedAgentFilesRef.current.has(syncKey)) {
              syncedAgentFilesRef.current.add(syncKey);
              const upsertRes = await agentCtrl.upsertFile({
                fileId: primaryDocStableId,
                fileName: mainDocName || 'Document',
                mimeType: String(activeImageInfo?.mimeType || primaryDoc.type || primaryDoc.mimeType || ''),
                extractedText: resolvedAttachedText || '',
                imageBase64: activeModelDirectFileModeRef.current ? activeImageInfo?.base64 : undefined,
                documentImages: normalizedDocImages,
                pageCount: Number((primaryDoc as any)?.pageCount || (primaryDoc as any)?.totalPages || 0),
                setAsPriority: true,
              });
              if (upsertRes?.ok && typeof upsertRes.extractedText === 'string' && upsertRes.extractedText.trim()) {
                setCachedSessionExtractedText(targetConvId, primaryDocStableId, upsertRes.extractedText.trim());
              }
            }
            effectivePriorityId = primaryDocStableId;
          } else if (linkedConversationFiles.length > 0 || sessionDocs.length > 0) {
            // Aucun fichier orange actif : synchroniser le fichier PRINCIPAL en MÉMOIRE (prioritaire ou dernier envoyé) pour que l'IA l'utilise directement !
            const topMemDoc =
              primaryLinkedConversationFile ||
              getPrimarySessionDocument(targetConvId) ||
              sessionDocs.filter((d) => d.status === 'ready').slice(-1)[0] ||
              sessionDocs[sessionDocs.length - 1];
            if (topMemDoc?.fileId) {
              const syncKey = `${targetConvId}::${topMemDoc.fileId}`;
              effectivePriorityId = topMemDoc.fileId;
              if (!syncedAgentFilesRef.current.has(syncKey)) {
                let memText = getCachedSessionExtractedText(targetConvId, topMemDoc.fileId);

                // Si le cache RAM est froid (après rechargement F5), relire le fichier depuis IndexedDB/R2 ou perception D1
                if (!memText || memText.length < 40) {
                  const matchedStudyFile = (studyMenuFiles || []).find(
                    (f: any) =>
                      String(f?.id || '') === topMemDoc.fileId ||
                      String(f?.name || '').toLowerCase() === String(topMemDoc.fileName || '').toLowerCase()
                  );
                  const extractTarget = matchedStudyFile || {
                    id: topMemDoc.fileId,
                    name: topMemDoc.fileName,
                    mimeType: topMemDoc.mimeType,
                    type: topMemDoc.mimeType,
                    r2Key: (topMemDoc as any).r2Key,
                    url: (topMemDoc as any).url,
                  };
                  try {
                    const extracted = await extractDocumentDetails(extractTarget);
                    if (extracted?.textContent && !isPlaceholderExtractedText(extracted.textContent)) {
                      memText = extracted.textContent.trim();
                    }
                  } catch {}

                  if ((!memText || memText.length < 40) && targetUserId && targetUserId !== 'default-user') {
                    try {
                      const pText = await StudyCloudAPI.getAiFilePerception(targetUserId, topMemDoc.fileName);
                      if (typeof pText === 'string' && pText.trim().length > 40) {
                        memText = pText.trim();
                      }
                    } catch {}
                  }
                }

                if (memText && memText.trim().length > 20) {
                  syncedAgentFilesRef.current.add(syncKey);
                  await agentCtrl.upsertFile({
                    fileId: topMemDoc.fileId,
                    fileName: topMemDoc.fileName || 'Document',
                    mimeType: topMemDoc.mimeType || 'application/pdf',
                    extractedText: memText,
                    pageCount: Number(topMemDoc.pageCount || 0),
                    setAsPriority: true,
                  });
                }
              }
            }
          }

          activeAgentStreamRef.current = {
            convId: targetConvId,
            aiMsgId,
            userText,
          };
          const attachDirectVisionThisTurn = Boolean(
            activeModelDirectFileModeRef.current && shouldSendRawMediaThisTurn
          );
          if (primarySyncKey && (attachDirectVisionThisTurn || syncedAgentFilesRef.current.has(primarySyncKey))) {
            sentRawMediaKeysRef.current.add(primarySyncKey);
          }
          setAiActivityText(
            liveFocusedPageContext
              ? `Lecture de la page ${liveFocusedPageContext.page}…`
              : attachDirectVisionThisTurn && activeImageInfo?.base64
                ? "Analyse de l'image en cours…"
                : 'Réflexion en cours…'
          );
          const explicitChatTargetId = docChoice?.targetedDoc ? resolveItemStableFileId(docChoice.targetedDoc) : '';
          await agentCtrl.sendPrompt({
            prompt: userText,
            modelId: effectiveModelToSend,
            powerLevel: activeCreationModelObj?.supports_power_levels ? powerLevel : 'standard',
            language: options?.voiceLanguage || chatLanguage || 'fr',
            priorityFileId: explicitChatTargetId || effectivePriorityId || undefined,
            voiceMode: options?.source === 'live-voice',
            imageBase64: (attachDirectVisionThisTurn ? activeImageInfo?.base64 : undefined) || livePageVisualBase64 || undefined,
            mimeType: (attachDirectVisionThisTurn ? activeImageInfo?.mimeType : undefined) || (livePageVisualBase64 ? 'image/jpeg' : undefined),
            documentImages: attachDirectVisionThisTurn ? normalizedDocImages : undefined,
            focusedPageContext: liveFocusedPageContext,
          });
          return;
        } catch (agentErr) {
          console.warn('[AssistantChat] Repli fluide sur API standard après erreur CreationAgent:', agentErr);
          activeAgentStreamRef.current = null;
        }
      }

      // Si l'utilisateur cible explicitement un ancien fichier de la conversation dans un échange chat (hors CreationAgent) :
      // charger le contenu de ce fichier précis afin que la réponse porte exactement dessus.
      let fallbackTargetFileId = hasAttachedDoc ? (primaryDocStableId || undefined) : undefined;
      let fallbackTargetFileName = hasAttachedDoc ? mainDocName : undefined;
      let fallbackTargetFileContent = hasAttachedDoc ? resolvedAttachedText : undefined;
      let fallbackPreferPrimaryOnly = Boolean(isFromRightMenuCard);
      if (docChoice?.targetedDoc) {
        const chosenId = resolveItemStableFileId(docChoice.targetedDoc);
        const chosenName = String(docChoice.targetedDoc.name || docChoice.targetedDoc.title || docChoice.targetedDoc.fileName || '').trim();
        if (chosenId && chosenId !== primaryDocStableId) {
          let chosenText =
            (targetConvId ? getCachedSessionExtractedText(targetConvId, chosenId) : '') || '';
          if ((!chosenText || chosenText.trim().length < 40) && targetConvId) {
            try {
              const agentRes = await getCreationAgentFileText(targetConvId, chosenId);
              if (agentRes?.found && typeof agentRes.content === 'string' && agentRes.content.trim().length >= 20) {
                chosenText = agentRes.content.trim();
              }
            } catch {}
          }
          if ((!chosenText || chosenText.trim().length < 40) && targetUserId && targetUserId !== 'default-user' && chosenName) {
            try {
              const pText = await StudyCloudAPI.getAiFilePerception(targetUserId, chosenName);
              if (typeof pText === 'string' && pText.trim().length > 40) {
                chosenText = pText.trim();
              }
            } catch {}
          }
          fallbackTargetFileId = chosenId;
          fallbackTargetFileName = chosenName || fallbackTargetFileName;
          if (chosenText && chosenText.trim().length >= 20) {
            fallbackTargetFileContent = chosenText.trim();
          }
          fallbackPreferPrimaryOnly = true;
        }
      }

      if (liveFocusedPageContext?.text) {
        const livePageHeader = `[🎯 CONTENU EXACT DE LA PAGE ${liveFocusedPageContext.page}${liveFocusedPageContext.totalPages ? `/${liveFocusedPageContext.totalPages}` : ''} — « ${liveFocusedPageContext.fileName || fallbackTargetFileName || 'Document'} »]\n[--- Page ${liveFocusedPageContext.page} ---]\n${liveFocusedPageContext.text}`;
        fallbackTargetFileContent = fallbackTargetFileContent
          ? `${livePageHeader}\n\n${fallbackTargetFileContent}`
          : livePageHeader;
        if (!fallbackTargetFileId && liveFocusedPageContext.fileId) fallbackTargetFileId = liveFocusedPageContext.fileId;
        if (!fallbackTargetFileName && liveFocusedPageContext.fileName) fallbackTargetFileName = liveFocusedPageContext.fileName;
      }

      const aiResult = await sendChatMessageToAi({
        messages: chatHistory,
        prompt: userText,
        message: userText,
        userId: targetUserId,
        sessionId: targetConvId,
        conversationId: targetConvId,
        userMsgId: newUserMsgId,
        aiMsgId,
        creationId,
        model: effectiveModelToSend,
        selectedModel: effectiveModelToSend,
        powerLevel: activeCreationModelObj?.supports_power_levels ? powerLevel : 'standard',
        delmasMode: isOpenRouterModelId(effectiveModelToSend) ? 'powerful' : 'standard',
        isContinuation,
        is_continuation: isContinuation,
        apiKey: configuredToken || getGeminiApiKey() || undefined,
        apiToken: configuredToken || undefined,
        geminiApiKey: configuredToken || getGeminiApiKey() || undefined,
        requested_type: undefined,
        isOrchestratorChat: Boolean(orchestratorMode),
        orchestratorMode: orchestratorMode || undefined,
        orchestratorInstruction:
          orchestratorInstruction ||
          (options?.source === 'live-voice'
            ? `Discussion vocale en direct (langue active : ${options?.voiceLanguage || chatLanguage || 'fr'}) : réponds immédiatement et naturellement dans la langue utilisée par l'utilisateur dans son message (adapte-toi automatiquement s'il change de langue), sur un ton léger, détendu et chaleureux en 2 à 4 phrases fluides faites pour être écoutées. Ne force jamais l'utilisateur vers les cours ou les exercices s'il veut juste discuter librement.`
            : undefined),
        attachedFileId: fallbackTargetFileId,
        attachedFileName: fallbackTargetFileName,
        attachedFileContent: fallbackTargetFileContent,
        primaryFileId: fallbackTargetFileId,
        primaryFileName: fallbackTargetFileName,
        preferPrimaryOnly: fallbackPreferPrimaryOnly,
        sessionDocumentIds: linkedConversationFiles.map((d) => d.fileId),
        perceptionReport: (hasAttachedDoc && !isImageFile && !docChoice?.targetedDoc) ? (existingPerception || undefined) : undefined,
        imageBase64: (shouldSendRawMediaThisTurn ? activeImageInfo?.base64 : undefined) || livePageVisualBase64 || undefined,
        mimeType: (shouldSendRawMediaThisTurn ? activeImageInfo?.mimeType : undefined) || (livePageVisualBase64 ? 'image/jpeg' : undefined),
        focusedPageContext: liveFocusedPageContext,
        videoBase64: shouldSendRawMediaThisTurn ? activeVideoInfo?.videoBase64 : undefined,
        videoFrames: shouldSendRawMediaThisTurn ? activeVideoInfo?.videoFrames : undefined,
        videoMimeType: shouldSendRawMediaThisTurn ? activeVideoInfo?.mimeType : undefined,
        audioBase64: shouldSendRawMediaThisTurn ? activeAudioInfo?.audioBase64 : undefined,
        audioMimeType: shouldSendRawMediaThisTurn ? activeAudioInfo?.mimeType : undefined,
        documentBase64: shouldSendRawDocBase64 ? activeDocumentInfo?.documentBase64 : undefined,
        documentMimeType: shouldSendRawDocBase64 ? activeDocumentInfo?.documentMimeType : undefined,
        documentImages: shouldSendRawMediaThisTurn ? activeDocumentInfo?.documentImages : undefined,
        mediaType: shouldSendRawMediaThisTurn ? detectedMediaType : undefined,
        signal: abortSignal,
        abortSignal,
      });
      if (primarySyncKey && hasAttachedDoc) {
        sentRawMediaKeysRef.current.add(primarySyncKey);
      }

      // Si cette requête a été annulée
      if (abortSignal.aborted) {
        delete inFlightConvsRef.current[targetConvId];
        setConversationWaiting(targetConvId, false);
        setConversationTyping(targetConvId, false);
        if (currentConversationIdRef.current === targetConvId) {
          setRetryingMessageId(null);
          window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false, isCancelled: true, resetToPrompts: false } }));
        }
        return;
      }

      // Enregistrement durable (30 jours) de la perception dans Cloudflare D1 liée à la conversation
      if (currentMediaSignature && hasAttachedDoc) {
        if (aiResult?.perceptionReport) {
          cachedPerceptionReportsRef.current[currentMediaSignature] = aiResult.perceptionReport;
          StudyCloudAPI.saveAiFilePerception({
            userId: currentUserId,
            conversationId: targetConvId,
            fileSignature: currentMediaSignature,
            fileName: mainDocName || 'Document d\'étude',
            perceptionReport: aiResult.perceptionReport
          }).catch(err => console.warn('[AssistantChat] Erreur sauvegarde perception D1:', err));
        }
        analyzedMediaPerConvRef.current[convCacheKey] = currentMediaSignature;
        lastAnalyzedDocSignatureRef.current = currentMediaSignature;
        lastAnalyzedDocNameRef.current = mainDocName || '';
      } else {
        lastAnalyzedDocSignatureRef.current = '';
        lastAnalyzedDocNameRef.current = '';
      }

      const fullAiText = (aiResult as any).raw_response || (aiResult as any).rawResponse || aiResult.response || "Désolé, je n'ai pas pu obtenir de réponse.";
      const rawResponseText = fullAiText;
      setIsWaitingServer(false);
      setRetryingMessageId(null);

      let fullResponseText = aiResult.response || rawResponseText;
      fullResponseText = cleanTechnicalMediaJargon(fullResponseText)
        .replace(/(?:grâce à|via|selon|d'après|avec)\s+l'outil\s+de\s+vision/gi, "d'après votre document")
        .replace(/l'outil\s+de\s+vision\s+(?:a\s+extrait|montre|indique|permet\s+de)/gi, "l'analyse visuelle montre")
        .replace(/vous\s+pouvez\s+utiliser\s+l'outil\s+de\s+vision\s*(?:pour[^.\n]*)?[.]?/gi, "")
        .replace(/l'outil\s+de\s+vision/gi, "l'analyse multimédia")
        .replace(/expert\s+vision/gi, "l'analyse multimédia")
        .replace(/rapport\s+(?:ocr|vision|d'extraction)/gi, "énoncé");

      // 6. L'IA CHEF D'ORCHESTRE AUTONOME : DÉCISION DE L'IA ENTRE CHAT ET CRÉATION
      const hasCreationClues = Boolean(
        aiResult.mode === 'creation' ||
        (aiResult.creation_type && aiResult.creation_data) ||
        (isExplicitOverride && explicitToolType) ||
        /"decision"\s*:\s*"creation"/i.test(fullAiText) ||
        /"creation_data"/i.test(fullAiText) ||
        /<creation/i.test(fullAiText)
      );

      let creationParsed: any = null;
      let companionChatMessage = '';

      if (aiResult.creation_data) {
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
          detail: {
            phase: 'creating',
            isCreating: true,
            isLoading: true,
            isCreation: true,
            statusText: "Création en cours...",
            toolType: aiResult.creation_type || explicitToolType
          }
        }));
        let normType = normalizeCreationType(aiResult.creation_type || explicitToolType || 'questionnaire');
        if (explicitToolType && (explicitToolType.includes('vrai') || explicitToolType.includes('faux'))) {
          normType = explicitToolType.includes('test') ? 'vrai-ou-faux-test' : 'vrai-ou-faux';
        }
        let finalContent = aiResult.creation_data;
        if (normType === 'resume') {
          const rObj = finalContent?.summary || finalContent?.creation_data || finalContent;
          finalContent = {
            title: rObj.title || aiResult.creation_title || `Fiche de Résumé : ${mainDocName}`,
            theme: rObj.theme || rObj.domaine || '',
            overview: typeof rObj.overview === 'string' && !/^(?:j'ai\s+con[çc]u|j'ai\s+cr[ée][ée]|voici\s+votre|✨)/i.test(rObj.overview.trim()) ? rObj.overview : '',
            key_definitions: Array.isArray(rObj.key_definitions) ? rObj.key_definitions : (Array.isArray(rObj.definitions) ? rObj.definitions : []),
            formulas: Array.isArray(rObj.formulas) ? rObj.formulas : [],
            comparison_table: rObj.comparison_table || null,
            traps_and_tips: Array.isArray(rObj.traps_and_tips) ? rObj.traps_and_tips : [],
            practical_example: rObj.practical_example || null,
            active_recall: Array.isArray(rObj.active_recall) ? rObj.active_recall : (Array.isArray(rObj.activeRecall) ? rObj.activeRecall : []),
            key_takeaways: Array.isArray(rObj.key_takeaways) ? rObj.key_takeaways : (Array.isArray(rObj.keyTakeaways) ? rObj.keyTakeaways : (Array.isArray(rObj.keyPoints) ? rObj.keyPoints : [])),
            sections: Array.isArray(rObj.sections) ? rObj.sections : [],
            markdown: typeof rObj.markdown === 'string' ? rObj.markdown : '',
          };
        } else if (normType === 'vrai-ou-faux' || normType === 'vrai-ou-faux-test') {
          const rawAffs = Array.isArray(finalContent)
            ? finalContent
            : (finalContent?.affirmations || finalContent?.questions || finalContent?.items || finalContent?.statements || finalContent?.data);
          if (Array.isArray(rawAffs) && rawAffs.length > 0) {
            finalContent = {
              affirmations: rawAffs.slice(0, 18).map((a: any, idx: number) => {
                let isTrue = true;
                if (typeof a.is_true === 'boolean') isTrue = a.is_true;
                else if (typeof a.isTrue === 'boolean') isTrue = a.isTrue;
                else if (typeof a.reponse === 'boolean') isTrue = a.reponse;
                else if (typeof a.correctAnswer === 'boolean') isTrue = a.correctAnswer;
                else if (typeof a.is_true === 'string') isTrue = a.is_true.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
                else if (typeof a.isTrue === 'string') isTrue = a.isTrue.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
                else if (typeof a.reponse === 'string') isTrue = a.reponse.toLowerCase() === 'true' || a.reponse.toLowerCase() === 'vrai';
                const stmt = extractStatementText(a);
                return {
                  id: a.id || `vf_${idx + 1}`,
                  statement: stmt,
                  is_true: isTrue,
                  isTrue,
                  explanation: a.explanation || a.explication || a.justification || ''
                };
              }).filter((a: any) => a.statement && a.statement.length > 0 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(a.statement))
            };
          }
        } else if (normType === 'questionnaire' || normType === 'questionnaire-test') {
          const rawQs = Array.isArray(finalContent) ? finalContent : finalContent.questions;
          if (Array.isArray(rawQs)) {
            finalContent = {
              ...(typeof finalContent === 'object' && !Array.isArray(finalContent) ? finalContent : {}),
              questions: rawQs.slice(0, 18)
            };
          }
        }
        creationParsed = {
          title: aiResult.creation_title || `${normType.toUpperCase()} : ${mainDocName}`,
          content: finalContent,
          toolType: normType,
        };
        companionChatMessage = aiResult.chat_response || '';
      } else if (hasCreationClues || rawResponseText.includes('mindmap')) {
        const jsonMatch = rawResponseText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i) || rawResponseText.match(/(\{[\s\S]*\})/);
        const candidate = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : rawResponseText;
        const parsed = safeJsonParse(candidate);

        if (parsed && typeof parsed === 'object') {
          const parsedData = parsed.creation_data || (parsed.questions || parsed.affirmations || parsed.cards || parsed.root || parsed.branches || parsed.mermaid || parsed.overview || parsed.sections || parsed.chapters || parsed.pages || parsed.exercises || parsed.exercices || parsed.written_exercise || parsed.complete_exam ? parsed : null);
          if (parsedData) {
            let detectedType = parsed.creation_type;
            if (explicitToolType && (explicitToolType.includes('vrai') || explicitToolType.includes('faux'))) {
              detectedType = explicitToolType;
            } else if (!detectedType) {
              if (explicitToolType) {
                detectedType = explicitToolType;
              } else if (parsed.affirmations) {
                detectedType = 'vrai-ou-faux';
              } else if (parsed.questions) {
                detectedType = 'questionnaire';
              } else if (parsed.cards) {
                detectedType = 'carte-memoire';
              } else if (parsed.root || parsed.branches || parsed.mermaid) {
                detectedType = 'carte-mentale';
              } else if (parsed.overview) {
                detectedType = 'resume';
              } else if (parsed.chapters || parsed.pages) {
                detectedType = 'pdf';
              } else {
                detectedType = 'questionnaire';
              }
            }
            const normType = normalizeCreationType(detectedType);
            let finalContent = parsedData;
            if (normType === 'vrai-ou-faux' || normType === 'vrai-ou-faux-test') {
              const rawAffs = Array.isArray(finalContent)
                ? finalContent
                : (finalContent?.affirmations || finalContent?.questions || finalContent?.items || finalContent?.statements || finalContent?.data || parsed?.affirmations || parsed?.questions || []);
              if (Array.isArray(rawAffs) && rawAffs.length > 0) {
                finalContent = {
                  affirmations: rawAffs.slice(0, 18).map((a: any, idx: number) => {
                    let isTrue = true;
                    if (typeof a.is_true === 'boolean') isTrue = a.is_true;
                    else if (typeof a.isTrue === 'boolean') isTrue = a.isTrue;
                    else if (typeof a.reponse === 'boolean') isTrue = a.reponse;
                    else if (typeof a.correctAnswer === 'boolean') isTrue = a.correctAnswer;
                    else if (typeof a.is_true === 'string') isTrue = a.is_true.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
                    else if (typeof a.isTrue === 'string') isTrue = a.isTrue.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
                    else if (typeof a.reponse === 'string') isTrue = a.reponse.toLowerCase() === 'true' || a.reponse.toLowerCase() === 'vrai';
                    const stmt = extractStatementText(a);
                    return {
                      id: a.id || `vf_${idx + 1}`,
                      statement: stmt,
                      is_true: isTrue,
                      isTrue,
                      explanation: a.explanation || a.explication || a.justification || ''
                    };
                  }).filter((a: any) => a.statement && a.statement.length > 0 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(a.statement))
                };
              }
            } else if (normType === 'questionnaire' || normType === 'questionnaire-test') {
              const rawQs = Array.isArray(finalContent) ? finalContent : (finalContent.questions || parsed.questions || []);
              if (Array.isArray(rawQs)) {
                finalContent = {
                  ...(typeof finalContent === 'object' && !Array.isArray(finalContent) ? finalContent : {}),
                  questions: rawQs.slice(0, 18)
                };
              }
            }
            creationParsed = {
              title: parsed.creation_title || parsed.title || `${normType.toUpperCase()} : ${mainDocName}`,
              content: finalContent,
              toolType: normType,
            };
            companionChatMessage = parsed.chat_message || parsed.chat_response || '';
          }
        }

        // Détection de Mermaid Mindmap direct dans la réponse
        if (!creationParsed) {
          const mermaidMindmapMatch = rawResponseText.match(/```(?:mermaid)?\s*(mindmap[\s\S]*?)```/i) || (rawResponseText.trim().startsWith('mindmap') ? [rawResponseText, rawResponseText] : null);
          if (mermaidMindmapMatch) {
            creationParsed = {
              title: `Carte Mentale : ${mainDocName}`,
              content: { mermaid: mermaidMindmapMatch[1].trim() },
              toolType: 'carte-mentale'
            };
            companionChatMessage = "J'ai conçu votre carte mentale logique interactive !";
          }
        }

        // Si l'utilisateur a explicitement cliqué sur un bouton d'action ou demandé un module dans son message avec une véritable intention
        const explicitOrInferredType = explicitToolType || (hasExplicitCreationIntent(userText) ? (
          /vrai.*faux/i.test(userText) ? (/test/i.test(userText) ? 'vrai-ou-faux-test' : 'vrai-ou-faux') :
            /(?:questionnaire|quiz|quizz|qcms?|q\.?c\.?m\.?|choix\s+multiples?)/i.test(userText) ? (/test/i.test(userText) ? 'questionnaire-test' : 'questionnaire') :
              /carte\s*mentale|mindmap/i.test(userText) ? 'carte-mentale' :
                /flashcard|carte\s*m[ée]moire/i.test(userText) ? 'carte-memoire' :
                  /r[ée]sum[ée]|synth[èe]se/i.test(userText) ? 'resume' :
                    /(?:document\s+pdf|polycopi[eé]|en\s+pdf|sous\s+forme\s+de\s+(?:document\s+)?pdf)/i.test(userText) ? 'pdf' :
                      /exercice|devoir/i.test(userText) ? (/devoir/i.test(userText) ? 'devoir-complet' : 'exercices-ecrits') :
                        /infographie/i.test(userText) ? 'infographie' : null
        ) : null);

        if (!creationParsed && explicitOrInferredType) {
          const p = parseOrBuildAiCreation(explicitOrInferredType as any, fullAiText, mainDocName, userText);
          const hasValidOverview = p.content?.overview && typeof p.content.overview === 'string' && !/^(?:j'ai\s+con[çc]u|j'ai\s+cr[ée][ée]|voici\s+votre|✨)/i.test(p.content.overview.trim());
          const hasRealData = Boolean(
            (p.content?.questions && p.content.questions.length > 0) ||
            (p.content?.affirmations && p.content.affirmations.length > 0) ||
            (p.content?.formulas && p.content.formulas.length > 0) ||
            (p.content?.key_definitions && p.content.key_definitions.length > 0) ||
            (p.content?.cards && p.content.cards.length > 0) ||
            (p.content?.exercises && p.content.exercises.length > 0) ||
            (p.content?.exercices && p.content.exercices.length > 0) ||
            (p.content?.sections && p.content.sections.length > 0) ||
            p.content?.root || p.content?.columns || p.content?.metrics || p.content?.chapters || p.content?.pages ||
            hasValidOverview
          );
          if (p.content && hasRealData) {
            creationParsed = {
              title: p.title,
              content: p.content,
              toolType: explicitOrInferredType,
            };
          } else if (isExplicitOverride && explicitToolType) {
            creationParsed = {
              title: p.title || `${explicitToolType} : ${mainDocName}`,
              content: p.content || null,
              toolType: explicitToolType,
            };
          }
        }
      }

      // Sécurité anti-création dans le vide pour TOUS les modèles IA (actuels et futurs) :
      if (creationParsed && (!allDocs || allDocs.length === 0) && !hasPromptSubject && !hasConversationContext) {
        creationParsed = null;
        fullResponseText = `Pour que je puisse concevoir votre **création**, merci de me préciser sur quel cours ou sujet elle doit porter, ou de joindre votre fichier de cours (PDF, Word, photo d'exercice).\n\n[QUESTIONS_SUGGÉRÉES]\n- Questionnaire Test noté sur les Lois de Newton en Physique\n- Vrai ou Faux Test sur la Génétique et l'ADN en SVT\n- Carte Conceptuelle sur les Fonctions et Dérivées en Mathématiques\n- Devoir Complet d'examen officiel sur la Thermodynamique`;
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false, isCreation: false, resetToPrompts: true } }));
      }
      // RÈGLE ANTI-DÉTOURNEMENT POUR LES QUESTIONS CONVERSATIONNELLES OU D'OBSERVATION D'IMAGE :
      // Si l'étudiant pose une question simple sur l'image ou entame un dialogue direct sans avoir explicitement demandé un format de création,
      // on force le mode CHAT et on annule la création autonome !
      const isPureConversationalOrVisionQuery = !isExplicitOverride && !explicitToolType && (
        /^(?:tu\s+vois|tu\s+peux\s+voir|est-ce\s+que\s+tu\s+vois|vois-tu|qu'est-ce\s+que\s+tu\s+vois|que\s+vois-tu|d[eé]cris|lis|peux-tu\s+lire|tu\s+arrives\s+à\s+voir|bonjour|salut|coucou)/i.test(userText.trim()) ||
        /^(?:tu\s+vois\s+l['’]image|tu\s+vois\s+limage|tu\s+la\s+vois|c'est\s+quoi\s+sur\s+l'image)/i.test(userText.trim().replace(/\s+/g, ' '))
      );

      if (isPureConversationalOrVisionQuery && creationParsed) {
        creationParsed = null;
      }

      // RÈGLE ABSOLUE POUR LA CONVERSATION :
      // Si l'étudiant n'a pas expressément demandé une création (isExplicitCreationRequest est faux),
      // ou si des créations d'arrière-plan sont actives : le message reste STRICTEMENT une discussion de chat !
      // Aucune création n'est créée, l'espace création ne bouge pas et ne bascule pas.
      // Toutes les créations demandées sont exécutées par le pool des 3 agents en arrière-plan
      if (!isExplicitCreationRequest || Boolean(orchestratorMode)) {
        creationParsed = null;
      }

      if (creationParsed && creationParsed.content) {
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
          detail: {
            phase: 'creating',
            isCreating: true,
            isLoading: true,
            isCreation: true,
            statusText: "Création en cours...",
            toolType: creationParsed.toolType || explicitToolType
          }
        }));
        let effectiveToolType = creationParsed.toolType || explicitToolType || 'questionnaire';
        if (effectiveToolType === 'vrai-ou-faux' || effectiveToolType === 'vrai-ou-faux-test') {
          const rawAffs = Array.isArray(creationParsed.content)
            ? creationParsed.content
            : (creationParsed.content?.affirmations || creationParsed.content?.questions || creationParsed.content?.items || creationParsed.content?.statements || creationParsed.content?.data || []);
          if (Array.isArray(rawAffs) && rawAffs.length > 0) {
            creationParsed.content = {
              affirmations: rawAffs.slice(0, 18).map((a: any, idx: number) => {
                let isTrue = true;
                if (typeof a.is_true === 'boolean') isTrue = a.is_true;
                else if (typeof a.isTrue === 'boolean') isTrue = a.isTrue;
                else if (typeof a.reponse === 'boolean') isTrue = a.reponse;
                else if (typeof a.correctAnswer === 'boolean') isTrue = a.correctAnswer;
                else if (typeof a.is_true === 'string') isTrue = a.is_true.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
                else if (typeof a.isTrue === 'string') isTrue = a.isTrue.toLowerCase() === 'true' || a.isTrue.toLowerCase() === 'vrai';
                else if (typeof a.reponse === 'string') isTrue = a.reponse.toLowerCase() === 'true' || a.reponse.toLowerCase() === 'vrai';
                const stmt = extractStatementText(a);
                return {
                  id: a.id || `vf_${idx + 1}`,
                  statement: stmt,
                  is_true: isTrue,
                  isTrue,
                  explanation: a.explanation || a.explication || a.justification || ''
                };
              }).filter((a: any) => a.statement && a.statement.length > 0 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(a.statement))
            };
          }
        } else if (effectiveToolType === 'questionnaire' || effectiveToolType === 'questionnaire-test') {
          const rawQs = Array.isArray(creationParsed.content) ? creationParsed.content : creationParsed.content.questions;
          if (Array.isArray(rawQs)) {
            creationParsed.content = {
              ...(typeof creationParsed.content === 'object' && !Array.isArray(creationParsed.content) ? creationParsed.content : {}),
              questions: rawQs.slice(0, 18)
            };
          }
        }
        let newCreation: AiCreation | null = null;
        if (creationParsed && creationParsed.content) {
          const estimatedPromptTokens = Math.max(55, Math.ceil(((userText || '').length + (aiResult.response || '').length) / 3.8));
          const respTokens = aiResult.tokens || (typeof aiResult.usage?.totalTokens === 'number' ? aiResult.usage.totalTokens : estimatedPromptTokens);
          const respCredits = typeof aiResult.credits_deducted === 'number' && aiResult.credits_deducted > 0
            ? aiResult.credits_deducted
            : (typeof aiResult.credits === 'number' && aiResult.credits > 0 ? aiResult.credits : convertTokensToCredits(respTokens, tokensPerCredit));

          if (creationParsed.content && typeof creationParsed.content === 'object') {
            creationParsed.content.tokens = respTokens;
            creationParsed.content.credits = respCredits;
          }

          newCreation = {
            id: creationId || (aiResult as any).creation_id || ('ai-' + Date.now()),
            userId: targetUserId,
            fileId: activePreviewItem?.id,
            conversationId: targetConvId,
            toolType: effectiveToolType,
            title: creationParsed.title,
            content: creationParsed.content,
            sourceFileName: mainDocName,
            createdAt: new Date().toISOString(),
            version: 1,
            status: 'ready',
            tokens: respTokens,
            credits: respCredits,
          };

          // Sauvegarde dans le cache local spécifique à CETTE conversation
          const localConvCreasRaw = safeGetItem(`studycloud_conv_creations_${targetConvId}`);
          let localConvCreas: AiCreation[] = [];
          if (localConvCreasRaw) {
            try { localConvCreas = JSON.parse(localConvCreasRaw) || []; } catch { }
          }
          const updatedConvCreas = [newCreation, ...localConvCreas.filter(c => c.id !== newCreation!.id)];
          safeSetItem(`studycloud_conv_creations_${targetConvId}`, JSON.stringify(updatedConvCreas));

          // Sauvegarde dans le cache global persistant
          try {
            const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
            let currentList = cachedRaw ? JSON.parse(cachedRaw) : [];
            if (!Array.isArray(currentList)) currentList = [];
            const updatedList = [newCreation, ...currentList.filter((c: any) => c.id !== newCreation!.id)].slice(0, 50);
            localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedList));
            localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedList));
            localStorage.setItem('studycloud_active_creation', JSON.stringify(newCreation));
          } catch { }

          // LOT 4 : Déduplication D1 — n'écrit en base que si le backend ne l'a pas déjà sauvegardée
          const inlineServerPersisted = Boolean((aiResult as any)?.persistedToCloud);
          const creationWithCloudFlag = { ...newCreation, persistedToCloud: true } as AiCreation & { persistedToCloud?: boolean };

          if (!inlineServerPersisted) {
            StudyCloudAPI.saveAiCreationRecord({
              id: newCreation.id,
              conversationId: targetConvId,
              type: effectiveToolType,
              title: newCreation.title,
              content: newCreation.content,
            }).catch(err => {
              console.warn('[AssistantChat] Erreur saveAiCreationRecord:', err);
            });

            if (targetUserId && targetUserId !== 'default-user') {
              StudyCloudAPI.saveAiContent({
                id: newCreation.id,
                userId: targetUserId,
                fileId: activePreviewItem?.id || null,
                conversationId: targetConvId,
                toolType: effectiveToolType,
                title: newCreation.title || 'Création Studio',
                contentJson: newCreation.content,
                sourceFileName: mainDocName || undefined,
                isPinned: false,
              }).then(() => {
                window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: newCreation!.id, creation: creationWithCloudFlag } }));
              }).catch(err => {
                console.warn('[AssistantChat] Erreur sauvegarde D1 création générée:', err);
              });
            }
          } else {
            window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: newCreation.id, creation: creationWithCloudFlag } }));
          }

          // Si l'utilisateur est toujours dans CETTE conversation, mise à jour immédiate de l'affichage Création
          if (currentConversationIdRef.current === targetConvId) {
            setActiveCreation(newCreation);
            setSessionCreations(updatedConvCreas);
            window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', { detail: { creationId: newCreation.id, status: 'ready', creation: creationWithCloudFlag } }));
            window.dispatchEvent(new CustomEvent('ai-creation-ready', { detail: { creation: creationWithCloudFlag } }));
            window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false } }));
            // Sur mobile, ne basculer automatiquement vers le Studio (tab 2) QUE si la création a été initiée depuis les cartes du Studio
            if (options?.source === 'right-menu-cards') {
              window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
            }
          }

          // Nettoyage radical du texte pour la discussion : JAMAIS de JSON brut !
          const candidateIntro = companionChatMessage || aiResult.chat_response || '';
          const cleanIntro = cleanChatText(candidateIntro);

          fullResponseText = `${cleanIntro ? cleanIntro + '\n\n' : ''}✨ J'ai généré votre **${newCreation.title}** directement dans votre espace **Création** !

👉 *Retrouvez et testez votre création dans le volet de droite (ou l'onglet Création sur mobile).*`;
        }
      } else {
        // BRANCHE DISCUSSION SIMPLE DANS LE CHAT : Réponse directe sans rien déranger dans l'espace création
        const candidateText = (rawResponseText && !rawResponseText.trim().startsWith('{') && rawResponseText.length > (aiResult.chat_response?.length || 0))
          ? rawResponseText
          : (aiResult.response || aiResult.chat_response || rawResponseText);
        const cleaned = cleanChatText(candidateText);
        fullResponseText = stripAiReasoningScratchpad(cleaned) || "✨ Votre demande a été traitée avec succès.";

        // FILET DE SÉCURITÉ D'ORCHESTRATION POST-RÉPONSE :
        // Si les agents n'avaient pas encore été lancés en amont (ex: faute de frappe inédite ou formulation libre)
        // MAIS que l'IA sélectionnée a compris qu'il s'agit d'une demande de création (via [LANCER_AGENTS: ...] ou en annonçant la génération dans "Mes Créations"),
        // on déclenche immédiatement les agents en arrière-plan !
        const agentTagMatch = fullResponseText.match(/\[LANCER_AGENTS\s*:\s*([^\]]+)\]/i);
        if (agentTagMatch) {
          fullResponseText = fullResponseText.replace(/\[LANCER_AGENTS\s*:\s*[^\]]+\]/gi, '').trim();
        }
        const isPurelyConversationalUser = /^(?:merci|ok|d['’]?accord|bonjour|salut|super|merci\s+beaucoup|mercii+|tr[eè]s\s+bien|parfait|cool|yes|oui)\s*[!.?]*$/i.test((userText || '').trim());
        const userHasIntent = hasExplicitCreationIntent(userText);
        const aiAnnouncedGeneration = Boolean(agentTagMatch) && userHasIntent && !isPurelyConversationalUser;
        if (!hasDispatchedAgents && hasEducationalContext && !needsMultiDocClarification && !needsSubjectClarification && aiAnnouncedGeneration) {
          let postDetectedFormats: AiCreationType[] = [];
          if (agentTagMatch && agentTagMatch[1]) {
            const rawTokens = agentTagMatch[1].split(/[,;|]+/).map(s => s.trim()).filter(Boolean);
            for (const tok of rawTokens) {
              const fromTok = detectAllCreationFormats(tok, undefined, undefined);
              if (fromTok.length > 0) {
                postDetectedFormats.push(...fromTok);
              } else {
                postDetectedFormats.push(normalizeCreationType(tok) as AiCreationType);
              }
            }
          }
          if (postDetectedFormats.length === 0) {
            postDetectedFormats = detectAllCreationFormats(userText, undefined, undefined);
          }
          // Déduplication stricte des formats pour ne jamais lancer deux fois la même création ni ajouter de format non demandé
          const uniquePostFormats: AiCreationType[] = [];
          for (const f of postDetectedFormats) {
            if (!uniquePostFormats.includes(f)) {
              uniquePostFormats.push(f);
            }
          }
          if (uniquePostFormats.length > 0) {
            dispatchAgentsForFormats(uniquePostFormats);
          }
        }

        // Si aucun agent de création ne tourne en arrière-plan, s'assurer que l'écran d'attente est au repos
        if (!hasDispatchedAgents && aiBackgroundManager.getRunningCount() === 0 && aiBackgroundManager.getQueuedCount() === 0) {
          window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false, isCreation: false, resetToPrompts: false } }));
        }
      }

      const effectiveModelName = currentModelDisplay || 'Agent Delmas';
      const respTokens = aiResult.tokens || (typeof aiResult.usage?.totalTokens === 'number' ? aiResult.usage.totalTokens : Math.max(55, Math.ceil(((userText || '').length + fullResponseText.length) / 3.8)));
      const respCredits = typeof aiResult.credits_deducted === 'number' && aiResult.credits_deducted > 0
        ? aiResult.credits_deducted
        : convertTokensToCredits(respTokens, tokensPerCredit);

      // Mettre à jour le cache local pour targetConvId en remplaçant le message streaming par la réponse finale
      const isAiTruncated = Boolean(
        aiResult?.truncated ||
        aiResult?.finish_reason === 'length' ||
        aiResult?.finish_reason === 'max_tokens'
      );
      const currentConvMsgsRaw = safeGetItem(`studycloud_conv_msgs_${targetConvId}`);
      let currentConvMsgs: Message[] = [];
      if (currentConvMsgsRaw) {
        try { currentConvMsgs = JSON.parse(currentConvMsgsRaw) || []; } catch { }
      }
      const finalizedConvMsgs = currentConvMsgs.map(m =>
        m.id === aiMsgId ? { ...m, text: fullResponseText, isStreaming: false, model: effectiveModelName, tokens: respTokens, credits: respCredits, truncated: isAiTruncated } : m
      );
      if (!finalizedConvMsgs.some(m => m.id === aiMsgId)) {
        finalizedConvMsgs.push({ id: aiMsgId, text: fullResponseText, sender: 'ai', isStreaming: false, model: effectiveModelName, tokens: respTokens, credits: respCredits, truncated: isAiTruncated });
      }
      safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(finalizedConvMsgs));

      // Sauvegarde Cloudflare D1 du message assistant complet avec horodatage ultérieur et crédits
      StudyCloudAPI.saveAiMessage({
        id: aiMsgId,
        conversationId: targetConvId,
        role: 'assistant',
        content: fullResponseText,
        created_at: new Date(Date.now() + 100).toISOString(),
        metadata: { model: effectiveModelName, tokens: respTokens, credits: respCredits }
      }).catch(() => { });

      // Marquer la tâche comme terminée dans le manager d'arrière-plan
      // aiBackgroundManager.completeAiTask(targetConvId, aiMsgId, fullResponseText, (creationParsed as any)?.content ? { title: creationParsed?.title, toolType: creationParsed?.toolType } : undefined);

      if (currentMediaSignature && hasAttachedDoc) {
        if (aiResult?.perceptionReport) {
          cachedPerceptionReportsRef.current[currentMediaSignature] = aiResult.perceptionReport;
          StudyCloudAPI.saveAiFilePerception({
            userId: currentUserId,
            fileSignature: currentMediaSignature,
            fileName: mainDocName || 'Document d\'étude',
            perceptionReport: aiResult.perceptionReport
          }).catch(err => console.warn('[AssistantChat] Erreur sauvegarde perception D1:', err));
        }
        analyzedMediaPerConvRef.current[convCacheKey] = currentMediaSignature;
        lastAnalyzedDocSignatureRef.current = currentMediaSignature;
        lastAnalyzedDocNameRef.current = mainDocName || '';
      } else {
        lastAnalyzedDocSignatureRef.current = '';
        lastAnalyzedDocNameRef.current = '';
      }

      // Si l'utilisateur est toujours dans CETTE conversation, mise à jour fluide de l'affichage
      if (currentConversationIdRef.current === targetConvId) {
        if (typingTimerRef.current) {
          clearInterval(typingTimerRef.current);
          typingTimerRef.current = null;
        }
        if (watchdogTimerRef.current) {
          clearTimeout(watchdogTimerRef.current);
          watchdogTimerRef.current = null;
        }

        let isAiMsgFinalized = false;
        const finalizeAiMessage = () => {
          if (isAiMsgFinalized || abortSignal.aborted) return;
          isAiMsgFinalized = true;
          delete inFlightConvsRef.current[targetConvId];
          setConversationWaiting(targetConvId, false);
          setConversationTyping(targetConvId, false);
          if (typingTimerRef.current) {
            clearInterval(typingTimerRef.current);
            typingTimerRef.current = null;
          }
          if (watchdogTimerRef.current) {
            clearTimeout(watchdogTimerRef.current);
            watchdogTimerRef.current = null;
          }

          if (currentConversationIdRef.current === targetConvId) {
            setMessages(prev => {
              const exists = prev.some(m => m.id === aiMsgId);
              if (!exists) {
                return [...prev, { id: aiMsgId, text: fullResponseText, sender: 'ai', isStreaming: false, model: effectiveModelName, tokens: respTokens, credits: respCredits, truncated: isAiTruncated }];
              }
              return prev.map(m =>
                m.id === aiMsgId ? { ...m, text: fullResponseText, isStreaming: false, model: effectiveModelName, tokens: respTokens, credits: respCredits, truncated: isAiTruncated } : m
              );
            });
            setRetryingMessageId(null);
            if (scrollContainerRef.current && !isUserScrolledUpRef.current) {
              scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
            }
          }
        };

        if ((typeof document !== 'undefined' && document.hidden) || fullResponseText.length < 30) {
          finalizeAiMessage();
          return;
        }

        const tickSpeed = 16;
        const targetDurationMs = Math.min(1000, Math.max(300, fullResponseText.length * 2));
        const totalTicks = Math.max(1, Math.floor(targetDurationMs / tickSpeed));
        const chunkSize = Math.max(8, Math.ceil(fullResponseText.length / totalTicks));
        let index = 0;

        watchdogTimerRef.current = setTimeout(() => {
          finalizeAiMessage();
        }, targetDurationMs + 600);

        typingTimerRef.current = setInterval(() => {
          try {
            if (abortSignal.aborted || currentConversationIdRef.current !== targetConvId) {
              finalizeAiMessage();
              return;
            }
            index += chunkSize;
            if (index >= fullResponseText.length) {
              finalizeAiMessage();
            } else {
              const partial = fullResponseText.slice(0, index);
              setMessages(prev => {
                const exists = prev.some(m => m.id === aiMsgId);
                if (!exists) {
                  return [...prev, { id: aiMsgId, text: partial, sender: 'ai', isStreaming: true, model: effectiveModelName }];
                }
                return prev.map(m =>
                  m.id === aiMsgId ? { ...m, text: partial, model: effectiveModelName } : m
                );
              });
            }
            if (scrollContainerRef.current && !isUserScrolledUpRef.current) {
              scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
            }
          } catch (_err) {
            finalizeAiMessage();
          }
        }, tickSpeed);
      } else {
        // L'utilisateur navigue sur une autre conversation : la tâche d'arrière-plan a persisté en toute discrétion
        delete inFlightConvsRef.current[targetConvId];
        setConversationWaiting(targetConvId, false);
        setConversationTyping(targetConvId, false);
      }

    } catch (err: any) {
      delete inFlightConvsRef.current[targetConvId];
      setConversationWaiting(targetConvId, false);
      setConversationTyping(targetConvId, false);
      if (abortSignal.aborted) {
        return;
      }
      // aiBackgroundManager.clearTask(targetConvId);

      // Nettoyer le streaming dans le cache local
      const convMsgsRaw = safeGetItem(`studycloud_conv_msgs_${targetConvId}`);
      if (convMsgsRaw) {
        try {
          const list = JSON.parse(convMsgsRaw);
          if (Array.isArray(list)) {
            const cleanedList = list.filter(m => m.id !== aiMsgId);
            safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(cleanedList));
          }
        } catch { }
      }

      if (currentConversationIdRef.current === targetConvId) {
        setRetryingMessageId(null);
        if (err?.name === 'AbortError' || err?.message?.includes('aborted')) {
          setIsWaitingServer(false);
          setIsTyping(false);
          return;
        }
        if (err?.code === 'PURCHASED_CREDITS_REQUIRED' || err?.isPurchasedCreditsRequired) {
          setIsWaitingServer(false);
          setIsTyping(false);
          setMessages(convBaseMessages);
          messagesRef.current = convBaseMessages;
          safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(convBaseMessages));
          setInputValue(userText);
          const selectedObj = availableModels.find((m) => m.id === selectedModel || m.model_id === selectedModel);
          setPaidCreditsModal({
            open: true,
            purchasedRemaining: typeof err?.purchased_remaining === 'number' ? err.purchased_remaining : 0,
            giftRemaining: typeof err?.gift_remaining === 'number' ? err.gift_remaining : null,
            modelName: selectedObj?.name || currentModelDisplay,
            message: err?.message || "Vous n'avez pas de crédit acheté. Le Mode Puissant ne fonctionne pas avec le crédit gratuit.",
          });
          return;
        }
        console.error('[AssistantChat] Erreur appel IA:', err);
        setIsWaitingServer(false);
        setIsTyping(false);
        window.dispatchEvent(new CustomEvent('ai-creation-error', { detail: { error: err.message } }));
        if (creationId) {
          window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
            detail: { creationId, status: 'error', errorText: err?.message }
          }));
          if (targetUserId && targetUserId !== 'default-user') {
            StudyCloudAPI.deleteAiContent(creationId, targetUserId).catch(() => { });
          }
        }
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', { detail: { phase: 'idle', isLoading: false, isError: true, resetToPrompts: true } }));

        const isNetwork = isNetworkError(err);
        const isFriendlyMsg = err.message && (err.message.includes("StudyCloud") || err.message.includes("disponible"));

        const errorMsg: Message = {
          id: (Date.now() + 1).toString(),
          text: isNetwork
            ? "Veuillez vérifier que votre appareil est bien connecté à Internet (Wi-Fi ou données mobiles)."
            : (isFriendlyMsg ? `⚠️ ${err.message}` : `⚠️ Erreur : ${err.message || "L'assistante StudyCloud n'est pas disponible pour le moment."}`),
          sender: 'ai',
          isStreaming: false,
          isError: true,
          errorType: isNetwork ? 'network' : 'server',
          retryPrompt: userText,
        };
        setMessages(prev => [...prev.filter(m => m.id !== aiMsgId), errorMsg]);
      }
    } finally {
      if (activeControllersByConvRef.current[targetConvId] === controller) {
        delete activeControllersByConvRef.current[targetConvId];
      }
      // Garantie absolue anti-blocage : si aucun timer de frappe n'est actif, libérer le verrou de conversation
      if (!typingTimerRef.current && inFlightConvsRef.current[targetConvId]) {
        delete inFlightConvsRef.current[targetConvId];
        setConversationWaiting(targetConvId, false);
        setConversationTyping(targetConvId, false);
      }
    }
  };

  // Lancement DIRECT et INSTANTANÉ depuis les 10 cartes du Studio de Créations (zéro blocage chat, zéro crédit chat gaspillé)
  const launchDirectCreationFromCard = async (detail: any) => {
    const promptText = (detail?.prompt || detail?.text || '').trim();
    const rawToolType = detail?.requested_type || detail?.requestedType || detail?.toolType;
    const requestedDocName = (detail?.docName || '').trim();

    if (isCreditInsufficient) {
      const hasCreditsNow = await verifyHasSufficientCreditsLive();
      if (!hasCreditsNow) {
        window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
          detail: { phase: 'idle', isLoading: false, isError: true, resetToPrompts: true }
        }));
        handleOpenAiSubscriptions();
        return;
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
        detail: { phase: 'idle', isLoading: false, isError: true, resetToPrompts: true }
      }));
      return;
    }

    const normFmt = normalizeCreationType(rawToolType || 'questionnaire') as AiCreationType;
    const isVisualTool =
      normFmt === ('infographie-image' as any) ||
      normFmt === ('image-generation' as any) ||
      normFmt === ('image-enhance' as any);

    // Double filet de sécurité : aucune génération visuelle ne démarre sans confirmation explicite
    if (isVisualTool && !detail?.verifiedByUser) {
      window.dispatchEvent(
        new CustomEvent('studycloud-open-visual-verify', {
          detail: {
            toolType: normFmt,
            initialPrompt: '',
          },
        })
      );
      return;
    }

    const formatTitle = CREATION_NAME_MAP[normFmt] || detail?.cardTitle || CREATION_FORMAT_LABELS[normFmt] || "Support d'apprentissage";

    // Cibler en priorité le document actif (ou le fichier principal lié de la conversation = dernier envoyé / coché prioritaire)
    const isCustomSource = detail?.sourceMode === 'custom';
    const targetDocs: any[] = [];
    if (!isCustomSource) {
      const requestedPrioId = String(detail?.primaryFileId || '').trim();
      if (requestedPrioId) {
        const matchedLinked = linkedConversationFiles.find(
          (f) => f.fileId === requestedPrioId || f.id === requestedPrioId
        );
        if (matchedLinked) {
          const matchedStudy = (studyMenuFiles || []).find(
            (sf: any) =>
              String(sf?.id || '') === matchedLinked.fileId ||
              String(sf?.name || '').trim().toLowerCase() === matchedLinked.fileName.trim().toLowerCase()
          );
          targetDocs.push({
            ...(matchedStudy || {}),
            ...matchedLinked,
            id: matchedStudy?.id || matchedLinked.fileId,
            fileId: matchedLinked.fileId,
            name: matchedLinked.fileName,
            fileName: matchedLinked.fileName,
            isSessionSelected: true,
          });
        }
      }

      if (targetDocs.length === 0 && resolvedActiveItem && (resolvedActiveItem.name || resolvedActiveItem.title || resolvedActiveItem.fileName)) {
        targetDocs.push({ ...resolvedActiveItem, isOrangeActive: true });
      }

      if (targetDocs.length === 0 && primaryLinkedConversationFile) {
        const matchedStudy = (studyMenuFiles || []).find(
          (sf: any) =>
            String(sf?.id || '') === primaryLinkedConversationFile.fileId ||
            String(sf?.name || '').trim().toLowerCase() === primaryLinkedConversationFile.fileName.trim().toLowerCase()
        );
        targetDocs.push({
          ...(matchedStudy || {}),
          ...primaryLinkedConversationFile,
          id: matchedStudy?.id || primaryLinkedConversationFile.fileId,
          fileId: primaryLinkedConversationFile.fileId,
          name: primaryLinkedConversationFile.fileName,
          fileName: primaryLinkedConversationFile.fileName,
          isSessionSelected: true,
        });
      }

      if (targetDocs.length === 0) {
        const sessionPrimary =
          getPrimarySessionDocument(currentConversationIdRef.current) ||
          (sessionDocs || []).filter((d: any) => d?.isSelected).slice(-1)[0] ||
          (sessionDocs || []).filter((d: any) => d?.status === 'ready').slice(-1)[0] ||
          (sessionDocs || []).slice(-1)[0];
        if (sessionPrimary) {
          targetDocs.push({ ...sessionPrimary, isSessionSelected: true });
        }
      }

      if (targetDocs.length === 0 && Array.isArray(attachedResources) && attachedResources.length > 0) {
        targetDocs.push({ ...attachedResources[0], isAttachedChat: true });
      }
    }

    if (targetDocs.length === 0 && !requestedDocName && !(detail?.verifiedByUser && isCustomSource)) {
      // Aucun document actif : basculer vers le dialogue normal pour demander le sujet
      window.dispatchEvent(new CustomEvent('open-assistant-chat'));
      window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 0 } }));
      sendMessage(promptText || `Crée ${formatTitle}`, normFmt, { source: 'right-menu-cards' });
      return;
    }

    const targetConvId = currentConversationIdRef.current;
    const targetUserId =
      (currentUserId && currentUserId !== 'default-user' ? currentUserId : '') ||
      getCurrentUserId() ||
      safeGetItem('studycloud_user_id', '') ||
      currentUserId;
    const primaryDoc = isCustomSource ? null : targetDocs[0] || resolvedActiveItem || null;
    const customLabel = String(detail?.customTitle || '').trim();
    const mainDocName = isCustomSource
      ? ''
      : requestedDocName ||
        primaryDoc?.name ||
        primaryDoc?.title ||
        primaryDoc?.fileName ||
        resolvedActiveName ||
        "Document d'étude";

    const currentCreationId = 'crea-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const currentTaskId = 'task-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const displaySubject = isCustomSource ? customLabel || requestedDocName : mainDocName;
    const cTitle = displaySubject ? `${formatTitle} : ${displaySubject}` : formatTitle;
    const willQueuePreview = aiBackgroundManager.getRunningCount() >= 3;

    // 1. Informer immédiatement RightMenu (affiche le suivi live 4 étapes avec le vrai creationId)
    window.dispatchEvent(new CustomEvent('studycloud-creation-enqueued', {
      detail: {
        id: currentCreationId,
        userId: targetUserId,
        conversationId: targetConvId,
        title: cTitle,
        toolType: normFmt,
        sourceFileName: isCustomSource ? undefined : mainDocName,
        createdAt: new Date().toISOString(),
        status: willQueuePreview ? 'queued' : 'generating',
        progressText: willQueuePreview
          ? "En attente... Démarrage dès qu'une création se termine"
          : "Étape 1/4 • Analyse et préparation...",
        isBackground: false,
      }
    }));

    if (!willQueuePreview) {
      window.dispatchEvent(new CustomEvent('ai-creation-status-update', {
        detail: {
          phase: 'creating',
          isCreating: true,
          isLoading: true,
          isCreation: true,
          toolType: normFmt,
          statusText: "Étape 1/4 • Analyse et préparation..."
        }
      }));
    }

    // 2. Lancer directement l'agent de création en arrière-plan (extraction + Workers AI + sauvegarde D1 + notification)
    aiBackgroundManager.enqueueCreationTask({
      taskId: currentTaskId,
      conversationId: targetConvId,
      userId: targetUserId,
      creationId: currentCreationId,
      title: cTitle,
      toolType: normFmt,
      prompt: promptText || `Conçois ${formatTitle} sur ${mainDocName}`,
      mainDocName,
    }, async () => {
      return await executeCreationApiCall({
        userText: promptText || `Conçois ${formatTitle} sur ${mainDocName}`,
        targetConvId,
        targetUserId,
        explicitToolType: normFmt,
        mainDocName,
        creationId: currentCreationId,
        creationTitle: cTitle,
        allDocs: targetDocs,
        messages: messagesRef.current || [],
        selectedModel,
        availableModels,
        currentConversationId: targetConvId,
        sessionCreations,
        resolvedActiveItem: isCustomSource ? null : primaryDoc || resolvedActiveItem,
        attachedResources: isCustomSource ? [] : attachedResources,
        activePreviewItem: isCustomSource ? null : primaryDoc || activePreviewItem,
        currentModelDisplay,
        activeDocumentInfo: null,
        activeImageInfo: null,
        sourceMode: detail?.sourceMode,
        userPrompt: typeof detail?.userPrompt === 'string' ? detail.userPrompt.trim() : undefined,
        customImageBase64: detail?.customImageBase64,
        explicitTargetOnly: !isCustomSource && targetDocs.length === 1,
      });
    });

    // 3. Journaliser une confirmation claire et concise dans le chat (0 crédit IA gaspillé !)
    const confirmMsgId = 'ai-card-' + Date.now();
    const targetSuffix = displaySubject ? ` sur **« ${displaySubject} »**` : '';
    const confirmMsg: Message = {
      id: confirmMsgId,
      text: willQueuePreview
        ? `**${formatTitle}**${targetSuffix} ajouté à la file d'attente du Studio de Créations.`
        : normFmt === ('image-enhance' as any)
        ? `**${formatTitle}** en cours${targetSuffix}. Suivez l'avancement en direct dans le Studio de Créations.`
        : `**${formatTitle}** en cours de création${targetSuffix}. Suivez l'avancement en direct dans le Studio de Créations.`,
      sender: 'ai',
      isStreaming: false,
      model: currentModelDisplay || 'Agent Delmas',
    };
    const nextConvMsgs = [...(messagesRef.current || []), confirmMsg];
    messagesRef.current = nextConvMsgs;
    safeSetItem(`studycloud_conv_msgs_${targetConvId}`, JSON.stringify(nextConvMsgs));
    if (currentConversationIdRef.current === targetConvId) {
      setMessages(nextConvMsgs);
    }
    // Enregistrer la conversation en base D1 puisqu'une création réelle vient d'y être lancée,
    // puis sauvegarder le message de confirmation et rafraîchir l'historique.
    const creationConvTitle = displaySubject
      ? `${formatTitle} : ${displaySubject}`
      : formatTitle;
    const persistThenSaveCreationMsg = async () => {
      const wasPersisted = persistedConvIdsRef.current.has(targetConvId);
      await ensureConversationPersisted(targetConvId, creationConvTitle);
      await StudyCloudAPI.saveAiMessage({
        id: confirmMsgId,
        conversationId: targetConvId,
        role: 'assistant',
        content: confirmMsg.text,
        created_at: new Date().toISOString(),
        metadata: { model: currentModelDisplay || 'Agent Delmas', tokens: 0, credits: 0 }
      });
      if (!wasPersisted) {
        loadConversations();
      }
    };
    persistThenSaveCreationMsg().catch(() => {});
  };

  // Références toujours fraîches pour éviter toute fermeture obsolète (stale closure) dans les écouteurs globaux
  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  const launchDirectCardRef = useRef(launchDirectCreationFromCard);
  launchDirectCardRef.current = launchDirectCreationFromCard;

  useEffect(() => {
    const handleAutoPrompt = (e: any) => {
      const detail = e?.detail || {};
      const promptText = detail.prompt || detail.text;
      const reqType = detail.requested_type || detail.requestedType || detail.toolType;
      const promptSource = detail.source;

      // Clic direct sur une carte de création avec document actif -> lancement immédiat 0 ms !
      if (promptSource === 'right-menu-cards' && detail.directLaunch && reqType) {
        launchDirectCardRef.current(detail);
        return;
      }

      if (promptText) {
        window.dispatchEvent(new CustomEvent('open-assistant-chat'));
        if (promptSource !== 'right-menu-cards' || !detail.hasDocument) {
          window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 0 } }));
        }
        sendMessageRef.current(promptText, reqType, { source: promptSource });
      }
    };
    window.addEventListener('auto-prompt', handleAutoPrompt as any);
    window.addEventListener('studycloud-trigger-creation', handleAutoPrompt as any);
    window.addEventListener('studycloud-submit-prompt', handleAutoPrompt as any);
    return () => {
      window.removeEventListener('auto-prompt', handleAutoPrompt as any);
      window.removeEventListener('studycloud-trigger-creation', handleAutoPrompt as any);
      window.removeEventListener('studycloud-submit-prompt', handleAutoPrompt as any);
    };
  }, []);

  useEffect(() => {
    const handleCancelFromCreation = (e: any) => {
      const creationId = e?.detail?.creationId;
      if (creationId) {
        aiBackgroundManager.clearTask(creationId);
      }
    };
    window.addEventListener('studycloud-cancel-creation', handleCancelFromCreation as any);
    return () => window.removeEventListener('studycloud-cancel-creation', handleCancelFromCreation as any);
  }, []);

  const handleSend = async () => {
    const activeConvId = currentConversationIdRef.current;
    if (
      isAiBusy ||
      isPreparingAttachment ||
      inFlightConvsRef.current[activeConvId] ||
      waitingConvIds[activeConvId] ||
      typingConvIds[activeConvId]
    ) {
      return;
    }
    if (isDictating) {
      stopDictation();
    }
    setPreProofreadText(null);
    if (isCreditInsufficient) {
      const hasCreditsNow = await verifyHasSufficientCreditsLive();
      if (!hasCreditsNow) {
        handleOpenAiSubscriptions();
        return;
      }
    }
    const trimmedInput = inputValue.trim();
    const stagedTarget = resolvedActiveItem || (Array.isArray(attachedResources) && attachedResources.length > 0 ? attachedResources[0] : null);
    if (!trimmedInput) {
      if (!stagedTarget) return;
      const targetName = String(stagedTarget?.name || stagedTarget?.title || stagedTarget?.fileName || '').toLowerCase();
      const targetType = String(stagedTarget?.type || stagedTarget?.mimeType || '').toLowerCase();
      const targetExt = String(stagedTarget?.extension || '').toLowerCase();
      const targetIsImg = Boolean(
        stagedTarget?.isImage ||
        targetType.startsWith('image/') ||
        /\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(targetName) ||
        ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(targetExt)
      );
      sendMessage(targetIsImg ? "Analyse cette image en détail." : "Analyse ce document en détail.");
      return;
    }
    sendMessage(trimmedInput);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (isAiBusy || isPreparingAttachment) return;
      handleSend();
    }
  };

  const handleQuickAction = (toolType: AiCreationType) => {
    const docName = activePreviewItem?.name || 'ce document';
    let prompt = '';
    switch (toolType) {
      case 'quiz':
        prompt = `Prépare un questionnaire QCM interactif sur "${docName}"`;
        break;
      case 'summary':
        prompt = `Génère un résumé détaillé et structuré de "${docName}"`;
        break;
      case 'mindmap':
        prompt = `Crée une carte mentale complète à partir de "${docName}"`;
        break;
      case 'infographic':
        prompt = `Élabore une infographie de synthèse sur "${docName}"`;
        break;
      case 'document':
        prompt = `Rédige une fiche d'étude exportable en PDF sur "${docName}"`;
        break;
    }
    sendMessage(prompt, toolType);
  };

  // Groupement et tri des conversations (épinglés toujours en haut par ordre d'épinglage, puis plus récents)
  const filteredConversations = sortConversations(
    conversations.filter(c =>
      !historySearch.trim() || c.title.toLowerCase().includes(historySearch.toLowerCase())
    )
  );

  return (
    <div className="flex flex-col h-full bg-[#1e2024] font-nunito relative z-50 overflow-hidden w-full max-w-full min-w-0 md:min-w-[550px] overscroll-contain">

      {/* EN-TÊTE SUPÉRIEUR (BOUTON HISTORIQUE, NOUVELLE CONVERSATION, PUISSANT/MOYEN, FERMER) */}
      <div className="flex items-center justify-between px-2 sm:px-4 py-1.5 sm:py-2.5 bg-[#23252a] border-b border-zinc-700/60 shrink-0 relative z-30 shadow-sm w-full max-w-full flex-nowrap gap-1 sm:gap-2">
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-nowrap shrink">
          {/* Bouton Historique (sans badge numérique afin de laisser toute la place au mot Historique) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsHistoryDrawerOpen(true);
            }}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg sm:rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[11px] sm:text-xs font-bold transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 touch-manipulation"
            title="Historique des discussions"
          >
            <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span>{tStudy("history_button", "Historique")}</span>
          </button>

          {/* Bouton + (Nouvelle discussion) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleStartNewConversation();
              textareaRef.current?.focus();
            }}
            className="p-1 sm:p-1.5 rounded-lg sm:rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 flex items-center justify-center touch-manipulation"
            title="Nouvelle discussion"
          >
            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-400" />
          </button>

          {/* Bouton carré Dossier : fichiers liés à cette conversation (comme dans le menu moyenne) */}
          <button
            type="button"
            data-testid="conversation-linked-files-btn"
            onClick={(e) => {
              e.stopPropagation();
              setIsLinkedFilesPanelOpen((prev) => !prev);
            }}
            className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border active:scale-95 shrink-0 touch-manipulation ${
              isLinkedFilesPanelOpen || linkedConversationFiles.length > 0
                ? 'bg-orange-500/15 border-orange-500/40 text-orange-300 hover:bg-orange-500/25'
                : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
            }`}
            title={`Fichiers liés à cette conversation (${linkedConversationFiles.length})`}
          >
            <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span className="hidden sm:inline">Dossier</span>
            <span className="px-1.5 py-0.5 rounded-md bg-zinc-900/80 text-[10px] font-extrabold text-orange-400 leading-none">
              {linkedConversationFiles.length}
            </span>
          </button>

          {/* Sélecteur unifié multi-modèles & niveaux de puissance dans l'en-tête */}
          <div className="relative shrink min-w-0">
            <AiModelPowerSelector
              models={creationAppModels}
              selectedModelId={activeCreationModelObj?.model_id || selectedModel}
              powerLevel={powerLevel}
              hasPurchasedCredits={livePurchasedCredits > 0}
              disabled={isAiBusy}
              direction="down"
              align="left"
              theme="dark"
              compact
              fallbackLabel={currentModelDisplay}
              onSelectModel={(model, nextPower) => {
                const chosenId = model.model_id || model.id;
                const starredId = getStarredDefaultModel(creationAppModels)?.model_id || null;
                setSelectedModel(chosenId);
                setPowerLevel(nextPower);
                saveAppAiSelection('creation-ia', chosenId, nextPower, starredId);
              }}
              onSelectPowerLevel={(level) => {
                const starredId = getStarredDefaultModel(creationAppModels)?.model_id || null;
                setPowerLevel(level);
                saveAppAiSelection('creation-ia', activeCreationModelObj?.model_id || selectedModel, level, starredId);
              }}
              onRequirePaidCredits={(model) => {
                setPaidCreditsModal({
                  open: true,
                  purchasedRemaining: livePurchasedCredits,
                  giftRemaining: liveGiftCredits,
                  modelName: model.nickname || model.name,
                  message: `Le modèle « ${model.nickname || model.name} » est réservé aux crédits IA payants. Rechargez votre compte pour l'utiliser.`,
                });
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
          {/* Sélecteur de langue dans la barre supérieure (décalé légèrement à gauche pour aérer le bouton Fermer) */}
          <div className="relative mr-1 sm:mr-1.5" ref={mainLangMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMainLangMenuOpen(prev => !prev);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 py-1 rounded-lg bg-[#282a2f] hover:bg-[#32353b] border border-zinc-700/80 text-zinc-200 text-[11px] sm:text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 touch-manipulation"
              title={`Langue de l'IA : ${currentChatLangObj.name}`}
            >
              <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-orange-400 shrink-0 hidden sm:inline" />
              <span className="text-xs sm:text-sm">{currentChatLangObj.flag}</span>
              <span className="hidden sm:inline text-[11px] font-semibold">{currentChatLangObj.code.toUpperCase()}</span>
              <ChevronDown className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-zinc-400 shrink-0" />
            </button>
            {isMainLangMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-52 max-w-[calc(100vw-32px)] bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn backdrop-blur-md">
                <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                  <span>Langue de l'IA</span>
                  <span className="text-[9px] text-orange-400 font-semibold">{currentChatLangObj.name}</span>
                </div>
                <div className="max-h-60 overflow-y-auto py-1 custom-scrollbar">
                  {SUPPORTED_CHAT_LANGUAGES.map((lang) => {
                    const isSelected = chatLanguage === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          handleSelectLanguage(lang.code);
                          setIsMainLangMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-orange-500/15 text-orange-400 font-bold'
                            : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm">{lang.flag}</span>
                          <span>{lang.name}</span>
                          <span className="text-[10px] text-zinc-500">({lang.nativeName})</span>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Bouton Fermer avec écriture "Fermer" toujours visible à côté du robot bleu */}
          {onClose && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full bg-orange-500/20 border border-orange-500/50 text-orange-400 text-[10px] sm:text-[11px] font-extrabold cursor-pointer hover:bg-orange-500/30 transition-colors shrink-0 touch-manipulation active:scale-95"
              title="Fermer l'Assistante StudyCloud"
            >
              <DelmasRobot size={15} />
              <span className="inline text-[10px] sm:text-[11px] font-extrabold text-orange-400 leading-none">{tStudy("close_button", "Fermer")}</span>
            </button>
          )}
        </div>
      </div>

      {/* PANNEAU DÉROULANT : FICHIERS LIÉS À CETTE CONVERSATION (numérotés #1, #2, #3... avec suppression directe en base) */}
      {isLinkedFilesPanelOpen && (
        <div
          data-testid="conversation-linked-files-panel"
          className="bg-[#181a20] border-b border-zinc-700/70 px-3 sm:px-4 py-2.5 shrink-0 max-h-60 overflow-y-auto animate-fadeIn z-20"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-orange-300 min-w-0">
              <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="truncate">
                Fichiers liés à cette conversation ({linkedConversationFiles.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsLinkedFilesPanelOpen(false)}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
              title="Fermer la liste"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {linkedConversationFiles.length === 0 ? (
            <div className="text-[11px] text-zinc-400 py-2 text-center">
              Aucun fichier envoyé dans cette discussion pour le moment. Sélectionnez un fichier puis appuyez sur la flèche d&apos;envoi pour le lier à l&apos;IA.
            </div>
          ) : (
            <>
              <div className="text-[10.5px] text-zinc-400 mb-2 leading-snug">
                L&apos;IA garde ces fichiers en mémoire. Citez son numéro (ex. <span className="text-orange-300 font-bold">#1</span> ou <span className="text-orange-300 font-bold">fichier numéro 1</span>) ou son nom à l&apos;écrit comme en vocal pour créer ou discuter dessus.
              </div>
              <div className="space-y-1.5">
                {linkedConversationFiles.map((f) => {
                  const isDeleting = deletingLinkedFileId === f.fileId;
                  const matchedStudyFile = (studyMenuFiles || []).find(
                    (sf: any) =>
                      String(sf?.id || '') === f.fileId ||
                      String(sf?.name || '').trim().toLowerCase() === f.fileName.trim().toLowerCase()
                  );
                  return (
                    <div
                      key={f.fileId}
                      data-testid={`linked-file-row-${f.index}`}
                      onClick={() => handleSelectPriorityLinkedFile(f)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                        f.isPriority
                          ? 'bg-orange-500/12 border-orange-500/50'
                          : 'bg-[#23252b] border-zinc-700/70 hover:border-orange-500/40'
                      }`}
                      title={f.isPriority ? 'Fichier principal actif pour l\'IA et les créations' : 'Cliquer pour définir comme fichier principal actif'}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-md bg-zinc-900/90 border border-zinc-700 text-[10.5px] font-extrabold text-orange-400 shrink-0">
                          #{f.index}
                        </span>
                        <FileText className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-zinc-100 truncate text-[11.5px]" title={f.fileName}>
                              {f.fileName}
                            </span>
                            {f.isPriority ? (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-500/20 border border-orange-500/40 text-orange-300 text-[9px] font-extrabold uppercase shrink-0">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                                Principal
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectPriorityLinkedFile(f);
                                }}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-orange-500/20 border border-zinc-600 hover:border-orange-500/40 text-zinc-300 hover:text-orange-300 text-[9px] font-bold transition cursor-pointer shrink-0"
                              >
                                Définir principal
                              </button>
                            )}
                          </div>
                          <div className="text-[9.5px] text-zinc-400">
                            {f.pageCount > 0 ? `${f.pageCount} page${f.pageCount > 1 ? 's' : ''} • ` : ''}
                            {f.status === 'ready' ? 'Mémorisé par l\'IA' : 'Traitement en cours'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {matchedStudyFile && onPreviewFile && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPreviewFile(matchedStudyFile);
                            }}
                            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-700 transition cursor-pointer"
                            title="Aperçu du fichier"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid="delete-linked-file-btn"
                          disabled={isDeleting}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteLinkedConversationFile(f);
                          }}
                          className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 disabled:opacity-50 transition cursor-pointer"
                          title="Supprimer ce fichier de la mémoire de cette conversation (l'IA l'oubliera)"
                        >
                          {isDeleting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TIROIR HISTORIQUE COULISSANT STYLE GEMINI */}
      {isHistoryDrawerOpen && (
        <div
          className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex animate-fadeIn touch-manipulation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsHistoryDrawerOpen(false);
              setOpenConvMenuId(null);
            }
          }}
        >
          <div
            className="w-full max-w-[310px] sm:max-w-[340px] h-full bg-[#1e2024] border-r border-zinc-800 flex flex-col p-4 shadow-2xl animate-slideInLeft"
            onClick={(e) => {
              e.stopPropagation();
              setOpenConvMenuId(null);
            }}
          >
            {/* Drawer Header */}
            <div className="flex flex-col gap-1.5 pb-3 border-b border-zinc-700/60 mb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <h3 className="text-xs sm:text-[13px] font-bold text-white whitespace-nowrap truncate">{tStudy("recent_discussions", "Discussions récentes")}</h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 relative" ref={drawerLangMenuRef}>
                  {/* Bouton sélecteur de langue (strictement horizontal : Globe + Drapeau + Code + Flèche) */}
                  <button
                    type="button"
                    onClick={() => setIsDrawerLangMenuOpen(!isDrawerLangMenuOpen)}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/80 text-zinc-200 text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 whitespace-nowrap shrink-0 select-none"
                    title={`Langue de l'IA : ${currentChatLangObj.name} (${currentChatLangObj.nativeName})`}
                  >
                    <Globe className="w-3 h-3 text-orange-400 shrink-0" />
                    <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap leading-none shrink-0">
                      <span>{currentChatLangObj.flag}</span>
                      <span className="font-bold tracking-tight">{currentChatLangObj.code.toUpperCase()}</span>
                    </span>
                    <ChevronDown className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                  </button>

                  {/* Dropdown Menu des Langues */}
                  {isDrawerLangMenuOpen && (
                    <div className="absolute right-6 top-full mt-1.5 w-52 bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn backdrop-blur-md">
                      <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                        <span>Langue de l'IA</span>
                        <span className="text-[9px] text-orange-400 font-semibold">{currentChatLangObj.name}</span>
                      </div>
                      <div className="max-h-60 overflow-y-auto py-1 custom-scrollbar">
                        {SUPPORTED_CHAT_LANGUAGES.map((lang) => {
                          const isSelected = chatLanguage === lang.code;
                          return (
                            <button
                              key={lang.code}
                              type="button"
                              onClick={() => {
                                handleSelectLanguage(lang.code);
                                setIsDrawerLangMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-orange-500/15 text-orange-400 font-bold'
                                  : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-sm">{lang.flag}</span>
                                <span>{lang.name}</span>
                                <span className="text-[10px] text-zinc-500">({lang.nativeName})</span>
                              </div>
                              {isSelected && <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => {
                      setIsHistoryDrawerOpen(false);
                      setOpenConvMenuId(null);
                    }}
                    className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Compteur des discussions affiché sous "Discussions récentes" (image 3) */}
              {conversations.length > 0 && (
                <div className="flex items-center gap-1.5 pl-5">
                  <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 text-[10px] font-black border border-orange-500/30">
                    {conversations.length}
                  </span>
                  <span className="text-[11px] font-semibold text-zinc-400">
                    {conversations.length > 1 ? 'discussions enregistrées' : 'discussion enregistrée'}
                  </span>
                </div>
              )}
            </div>

            {/* New Conversation Button inside drawer */}
            <button
              onClick={handleStartNewConversation}
              className="w-full mb-3 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md hover:brightness-110 active:scale-98 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{tStudy("new_discussion", "+ Nouvelle discussion")}</span>
            </button>

            {/* Search Input */}
            <div className="relative mb-3">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
              <input
                type="text"
                value={historySearch}
                onChange={e => setHistorySearch(e.target.value)}
                placeholder={tStudy("search_discussion", "Rechercher une discussion...")}
                className="w-full bg-[#282a2f] border border-zinc-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-zinc-400 outline-none focus:border-orange-500 transition-colors"
              />
            </div>

            {/* Conversations List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
              {isLoadingConversations ? (
                <div className="skeleton-wave-dark space-y-2 py-1" aria-busy="true" aria-label="Chargement des discussions">
                  {[
                    { w1: 'w-3/4', w2: 'w-1/2' },
                    { w1: 'w-5/6', w2: 'w-2/5' },
                    { w1: 'w-2/3', w2: 'w-1/2' },
                    { w1: 'w-4/5', w2: 'w-1/3' },
                    { w1: 'w-3/4', w2: 'w-2/5' },
                    { w1: 'w-3/5', w2: 'w-1/3' },
                  ].map((row, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-[#22242a]/90 border border-zinc-800/80 flex items-center gap-2.5"
                    >
                      <SkeletonWaveBox className="w-5 h-5 rounded-md shrink-0" />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <SkeletonWaveBox className={`h-3 ${row.w1} rounded-md`} />
                        <SkeletonWaveBox className={`h-2 ${row.w2} rounded-md opacity-70`} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="text-center text-zinc-500 text-xs py-8">
                  {tStudy("no_discussion_found", "Aucune discussion trouvée")}
                </div>
              ) : (
                filteredConversations.map((conv, index) => {
                  const isActive = conv.id === currentConversationId;
                  const isPinned = Boolean(conv.is_pinned);
                  const isMenuOpen = openConvMenuId === conv.id;
                  const openUpwards = index >= filteredConversations.length - 2 && filteredConversations.length > 3;

                  return (
                    <div
                      key={conv.id}
                      onClick={() => {
                        setOpenConvMenuId(null);
                        if (conv.id !== currentConversationIdRef.current) {
                          // LOT 4 : Verrouille la propriété avant le changement d'ID pour empêcher tout écrasement convA -> convB
                          messagesOwnerConvIdRef.current = '';
                          currentConversationIdRef.current = conv.id;
                        }
                        setCurrentConversationId(conv.id);
                        setCurrentConversationTitle(conv.title);
                        setIsHistoryDrawerOpen(false);
                      }}
                      className={`relative p-2.5 rounded-xl border transition-all cursor-pointer group flex items-center justify-between gap-2 ${isMenuOpen ? 'z-30' : 'z-10'} ${isActive
                          ? 'bg-orange-500/15 border-orange-500/50 text-white shadow-sm'
                          : isPinned
                            ? 'bg-amber-500/10 border-amber-500/35 text-zinc-100 hover:bg-amber-500/15 hover:border-amber-500/50'
                            : 'bg-[#26282d] border-zinc-800 text-zinc-300 hover:bg-[#2c2f35] hover:border-zinc-700'
                        }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {isPinned ? (
                          <Pin className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0 -rotate-45" />
                        ) : (
                          <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-orange-400' : 'text-zinc-400'}`} />
                        )}
                        <span className="text-xs font-bold truncate">
                          {conv.title}
                        </span>
                      </div>

                      {/* Bouton 3 traits toujours visible (téléphone & ordinateur) pour ouvrir le menu Épingler / Supprimer */}
                      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenConvMenuId(isMenuOpen ? null : conv.id);
                          }}
                          className={`p-1.5 rounded-lg transition-all cursor-pointer flex items-center justify-center touch-manipulation ${
                            isMenuOpen
                              ? 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                              : 'text-zinc-400 hover:text-white hover:bg-zinc-700/70 active:scale-95'
                          }`}
                          title="Options de la discussion"
                          aria-label="Options de la discussion"
                        >
                          <Menu className="w-3.5 h-3.5" />
                        </button>

                        {/* Petit menu contextuel (Épingler / Supprimer) */}
                        {isMenuOpen && (
                          <div className={`absolute right-0 ${openUpwards ? 'bottom-full mb-1' : 'top-full mt-1'} w-44 bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn backdrop-blur-md`}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenConvMenuId(null);
                                handleTogglePinConversation(conv);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-amber-500/15 hover:text-amber-300 transition-colors cursor-pointer text-left"
                            >
                              <Pin className={`w-3.5 h-3.5 shrink-0 ${isPinned ? 'text-amber-400 fill-amber-400 -rotate-45' : 'text-amber-400'}`} />
                              <span>{isPinned ? 'Désépingler' : 'Épingler en haut'}</span>
                            </button>
                            <div className="my-1 border-t border-zinc-800/80" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenConvMenuId(null);
                                handleDeleteConversation(conv.id, e);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer text-left"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Supprimer</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-6 flex flex-col select-text chat-selectable"
        style={{
          paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 24}px` : undefined,
          transition: 'padding-bottom 0.18s ease-out',
        }}
      >
        {messages.length === 0 && !isTyping && !isWaitingServer ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center max-h-full my-auto pb-10 px-4 animate-fadeIn">
            {/* Logo ADN officiel */}
            <div className="mb-3 relative group">
              <DnaLogo className="w-12 h-12 text-white drop-shadow-[0_0_12px_rgba(255,255,255,0.35)] transition-transform duration-300 group-hover:scale-105" glow={false} />
            </div>

            {/* Nom simple de l'agent sous le logo ADN */}
            <div className="mb-2.5 text-xs font-semibold text-zinc-300 tracking-wide">
              {currentModelDisplay}
            </div>

            {/* Titre spontané et fluide envoyé en temps réel par l'IA */}
            <h2 className="text-base sm:text-2xl font-bold text-white mb-2 tracking-tight min-h-[28px] sm:min-h-[32px] flex items-center justify-center text-center px-2">
              <span className="leading-snug">{displayedWelcomeTitle || welcomeGreeting.title}</span>
              {isTypingWelcome && (
                <span className="inline-block w-0.5 h-4 sm:h-5 bg-orange-400 ml-1.5 animate-pulse align-middle" />
              )}
            </h2>

            {/* Sous-titre dynamique bienveillant */}
            <p className="text-xs sm:text-sm font-medium text-white/85 max-w-sm leading-relaxed min-h-[20px] sm:min-h-[22px] px-2 text-center">
              {displayedWelcomeSubtitle || (!isTypingWelcome ? welcomeGreeting.subtitle : '')}
            </p>
          </div>
        ) : (
          messages
            .filter(msg => {
              if (String(msg.id || '').startsWith('ai-bg-') || String(msg.id || '').startsWith('agent-')) return false;
              if (msg.sender === 'ai' && !msg.isError) {
                const raw = String(msg.text || '').trim();
                if (!raw) return false;
                if (!msg.isStreaming && !cleanChatText(stripAiReasoningScratchpad(raw)).trim()) return false;
              }
              return true;
            })
            .map(msg => (
              <div key={msg.id} className="w-full shrink-0">
                {msg.sender === 'user' ? (
                  <div className="flex justify-end w-full group relative">
                    <div className="flex items-center gap-1.5 max-w-[85%]">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(msg.text);
                          setCopiedMsgId(msg.id);
                          setTimeout(() => setCopiedMsgId(null), 2000);
                        }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 cursor-pointer shrink-0"
                        title="Copier mon message"
                      >
                        {copiedMsgId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <div className="bg-[#2a2b2f] text-zinc-100 px-4 py-2.5 rounded-[24px] rounded-tr-[4px] text-[14px] sm:text-[15px] md:text-[16px] break-words shadow-sm select-text chat-selectable cursor-text">
                        <ChatMessageText text={msg.text} isUser={true} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col w-full text-zinc-100">
                    <div className="mb-2 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <DnaLogo className="w-5 h-5 drop-shadow-[0_0_2px_rgba(0,0,0,1)] text-white" glow={false} />
                        <span className="text-xs font-bold text-zinc-200 tracking-wide">{currentModelDisplay}</span>
                        {msg.isPowerMode && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-zinc-300 shadow-xs">
                            <Zap className="w-3 h-3 text-amber-400" />
                            <span>Puissant</span>
                          </span>
                        )}
                      </div>
                      {msg.attachedFileName && msg.attachedFileName !== 'Document d\'étude' && msg.attachedFileName !== 'Document source' && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {msg.attachedFileName.split(', ')
                            .filter(docName => docName && docName !== 'Document d\'étude' && docName !== 'Document source')
                            .map((docName, idx) => (
                              <div key={idx} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/15 border border-orange-500/30 text-[10px] font-semibold text-orange-300">
                                <FileText className="w-3 h-3 text-orange-400 shrink-0" />
                                <span className="truncate max-w-[140px] sm:max-w-[200px]">{docName}</span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    {isNetworkErrorMessage(msg) ? (
                      <NetworkErrorCard
                        retryPrompt={msg.retryPrompt}
                        isRetrying={retryingMessageId === msg.id && (isWaitingServer || isTyping)}
                        onRetry={() => {
                          const targetPrompt = msg.retryPrompt || (() => {
                            const idx = messages.findIndex(m => m.id === msg.id);
                            const before = idx >= 0 ? messages.slice(0, idx) : messages;
                            const lastUser = [...before].reverse().find(m => m.sender === 'user');
                            return lastUser?.text || '';
                          })();
                          setRetryingMessageId(msg.id);
                          if (targetPrompt) {
                            sendMessage(targetPrompt);
                          } else {
                            setRetryingMessageId(null);
                          }
                        }}
                      />
                    ) : msg.isError ? (
                      <div className="my-2 p-3 sm:p-3.5 rounded-2xl bg-[#1e2026] border border-zinc-700/80 text-zinc-200 flex items-start gap-3 w-full max-w-xl animate-fadeIn">
                        <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-xs sm:text-sm text-white mb-1">Service temporairement indisponible</div>
                          <div className="text-xs text-zinc-300 leading-relaxed font-normal">
                            {msg.text.replace(/^⚠️\s*(Erreur\s*(du\s*serveur|IA)?\s*:\s*)?/i, '')}
                          </div>
                          <button
                            type="button"
                            disabled={retryingMessageId === msg.id && (isWaitingServer || isTyping)}
                            onClick={() => {
                              const targetPrompt = msg.retryPrompt || (() => {
                                const idx = messages.findIndex(m => m.id === msg.id);
                                const before = idx >= 0 ? messages.slice(0, idx) : messages;
                                const lastUser = [...before].reverse().find(m => m.sender === 'user');
                                return lastUser?.text || '';
                              })();
                              setRetryingMessageId(msg.id);
                              if (targetPrompt) {
                                sendMessage(targetPrompt);
                              } else {
                                setRetryingMessageId(null);
                              }
                            }}
                            className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition-all cursor-pointer border border-zinc-700 active:scale-95 disabled:opacity-60"
                          >
                            <RotateCw className={`w-3 h-3 text-orange-400 ${retryingMessageId === msg.id && (isWaitingServer || isTyping) ? 'animate-spin' : ''}`} />
                            <span>{retryingMessageId === msg.id && (isWaitingServer || isTyping) ? 'Connexion...' : 'Réessayer'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (!msg.text || !msg.text.trim()) ? (
                      <div className="flex items-center gap-2.5 bg-[#26282d] px-3.5 py-2.5 rounded-2xl w-fit max-w-[90%] shadow-md mt-1 animate-fadeIn">
                        <DnaLogo className="w-5 h-5 animate-dna-spin-float shrink-0 text-orange-500" glow={true} />
                        <span className="text-xs sm:text-[13px] font-medium text-zinc-200 animate-pulse tracking-wide select-none">
                          {aiActivityText || 'Je réfléchis...'}
                        </span>
                      </div>
                    ) : (
                      <div className="text-[15px] sm:text-[16px] md:text-[17px] leading-[1.8] font-normal text-zinc-100 pl-1 select-text chat-selectable cursor-text">
                        <ChatMessageText
                          text={msg.text}
                          isUser={false}
                          isStreaming={msg.isStreaming}
                          onSelectSuggestion={(q) => { if (!isAiBusy) sendMessage(q); }}
                          pagePreviewContext={chatPagePreviewContext}
                        />
                      </div>
                    )}

                    {!msg.isStreaming && msg.text && !msg.isError && !isNetworkErrorMessage(msg) && (() => {
                      const isLastAssistant = msg.id === messages[messages.length - 1]?.id;
                      if (!isLastAssistant || !msg.truncated) return null;

                      const continuePrompt =
                        "Continue exactement là où tu t'es arrêté, sans répéter ce que tu as déjà écrit.";

                      return (
                        <div className="mt-3 mb-1 pl-1 flex items-center gap-2 flex-wrap animate-fadeIn">
                          <button
                            type="button"
                            disabled={isAiBusy}
                            onClick={() => { if (!isAiBusy) sendMessage(continuePrompt, undefined, { isContinuation: true }); }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 hover:text-white text-xs sm:text-[13px] font-bold shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none group"
                          >
                            <span>Continuer la réponse</span>
                            <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                          </button>
                        </div>
                      );
                    })()}

                    {!msg.isStreaming && msg.text && !msg.isError && !isNetworkErrorMessage(msg) && (
                      <div className="flex flex-col mt-3 pl-1">
                        {/* Affichage dépliable de la consommation totale en crédits (Tracé rouge Image 1) */}
                        {openCreditsMsgIds.has(msg.id) && (
                          <div className="mb-2.5 px-2.5 py-1 rounded-lg bg-zinc-900/95 border border-amber-500/35 text-amber-300 inline-flex items-center gap-1.5 text-xs animate-fadeIn shadow-xs w-fit">
                            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-[11px] font-medium text-zinc-300">{tStudy("consumption_label", "Consommation :")}</span>
                            <span className="text-xs font-bold text-amber-300">{getMessageCreditsDisplay(msg)}</span>
                          </div>
                        )}

                        <div className="flex items-center">
                          <div className="flex items-center gap-1 sm:gap-2 text-zinc-400">
                            <button
                              type="button"
                              onClick={() => handleReaction(msg.id, 'like')}
                              className={`p-1.5 sm:p-2 rounded-full transition-colors cursor-pointer ${msg.reaction === 'like'
                                  ? 'text-emerald-400 bg-emerald-500/20 hover:bg-emerald-500/30'
                                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                                }`}
                              title="Bonne réponse (j'aime)"
                            >
                              <ThumbsUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReaction(msg.id, 'dislike')}
                              className={`p-1.5 sm:p-2 rounded-full transition-colors cursor-pointer ${msg.reaction === 'dislike'
                                  ? 'text-rose-400 bg-rose-500/20 hover:bg-rose-500/30'
                                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                                }`}
                              title="Mauvaise réponse"
                            >
                              <ThumbsDown className="w-4 h-4" />
                            </button>
                            <div className="w-1 sm:w-2" />
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(msg.text);
                                setCopiedMsgId(msg.id);
                                setTimeout(() => setCopiedMsgId(null), 2000);
                              }}
                              className="p-1.5 sm:p-2 hover:bg-zinc-800 rounded-full transition-colors cursor-pointer text-zinc-400 hover:text-white flex items-center gap-1.5"
                              title="Copier la réponse"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="w-4 h-4 text-emerald-400" />
                                  <span className="text-[11px] font-bold text-emerald-400">Copié</span>
                                </>
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>

                            {/* Bouton Crédits de même taille avec texte 'credits' en bas (Tracé bleu Image 1) */}
                            <div className="flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => toggleCreditsVisibility(msg.id)}
                                className={`p-1.5 sm:p-2 rounded-full transition-all cursor-pointer flex items-center justify-center ${openCreditsMsgIds.has(msg.id)
                                    ? 'text-amber-400 bg-amber-500/20 hover:bg-amber-500/30 ring-1 ring-amber-500/40'
                                    : 'text-zinc-400 hover:text-amber-300 hover:bg-zinc-800'
                                  }`}
                                title="Afficher la consommation en crédits de cette réponse"
                              >
                                <Coins className="w-4 h-4 text-amber-400" />
                              </button>
                              <span className="text-[8.5px] font-semibold text-zinc-400 -mt-0.5 select-none leading-none">{tStudy("credits_label", "credits")}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
        )}

        {isWaitingServer && (
          <div className="flex flex-col w-full text-zinc-100 mb-4 animate-fadeIn">
            <div className="flex items-center gap-2.5 bg-[#26282d] px-3.5 py-2.5 rounded-2xl w-fit max-w-[90%] shadow-md">
              <DnaLogo className="w-5 h-5 animate-dna-spin-float shrink-0 text-orange-500" glow={true} />
              <span className="text-xs sm:text-[13px] font-medium text-zinc-200 animate-pulse tracking-wide select-none">
                {aiActivityText || 'Je réfléchis...'}
              </span>
            </div>
          </div>
        )}

        {showScrollBottomBtn && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="sticky bottom-2 self-end z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2a2d35]/95 hover:bg-orange-500 border border-zinc-700 hover:border-orange-400 text-zinc-300 hover:text-white text-xs font-bold shadow-xl transition-all cursor-pointer backdrop-blur-sm active:scale-95 animate-fadeIn"
            title="Revenir en bas du fil de discussion"
          >
            <ChevronDown className="w-3.5 h-3.5 text-orange-400 group-hover:text-white" />
            <span>Bas</span>
          </button>
        )}
      </div>

      {/* ZONE BASSE : FORMULAIRE DÉCOUPLÉ FLOTTANT AU-DESSUS DU CLAVIER SANS POUSSER LE FOND */}
      <div 
        className={`px-2.5 sm:px-5 pt-1.5 shrink-0 relative z-30 transition-all duration-150 ${
          isKeyboardOpen ? 'pb-1.5' : 'pb-4 sm:pb-6'
        }`}
        style={{
          transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
          transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
        }}
      >
        {/* BANDEAU CRÉDIT INSUFFISANT EN HAUT DU CLAVIER DE SAISIE */}
        {isCreditInsufficient && (
          <div className="mx-2 md:mx-4 mb-2.5 px-3.5 py-2.5 rounded-2xl bg-[#1e1315]/95 border-2 border-rose-500/50 shadow-[0_4px_20px_rgba(244,63,94,0.25)] flex items-center justify-between gap-2.5 animate-fadeIn z-20">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-1.5 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
                <Coins className="w-4 h-4 animate-pulse" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold text-rose-300 truncate">
                  Crédit IA insuffisant
                </span>
                <span className="text-[10px] text-zinc-300 truncate">
                  Votre solde de crédits est épuisé. Rechargez pour continuer.
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenAiSubscriptions}
              className="shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-stone-950 font-black text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
              title="Accéder au menu Crédits IA"
            >
              <span>Recharger</span>
              <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        )}

        <div className="relative mx-1.5 sm:mx-2 md:mx-4 rounded-2xl sm:rounded-3xl p-[1.5px] overflow-hidden bg-zinc-700/60 shadow-lg group max-w-full">
          {/* Liseré fin arc-en-ciel rotatif à 360° qui fait le tour complet */}
          <div
            className="absolute -inset-[250%] pointer-events-none animate-rainbow-spin"
            style={{
              background: 'conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 160deg, #ff3b30 200deg, #ff9500 230deg, #ffcc00 260deg, #34c759 290deg, #00c7be 315deg, #007aff 335deg, #af52de 355deg, transparent 360deg)',
              animation: 'rainbowBorderSpin 5s linear infinite',
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="relative flex flex-col gap-2 rounded-[20px] sm:rounded-[22.5px] p-2.5 sm:p-3.5 transition-all w-full h-full max-w-full box-border bg-[#282a2f]"
          >
            {importFeedback && importFeedback.type === 'error' && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] sm:text-xs animate-fadeIn bg-rose-950/80 border-rose-500/50 text-rose-200"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                  <span className="font-medium truncate">{importFeedback.message}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {importFeedback.type === 'error' && importFeedback.retryItem && (
                    <button
                      type="button"
                      disabled={isAiBusy || isPreparingAttachment}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleImportSingleFileToAi(importFeedback.retryItem, undefined, Boolean(importFeedback.isPrimary), true);
                      }}
                      className="px-2 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500 text-white text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Réessayer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => showImportFeedback(null)}
                    className="p-0.5 rounded hover:bg-white/10 text-current opacity-80 hover:opacity-100 cursor-pointer"
                    aria-label="Fermer la notification"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
            {(isDictating || isTranscribingDictation || dictationError) && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-zinc-900/80 border border-zinc-700/70 text-[11px]">
                {dictationError ? (
                  <span className="text-amber-300 font-medium truncate">{dictationError}</span>
                ) : isTranscribingDictation ? (
                  <span className="flex items-center gap-1.5 text-sky-300 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    Transcription de votre voix…
                  </span>
                ) : (
                  <span className="flex items-center gap-2 text-rose-300 font-semibold">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    Écoute en cours… parlez, puis appuyez sur le micro pour arrêter
                  </span>
                )}
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={inputValue}
              disabled={isAiBusy}
              onChange={(e) => {
                if (isAiBusy) return;
                setInputValue(e.target.value);
                if (preProofreadText !== null) setPreProofreadText(null);
              }}
              onFocus={() => {
                if (isAiBusy) return;
                setIsKeyboardOpen(true);
                window.scrollTo(0, 0);
                document.body.scrollTop = 0;
                document.documentElement.scrollTop = 0;
                setTimeout(() => {
                  window.scrollTo(0, 0);
                  document.body.scrollTop = 0;
                  document.documentElement.scrollTop = 0;
                  if (scrollContainerRef.current) {
                    scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
                  }
                }, 80);
              }}
              onBlur={() => {
                window.scrollTo(0, 0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                isAiBusy
                  ? "L'IA est en train de répondre… veuillez patienter"
                  : tStudy("chat_placeholder", "Posez votre question ou collez votre cours...")
              }
              rows={2}
              className="w-full bg-transparent text-white placeholder-zinc-400 text-xs sm:text-sm outline-none resize-none overflow-y-auto select-text transition-opacity disabled:opacity-40 disabled:cursor-not-allowed disabled:select-none"
            />

            {(() => {
              const activeStableId = resolvedActiveItem ? resolveItemStableFileId(resolvedActiveItem) : '';
              const maxAttachedSlots = Math.max(
                0,
                MAX_CONVERSATION_ATTACHED_FILES - (resolvedActiveName ? 1 : 0)
              );
              const visibleAttachedResources = (attachedResources || [])
                .filter((r: any) => {
                  if (!r) return false;
                  const rId = resolveItemStableFileId(r);
                  const rName = String(r?.name || r?.title || r?.fileName || '').toLowerCase();
                  const isSameAsActive =
                    Boolean(activeStableId && rId && rId === activeStableId) ||
                    Boolean(resolvedActiveName && rName && rName === resolvedActiveName.toLowerCase());
                  return !isSameAsActive;
                })
                .slice(0, maxAttachedSlots);
              const attachedStableIds = new Set(
                visibleAttachedResources.map((r: any) => resolveItemStableFileId(r)).filter(Boolean)
              );
              const activeDocState = resolvedActiveItem
                ? sessionDocs.find(
                    (d) =>
                      (activeStableId && (d.fileId === activeStableId || d.id === activeStableId)) ||
                      (resolvedActiveName && d.fileName.toLowerCase() === resolvedActiveName.toLowerCase())
                  )
                : undefined;
              const hasExplicitSelection = Boolean(resolvedActiveName || visibleAttachedResources.length > 0);
              const remainingMemorySlots = (hasExplicitSelection || composerSelectionDismissed)
                ? 0
                : MAX_CONVERSATION_ATTACHED_FILES;
              // Inclure TOUS les fichiers liés (CreationAgent DO + D1) avec le fichier principal (prioritaire ou dernier envoyé) EN TÊTE,
              // pour qu'après rechargement (F5) le fichier principal reste toujours affiché et coché !
              const memorizedOnlyDocs = (linkedConversationFiles.length > 0 ? linkedConversationFiles : sessionDocs)
                .filter((d) => {
                  if (d.status !== 'ready') return false;
                  const isSameAsActive =
                    Boolean(activeStableId && (d.fileId === activeStableId || d.id === activeStableId)) ||
                    Boolean(resolvedActiveName && d.fileName.toLowerCase() === resolvedActiveName.toLowerCase());
                  const isSameAsAttached =
                    attachedStableIds.has(d.fileId) ||
                    attachedStableIds.has(d.id) ||
                    visibleAttachedResources.some(
                      (r: any) => String(r?.name || '').toLowerCase() === d.fileName.toLowerCase()
                    );
                  return !isSameAsActive && !isSameAsAttached;
                })
                .sort((a: any, b: any) => {
                  const aPrio = a.isPriority || (primaryLinkedConversationFile && a.fileId === primaryLinkedConversationFile.fileId) ? 1 : 0;
                  const bPrio = b.isPriority || (primaryLinkedConversationFile && b.fileId === primaryLinkedConversationFile.fileId) ? 1 : 0;
                  if (aPrio !== bPrio) return bPrio - aPrio;
                  return Number(b.orderTs || 0) - Number(a.orderTs || 0);
                })
                .slice(0, remainingMemorySlots);
              const hasAnyContextChip = Boolean(
                resolvedActiveName || visibleAttachedResources.length > 0 || memorizedOnlyDocs.length > 0
              );

              // Vérifier si un fichier sélectionné existe déjà dans les fichiers liés de la conversation
              const isAlreadyLinkedInConversation = (item: any, stableId: string): boolean => {
                const lowerName = String(item?.name || item?.title || item?.fileName || '').trim().toLowerCase();
                return linkedConversationFiles.some((lf) => {
                  const lfName = String(lf.fileName || '').trim().toLowerCase();
                  return (
                    (Boolean(stableId) && (lf.fileId === stableId || lf.id === stableId)) ||
                    (Boolean(lowerName) && Boolean(lfName) && lfName === lowerName)
                  );
                });
              };
              const isFreshlySentThisSelection = (item: any, stableId: string): boolean => {
                const lowerName = String(item?.name || item?.title || item?.fileName || '').trim().toLowerCase();
                return Boolean(
                  (stableId && recentlySentFileIds[stableId]) ||
                  (lowerName && recentlySentFileIds[`name:${lowerName}`])
                );
              };

              // Détecter UNIQUEMENT les fichiers sélectionnés qui ne sont PAS encore importés dans la conversation
              // (Une fois importé, le fichier est connu de toutes les IA connectées : bouton coché vert, aucun renvoi inutile !)
              const unsentSelectedTargets: Array<{ item: any; id: string; isPrimary: boolean; isError: boolean; isDuplicate: boolean }> = [];
              if (resolvedActiveName && resolvedActiveItem) {
                const isImportingThis = Boolean(activeStableId && importingFileIds[activeStableId]);
                const isDocProcessing =
                  isImportingThis ||
                  activeDocState?.status === 'extracting' ||
                  activeDocState?.status === 'indexing';
                const alreadyInConv = isAlreadyLinkedInConversation(resolvedActiveItem, activeStableId);
                const isDocError = activeDocState?.status === 'error';
                const isDocImported = !isDocProcessing && !isDocError && (activeDocState?.status === 'ready' || alreadyInConv);
                if (!isDocProcessing && !isDocImported) {
                  unsentSelectedTargets.push({
                    item: resolvedActiveItem,
                    id: activeStableId || resolvedActiveName,
                    isPrimary: true,
                    isError: isDocError,
                    isDuplicate: false,
                  });
                }
              }
              visibleAttachedResources.forEach((res: any) => {
                const resId = resolveItemStableFileId(res);
                const resState = sessionDocs.find(
                  (d) =>
                    (resId && (d.fileId === resId || d.id === resId)) ||
                    d.fileName.toLowerCase() === String(res.name || '').toLowerCase()
                );
                const isImportingThis = Boolean(resId && importingFileIds[resId]);
                const isResProcessing =
                  isImportingThis ||
                  resState?.status === 'extracting' ||
                  resState?.status === 'indexing';
                const alreadyInConv = isAlreadyLinkedInConversation(res, resId);
                const isResError = resState?.status === 'error';
                const isResImported = !isResProcessing && !isResError && (resState?.status === 'ready' || alreadyInConv);
                if (!isResProcessing && !isResImported) {
                  unsentSelectedTargets.push({
                    item: res,
                    id: resId || String(res.name || ''),
                    isPrimary: false,
                    isError: isResError,
                    isDuplicate: false,
                  });
                }
              });

              const activeBubbleTargets = unsentSelectedTargets;
              const unsentHintKey =
                'new:' +
                activeBubbleTargets.map((u) => u.id).sort().join('|');
              const showUnsentComicBubble =
                activeBubbleTargets.length > 0 && dismissedUnsentFileHintKey !== unsentHintKey;

              return (
                <>
                  {/* Bulle d'indication ambre uniquement pour les fichiers pas encore importés dans la conversation */}
                  {showUnsentComicBubble && (
                    <div className="relative flex items-start justify-start pt-0.5 pb-1 animate-fadeIn">
                      <div
                        role="status"
                        data-testid="unsent-file-comic-bubble"
                        className="relative inline-flex items-center gap-2 max-w-full px-3 py-1.5 rounded-2xl border-2 bg-amber-400 text-stone-950 border-amber-200 shadow-[0_6px_18px_rgba(245,158,11,0.38)]"
                      >
                        <button
                          type="button"
                          disabled={isAiBusy}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (isAiBusy) return;
                            activeBubbleTargets.forEach((target) => {
                              handleImportSingleFileToAi(
                                target.item,
                                undefined,
                                target.isPrimary,
                                target.isError
                              );
                            });
                          }}
                          className="flex items-center gap-1.5 text-left text-[11px] sm:text-xs font-extrabold leading-tight cursor-pointer hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                          title="Cliquer pour importer maintenant le fichier dans la conversation"
                        >
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0 bg-stone-950 text-amber-300">
                            <Upload className="w-3 h-3 stroke-[2.75]" />
                          </span>
                          <span>
                            {activeBubbleTargets.length > 1
                              ? "Fichiers non importés — appuyez sur la flèche ↑ pour les envoyer à l'IA"
                              : "Fichier non importé — appuyez sur la flèche ↑ pour l'envoyer à l'IA"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDismissedUnsentFileHintKey(unsentHintKey);
                          }}
                          className="p-0.5 rounded-full shrink-0 cursor-pointer hover:bg-stone-950/15 text-stone-900"
                          title="Fermer l'indication"
                          aria-label="Fermer l'indication"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-[7px] left-10 w-3 h-3 border-r-2 border-b-2 rotate-45 pointer-events-none bg-amber-400 border-amber-200"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-0.5 gap-2">
                    <div className="flex items-center gap-2 overflow-x-auto flex-1 mr-2 custom-scrollbar pb-1">
                      {!hasAnyContextChip && (
                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800/60 border border-zinc-700/60 rounded-lg text-zinc-400 text-[10px] sm:text-[11px] font-medium shrink-0 select-none" title="Aucun fichier d'étude n'est actuellement sélectionné">
                          <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
                          <span>{tStudy("no_file_selected", "Aucun fichier sélectionné")}</span>
                        </div>
                      )}

                      {resolvedActiveName && (() => {
                        const isImportingThis = Boolean(activeStableId && importingFileIds[activeStableId]);
                        const isDocProcessing =
                          isImportingThis ||
                          activeDocState?.status === 'extracting' ||
                          activeDocState?.status === 'indexing';
                        const isDocAlreadyLinked = isAlreadyLinkedInConversation(resolvedActiveItem, activeStableId);
                        const isDocError = activeDocState?.status === 'error';
                        const isDocReady = !isDocProcessing && !isDocError && (activeDocState?.status === 'ready' || isDocAlreadyLinked);
                        return (
                          <div
                            onClick={() => handleInspectIndividualFile(resolvedActiveItem)}
                            className={`relative flex items-center gap-1.5 px-2.5 py-1 rounded-lg max-w-[245px] sm:max-w-[310px] shrink-0 border cursor-pointer transition-colors ${
                              isDocError
                                ? 'bg-rose-500/10 border-rose-500/40 hover:bg-rose-500/20'
                                : 'bg-orange-500/10 border-orange-500/40 hover:bg-orange-500/20'
                            }`}
                            title={
                              isDocError
                                ? (activeDocState?.errorMessage || "Erreur d'analyse du document")
                                : isDocReady
                                  ? "Fichier déjà importé et connu de l'IA"
                                  : "Fichier sélectionné — cliquez sur la flèche pour l'importer vers l'IA"
                            }
                          >
                            <div className="shrink-0 flex items-center justify-center">
                              <FileIconBadge fileName={resolvedActiveName} size={16} />
                            </div>
                            <span className="text-[10px] sm:text-[11px] font-bold truncate text-orange-300">
                              {resolvedActiveName}
                            </span>
                            {isDocError && (
                              <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 bg-rose-500/25 text-rose-300">
                                Illisible
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={isDocProcessing || isAiBusy || isDocReady}
                              onClick={(e) => {
                                if (isDocReady) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  return;
                                }
                                handleImportSingleFileToAi(resolvedActiveItem, e, true, isDocError);
                              }}
                              className={`p-1 rounded transition-colors shrink-0 ${
                                isDocReady
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/45 cursor-default'
                                  : isDocError
                                    ? 'bg-rose-500/25 text-rose-200 hover:bg-rose-500 hover:text-white cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed'
                                    : 'bg-orange-500/30 text-orange-100 hover:bg-orange-500 hover:text-white ring-1 ring-amber-300/60 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed'
                              }`}
                              title={
                                isDocProcessing
                                  ? "Importation en cours..."
                                  : isDocReady
                                    ? "Fichier importé — déjà connu par l'IA"
                                    : isDocError
                                      ? "Réessayer l'importation"
                                      : "Importer ce fichier vers l'IA"
                              }
                            >
                              {isDocProcessing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : isDocReady ? (
                                <Check className="w-3 h-3 stroke-[2.75]" />
                              ) : (
                                <Upload className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              data-testid="dismiss-primary-staged-file-btn"
                              onClick={(e) =>
                                handleDismissStagedFile(
                                  resolvedActiveItem,
                                  {
                                    isPrimary: true,
                                    isProcessing: isDocProcessing,
                                    secondaryFiles: visibleAttachedResources,
                                  },
                                  e
                                )
                              }
                              className={`p-0.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                                isDocProcessing
                                  ? 'bg-red-500/25 text-red-200 hover:bg-red-500 hover:text-white'
                                  : 'text-orange-300/80 hover:text-white hover:bg-orange-500/35'
                              }`}
                              title={isDocProcessing ? "Annuler l'importation en cours" : "Retirer ce fichier sélectionné"}
                              aria-label={isDocProcessing ? "Annuler l'importation" : "Retirer le fichier"}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })()}

                      {visibleAttachedResources.map(res => {
                        const desc = getFileDescriptor(res);
                        const resId = resolveItemStableFileId(res);
                        const resState = sessionDocs.find(
                          (d) =>
                            (resId && (d.fileId === resId || d.id === resId)) ||
                            d.fileName.toLowerCase() === String(res.name || '').toLowerCase()
                        );
                        const isImportingThis = Boolean(resId && importingFileIds[resId]);
                        const isResProcessing =
                          isImportingThis ||
                          resState?.status === 'extracting' ||
                          resState?.status === 'indexing';
                        const isResAlreadyLinked = isAlreadyLinkedInConversation(res, resId);
                        const isResError = resState?.status === 'error';
                        const isResReady = !isResProcessing && !isResError && (resState?.status === 'ready' || isResAlreadyLinked);
                        return (
                          <div
                            key={res.id || res.name}
                            onClick={() => handleInspectIndividualFile(res)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg max-w-[230px] sm:max-w-[280px] shrink-0 border cursor-pointer transition-colors ${
                              isResError
                                ? 'bg-rose-500/10 border-rose-500/40 hover:bg-rose-500/20'
                                : 'bg-blue-500/10 border-blue-500/40 hover:bg-blue-500/20'
                            }`}
                            title={
                              isResReady
                                ? "Fichier déjà importé et connu de l'IA"
                                : "Fichier ajouté au contexte — cliquez sur la flèche pour l'importer vers l'IA"
                            }
                          >
                            <div className="shrink-0 flex items-center justify-center">
                              <FileIconBadge fileName={res.name} size={16} />
                            </div>
                            <span className="text-[10px] sm:text-[11px] font-bold truncate text-blue-300">
                              {res.name}
                            </span>
                            <button
                              type="button"
                              disabled={isResProcessing || isAiBusy || isResReady}
                              onClick={(e) => {
                                if (isResReady) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  return;
                                }
                                handleImportSingleFileToAi(res, e, false, isResError);
                              }}
                              className={`p-1 rounded transition-colors shrink-0 ${
                                isResReady
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/45 cursor-default'
                                  : isResError
                                    ? 'bg-rose-500/25 text-rose-200 hover:bg-rose-500 hover:text-white cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed'
                                    : 'bg-blue-500/30 text-blue-100 hover:bg-blue-500 hover:text-white ring-1 ring-amber-300/60 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed'
                              }`}
                              title={
                                isResProcessing
                                  ? "Importation en cours..."
                                  : isResReady
                                    ? "Fichier importé — déjà connu par l'IA"
                                    : isResError
                                      ? "Réessayer l'importation"
                                      : "Importer ce fichier vers l'IA"
                              }
                            >
                              {isResProcessing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : isResReady ? (
                                <Check className="w-3 h-3 stroke-[2.75]" />
                              ) : (
                                <Upload className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              data-testid="dismiss-secondary-staged-file-btn"
                              onClick={(e) =>
                                handleDismissStagedFile(res, { isPrimary: false, isProcessing: isResProcessing }, e)
                              }
                              className={`ml-0.5 p-0.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                                isResProcessing
                                  ? 'bg-red-500/25 text-red-200 hover:bg-red-500 hover:text-white'
                                  : 'text-blue-400 hover:text-white hover:bg-blue-700/50'
                              }`}
                              title={isResProcessing ? "Annuler l'importation en cours" : `Retirer ${desc.article}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}

                      {memorizedOnlyDocs.map((memDoc: any) => {
                        const isMemError = memDoc.status === 'error';
                        const isMemPrimary = Boolean(
                          memDoc.isPriority ||
                          (primaryLinkedConversationFile && memDoc.fileId === primaryLinkedConversationFile.fileId)
                        );
                        return (
                          <div
                            key={memDoc.id || memDoc.fileId}
                            onClick={() => handleInspectIndividualFile(memDoc)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg max-w-[235px] sm:max-w-[280px] shrink-0 border cursor-pointer transition-colors ${
                              isMemError
                                ? 'bg-rose-950/30 border-rose-500/30 text-rose-300 hover:bg-rose-950/50'
                                : isMemPrimary
                                  ? 'bg-orange-500/12 border-orange-500/45 text-orange-200 hover:bg-orange-500/20'
                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/20'
                            }`}
                            title={
                              isMemError
                                ? (memDoc.errorMessage || "Document non indexé")
                                : isMemPrimary
                                  ? `Fichier principal actif pour l'IA et les créations — cliquez pour l'ouvrir`
                                  : `Fichier envoyé à l'IA — cliquez pour l'ouvrir individuellement`
                            }
                          >
                            <span className={`inline-flex items-center justify-center w-4 h-4 rounded shrink-0 ${
                              isMemPrimary ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/50' : 'text-emerald-400'
                            }`}>
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-bold truncate">
                              {memDoc.fileName}
                            </span>
                            {isMemPrimary && !isMemError && (
                              <span className="text-[8.5px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-500/20 border border-orange-500/40 text-orange-300 shrink-0">
                                Principal
                              </span>
                            )}
                            {isMemError && (
                              <span className="text-[8px] font-bold uppercase px-1 py-0.2 rounded bg-rose-500/20 text-rose-300 shrink-0">
                                Erreur
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                // Retirer UNIQUEMENT du contexte du chat — ne JAMAIS supprimer de "Fichiers importés"
                                handleRemoveSessionDoc(memDoc);
                              }}
                              className="ml-0.5 text-zinc-300/80 hover:text-white p-0.5 rounded-full hover:bg-zinc-700/50 transition-colors cursor-pointer"
                              title="Retirer ce fichier de la conversation (reste dans Fichiers importés)"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end">
                      {/* Annuler la dernière correction orthographique */}
                      {preProofreadText !== null && !isDictating && !isTranscribingDictation && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setInputValue(preProofreadText);
                            setPreProofreadText(null);
                            setTimeout(() => textareaRef.current?.focus(), 30);
                          }}
                          className="p-2 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700"
                          title="Revenir au texte avant correction"
                          aria-label="Annuler la correction"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Correction rapide orthographe & ponctuation (visible dès qu'un texte est présent) */}
                      {inputValue.trim().length >= 3 && !isDictating && !isTranscribingDictation && !isWaitingServer && !isTyping && (
                        <button
                          type="button"
                          disabled={isProofreadingInput}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleProofreadInput();
                          }}
                          className="px-2.5 py-2 rounded-full flex items-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-60 shrink-0 bg-zinc-800 hover:bg-emerald-500/20 text-emerald-300 hover:text-emerald-200 border border-zinc-700 hover:border-emerald-500/40 text-[11px] font-semibold"
                          title="Corriger l'orthographe et la ponctuation sans envoyer"
                          aria-label="Corriger l'orthographe et la ponctuation"
                        >
                          {isProofreadingInput ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : proofreadFeedback ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Wand2 className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">
                            {proofreadFeedback === 'corrected'
                              ? 'Corrigé'
                              : proofreadFeedback === 'already_clean'
                              ? 'Correct'
                              : 'Corriger'}
                          </span>
                        </button>
                      )}

                      {/* Bouton Micro : Dictée vocale directe dans le champ de saisie */}
                      <button
                        type="button"
                        disabled={isAiBusy || isTranscribingDictation || isProofreadingInput}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (isAiBusy) return;
                          toggleDictation();
                        }}
                        className={`p-2.5 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:pointer-events-none shrink-0 border ${
                          isDictating
                            ? 'bg-rose-500/25 border-rose-400 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.35)] animate-pulse'
                            : 'bg-zinc-800 hover:bg-amber-500/20 text-zinc-200 hover:text-amber-300 border-zinc-700 hover:border-amber-500/40'
                        }`}
                        title={
                          isAiBusy
                            ? "Veuillez attendre la fin de la réponse de l'IA"
                            : isDictating
                            ? "Arrêter la dictée vocale"
                            : isTranscribingDictation
                            ? "Transcription en cours…"
                            : "Dicter votre message à la voix"
                        }
                        aria-label={isDictating ? "Arrêter la dictée vocale" : "Dicter votre message à la voix"}
                      >
                        {isTranscribingDictation ? (
                          <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
                        ) : isDictating ? (
                          <MicOff className="w-4 h-4" />
                        ) : (
                          <Mic className="w-4 h-4" />
                        )}
                      </button>

                      {/* Bouton Discussion Vocale en Direct (Option 1 gratuite avec choix de voix) */}
                      <button
                        type="button"
                        disabled={isAiBusy}
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (isAiBusy) return;
                          if (isDictating) stopDictation();
                          // Déverrouiller l'audio (<audio> + speechSynthesis) dans le geste tactile synchrone (iOS Safari / Android)
                          unlockMobileVoiceAudio();
                          if (isCreditInsufficient) {
                            const hasCreditsNow = await verifyHasSufficientCreditsLive();
                            if (!hasCreditsNow) {
                              handleOpenAiSubscriptions();
                              return;
                            }
                          }
                          setIsLiveVoiceOpen(true);
                        }}
                        className="p-2.5 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:pointer-events-none shrink-0 bg-zinc-800 hover:bg-sky-500/20 text-sky-400 hover:text-sky-300 border border-zinc-700 hover:border-sky-500/40"
                        title={isAiBusy ? "Veuillez attendre la fin de la réponse de l'IA" : "Discussion vocale en direct (parler à voix haute avec l'IA)"}
                        aria-label="Ouvrir la discussion vocale en direct"
                      >
                        <AudioLines className="w-4 h-4" />
                      </button>

                {isAiBusy ? (
                  /* Pendant que l'IA réfléchit, répond ou analyse : bouton Arrêter actif + bouton Envoyer verrouillé et transparent */
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (Date.now() - lastSendTimestampRef.current < 800) {
                          return;
                        }
                        handleCancelTask();
                      }}
                      className="px-3 py-2 font-bold rounded-full flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs shrink-0"
                      title={tStudy("stop_button_title", "Arrêter la réponse en cours")}
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
                      <span>{tStudy("stop_button", "Arrêter")}</span>
                    </button>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="p-2.5 font-bold rounded-full flex items-center justify-center transition-all shrink-0 bg-zinc-700/60 text-zinc-500 opacity-35 cursor-not-allowed pointer-events-none"
                      title="L'IA est en train de répondre — envoi désactivé"
                      aria-label="Envoi désactivé pendant la réponse de l'IA"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  /* Dès que l'IA a fini ou est disponible : bouton Envoyer actif dès qu'il y a du texte OU un fichier sélectionné */
                  <button
                    type="submit"
                    disabled={(!inputValue.trim() && !hasExplicitSelection) || isPreparingAttachment}
                    onClick={(e) => {
                      if ((inputValue.trim() || hasExplicitSelection) && !isPreparingAttachment) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    className="p-2.5 font-bold rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 shrink-0 bg-[#70a5ff] hover:bg-blue-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-slate-950"
                    title={
                      isPreparingAttachment
                        ? "Traitement et optimisation du fichier en cours..."
                        : !inputValue.trim() && hasExplicitSelection
                          ? "Envoyer le fichier sélectionné pour analyse"
                          : tStudy("send_button_title", "Envoyer")
                    }
                  >
                    {isPreparingAttachment ? (
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                )}
                    </div>
                  </div>
                </>
              );
            })()}
          </form>
        </div>
      </div>

      {/* Modale carrée centrée : Crédit acheté requis pour les modèles puissants OpenRouter */}
      {paidCreditsModal.open && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
          onClick={() => setPaidCreditsModal((prev) => ({ ...prev, open: false }))}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="assistant-paid-credits-modal-title"
            className="relative w-full max-w-[360px] rounded-[24px] bg-gradient-to-b from-[#1a1d2b] via-[#131622] to-[#0f111a] border border-amber-400/25 shadow-[0_24px_64px_rgba(0,0,0,0.65)] p-5 sm:p-6 text-center text-white overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-48 h-24 rounded-full bg-amber-400/20 blur-2xl" />

            <button
              type="button"
              onClick={() => setPaidCreditsModal((prev) => ({ ...prev, open: false }))}
              className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <div className="mx-auto mb-3.5 w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/20 to-indigo-500/25 border border-amber-400/35 flex items-center justify-center shadow-inner">
              <Zap className="w-6 h-6 text-amber-400 fill-amber-400/80" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-[10px] font-black tracking-wider text-amber-300 uppercase mb-2.5">
              <span>MODE PUISSANT</span>
            </div>

            <h3
              id="assistant-paid-credits-modal-title"
              className="text-base sm:text-lg font-extrabold text-white tracking-tight"
            >
              Crédit acheté requis
            </h3>

            <p className="mt-2 text-xs sm:text-[13px] text-slate-300 leading-relaxed">
              Vous n&apos;avez pas de crédit acheté. Le <strong className="text-white">Mode Puissant</strong> ne fonctionne pas avec le crédit gratuit.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-rose-500/10 border border-rose-400/25 px-3 py-2.5">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-rose-300">Crédit acheté</div>
                <div className="mt-0.5 text-sm font-black font-mono text-rose-200">
                  {Number(paidCreditsModal.purchasedRemaining || 0).toFixed(2).replace(/\.00$/, '')}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-3 py-2.5">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">Crédit gratuit</div>
                <div className="mt-0.5 text-sm font-black font-mono text-emerald-200">
                  {paidCreditsModal.giftRemaining !== null
                    ? Number(paidCreditsModal.giftRemaining).toFixed(2).replace(/\.00$/, '')
                    : '—'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setPaidCreditsModal((prev) => ({ ...prev, open: false }));
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('studycloud_open_authentic_pricing', {
                      detail: { tab: 'ai' },
                    })
                  );
                }
              }}
              className="mt-4 w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-orange-400 to-indigo-400 hover:brightness-110 text-white font-extrabold text-xs sm:text-[13px] shadow-[0_8px_24px_rgba(245,158,11,0.35)] flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
            >
              <Zap className="w-4 h-4 fill-white" />
              <span>Acheter du crédit pour plus de puissance</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPaidCreditsModal((prev) => ({ ...prev, open: false }));
              }}
              className="mt-3 text-[11px] font-semibold text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              Passer en Mode Standard (crédit gratuit)
            </button>
          </div>
        </div>
      )}

      {lightboxImageUrl && (
        <div className="fixed inset-0 z-[1400] bg-black/95 flex items-center justify-center p-4 cursor-zoom-out" onClick={() => setLightboxImageUrl(null)}>
          <img src={lightboxImageUrl} alt="Image agrandie" className="max-w-full max-h-full object-contain" />
        </div>
      )}

      {/* Mode Discussion Vocale en Direct branché sur le SDK CreationAgent + Voix Piper 0 € */}
      <LiveVoiceOverlay
        isOpen={isLiveVoiceOpen}
        onClose={() => {
          setIsLiveVoiceOpen(false);
          // Faire défiler le chat vers le bas pour afficher directement toute la conversation vocale enregistrée
          setTimeout(() => {
            if (scrollContainerRef.current) {
              scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
            }
          }, 120);
        }}
        conversationId={currentConversationId || 'default'}
        priorityFileId={
          (resolvedActiveItem ? resolveItemStableFileId(resolvedActiveItem) : '') ||
          primaryLinkedConversationFile?.fileId ||
          agentPriorityFileId ||
          getPrimarySessionDocument(currentConversationId)?.fileId ||
          (Array.isArray(attachedResources) && attachedResources[0] ? resolveItemStableFileId(attachedResources[0]) : '') ||
          null
        }
        assistantName={currentModelDisplay || 'Agent Delmas'}
        selectedModel={selectedModel}
        powerLevel={activeCreationModelObj?.supports_power_levels ? powerLevel : 'standard'}
        activeDocumentName={
          resolvedActiveName ||
          primaryLinkedConversationFile?.fileName ||
          getPrimarySessionDocument(currentConversationId)?.fileName ||
          null
        }
        activeDocumentSummary={(() => {
          const primaryId =
            (resolvedActiveItem ? resolveItemStableFileId(resolvedActiveItem) : '') ||
            primaryLinkedConversationFile?.fileId ||
            getPrimarySessionDocument(currentConversationId)?.fileId ||
            '';
          const cached =
            primaryId && currentConversationId
              ? getCachedSessionExtractedText(currentConversationId, primaryId)
              : '';
          const fallbackTxt =
            typeof (resolvedActiveItem as any)?.content === 'string'
              ? (resolvedActiveItem as any).content
              : typeof (resolvedActiveItem as any)?.textContent === 'string'
              ? (resolvedActiveItem as any).textContent
              : '';
          return (cached || fallbackTxt || '').slice(0, 6000);
        })()}
        voiceFiles={(() => {
          const out: Array<{
            fileId: string;
            fileName: string;
            mimeType?: string;
            extractedText?: string;
            isPriority?: boolean;
          }> = [];
          const seen = new Set<string>();
          const pushItem = (it: any, isPriority: boolean) => {
            if (!it) return;
            const fid = resolveItemStableFileId(it);
            const fname = String(it.name || it.title || it.fileName || '').trim();
            if (!fid || !fname || seen.has(fid)) return;
            seen.add(fid);
            const cached = currentConversationId ? getCachedSessionExtractedText(currentConversationId, fid) : '';
            const direct = String(it.textContent || it.content || it.rawText || '').trim();
            const text = cached || (direct && !isPlaceholderExtractedText(direct) ? direct : '');
            out.push({
              fileId: fid,
              fileName: fname,
              mimeType: String(it.type || it.mimeType || ''),
              extractedText: text ? text.slice(0, 50_000) : '',
              isPriority,
            });
          };
          // Conserver exactement l'ordre chronologique #1, #2, #3... des fichiers liés à la conversation
          for (const lf of linkedConversationFiles) {
            if (!lf?.fileId || seen.has(lf.fileId)) continue;
            seen.add(lf.fileId);
            const cached = currentConversationId ? getCachedSessionExtractedText(currentConversationId, lf.fileId) : '';
            out.push({
              fileId: lf.fileId,
              fileName: lf.fileName,
              mimeType: lf.mimeType,
              extractedText: cached ? cached.slice(0, 50_000) : '',
              isPriority: Boolean(lf.isPriority),
            });
          }
          if (resolvedActiveItem) pushItem(resolvedActiveItem, true);
          if (Array.isArray(attachedResources)) {
            for (const r of attachedResources) {
              pushItem(r, out.length === 0);
            }
          }
          return out.slice(0, MAX_CONVERSATION_MEMORY_FILES);
        })()}
        onPrepareVoiceFiles={async () => {
          const items: any[] = [];
          if (resolvedActiveItem) items.push(resolvedActiveItem);
          if (Array.isArray(attachedResources)) {
            for (const r of attachedResources) {
              if (!r || items.length >= MAX_CONVERSATION_ATTACHED_FILES) break;
              const rid = resolveItemStableFileId(r);
              if (rid && !items.some((x) => resolveItemStableFileId(x) === rid)) {
                items.push(r);
              }
            }
          }
          const ready: Array<{
            fileId: string;
            fileName: string;
            mimeType?: string;
            extractedText?: string;
            isPriority?: boolean;
          }> = [];
          for (let idx = 0; idx < items.length; idx++) {
            const it = items[idx];
            const fid = resolveItemStableFileId(it);
            const fname = String(it?.name || it?.title || it?.fileName || '').trim();
            if (!fid || !fname) continue;
            let txt =
              (currentConversationId ? getCachedSessionExtractedText(currentConversationId, fid) : '') ||
              String(it?.textContent || it?.content || it?.rawText || '').trim();
            if (!txt || isPlaceholderExtractedText(txt)) {
              try {
                const details = await extractDocumentDetails(it);
                const candidate = String(details?.textContent || '').trim();
                if (candidate && !isPlaceholderExtractedText(candidate)) {
                  txt = candidate;
                }
              } catch {}
            }
            const isPrio = idx === 0;
            ready.push({
              fileId: fid,
              fileName: fname,
              mimeType: String(it?.type || it?.mimeType || ''),
              extractedText: txt ? txt.slice(0, 50_000) : '',
              isPriority: isPrio,
            });
            // Pousser immédiatement dans le Durable Object SDK `CreationAgent`
            if (txt && currentConversationId && currentUserId && currentUserId !== 'default-user') {
              const payload = {
                fileId: fid,
                fileName: fname,
                mimeType: String(it?.type || it?.mimeType || ''),
                extractedText: txt,
                pageCount: Number(it?.pageCount || it?.totalPages || 0),
                setAsPriority: isPrio,
              };
              if (creationAgentCtrlRef.current?.isConnected()) {
                void creationAgentCtrlRef.current.upsertFile(payload).catch(() => {});
              } else {
                void syncFileToCreationAgent(currentConversationId, payload).catch(() => {});
              }
            }
          }
          return ready;
        }}
        language={chatLanguage || 'fr'}
        messages={messages.map((m) => ({
          id: m.id,
          sender: m.sender,
          text: m.text,
          isStreaming: m.isStreaming,
          isError: m.isError,
        }))}
        isAiBusy={Boolean(isWaitingServer || isTyping)}
        aiActivityText={aiActivityText}
        onSendVoiceMessage={(transcript, detectedLanguage) => {
          void sendMessage(transcript, undefined, {
            source: 'live-voice',
            voiceLanguage: detectedLanguage || chatLanguage || 'fr',
          });
        }}
        onInterruptAi={() => {
          handleCancelTask();
        }}
        onSyncVoiceTurn={(role, text) => {
          const clean = String(text || '').trim();
          if (!clean) return;
          setMessages((prev) => [
            ...prev,
            {
              id: `voice-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              sender: role,
              text: clean,
              createdAt: new Date().toISOString(),
            },
          ]);
        }}
      />

      {/* Cerveau Cloudflare Agents SDK (`CreationAgent`) — WebSocket temps réel & outils structurés */}
      {currentConversationId && currentUserId && currentUserId !== 'default-user' && (
        <CreationAgentBridge
          key={currentConversationId}
          conversationId={currentConversationId}
          selectedModel={selectedModel}
          powerLevel={activeCreationModelObj?.supports_power_levels ? powerLevel : 'standard'}
          language={chatLanguage || 'fr'}
          onControllerChange={handleCreationAgentController}
          onConnectionChange={setCreationAgentConnected}
          onStreamUpdate={handleCreationAgentStreamUpdate}
          onTurnFinished={handleCreationAgentTurnFinished}
          onCreationArtifact={handleCreationAgentArtifact}
          onFilesState={handleCreationAgentFilesState}
          onError={handleCreationAgentError}
        />
      )}

    </div>
  );
}
