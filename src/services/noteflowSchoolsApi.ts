/**
 * StudyCloud — Client API NoteFlow Établissements (/api/noteflow/*)
 * Gère les Espaces École officiels, l'équipe administrative multi-rôles,
 * l'annuaire professeurs (codes secrets & liens de dépôt), les réceptions versionnées,
 * le portail public de dépôt rapide et la synchronisation du quota de stockage.
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';

export type SchoolAdminRole = 'director' | 'censor' | 'secretary';
export type SubmissionStatus = 'submitted' | 'validated' | 'needs_revision';
export type SubmissionType = 'subject' | 'term_average' | 'annual_average' | 'external_upload';

export interface SchoolSpaceSummary {
  id: string;
  ownerUserId: string;
  schoolCode: string;
  name: string;
  shortName: string;
  motto: string;
  country: string;
  city: string;
  district: string;
  address: string;
  phone: string;
  email: string;
  ministryCode: string;
  activeAcademicYear: string;
  gradingScale: number;
  brandColor: string;
  logoUrl: string | null;
  myRole?: SchoolAdminRole;
  isCollaborator?: boolean;
  stats?: {
    teachersCount: number;
    classesCount: number;
    pendingCount: number;
    validatedCount: number;
    revisionCount: number;
  };
  createdAt?: number;
  updatedAt?: number;
}

export interface SchoolMemberItem {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: SchoolAdminRole;
  createdAt: number;
}

export interface SchoolStructureItem {
  id: string;
  school_space_id: string;
  academic_year: string;
  kind: 'level' | 'class' | 'term' | 'subject';
  parent_id: string | null;
  name: string;
  code: string;
  coefficient: number | null;
  sort_order: number;
}

export interface TeacherAssignmentItem {
  levelName: string;
  classId?: string;
  className: string;
  subjectName: string;
}

export interface SchoolTeacherItem {
  id: string;
  schoolSpaceId: string;
  fullName: string;
  email: string;
  phone: string;
  speciality: string;
  assignedClasses: string[];
  assignedSubjects: string[];
  assignments?: TeacherAssignmentItem[];
  secretCodeHint: string;
  dropLinkToken: string | null;
  dropLinkActive: boolean;
  status: 'active' | 'suspended';
  isLinkedToAccount: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface StructuredStudentRecord {
  name: string;
  matricule?: string;
  average: number | null;
  rank?: string;
  mention?: string;
  grades?: Record<string, string | number | null>;
}

export interface SubmissionStructuredData {
  title?: string;
  subtitle?: string;
  headers?: string[];
  rows?: string[][];
  footerRow?: string[];
  nameColumnIndex?: number;
  students?: StructuredStudentRecord[];
  classAverage?: number | null;
  studentCount?: number;
  passRate?: number | null;
}

export interface GradeSubmissionItem {
  id: string;
  schoolSpaceId: string;
  schoolName?: string;
  schoolCode?: string;
  teacherId: string;
  teacherName: string;
  senderUserId: string | null;
  academicYear: string;
  levelName: string;
  classId: string | null;
  className: string;
  termLabel: string;
  subjectName: string;
  subjectCoefficient: number | null;
  gradingScale: number;
  submissionType: SubmissionType;
  version: number;
  structuredData: SubmissionStructuredData;
  files: {
    pdfUrl: string | null;
    pdfSizeBytes: number;
    wordUrl: string | null;
    wordSizeBytes: number;
    excelUrl: string | null;
    excelSizeBytes: number;
    extraFileName: string | null;
    extraUrl: string | null;
    extraSizeBytes: number;
  };
  teacherNote: string;
  status: SubmissionStatus;
  reviewComment: string;
  reviewedByName: string;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface SchoolAuditLogItem {
  id: string;
  actorLabel: string;
  action: string;
  targetId: string | null;
  details: Record<string, any>;
  createdAt: number;
}

export interface SchoolWorkspaceResponse {
  success: boolean;
  myRole: SchoolAdminRole;
  school: SchoolSpaceSummary;
  members: SchoolMemberItem[];
  structure: SchoolStructureItem[];
  teachers: SchoolTeacherItem[];
  submissions: GradeSubmissionItem[];
  auditLogs: SchoolAuditLogItem[];
}

export interface TeacherLinkedSchool {
  teacherId: string;
  teacherName: string;
  speciality: string;
  assignedClasses: string[];
  assignedSubjects: string[];
  assignments?: TeacherAssignmentItem[];
  school: {
    id: string;
    schoolCode: string;
    name: string;
    shortName: string;
    city: string;
    country: string;
    activeAcademicYear: string;
    gradingScale: number;
    brandColor: string;
    logoUrl: string | null;
  };
  structure: SchoolStructureItem[];
}

export interface PublicDropInfoResponse {
  success: boolean;
  school: {
    id: string;
    name: string;
    shortName: string;
    schoolCode: string;
    motto: string;
    city: string;
    country: string;
    activeAcademicYear: string;
    gradingScale: number;
    brandColor: string;
    logoUrl: string | null;
  };
  teacherPreview: {
    fullName: string;
    speciality: string;
    secretCodeHint: string;
  };
}

export interface PublicDropVerifiedResponse {
  success: boolean;
  dropSessionToken: string;
  school: PublicDropInfoResponse['school'];
  teacher: {
    id: string;
    fullName: string;
    speciality: string;
    assignedClasses: string[];
    assignedSubjects: string[];
    assignments?: TeacherAssignmentItem[];
  };
  structure: SchoolStructureItem[];
  submissions: GradeSubmissionItem[];
}

export interface OfficialExportPackItem {
  id: string;
  schoolSpaceId: string;
  createdByName: string;
  academicYear: string;
  termLabel: string;
  title: string;
  validatedOnly: boolean;
  selectedClasses: Array<{
    levelName: string;
    className: string;
    studentCount?: number;
    average?: number | null;
    passRate?: number | null;
  }>;
  summary: {
    totalClasses?: number;
    totalStudents?: number;
    globalAverage?: number | null;
    globalPassRate?: number | null;
    gradingScale?: number;
  };
  shareToken: string;
  files: {
    excelUrl: string | null;
    excelSizeBytes: number;
    excelFileName: string | null;
    pdfUrl: string | null;
    pdfSizeBytes: number;
    pdfFileName: string | null;
    wordUrl: string | null;
    wordSizeBytes: number;
    wordFileName: string | null;
  };
  status: string;
  expiresAt: number | null;
  createdAt: number;
}

export interface PublicOfficialExportPackResponse {
  success: boolean;
  school: {
    id: string;
    name: string;
    shortName: string;
    schoolCode: string;
    ministryCode: string;
    motto: string;
    city: string;
    country: string;
    district: string;
    activeAcademicYear: string;
    gradingScale: number;
    logoUrl: string | null;
  };
  pack: OfficialExportPackItem;
}

export interface SchoolStructurePlanInput {
  academicYear?: string;
  levels?: Array<{
    name: string;
    classes?: string[];
    subjects?: Array<{ name: string; coefficient?: number }>;
  }>;
  terms?: string[];
  globalSubjects?: Array<{
    name: string;
    coefficient?: number;
    targetLevels?: string[];
    targetClasses?: string[];
  }>;
}

export interface SubmitGradesPayload {
  schoolSpaceId?: string;
  teacherId?: string;
  secretCode?: string;
  dropSessionToken?: string;
  academicYear: string;
  levelName: string;
  classId?: string | null;
  className: string;
  termLabel: string;
  subjectName: string;
  subjectCoefficient?: number | null;
  gradingScale?: number;
  submissionType: SubmissionType;
  teacherNote?: string;
  structuredData: SubmissionStructuredData;
  pdfBase64?: string;
  wordBase64?: string;
  excelBase64?: string;
  extraFileBase64?: string;
  extraFileName?: string;
}

function notifyStorageRefresh() {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_refresh_storage_quota'));
    }
  } catch {}
}

/**
 * Résout un chemin média signé `/api/noteflow/media?...` en URL complète du Worker.
 */
export function resolveNoteFlowMediaUrl(signedPath: string | null | undefined): string | null {
  if (!signedPath) return null;
  const trimmed = String(signedPath).trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const baseOrigin = new URL(base).origin;
      const appOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
      const isTrusted =
        parsed.origin === baseOrigin ||
        (appOrigin && parsed.origin === appOrigin) ||
        parsed.hostname.endsWith('.dkd-technologies.com') ||
        parsed.hostname.endsWith('.workers.dev');
      return isTrusted ? parsed.toString() : null;
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith('//')) return null;
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${base}${cleanPath}`;
}

/**
 * Construit une URL de téléchargement forcé (Content-Disposition: attachment)
 * portant toujours le nom exact du fichier (classe + matière + période).
 */
export function buildNoteFlowDownloadUrl(
  signedPath: string | null | undefined,
  fileName?: string | null
): string {
  const resolved = resolveNoteFlowMediaUrl(signedPath);
  if (!resolved) return '#';
  try {
    const u = new URL(resolved);
    if (u.pathname.includes('/api/noteflow/media')) {
      u.searchParams.set('dl', '1');
      if (fileName && fileName.trim()) {
        u.searchParams.set('name', fileName.trim());
      }
      return u.toString();
    }
  } catch {}
  return resolved;
}

/**
 * Construit le lien de dépôt partageable pour un professeur.
 * Fonctionne à la fois comme portail web rapide (sans compte) et dans NoteFlow connecté.
 */
export function buildTeacherDropLinkUrl(dropLinkToken: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://studycloud.dkd-technologies.com';
  return `${origin}/?noteflow_depot=${encodeURIComponent(dropLinkToken)}`;
}

/**
 * Extrait un jeton de dépôt à partir d'une URL complète, d'une query string ou d'un jeton brut.
 */
export function extractDropTokenFromInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('noteflow_depot=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://studycloud.local/${trimmed.replace(/^\/+/, '')}`);
      const tok = url.searchParams.get('noteflow_depot');
      if (tok) return tok.trim();
    }
    const pathMatch = trimmed.match(/noteflow-depot\/([a-f0-9]{16,80})/i);
    if (pathMatch) return pathMatch[1];
  } catch {}
  return trimmed;
}

async function nfFetch<T = any>(
  path: string,
  options: {
    method?: string;
    body?: any;
    authenticated?: boolean;
  } = {}
): Promise<T> {
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  const url = `${base}${path}`;
  const method = options.method || 'GET';
  const requireAuth = options.authenticated !== false;

  const exec = async (tokenOverride?: string) => {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (requireAuth) {
      const tok = tokenOverride || getUnifiedAuthToken();
      if (tok) headers['Authorization'] = `Bearer ${tok}`;
    } else {
      const tok = getUnifiedAuthToken();
      if (tok) headers['Authorization'] = `Bearer ${tok}`;
    }

    const res = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await exec();
  if (res.status === 401 && requireAuth) {
    const refreshed = await refreshStudyCloudSession().catch(() => null);
    if (refreshed) {
      const retry = await exec(refreshed);
      res = retry.res;
      data = retry.data;
    }
  }

  if (!res.ok || data?.success === false) {
    const errMsg = data?.error || data?.message || `Erreur serveur (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }

  return data as T;
}

// ============================================================================
// A. ESPACES ÉCOLE (DIRECTEUR / CENSEUR / SECRÉTAIRE)
// ============================================================================

export async function listMySchoolSpaces(): Promise<SchoolSpaceSummary[]> {
  const res = await nfFetch<{ success: boolean; schools: SchoolSpaceSummary[] }>('/api/noteflow/schools');
  return res.schools || [];
}

export async function createSchoolSpace(payload: {
  name: string;
  shortName?: string;
  motto?: string;
  country?: string;
  city?: string;
  district?: string;
  address?: string;
  phone?: string;
  email?: string;
  ministryCode?: string;
  activeAcademicYear?: string;
  gradingScale?: number;
  brandColor?: string;
  logoBase64?: string | null;
  seedDefaultStructure?: boolean;
}): Promise<{ school: SchoolSpaceSummary }> {
  const res = await nfFetch<{ success: boolean; school: SchoolSpaceSummary }>('/api/noteflow/schools', {
    method: 'POST',
    body: payload,
  });
  notifyStorageRefresh();
  return { school: res.school };
}

export async function updateSchoolSpace(
  schoolId: string,
  payload: {
    name?: string;
    shortName?: string;
    motto?: string;
    country?: string;
    city?: string;
    district?: string;
    address?: string;
    phone?: string;
    email?: string;
    ministryCode?: string;
    activeAcademicYear?: string;
    gradingScale?: number;
    brandColor?: string;
    logoBase64?: string | null;
    removeLogo?: boolean;
  }
): Promise<{ logoUrl: string | null }> {
  const res = await nfFetch<{ success: boolean; logoUrl: string | null }>(`/api/noteflow/schools/${encodeURIComponent(schoolId)}`, {
    method: 'PUT',
    body: payload,
  });
  if (payload.logoBase64 || payload.removeLogo) notifyStorageRefresh();
  return { logoUrl: res.logoUrl || null };
}

export async function deleteSchoolSpace(schoolId: string): Promise<void> {
  await nfFetch(`/api/noteflow/schools/${encodeURIComponent(schoolId)}`, { method: 'DELETE' });
  notifyStorageRefresh();
}

export async function fetchSchoolWorkspace(schoolId: string): Promise<SchoolWorkspaceResponse> {
  return nfFetch<SchoolWorkspaceResponse>(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/workspace`);
}

// ============================================================================
// B. ÉQUIPE ADMINISTRATIVE (RBAC)
// ============================================================================

export async function addSchoolMember(
  schoolId: string,
  payload: { fullName: string; email: string; role: SchoolAdminRole }
): Promise<{ member: SchoolMemberItem }> {
  const res = await nfFetch<{ success: boolean; member: SchoolMemberItem }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/members`,
    { method: 'POST', body: payload }
  );
  return { member: res.member };
}

export async function updateSchoolMemberRole(
  schoolId: string,
  memberId: string,
  role: SchoolAdminRole
): Promise<void> {
  await nfFetch(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'PUT',
    body: { role },
  });
}

export async function removeSchoolMember(schoolId: string, memberId: string): Promise<void> {
  await nfFetch(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'DELETE',
  });
}

export async function bulkDeleteSchoolMembers(
  schoolId: string,
  ids: string[]
): Promise<{ deletedCount: number }> {
  const res = await nfFetch<{ success: boolean; deletedCount: number }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/members/bulk-delete`,
    { method: 'POST', body: { ids } }
  );
  return { deletedCount: res.deletedCount || 0 };
}

// ============================================================================
// C. STRUCTURE SCOLAIRE (NIVEAUX, CLASSES, PÉRIODES, MATIÈRES)
// ============================================================================

export async function addSchoolStructureItems(
  schoolId: string,
  items: Array<{
    kind: 'level' | 'class' | 'term' | 'subject';
    name: string;
    academicYear?: string;
    parentId?: string | null;
    coefficient?: number | null;
    code?: string;
    sortOrder?: number;
  }>
): Promise<SchoolStructureItem[]> {
  const res = await nfFetch<{ success: boolean; items: SchoolStructureItem[] }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/structure`,
    { method: 'POST', body: { items } }
  );
  return res.items || [];
}

export async function applySchoolStructurePlan(
  schoolId: string,
  plan: SchoolStructurePlanInput
): Promise<{ createdCount: number; skippedCount: number; structure: SchoolStructureItem[] }> {
  const res = await nfFetch<{
    success: boolean;
    createdCount: number;
    skippedCount: number;
    structure: SchoolStructureItem[];
  }>(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/structure/apply-plan`, {
    method: 'POST',
    body: plan,
  });
  return {
    createdCount: Number(res.createdCount || 0),
    skippedCount: Number(res.skippedCount || 0),
    structure: res.structure || [],
  };
}

export async function updateSchoolStructureItem(
  schoolId: string,
  itemId: string,
  payload: { name?: string; parentId?: string | null; coefficient?: number | null; code?: string }
): Promise<SchoolStructureItem> {
  const res = await nfFetch<{ success: boolean; item: SchoolStructureItem }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/structure/${encodeURIComponent(itemId)}`,
    { method: 'PUT', body: payload }
  );
  return res.item;
}

export async function bulkDeleteSchoolStructureItems(
  schoolId: string,
  ids: string[]
): Promise<{ deletedCount: number }> {
  const res = await nfFetch<{ success: boolean; deletedCount: number }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/structure/bulk-delete`,
    { method: 'POST', body: { ids } }
  );
  return { deletedCount: Number(res.deletedCount || 0) };
}

export async function deleteSchoolStructureItem(schoolId: string, itemId: string): Promise<void> {
  await nfFetch(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/structure/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// D. PROFESSEURS, CODES SECRETS & LIENS DE DÉPÔT
// ============================================================================

export async function verifyStudyCloudTeacherAccount(
  schoolId: string,
  payload: { email: string; fullName?: string }
): Promise<{
  verified: boolean;
  studyCloudEmail: string;
  studyCloudName: string;
  nameMatches: boolean;
  message: string;
}> {
  return nfFetch(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/teachers/verify-studycloud-user`,
    { method: 'POST', body: payload }
  );
}

export async function bulkDeleteSchoolTeachers(
  schoolId: string,
  ids: string[]
): Promise<{ deletedCount: number }> {
  const res = await nfFetch<{ success: boolean; deletedCount: number }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/teachers/bulk-delete`,
    { method: 'POST', body: { ids } }
  );
  return { deletedCount: Number(res.deletedCount || 0) };
}

export async function createSchoolTeacher(
  schoolId: string,
  payload: {
    fullName: string;
    email?: string;
    phone?: string;
    speciality?: string;
    assignedClasses?: string[];
    assignedSubjects?: string[];
    assignments?: TeacherAssignmentItem[];
    customSecretCode?: string;
  }
): Promise<{ teacher: SchoolTeacherItem; issuedSecretCode: string }> {
  const res = await nfFetch<{ success: boolean; teacher: SchoolTeacherItem; issuedSecretCode: string }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/teachers`,
    { method: 'POST', body: payload }
  );
  return { teacher: res.teacher, issuedSecretCode: res.issuedSecretCode };
}

export async function updateSchoolTeacher(
  schoolId: string,
  teacherId: string,
  payload: {
    fullName?: string;
    email?: string;
    phone?: string;
    speciality?: string;
    assignedClasses?: string[];
    assignedSubjects?: string[];
    assignments?: TeacherAssignmentItem[];
    rotateSecretCode?: boolean;
    customSecretCode?: string;
    rotateDropLink?: boolean;
    dropLinkActive?: boolean;
    status?: 'active' | 'suspended';
  }
): Promise<{
  issuedSecretCode: string | null;
  dropLinkToken: string;
  secretCodeHint: string;
  assignments?: TeacherAssignmentItem[];
}> {
  const res = await nfFetch<{
    success: boolean;
    issuedSecretCode: string | null;
    dropLinkToken: string;
    secretCodeHint: string;
    assignments?: TeacherAssignmentItem[];
  }>(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/teachers/${encodeURIComponent(teacherId)}`, {
    method: 'PUT',
    body: payload,
  });
  return {
    issuedSecretCode: res.issuedSecretCode,
    dropLinkToken: res.dropLinkToken,
    secretCodeHint: res.secretCodeHint,
    assignments: res.assignments,
  };
}

export async function deleteSchoolTeacher(schoolId: string, teacherId: string): Promise<void> {
  await nfFetch(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/teachers/${encodeURIComponent(teacherId)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// E. VALIDATION & GESTION DES SOUMISSIONS CÔTÉ ÉCOLE
// ============================================================================

export async function reviewGradeSubmission(
  schoolId: string,
  submissionId: string,
  payload: { status: SubmissionStatus; reviewComment?: string }
): Promise<{ status: SubmissionStatus; reviewComment: string; reviewedAt: number }> {
  const res = await nfFetch<{
    success: boolean;
    status: SubmissionStatus;
    reviewComment: string;
    reviewedAt: number;
  }>(`/api/noteflow/schools/${encodeURIComponent(schoolId)}/submissions/${encodeURIComponent(submissionId)}/review`, {
    method: 'PUT',
    body: payload,
  });
  return { status: res.status, reviewComment: res.reviewComment, reviewedAt: res.reviewedAt };
}

export async function deleteGradeSubmission(schoolId: string, submissionId: string): Promise<void> {
  await nfFetch(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/submissions/${encodeURIComponent(submissionId)}`,
    { method: 'DELETE' }
  );
  notifyStorageRefresh();
}

// ============================================================================
// F. ROUTES PROFESSEUR CONNECTÉ (RECHERCHE ÉCOLE, LIAISON & ENVOI)
// ============================================================================

export async function searchRegisteredSchools(query: string): Promise<SchoolSpaceSummary[]> {
  const q = encodeURIComponent(query.trim());
  const res = await nfFetch<{ success: boolean; schools: SchoolSpaceSummary[] }>(
    `/api/noteflow/teacher/search-schools?q=${q}`
  );
  return res.schools || [];
}

export async function fetchTeacherLinkedSchools(): Promise<TeacherLinkedSchool[]> {
  const res = await nfFetch<{ success: boolean; links: TeacherLinkedSchool[] }>('/api/noteflow/teacher/my-links');
  return res.links || [];
}

export async function fetchTeacherMySubmissions(): Promise<GradeSubmissionItem[]> {
  const res = await nfFetch<{ success: boolean; submissions: GradeSubmissionItem[] }>(
    '/api/noteflow/teacher/my-submissions'
  );
  return res.submissions || [];
}

export async function verifyTeacherSchoolAccess(payload: {
  schoolSpaceId?: string;
  dropToken?: string;
  secretCode: string;
  rememberLink?: boolean;
}): Promise<{
  school: TeacherLinkedSchool['school'];
  teacher: {
    id: string;
    fullName: string;
    speciality: string;
    assignedClasses: string[];
    assignedSubjects: string[];
    assignments?: TeacherAssignmentItem[];
  };
  structure: SchoolStructureItem[];
}> {
  const res = await nfFetch<any>('/api/noteflow/teacher/verify-access', {
    method: 'POST',
    body: payload,
  });
  return { school: res.school, teacher: res.teacher, structure: res.structure || [] };
}

export async function submitGradesAsTeacher(
  payload: SubmitGradesPayload
): Promise<{ submission: GradeSubmissionItem; message: string }> {
  const res = await nfFetch<{ success: boolean; submission: GradeSubmissionItem; message: string }>(
    '/api/noteflow/teacher/submit',
    { method: 'POST', body: payload }
  );
  notifyStorageRefresh();
  return { submission: res.submission, message: res.message };
}

// ============================================================================
// G. PORTAIL PUBLIC DE DÉPÔT RAPIDE (SANS COMPTE STUDYCLOUD)
// ============================================================================

export async function fetchPublicDropInfo(dropToken: string): Promise<PublicDropInfoResponse> {
  return nfFetch<PublicDropInfoResponse>(`/api/noteflow/public/drop/${encodeURIComponent(dropToken)}`, {
    authenticated: false,
  });
}

export async function verifyPublicDropAccess(
  dropToken: string,
  secretCode: string
): Promise<PublicDropVerifiedResponse> {
  return nfFetch<PublicDropVerifiedResponse>(`/api/noteflow/public/drop/${encodeURIComponent(dropToken)}/verify`, {
    method: 'POST',
    body: { secretCode },
    authenticated: false,
  });
}

export async function submitGradesViaPublicDrop(
  dropToken: string,
  payload: SubmitGradesPayload
): Promise<{ submission: GradeSubmissionItem; message: string }> {
  return nfFetch<{ success: boolean; submission: GradeSubmissionItem; message: string }>(
    `/api/noteflow/public/drop/${encodeURIComponent(dropToken)}/submit`,
    { method: 'POST', body: payload, authenticated: false }
  );
}

// ============================================================================
// H. PACKS OFFICIELS D'ENVOI À L'ÉTAT & LIENS DE PARTAGE PUBLICS
// ============================================================================

export function buildOfficialExportShareUrl(shareToken: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://studycloud.dkd-technologies.com';
  return `${origin}/?noteflow_export=${encodeURIComponent(shareToken)}`;
}

export async function listOfficialExportPacks(schoolId: string): Promise<OfficialExportPackItem[]> {
  const res = await nfFetch<{ success: boolean; packs: OfficialExportPackItem[] }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/export-packs`
  );
  return res.packs || [];
}

export async function createOfficialExportPack(
  schoolId: string,
  payload: {
    title: string;
    academicYear: string;
    termLabel: string;
    validatedOnly: boolean;
    selectedClasses: Array<{
      levelName: string;
      className: string;
      studentCount?: number;
      average?: number | null;
      passRate?: number | null;
    }>;
    summary: {
      totalClasses?: number;
      totalStudents?: number;
      globalAverage?: number | null;
      globalPassRate?: number | null;
      gradingScale?: number;
    };
    excelBase64?: string;
    excelFileName?: string;
    pdfBase64?: string;
    pdfFileName?: string;
    wordBase64?: string;
    wordFileName?: string;
    expiresInDays?: number;
  }
): Promise<OfficialExportPackItem> {
  const res = await nfFetch<{ success: boolean; pack: OfficialExportPackItem }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/export-packs`,
    { method: 'POST', body: payload }
  );
  notifyStorageRefresh();
  return res.pack;
}

export async function deleteOfficialExportPack(schoolId: string, packId: string): Promise<void> {
  await nfFetch(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/export-packs/${encodeURIComponent(packId)}`,
    { method: 'DELETE' }
  );
  notifyStorageRefresh();
}

export async function bulkDeleteGradeSubmissions(
  schoolId: string,
  ids: string[]
): Promise<{ deletedCount: number }> {
  const res = await nfFetch<{ success: boolean; deletedCount: number }>(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/submissions/bulk-delete`,
    { method: 'POST', body: { ids } }
  );
  notifyStorageRefresh();
  return { deletedCount: Number(res.deletedCount || 0) };
}

export async function updateSubmissionStudents(
  schoolId: string,
  submissionId: string,
  students: Array<{
    name: string;
    matricule?: string;
    average?: number | null;
    rank?: string;
    mention?: string;
  }>
): Promise<void> {
  await nfFetch(
    `/api/noteflow/schools/${encodeURIComponent(schoolId)}/submissions/${encodeURIComponent(submissionId)}/students`,
    { method: 'PUT', body: { students } }
  );
}

export async function fetchPublicOfficialExportPack(
  shareToken: string
): Promise<PublicOfficialExportPackResponse> {
  return nfFetch<PublicOfficialExportPackResponse>(
    `/api/noteflow/public/export-pack/${encodeURIComponent(shareToken)}`,
    { authenticated: false }
  );
}

