/**
 * Tests unitaires sécurité & métier pour NoteFlow Établissements (worker/src/noteflowSchools.ts)
 */
import assert from 'node:assert/strict';
import {
  hashSecretCode,
  verifySecretCode,
  generateReadableSecretCode,
  generateSchoolCode,
  handleNoteFlowSchoolRoutes,
  type NoteFlowSchoolDeps,
} from '../worker/src/noteflowSchools';

// Minimal in-memory SQLite-like mock D1 for route security & workflow verification
function createMockD1AndR2() {
  const tables: Record<string, any[]> = {
    nf_school_spaces: [],
    nf_school_members: [],
    nf_school_structure: [],
    nf_school_teachers: [],
    nf_grade_submissions: [],
    nf_submission_audit_logs: [],
    users: [
      { id: 'u_dir', name: 'Directeur Konan', email: 'dir@school.edu' },
      { id: 'u_cen', name: 'Censeur Yao', email: 'censeur@school.edu' },
      { id: 'u_sec', name: 'Secrétaire Aya', email: 'sec@school.edu' },
      { id: 'u_prof', name: 'Prof. Kouassi', email: 'prof@school.edu' },
    ],
  };
  const r2Map = new Map<string, Uint8Array>();

  const r2Bucket = {
    async put(key: string, val: Uint8Array) {
      r2Map.set(key, val);
    },
    async get(key: string) {
      const val = r2Map.get(key);
      if (!val) return null;
      return { body: val, httpMetadata: { contentType: 'application/pdf' } };
    },
    async delete(key: string) {
      r2Map.delete(key);
    },
  };

  // Very targeted mock matcher covering the exact SQL queries in noteflowSchools.ts
  const db = {
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      let bound: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bound = args;
          return stmt;
        },
        async run() {
          if (normalized.startsWith('CREATE TABLE') || normalized.startsWith('CREATE INDEX')) return { success: true };

          if (normalized.startsWith('INSERT INTO nf_school_spaces')) {
            tables.nf_school_spaces.push({
              id: bound[0],
              owner_user_id: bound[1],
              school_code: bound[2],
              name: bound[3],
              short_name: bound[4],
              motto: bound[5],
              country: bound[6],
              city: bound[7],
              district: bound[8],
              address: bound[9],
              phone: bound[10],
              email: bound[11],
              ministry_code: bound[12],
              active_academic_year: bound[13],
              grading_scale: bound[14],
              logo_r2_key: bound[15],
              logo_size_bytes: bound[16],
              brand_color: bound[17],
              status: 'active',
              created_at: bound[18],
              updated_at: bound[19],
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO nf_school_members')) {
            const existing = tables.nf_school_members.find(
              (m) => m.school_space_id === bound[1] && m.user_id === bound[2]
            );
            if (existing) {
              existing.role = bound[5];
              existing.status = 'active';
            } else {
              tables.nf_school_members.push({
                id: bound[0],
                school_space_id: bound[1],
                user_id: bound[2],
                member_email: bound[3],
                member_name: bound[4],
                role: bound[5],
                status: 'active',
                added_by_user_id: bound[6],
                created_at: bound[7],
                updated_at: bound[8],
              });
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO nf_school_structure')) {
            tables.nf_school_structure.push({
              id: bound[0],
              school_space_id: bound[1],
              academic_year: bound[2],
              kind: bound[3],
              parent_id: bound[4],
              name: bound[5],
              code: bound[6],
              coefficient: bound[7],
              sort_order: bound[8],
              created_at: bound[9],
              updated_at: bound[10],
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO nf_school_teachers')) {
            tables.nf_school_teachers.push({
              id: bound[0],
              school_space_id: bound[1],
              full_name: bound[2],
              email: bound[3],
              phone: bound[4],
              speciality: bound[5],
              assigned_classes_json: bound[6],
              assigned_subjects_json: bound[7],
              secret_code_hash: bound[8],
              secret_code_salt: bound[9],
              secret_code_hint: bound[10],
              drop_link_token: bound[11],
              drop_link_active: 1,
              failed_attempts: 0,
              locked_until: null,
              linked_user_id: null,
              status: 'active',
              created_at: bound[12],
              updated_at: bound[13],
            });
            return { success: true };
          }
          if (normalized.startsWith('UPDATE nf_school_teachers SET failed_attempts = ?, locked_until = ?')) {
            const t = tables.nf_school_teachers.find((x) => x.id === bound[3]);
            if (t) {
              t.failed_attempts = bound[0];
              t.locked_until = bound[1];
              t.updated_at = bound[2];
            }
            return { success: true };
          }
          if (normalized.startsWith('UPDATE nf_school_teachers SET failed_attempts = 0, locked_until = NULL, updated_at = ?')) {
            const t = tables.nf_school_teachers.find((x) => x.id === bound[1]);
            if (t) {
              t.failed_attempts = 0;
              t.locked_until = null;
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO nf_grade_submissions')) {
            tables.nf_grade_submissions.push({
              id: bound[0],
              school_space_id: bound[1],
              teacher_id: bound[2],
              teacher_name: bound[3],
              sender_user_id: bound[4],
              academic_year: bound[5],
              level_name: bound[6],
              class_id: bound[7],
              class_name: bound[8],
              term_label: bound[9],
              subject_name: bound[10],
              subject_coefficient: bound[11],
              grading_scale: bound[12],
              submission_type: bound[13],
              version: bound[14],
              structured_data_json: bound[15],
              pdf_r2_key: bound[16],
              pdf_size_bytes: bound[17],
              word_r2_key: bound[18],
              word_size_bytes: bound[19],
              excel_r2_key: bound[20],
              excel_size_bytes: bound[21],
              extra_file_name: bound[22],
              extra_r2_key: bound[23],
              extra_size_bytes: bound[24],
              teacher_note: bound[25],
              status: 'submitted',
              review_comment: '',
              reviewed_by_user_id: null,
              reviewed_by_name: '',
              reviewed_at: null,
              created_at: bound[26],
              updated_at: bound[27],
            });
            return { success: true };
          }
          if (normalized.startsWith('UPDATE nf_grade_submissions SET status = ?')) {
            const sub = tables.nf_grade_submissions.find(
              (s) => s.id === bound[6] && s.school_space_id === bound[7]
            );
            if (sub) {
              sub.status = bound[0];
              sub.review_comment = bound[1];
              sub.reviewed_by_user_id = bound[2];
              sub.reviewed_by_name = bound[3];
              sub.reviewed_at = bound[4];
              sub.updated_at = bound[5];
            }
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO nf_submission_audit_logs')) {
            tables.nf_submission_audit_logs.push({ id: bound[0], action: bound[4] });
            return { success: true };
          }
          return { success: true };
        },
        async first() {
          if (normalized.includes('FROM nf_school_spaces WHERE school_code = ?')) {
            return tables.nf_school_spaces.find((s) => s.school_code === bound[0]) || null;
          }
          if (normalized.includes('FROM nf_school_spaces WHERE id = ?')) {
            return tables.nf_school_spaces.find((s) => s.id === bound[0] && s.status === 'active') || null;
          }
          if (normalized.includes('SELECT role FROM nf_school_members')) {
            return (
              tables.nf_school_members.find(
                (m) => m.school_space_id === bound[0] && m.user_id === bound[1] && m.status === 'active'
              ) || null
            );
          }
          if (normalized.includes('FROM users WHERE LOWER(TRIM(email)) = ?')) {
            return tables.users.find((u) => u.email.toLowerCase() === String(bound[0]).toLowerCase()) || null;
          }
          if (normalized.includes('FROM nf_school_teachers WHERE drop_link_token = ?')) {
            return tables.nf_school_teachers.find((t) => t.drop_link_token === bound[0]) || null;
          }
          if (normalized.includes('SELECT MAX(version) AS maxVer FROM nf_grade_submissions')) {
            const matching = tables.nf_grade_submissions.filter(
              (s) =>
                s.school_space_id === bound[0] &&
                s.academic_year === bound[1] &&
                s.class_name.toLowerCase() === String(bound[2]).toLowerCase() &&
                s.term_label.toLowerCase() === String(bound[3]).toLowerCase() &&
                s.subject_name.toLowerCase() === String(bound[4]).toLowerCase()
            );
            const maxVer = matching.reduce((m, s) => Math.max(m, s.version), 0);
            return { maxVer };
          }
          if (normalized.includes('FROM nf_grade_submissions s INNER JOIN nf_school_spaces sp')) {
            const s = tables.nf_grade_submissions.find((x) => x.id === bound[0]);
            if (!s) return null;
            const sp = tables.nf_school_spaces.find((x) => x.id === s.school_space_id);
            return { ...s, school_name: sp?.name, school_code: sp?.school_code };
          }
          if (normalized.includes('FROM nf_grade_submissions WHERE id = ? AND school_space_id = ?')) {
            return (
              tables.nf_grade_submissions.find((x) => x.id === bound[0] && x.school_space_id === bound[1]) || null
            );
          }
          return null;
        },
        async all() {
          if (normalized.includes('FROM nf_school_structure WHERE school_space_id = ?')) {
            return { results: tables.nf_school_structure.filter((s) => s.school_space_id === bound[0]) };
          }
          if (normalized.includes('FROM nf_grade_submissions s INNER JOIN nf_school_spaces sp')) {
            return {
              results: tables.nf_grade_submissions
                .filter((x) => x.teacher_id === bound[0] || x.school_space_id === bound[0])
                .map((s) => {
                  const sp = tables.nf_school_spaces.find((x) => x.id === s.school_space_id);
                  return { ...s, school_name: sp?.name, school_code: sp?.school_code };
                }),
            };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };

  return { db, r2Bucket, tables, r2Map };
}

async function runTests() {
  // 1. Cryptographic secret code hashing & constant-time verification
  const code = generateReadableSecretCode();
  assert.match(code, /^NF-[A-Z0-9]{4}-[A-Z0-9]{3,4}$/, 'Readable secret code format');
  const { hash, salt, hint } = await hashSecretCode(code);
  assert.equal(await verifySecretCode(code, salt, hash), true, 'Valid secret code verifies');
  assert.equal(await verifySecretCode(code.toLowerCase(), salt, hash), true, 'Case-insensitive normalization');
  assert.equal(await verifySecretCode('NF-WRONG-CODE', salt, hash), false, 'Wrong secret code rejected');
  assert.ok(hint.includes('•••'), 'Secret code hint masks internal characters');

  // 2. School code generator
  const scode = generateSchoolCode("Lycée Moderne d'Abidjan");
  assert.match(scode, /^SC-[A-Z0-9]+-[A-Z0-9]{4}$/);

  // 3. Full API workflow: School creation -> RBAC (Secretary blocked, Censor allowed) -> Teacher creation -> Brute-force lockout -> Versioned submissions -> Validation
  const { db, r2Bucket } = createMockD1AndR2();
  const usersByToken: Record<string, { userId: string; email: string; name: string }> = {
    dir: { userId: 'u_dir', email: 'dir@school.edu', name: 'Directeur Konan' },
    cen: { userId: 'u_cen', email: 'censeur@school.edu', name: 'Censeur Yao' },
    sec: { userId: 'u_sec', email: 'sec@school.edu', name: 'Secrétaire Aya' },
    prof: { userId: 'u_prof', email: 'prof@school.edu', name: 'Prof. Kouassi' },
  };

  const callApi = async (method: string, path: string, body?: any, token?: string) => {
    const req = new Request(`https://api.test${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const deps: NoteFlowSchoolDeps = {
      db,
      rawEnv: { BUCKET: r2Bucket },
      origin: 'https://app.test',
      jwtSecret: 'test-jwt-secret-key-2026',
      getAuthUser: async (r) => {
        const hdr = r.headers.get('Authorization') || '';
        const tok = hdr.replace('Bearer ', '');
        return usersByToken[tok] || null;
      },
      corsHeaders: () => ({}),
      jsonResponse: (data, status) => new Response(JSON.stringify(data), { status }),
      errorResponse: (message, status, _origin, extra) =>
        new Response(JSON.stringify({ success: false, error: message, ...(extra || {}) }), { status }),
      checkStorageQuota: async () => ({ allowed: true }),
      recalculateUserStorage: async () => {},
    };
    const res = await handleNoteFlowSchoolRoutes(req, new URL(req.url), path, method, deps);
    assert.ok(res, `Route ${method} ${path} should return a Response`);
    const data = await res!.json();
    return { status: res!.status, data };
  };

  // Create School as Director
  const createSchoolRes = await callApi(
    'POST',
    '/api/noteflow/schools',
    { name: 'Lycée Test Abidjan', city: 'Abidjan', activeAcademicYear: '2026 - 2027' },
    'dir'
  );
  assert.equal(createSchoolRes.status, 201);
  const schoolId = createSchoolRes.data.school.id;

  // Add Censor & Secretary
  const addCensorRes = await callApi(
    'POST',
    `/api/noteflow/schools/${schoolId}/members`,
    { email: 'censeur@school.edu', role: 'censor' },
    'dir'
  );
  assert.equal(addCensorRes.status, 201);
  const addSecRes = await callApi(
    'POST',
    `/api/noteflow/schools/${schoolId}/members`,
    { email: 'sec@school.edu', role: 'secretary' },
    'dir'
  );
  assert.equal(addSecRes.status, 201);

  // RBAC: Secretary CANNOT add teachers (403)
  const secForbidden = await callApi(
    'POST',
    `/api/noteflow/schools/${schoolId}/teachers`,
    { fullName: 'M. Interdit' },
    'sec'
  );
  assert.equal(secForbidden.status, 403, 'Secretary must be blocked from creating teachers');

  // RBAC: Censor CAN add teacher
  const createTeacherRes = await callApi(
    'POST',
    `/api/noteflow/schools/${schoolId}/teachers`,
    {
      fullName: 'M. Kouassi',
      assignedClasses: ['6e A'],
      assignedSubjects: ['Mathématiques'],
    },
    'cen'
  );
  assert.equal(createTeacherRes.status, 201);
  const issuedCode = createTeacherRes.data.issuedSecretCode;
  const dropToken = createTeacherRes.data.teacher.dropLinkToken;
  assert.ok(issuedCode && dropToken);

  // Public drop portal info works WITHOUT auth
  const pubInfo = await callApi('GET', `/api/noteflow/public/drop/${dropToken}`);
  assert.equal(pubInfo.status, 200);
  assert.equal(pubInfo.data.school.name, 'Lycée Test Abidjan');

  // Brute-force lockout: 5 wrong codes -> 6th attempt returns 429 even with valid code
  for (let i = 0; i < 5; i++) {
    const bad = await callApi('POST', `/api/noteflow/public/drop/${dropToken}/verify`, { secretCode: 'WRONG-9999' });
    assert.equal(bad.status, 401);
  }
  const locked = await callApi('POST', `/api/noteflow/public/drop/${dropToken}/verify`, { secretCode: issuedCode });
  assert.equal(locked.status, 429, 'Account must lock out after 5 failed secret code attempts');

  // Reset lock via fresh teacher for clean submission & versioning tests
  const createTeacher2 = await callApi(
    'POST',
    `/api/noteflow/schools/${schoolId}/teachers`,
    { fullName: 'Mme Traoré', assignedClasses: ['6e A'], assignedSubjects: ['Mathématiques'] },
    'dir'
  );
  const code2 = createTeacher2.data.issuedSecretCode;
  const token2 = createTeacher2.data.teacher.dropLinkToken;

  const verify2 = await callApi('POST', `/api/noteflow/public/drop/${token2}/verify`, { secretCode: code2 });
  assert.equal(verify2.status, 200);
  const dropSessionToken = verify2.data.dropSessionToken;

  // Reject spoofed PDF (wrong magic bytes)
  const fakePdf = Buffer.from('<script>alert(1)</script>').toString('base64');
  const badUpload = await callApi('POST', `/api/noteflow/public/drop/${token2}/submit`, {
    dropSessionToken,
    className: '6e A',
    subjectName: 'Mathématiques',
    termLabel: 'Trimestre 1',
    pdfBase64: fakePdf,
    structuredData: { students: [{ name: 'Aya', average: 15 }] },
  });
  assert.equal(badUpload.status, 400, 'Spoofed non-PDF binary must be rejected');

  // Reject unassigned class (403)
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');
  const wrongClass = await callApi('POST', `/api/noteflow/public/drop/${token2}/submit`, {
    dropSessionToken,
    className: 'Terminale D',
    subjectName: 'Mathématiques',
    termLabel: 'Trimestre 1',
    pdfBase64: validPdf,
    structuredData: { students: [{ name: 'Aya', average: 15 }] },
  });
  assert.equal(wrongClass.status, 403, 'Teacher cannot submit to an unassigned class');

  // Valid v1 submission
  const subV1 = await callApi('POST', `/api/noteflow/public/drop/${token2}/submit`, {
    dropSessionToken,
    className: '6e A',
    subjectName: 'Mathématiques',
    termLabel: 'Trimestre 1',
    pdfBase64: validPdf,
    structuredData: { students: [{ name: 'Aya Koné', average: 15.5 }] },
  });
  assert.equal(subV1.status, 201);
  assert.equal(subV1.data.submission.version, 1);
  assert.equal(subV1.data.submission.status, 'submitted');

  // Censor requests revision (comment required)
  const revNoComment = await callApi(
    'PUT',
    `/api/noteflow/schools/${schoolId}/submissions/${subV1.data.submission.id}/review`,
    { status: 'needs_revision', reviewComment: '' },
    'cen'
  );
  assert.equal(revNoComment.status, 400);

  const revOk = await callApi(
    'PUT',
    `/api/noteflow/schools/${schoolId}/submissions/${subV1.data.submission.id}/review`,
    { status: 'needs_revision', reviewComment: 'Il manque la note de Kouamé.' },
    'cen'
  );
  assert.equal(revOk.status, 200);
  assert.equal(revOk.data.status, 'needs_revision');

  // Teacher submits corrected v2 (auto-increments version without overwriting v1)
  const subV2 = await callApi('POST', `/api/noteflow/public/drop/${token2}/submit`, {
    dropSessionToken,
    className: '6e A',
    subjectName: 'Mathématiques',
    termLabel: 'Trimestre 1',
    pdfBase64: validPdf,
    structuredData: {
      students: [
        { name: 'Aya Koné', average: 15.5 },
        { name: 'Kouamé Yao', average: 13.0 },
      ],
    },
  });
  assert.equal(subV2.status, 201);
  assert.equal(subV2.data.submission.version, 2);

  // Secretary CANNOT validate (403)
  const secValidate = await callApi(
    'PUT',
    `/api/noteflow/schools/${schoolId}/submissions/${subV2.data.submission.id}/review`,
    { status: 'validated' },
    'sec'
  );
  assert.equal(secValidate.status, 403);

  // Director validates v2
  const dirValidate = await callApi(
    'PUT',
    `/api/noteflow/schools/${schoolId}/submissions/${subV2.data.submission.id}/review`,
    { status: 'validated', reviewComment: 'Conforme.' },
    'dir'
  );
  assert.equal(dirValidate.status, 200);
  assert.equal(dirValidate.data.status, 'validated');

  console.log('✅ Tous les tests unitaires NoteFlow Établissements ont réussi (PBKDF2, Anti-force brute, RBAC, Magic-Bytes, Versioning v1->v2, Validation) !');
}

runTests().catch((err) => {
  console.error('❌ Échec des tests NoteFlow Établissements:', err);
  process.exit(1);
});
