/**
 * StudyCloud — NoteFlow Établissements : Onglet « École »
 * Architecture fidèle au modèle logiciel NoteFlow (SchoolWorkspaceLayout) :
 * - Barre latérale gauche avec Niveaux d'étude / Classes + navigation Identité & Équipe Admin
 * - Cartes 3D tactiles pour les Classes et les Matières (bordures franches, alignement précis)
 * - Barre horizontale fixe des Trimestres / Semestres à l'intérieur d'une classe
 * - Modales sophistiquées de création (Niveau, Classe, Période, Matière avec coefficients & presets)
 * - Mode Clair haute lisibilité & Mode Sombre Noir pur
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  Save,
  Search,
  Settings2,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addSchoolMember,
  addSchoolStructureItems,
  deleteSchoolSpace,
  deleteSchoolStructureItem,
  removeSchoolMember,
  resolveNoteFlowMediaUrl,
  updateSchoolMemberRole,
  updateSchoolSpace,
  type SchoolAdminRole,
  type SchoolStructureItem,
} from '../../../services/noteflowSchoolsApi';
import { SchoolWorkspaceShell, setSavedActiveSchoolId, type SchoolShellRenderProps } from './SchoolWorkspaceShell';
import {
  formatRoleLabelFr,
  getBrandDarkBorder,
  getDeterministicAccent,
  getNfTokens,
  SCHOOL_BRAND_COLORS,
} from './noteflowSchoolTheme';

type SchoolSubSection = 'structure' | 'identity' | 'team';

const LEVEL_PRESETS = [
  '6ème',
  '5ème',
  '4ème',
  '3ème',
  '2nde A',
  '2nde C',
  '1ère A',
  '1ère C',
  '1ère D',
  'Terminale A',
  'Terminale C',
  'Terminale D',
  'BTS 1',
  'BTS 2',
  'Licence 1',
  'Licence 2',
  'Licence 3',
];

const CLASS_SUFFIX_PRESETS = ['1', '2', '3', 'A', 'B', 'C', 'D', 'S1', 'S2', 'L1'];

const TERM_PRESETS = [
  'Trimestre 1',
  'Trimestre 2',
  'Trimestre 3',
  'Semestre 1',
  'Semestre 2',
  'Annuel',
];

const SUBJECT_PRESETS: Array<{ name: string; coefficient: number }> = [
  { name: 'Mathématiques', coefficient: 4 },
  { name: 'Français', coefficient: 4 },
  { name: 'Physique-Chimie', coefficient: 4 },
  { name: 'SVT', coefficient: 3 },
  { name: 'Anglais', coefficient: 3 },
  { name: 'Histoire-Géographie', coefficient: 3 },
  { name: 'Philosophie', coefficient: 3 },
  { name: 'Économie', coefficient: 3 },
  { name: 'Informatique', coefficient: 2 },
  { name: 'Allemand', coefficient: 2 },
  { name: 'Espagnol', coefficient: 2 },
  { name: 'EDHC', coefficient: 1 },
  { name: 'EPS', coefficient: 1 },
  { name: 'Arts Plastiques', coefficient: 1 },
];

const COEFF_QUICK_VALUES = [1, 2, 3, 4, 5, 6, 8];

export const SchoolProfileAndStructureView: React.FC = () => {
  const [subSection, setSubSection] = useState<SchoolSubSection>('structure');
  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null);
  const [enteredClassId, setEnteredClassId] = useState<string | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const [classSearch, setClassSearch] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Modales de création structurées
  const [levelModalOpen, setLevelModalOpen] = useState(false);
  const [levelNameInput, setLevelNameInput] = useState('');
  const [selectedLevelPresets, setSelectedLevelPresets] = useState<string[]>([]);

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [classNameInput, setClassNameInput] = useState('');
  const [selectedClassSuffixes, setSelectedClassSuffixes] = useState<string[]>([]);

  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termNameInput, setTermNameInput] = useState('');
  const [selectedTermPresets, setSelectedTermPresets] = useState<string[]>([]);

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [subjectNameInput, setSubjectNameInput] = useState('');
  const [subjectCoeffInput, setSubjectCoeffInput] = useState<string>('2');
  const [subjectScope, setSubjectScope] = useState<'class' | 'global'>('class');
  const [selectedSubjectPresets, setSelectedSubjectPresets] = useState<string[]>([]);

  const [mutating, setMutating] = useState(false);

  // Formulaire Identité & Logo
  const [profileForm, setProfileForm] = useState({
    schoolId: '',
    name: '',
    shortName: '',
    motto: '',
    country: '',
    city: '',
    district: '',
    address: '',
    phone: '',
    email: '',
    ministryCode: '',
    activeAcademicYear: '',
    gradingScale: 20,
    brandColor: '#0051c3',
    newLogoBase64: '' as string,
    removeLogo: false,
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [confirmDeleteSchool, setConfirmDeleteSchool] = useState(false);
  const [deletingSchool, setDeletingSchool] = useState(false);
  const logoUploadRef = useRef<HTMLInputElement | null>(null);

  // Formulaire Équipe Admin
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<SchoolAdminRole>('censor');
  const [addingMember, setAddingMember] = useState(false);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  };

  return (
    <SchoolWorkspaceShell
      sectionTitle="École & Structure"
      sectionSubtitle="Créez votre établissement officiel, organisez ses niveaux, classes, trimestres, matières et votre équipe administrative."
      allowDirectoryView={true}
      renderBreadcrumb={({ workspace, isBlack, exitToDirectory }) => {
        const tk = getNfTokens(isBlack);
        const levels = workspace.structure.filter((i) => i.kind === 'level');
        const classes = workspace.structure.filter((i) => i.kind === 'class');
        const activeLevel = levels.find((l) => l.id === selectedLevelId) || levels[0] || null;
        const activeClass = classes.find((c) => c.id === enteredClassId) || null;

        return (
          <nav className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden" aria-label="Fil d'Ariane">
            <button
              type="button"
              onClick={exitToDirectory}
              className={`font-semibold truncate cursor-pointer hover:underline ${tk.muted}`}
            >
              Établissements
            </button>
            <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
            <button
              type="button"
              onClick={() => {
                setSubSection('structure');
                setEnteredClassId(null);
              }}
              className={`truncate cursor-pointer hover:underline ${
                subSection === 'structure' && !activeClass ? `font-extrabold ${tk.heading}` : `font-semibold ${tk.muted}`
              }`}
            >
              {workspace.school.name}
            </button>

            {subSection === 'structure' && activeLevel && (
              <>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 hidden sm:inline ${tk.subtle}`} />
                <button
                  type="button"
                  onClick={() => setEnteredClassId(null)}
                  className={`truncate cursor-pointer hidden sm:inline hover:underline ${
                    !activeClass ? `font-extrabold ${tk.heading}` : `font-semibold ${tk.muted}`
                  }`}
                >
                  {activeLevel.name}
                </button>
              </>
            )}

            {subSection === 'structure' && activeClass && (
              <>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
                <span className={`font-extrabold truncate ${tk.heading}`}>{activeClass.name}</span>
              </>
            )}

            {subSection === 'identity' && (
              <>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
                <span className={`font-extrabold truncate ${tk.heading}`}>Identité & Logo</span>
              </>
            )}

            {subSection === 'team' && (
              <>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
                <span className={`font-extrabold truncate ${tk.heading}`}>Équipe Administrative</span>
              </>
            )}
          </nav>
        );
      }}
      renderSidebar={(shell) => {
        const { workspace, isBlack, refreshWorkspace, closeMobileSidebar } = shell;
        const tk = getNfTokens(isBlack);
        const canEditStructure = workspace.myRole === 'director' || workspace.myRole === 'censor';

        const levels = workspace.structure.filter((i) => i.kind === 'level');
        const classes = workspace.structure.filter((i) => i.kind === 'class');
        const subjects = workspace.structure.filter((i) => i.kind === 'subject');

        const activeLevel = levels.find((l) => l.id === selectedLevelId) || levels[0] || null;
        const enteredClass = classes.find((c) => c.id === enteredClassId) || null;
        const levelClasses = activeLevel
          ? classes.filter((c) => c.parent_id === activeLevel.id)
          : classes.filter((c) => !c.parent_id);

        const handleDeleteItem = async (e: React.MouseEvent, item: SchoolStructureItem) => {
          e.stopPropagation();
          if (!canEditStructure || mutating) return;
          setMutating(true);
          try {
            await deleteSchoolStructureItem(workspace.school.id, item.id);
            if (item.id === selectedLevelId) setSelectedLevelId(null);
            if (item.id === enteredClassId) setEnteredClassId(null);
            await refreshWorkspace();
            showToast('success', `« ${item.name} » supprimé.`);
          } catch (err: any) {
            showToast('error', err?.message || 'Suppression impossible.');
          } finally {
            setMutating(false);
          }
        };

        return (
          <div className="flex flex-col h-full min-h-0">
            {/* Liste contextuelle Niveaux OU Classes (fidèle à SchoolWorkspaceLayout) */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
              {subSection === 'structure' && enteredClass ? (
                <>
                  <button
                    type="button"
                    onClick={() => setEnteredClassId(null)}
                    className={`w-full h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 mb-2 cursor-pointer ${tk.btnSecondary}`}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="truncate">Niveaux ({activeLevel?.name || 'Tous'})</span>
                  </button>

                  <div className="flex items-center justify-between px-1.5 pb-1">
                    <span className={`text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                      Classes du niveau ({levelClasses.length})
                    </span>
                    {canEditStructure && (
                      <button
                        type="button"
                        onClick={() => {
                          setClassNameInput('');
                          setSelectedClassSuffixes([]);
                          setClassModalOpen(true);
                          closeMobileSidebar();
                        }}
                        className={`w-6 h-6 rounded-md border flex items-center justify-center cursor-pointer ${tk.btnPrimary}`}
                        title="Ajouter une classe"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  {levelClasses.map((cls) => {
                    const isSelected = enteredClass.id === cls.id;
                    const clsSubjCount = subjects.filter((s) => s.parent_id === cls.id || !s.parent_id).length;
                    return (
                      <div
                        key={cls.id}
                        onClick={() => {
                          setEnteredClassId(cls.id);
                          closeMobileSidebar();
                        }}
                        className={`group relative rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition ${
                          isSelected
                            ? isBlack
                              ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                              : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                            : isBlack
                            ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                            : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                        }`}
                      >
                        {isSelected && (
                          <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#0051c3]" />
                        )}
                        <div className="flex items-center gap-2 min-w-0 pl-0.5">
                          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-xs truncate">{cls.name}</span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums shrink-0 ${
                            isSelected
                              ? isBlack
                                ? 'bg-blue-950 border-blue-500/60 text-blue-200'
                                : 'bg-white border-blue-300 text-[#0051c3]'
                              : isBlack
                              ? 'bg-[#080a0f] border-[#2c3342] text-slate-300'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                          }`}
                        >
                          {clsSubjCount}
                        </span>
                      </div>
                    );
                  })}
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between px-1.5 pb-1">
                    <span className={`text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                      Niveaux d’étude ({levels.length})
                    </span>
                    {canEditStructure && (
                      <button
                        type="button"
                        onClick={() => {
                          setLevelNameInput('');
                          setSelectedLevelPresets([]);
                          setLevelModalOpen(true);
                          closeMobileSidebar();
                        }}
                        className={`w-6 h-6 rounded-md border flex items-center justify-center cursor-pointer ${tk.btnPrimary}`}
                        title="Ajouter un niveau d'étude"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  {levels.length === 0 ? (
                    <div className={`p-3 rounded-xl border border-dashed text-center space-y-2 ${tk.border}`}>
                      <p className={`text-[11px] ${tk.muted}`}>Aucun niveau enregistré.</p>
                      {canEditStructure && (
                        <button
                          type="button"
                          onClick={() => {
                            setLevelNameInput('');
                            setSelectedLevelPresets([]);
                            setLevelModalOpen(true);
                            closeMobileSidebar();
                          }}
                          className={`h-7 px-2.5 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnPrimary}`}
                        >
                          <Plus className="w-3 h-3" />
                          <span>Ajouter</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    levels.map((lvl) => {
                      const isSelected = subSection === 'structure' && activeLevel?.id === lvl.id;
                      const lvlClassCount = classes.filter((c) => c.parent_id === lvl.id).length;
                      return (
                        <div
                          key={lvl.id}
                          onClick={() => {
                            setSubSection('structure');
                            setSelectedLevelId(lvl.id);
                            setEnteredClassId(null);
                            closeMobileSidebar();
                          }}
                          className={`group relative rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition ${
                            isSelected
                              ? isBlack
                                ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                                : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                              : isBlack
                              ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                              : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                          }`}
                        >
                          {isSelected && (
                            <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#0051c3]" />
                          )}
                          <div className="flex items-center gap-2 min-w-0 pl-0.5">
                            <Layers className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-xs truncate">{lvl.name}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                                isSelected
                                  ? isBlack
                                    ? 'bg-blue-950 border-blue-500/60 text-blue-200'
                                    : 'bg-white border-blue-300 text-[#0051c3]'
                                  : isBlack
                                  ? 'bg-[#080a0f] border-[#2c3342] text-slate-300'
                                  : 'bg-slate-100 border-slate-300 text-slate-700'
                              }`}
                            >
                              {lvlClassCount}
                            </span>
                            {canEditStructure && (
                              <button
                                type="button"
                                onClick={(e) => handleDeleteItem(e, lvl)}
                                className={`opacity-0 group-hover:opacity-100 w-5 h-5 rounded flex items-center justify-center transition cursor-pointer ${
                                  isBlack
                                    ? 'text-slate-400 hover:text-red-400 hover:bg-red-950/60'
                                    : 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                                }`}
                                title={`Supprimer ${lvl.name}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>

            {/* Pied fixe de la barre latérale : sections de l'école (bordure franche) */}
            <div className={`shrink-0 border-t p-2.5 space-y-1.5 ${tk.border} ${isBlack ? 'bg-[#06070a]' : 'bg-slate-50'}`}>
              <div className={`px-1 text-[9.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                Administration de l’école
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubSection('structure');
                  closeMobileSidebar();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition ${
                  subSection === 'structure'
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Classes & Matières</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubSection('identity');
                  closeMobileSidebar();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition ${
                  subSection === 'identity'
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Settings2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Identité & Logo</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubSection('team');
                  closeMobileSidebar();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition ${
                  subSection === 'team'
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Équipe Admin ({workspace.members.length})</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>
            </div>
          </div>
        );
      }}
    >
      {(shell) => (
        <SchoolProfileAndStructureBody
          shell={shell}
          subSection={subSection}
          setSubSection={setSubSection}
          selectedLevelId={selectedLevelId}
          setSelectedLevelId={setSelectedLevelId}
          enteredClassId={enteredClassId}
          setEnteredClassId={setEnteredClassId}
          selectedTermId={selectedTermId}
          setSelectedTermId={setSelectedTermId}
          classSearch={classSearch}
          setClassSearch={setClassSearch}
          subjectSearch={subjectSearch}
          setSubjectSearch={setSubjectSearch}
          toast={toast}
          showToast={showToast}
          levelModalOpen={levelModalOpen}
          setLevelModalOpen={setLevelModalOpen}
          levelNameInput={levelNameInput}
          setLevelNameInput={setLevelNameInput}
          selectedLevelPresets={selectedLevelPresets}
          setSelectedLevelPresets={setSelectedLevelPresets}
          classModalOpen={classModalOpen}
          setClassModalOpen={setClassModalOpen}
          classNameInput={classNameInput}
          setClassNameInput={setClassNameInput}
          selectedClassSuffixes={selectedClassSuffixes}
          setSelectedClassSuffixes={setSelectedClassSuffixes}
          termModalOpen={termModalOpen}
          setTermModalOpen={setTermModalOpen}
          termNameInput={termNameInput}
          setTermNameInput={setTermNameInput}
          selectedTermPresets={selectedTermPresets}
          setSelectedTermPresets={setSelectedTermPresets}
          subjectModalOpen={subjectModalOpen}
          setSubjectModalOpen={setSubjectModalOpen}
          subjectNameInput={subjectNameInput}
          setSubjectNameInput={setSubjectNameInput}
          subjectCoeffInput={subjectCoeffInput}
          setSubjectCoeffInput={setSubjectCoeffInput}
          subjectScope={subjectScope}
          setSubjectScope={setSubjectScope}
          selectedSubjectPresets={selectedSubjectPresets}
          setSelectedSubjectPresets={setSelectedSubjectPresets}
          mutating={mutating}
          setMutating={setMutating}
          profileForm={profileForm}
          setProfileForm={setProfileForm}
          savingProfile={savingProfile}
          setSavingProfile={setSavingProfile}
          confirmDeleteSchool={confirmDeleteSchool}
          setConfirmDeleteSchool={setConfirmDeleteSchool}
          deletingSchool={deletingSchool}
          setDeletingSchool={setDeletingSchool}
          logoUploadRef={logoUploadRef}
          memberEmail={memberEmail}
          setMemberEmail={setMemberEmail}
          memberRole={memberRole}
          setMemberRole={setMemberRole}
          addingMember={addingMember}
          setAddingMember={setAddingMember}
        />
      )}
    </SchoolWorkspaceShell>
  );
};

interface BodyProps {
  shell: SchoolShellRenderProps;
  subSection: SchoolSubSection;
  setSubSection: React.Dispatch<React.SetStateAction<SchoolSubSection>>;
  selectedLevelId: string | null;
  setSelectedLevelId: React.Dispatch<React.SetStateAction<string | null>>;
  enteredClassId: string | null;
  setEnteredClassId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedTermId: string | null;
  setSelectedTermId: React.Dispatch<React.SetStateAction<string | null>>;
  classSearch: string;
  setClassSearch: React.Dispatch<React.SetStateAction<string>>;
  subjectSearch: string;
  setSubjectSearch: React.Dispatch<React.SetStateAction<string>>;
  toast: { kind: 'success' | 'error'; text: string } | null;
  showToast: (kind: 'success' | 'error', text: string) => void;
  levelModalOpen: boolean;
  setLevelModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  levelNameInput: string;
  setLevelNameInput: React.Dispatch<React.SetStateAction<string>>;
  selectedLevelPresets: string[];
  setSelectedLevelPresets: React.Dispatch<React.SetStateAction<string[]>>;
  classModalOpen: boolean;
  setClassModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  classNameInput: string;
  setClassNameInput: React.Dispatch<React.SetStateAction<string>>;
  selectedClassSuffixes: string[];
  setSelectedClassSuffixes: React.Dispatch<React.SetStateAction<string[]>>;
  termModalOpen: boolean;
  setTermModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  termNameInput: string;
  setTermNameInput: React.Dispatch<React.SetStateAction<string>>;
  selectedTermPresets: string[];
  setSelectedTermPresets: React.Dispatch<React.SetStateAction<string[]>>;
  subjectModalOpen: boolean;
  setSubjectModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  subjectNameInput: string;
  setSubjectNameInput: React.Dispatch<React.SetStateAction<string>>;
  subjectCoeffInput: string;
  setSubjectCoeffInput: React.Dispatch<React.SetStateAction<string>>;
  subjectScope: 'class' | 'global';
  setSubjectScope: React.Dispatch<React.SetStateAction<'class' | 'global'>>;
  selectedSubjectPresets: string[];
  setSelectedSubjectPresets: React.Dispatch<React.SetStateAction<string[]>>;
  mutating: boolean;
  setMutating: React.Dispatch<React.SetStateAction<boolean>>;
  profileForm: any;
  setProfileForm: React.Dispatch<React.SetStateAction<any>>;
  savingProfile: boolean;
  setSavingProfile: React.Dispatch<React.SetStateAction<boolean>>;
  confirmDeleteSchool: boolean;
  setConfirmDeleteSchool: React.Dispatch<React.SetStateAction<boolean>>;
  deletingSchool: boolean;
  setDeletingSchool: React.Dispatch<React.SetStateAction<boolean>>;
  logoUploadRef: React.RefObject<HTMLInputElement | null>;
  memberEmail: string;
  setMemberEmail: React.Dispatch<React.SetStateAction<string>>;
  memberRole: SchoolAdminRole;
  setMemberRole: React.Dispatch<React.SetStateAction<SchoolAdminRole>>;
  addingMember: boolean;
  setAddingMember: React.Dispatch<React.SetStateAction<boolean>>;
}

const SchoolProfileAndStructureBody: React.FC<BodyProps> = (props) => {
  const {
    shell,
    subSection,
    selectedLevelId,
    setSelectedLevelId,
    enteredClassId,
    setEnteredClassId,
    selectedTermId,
    setSelectedTermId,
    classSearch,
    setClassSearch,
    subjectSearch,
    setSubjectSearch,
    toast,
    showToast,
    levelModalOpen,
    setLevelModalOpen,
    levelNameInput,
    setLevelNameInput,
    selectedLevelPresets,
    setSelectedLevelPresets,
    classModalOpen,
    setClassModalOpen,
    classNameInput,
    setClassNameInput,
    selectedClassSuffixes,
    setSelectedClassSuffixes,
    termModalOpen,
    setTermModalOpen,
    termNameInput,
    setTermNameInput,
    selectedTermPresets,
    setSelectedTermPresets,
    subjectModalOpen,
    setSubjectModalOpen,
    subjectNameInput,
    setSubjectNameInput,
    subjectCoeffInput,
    setSubjectCoeffInput,
    subjectScope,
    setSubjectScope,
    selectedSubjectPresets,
    setSelectedSubjectPresets,
    mutating,
    setMutating,
    profileForm,
    setProfileForm,
    savingProfile,
    setSavingProfile,
    confirmDeleteSchool,
    setConfirmDeleteSchool,
    deletingSchool,
    setDeletingSchool,
    logoUploadRef,
    memberEmail,
    setMemberEmail,
    memberRole,
    setMemberRole,
    addingMember,
    setAddingMember,
  } = props;

  const { workspace, isBlack, refreshWorkspace, refreshSchools, exitToDirectory } = shell;
  const tk = getNfTokens(isBlack);
  const school = workspace.school;
  const canEditStructure = workspace.myRole === 'director' || workspace.myRole === 'censor';
  const isDirector = workspace.myRole === 'director';

  const levels = useMemo(() => workspace.structure.filter((i) => i.kind === 'level'), [workspace.structure]);
  const classes = useMemo(() => workspace.structure.filter((i) => i.kind === 'class'), [workspace.structure]);
  const terms = useMemo(() => workspace.structure.filter((i) => i.kind === 'term'), [workspace.structure]);
  const subjects = useMemo(() => workspace.structure.filter((i) => i.kind === 'subject'), [workspace.structure]);

  const activeLevel = useMemo(
    () => levels.find((l) => l.id === selectedLevelId) || levels[0] || null,
    [levels, selectedLevelId]
  );
  const enteredClass = useMemo(
    () => classes.find((c) => c.id === enteredClassId) || null,
    [classes, enteredClassId]
  );
  const activeTerm = useMemo(
    () => terms.find((t) => t.id === selectedTermId) || terms[0] || null,
    [terms, selectedTermId]
  );

  // Synchronise le formulaire Identité lorsque l'école active change
  useEffect(() => {
    if (profileForm.schoolId !== school.id) {
      setProfileForm({
        schoolId: school.id,
        name: school.name || '',
        shortName: school.shortName || '',
        motto: school.motto || '',
        country: school.country || '',
        city: school.city || '',
        district: school.district || '',
        address: school.address || '',
        phone: school.phone || '',
        email: school.email || '',
        ministryCode: school.ministryCode || '',
        activeAcademicYear: school.activeAcademicYear || '2026 - 2027',
        gradingScale: school.gradingScale || 20,
        brandColor: school.brandColor || '#0051c3',
        newLogoBase64: '',
        removeLogo: false,
      });
      setSelectedLevelId(null);
      setEnteredClassId(null);
      setSelectedTermId(null);
      setConfirmDeleteSchool(false);
    }
  }, [school, profileForm.schoolId, setProfileForm, setSelectedLevelId, setEnteredClassId, setSelectedTermId, setConfirmDeleteSchool]);

  // Classes du niveau actif
  const levelClasses = useMemo(() => {
    if (!activeLevel) return classes;
    const direct = classes.filter((c) => c.parent_id === activeLevel.id);
    const orphans = levels.length <= 1 ? classes.filter((c) => !c.parent_id) : [];
    return [...direct, ...orphans];
  }, [activeLevel, classes, levels.length]);

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return levelClasses;
    return levelClasses.filter((c) => c.name.toLowerCase().includes(q));
  }, [levelClasses, classSearch]);

  // Matières visibles dans la classe ouverte (matières dédiées à cette classe + catalogue commun de l'école)
  const classSubjects = useMemo(() => {
    if (!enteredClass) return subjects;
    return subjects.filter((s) => !s.parent_id || s.parent_id === enteredClass.id);
  }, [enteredClass, subjects]);

  const filteredSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return classSubjects;
    return classSubjects.filter((s) => s.name.toLowerCase().includes(q));
  }, [classSubjects, subjectSearch]);

  // =========================================================================
  // ACTIONS CRUD STRUCTURE
  // =========================================================================
  const handleCreateLevels = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = Array.from(
      new Set([
        ...selectedLevelPresets,
        ...(levelNameInput.trim() ? [levelNameInput.trim()] : []),
      ])
    ).filter(Boolean);
    if (names.length === 0) return;
    setMutating(true);
    try {
      const created = await addSchoolStructureItems(
        school.id,
        names.map((name, idx) => ({
          kind: 'level' as const,
          name,
          academicYear: school.activeAcademicYear,
          sortOrder: levels.length + idx,
        }))
      );
      setLevelModalOpen(false);
      setLevelNameInput('');
      setSelectedLevelPresets([]);
      await refreshWorkspace();
      if (created[0]) setSelectedLevelId(created[0].id);
      showToast('success', `${names.length} niveau${names.length > 1 ? 'x' : ''} ajouté${names.length > 1 ? 's' : ''}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de créer le niveau.');
    } finally {
      setMutating(false);
    }
  };

  const handleCreateClasses = async (e: React.FormEvent) => {
    e.preventDefault();
    const prefix = activeLevel?.name ? `${activeLevel.name} ` : '';
    const batchNames = selectedClassSuffixes.map((suf) => `${prefix}${suf}`.trim());
    const allNames = Array.from(
      new Set([...batchNames, ...(classNameInput.trim() ? [classNameInput.trim()] : [])])
    ).filter(Boolean);
    if (allNames.length === 0) return;

    setMutating(true);
    try {
      await addSchoolStructureItems(
        school.id,
        allNames.map((name, idx) => ({
          kind: 'class' as const,
          name,
          parentId: activeLevel?.id || null,
          academicYear: school.activeAcademicYear,
          sortOrder: levelClasses.length + idx,
        }))
      );
      setClassModalOpen(false);
      setClassNameInput('');
      setSelectedClassSuffixes([]);
      await refreshWorkspace();
      showToast('success', `${allNames.length} classe${allNames.length > 1 ? 's' : ''} créée${allNames.length > 1 ? 's' : ''}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de créer la classe.');
    } finally {
      setMutating(false);
    }
  };

  const handleCreateTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = Array.from(
      new Set([
        ...selectedTermPresets,
        ...(termNameInput.trim() ? [termNameInput.trim()] : []),
      ])
    ).filter(Boolean);
    if (names.length === 0) return;

    setMutating(true);
    try {
      const created = await addSchoolStructureItems(
        school.id,
        names.map((name, idx) => ({
          kind: 'term' as const,
          name,
          academicYear: school.activeAcademicYear,
          sortOrder: terms.length + idx,
        }))
      );
      setTermModalOpen(false);
      setTermNameInput('');
      setSelectedTermPresets([]);
      await refreshWorkspace();
      if (created[0]) setSelectedTermId(created[0].id);
      showToast('success', `${names.length} période${names.length > 1 ? 's' : ''} ajoutée${names.length > 1 ? 's' : ''}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de créer la période.');
    } finally {
      setMutating(false);
    }
  };

  const handleCreateSubjects = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemsToCreate: Array<{
      kind: 'subject';
      name: string;
      parentId: string | null;
      coefficient: number;
      academicYear: string;
      sortOrder: number;
    }> = [];

    const parentId = subjectScope === 'class' && enteredClass ? enteredClass.id : null;

    selectedSubjectPresets.forEach((presetName, idx) => {
      const found = SUBJECT_PRESETS.find((p) => p.name === presetName);
      itemsToCreate.push({
        kind: 'subject',
        name: presetName,
        parentId,
        coefficient: found ? found.coefficient : 2,
        academicYear: school.activeAcademicYear,
        sortOrder: subjects.length + idx,
      });
    });

    if (subjectNameInput.trim()) {
      const parsedCoeff = Number(String(subjectCoeffInput).replace(',', '.'));
      itemsToCreate.push({
        kind: 'subject',
        name: subjectNameInput.trim(),
        parentId,
        coefficient: Number.isFinite(parsedCoeff) && parsedCoeff > 0 ? parsedCoeff : 1,
        academicYear: school.activeAcademicYear,
        sortOrder: subjects.length + itemsToCreate.length,
      });
    }

    if (itemsToCreate.length === 0) return;

    setMutating(true);
    try {
      await addSchoolStructureItems(school.id, itemsToCreate);
      setSubjectModalOpen(false);
      setSubjectNameInput('');
      setSubjectCoeffInput('2');
      setSelectedSubjectPresets([]);
      await refreshWorkspace();
      showToast(
        'success',
        `${itemsToCreate.length} matière${itemsToCreate.length > 1 ? 's' : ''} ajoutée${itemsToCreate.length > 1 ? 's' : ''}.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de créer la matière.');
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteStructure = async (item: SchoolStructureItem) => {
    if (!canEditStructure || mutating) return;
    setMutating(true);
    try {
      await deleteSchoolStructureItem(school.id, item.id);
      if (item.id === enteredClassId) setEnteredClassId(null);
      if (item.id === selectedTermId) setSelectedTermId(null);
      await refreshWorkspace();
      showToast('success', `« ${item.name} » supprimé.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Suppression impossible.');
    } finally {
      setMutating(false);
    }
  };

  // =========================================================================
  // ACTIONS IDENTITÉ & ÉQUIPE
  // =========================================================================
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirector) return;
    setSavingProfile(true);
    try {
      await updateSchoolSpace(school.id, {
        name: profileForm.name.trim(),
        shortName: profileForm.shortName.trim(),
        motto: profileForm.motto.trim(),
        country: profileForm.country.trim(),
        city: profileForm.city.trim(),
        district: profileForm.district.trim(),
        address: profileForm.address.trim(),
        phone: profileForm.phone.trim(),
        email: profileForm.email.trim(),
        ministryCode: profileForm.ministryCode.trim(),
        activeAcademicYear: profileForm.activeAcademicYear.trim(),
        gradingScale: Number(profileForm.gradingScale) || 20,
        brandColor: profileForm.brandColor,
        logoBase64: profileForm.newLogoBase64 || undefined,
        removeLogo: profileForm.removeLogo || undefined,
      });
      setProfileForm((p: any) => ({ ...p, newLogoBase64: '', removeLogo: false }));
      await Promise.all([refreshWorkspace(), refreshSchools()]);
      showToast('success', 'Identité officielle de l’établissement mise à jour.');
    } catch (err: any) {
      showToast('error', err?.message || 'Échec de la mise à jour.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteSchool = async () => {
    if (!isDirector) return;
    setDeletingSchool(true);
    try {
      await deleteSchoolSpace(school.id);
      setSavedActiveSchoolId(null);
      await refreshSchools();
      exitToDirectory();
    } catch (err: any) {
      showToast('error', err?.message || 'Suppression impossible.');
    } finally {
      setDeletingSchool(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirector || !memberEmail.trim()) return;
    setAddingMember(true);
    try {
      await addSchoolMember(school.id, { email: memberEmail.trim(), role: memberRole });
      setMemberEmail('');
      await refreshWorkspace();
      showToast('success', 'Collaborateur administratif ajouté.');
    } catch (err: any) {
      showToast('error', err?.message || "Impossible d'ajouter ce membre.");
    } finally {
      setAddingMember(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: SchoolAdminRole) => {
    if (!isDirector) return;
    try {
      await updateSchoolMemberRole(school.id, memberId, role);
      await refreshWorkspace();
      showToast('success', 'Rôle mis à jour.');
    } catch (err: any) {
      showToast('error', err?.message || 'Échec du changement de rôle.');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!isDirector) return;
    try {
      await removeSchoolMember(school.id, memberId);
      await refreshWorkspace();
      showToast('success', 'Membre retiré de l’équipe.');
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de retirer ce membre.');
    }
  };

  const currentLogoSrc = profileForm.removeLogo
    ? null
    : profileForm.newLogoBase64 || resolveNoteFlowMediaUrl(school.logoUrl);

  // =========================================================================
  // MODALES PORTAL (Niveau, Classe, Période, Matière)
  // =========================================================================
  const renderModalWrapper = (
    open: boolean,
    onClose: () => void,
    title: string,
    subtitle: string,
    icon: React.ReactNode,
    body: React.ReactNode
  ) => {
    if (!open || typeof document === 'undefined') return null;
    return createPortal(
      <div
        className="fixed inset-0 z-[100045] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
        onClick={() => !mutating && onClose()}
      >
        <div
          className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-xl max-h-[90vh] rounded-2xl overflow-hidden flex flex-col ${tk.modalPanel}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className={`px-5 py-3.5 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  isBlack ? 'bg-[#171d29] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
                }`}
              >
                {icon}
              </div>
              <div className="min-w-0">
                <h3 className={`text-sm font-extrabold truncate ${tk.heading}`}>{title}</h3>
                <p className={`text-[11px] truncate ${tk.muted}`}>{subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => !mutating && onClose()}
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{body}</div>
        </div>
      </div>,
      document.body
    );
  };

  const levelModal = renderModalWrapper(
    levelModalOpen,
    () => setLevelModalOpen(false),
    "Nouveau niveau d'étude",
    `Sélectionnez un ou plusieurs niveaux standards ou saisissez un nom personnalisé (${school.activeAcademicYear}).`,
    <Layers className="w-4 h-4" />,
    <form onSubmit={handleCreateLevels} className="space-y-4">
      <div>
        <label className={`block text-xs font-bold mb-1.5 ${tk.text}`}>Nom personnalisé</label>
        <input
          type="text"
          value={levelNameInput}
          onChange={(e) => setLevelNameInput(e.target.value)}
          placeholder="Ex : 3ème, Terminale D, Licence 2..."
          className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
          autoFocus
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
            Sélection rapide (multi-ajout)
          </span>
          {selectedLevelPresets.length > 0 && (
            <span className="text-[11px] font-bold text-[#0051c3] tabular-nums">
              {selectedLevelPresets.length} sélectionné{selectedLevelPresets.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
          {LEVEL_PRESETS.map((preset) => {
            const alreadyExists = levels.some((l) => l.name.toLowerCase() === preset.toLowerCase());
            const active = selectedLevelPresets.includes(preset);
            return (
              <button
                key={preset}
                type="button"
                disabled={alreadyExists}
                onClick={() =>
                  setSelectedLevelPresets((prev) =>
                    prev.includes(preset) ? prev.filter((x) => x !== preset) : [...prev, preset]
                  )
                }
                className={`h-8 px-2 rounded-lg border text-xs font-bold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  active
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>

      <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
        <button
          type="button"
          onClick={() => setLevelModalOpen(false)}
          className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={mutating || (!levelNameInput.trim() && selectedLevelPresets.length === 0)}
          className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
        >
          {mutating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>Créer {selectedLevelPresets.length > 1 ? `(${selectedLevelPresets.length})` : ''}</span>
        </button>
      </div>
    </form>
  );

  const classModal = renderModalWrapper(
    classModalOpen,
    () => setClassModalOpen(false),
    `Nouvelle classe — ${activeLevel?.name || 'Établissement'}`,
    'Créez une ou plusieurs sections pour ce niveau en un clic.',
    <GraduationCap className="w-4 h-4" />,
    <form onSubmit={handleCreateClasses} className="space-y-4">
      <div>
        <label className={`block text-xs font-bold mb-1.5 ${tk.text}`}>Nom complet de la classe</label>
        <input
          type="text"
          value={classNameInput}
          onChange={(e) => setClassNameInput(e.target.value)}
          placeholder={activeLevel ? `Ex : ${activeLevel.name} A` : 'Ex : 3ème A, Terminale D1...'}
          className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
          autoFocus
        />
      </div>

      {activeLevel && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
              Sections rapides pour « {activeLevel.name} »
            </span>
            {selectedClassSuffixes.length > 0 && (
              <span className="text-[11px] font-bold text-[#0051c3] tabular-nums">
                {selectedClassSuffixes.length} sélectionnée{selectedClassSuffixes.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {CLASS_SUFFIX_PRESETS.map((suf) => {
              const fullName = `${activeLevel.name} ${suf}`;
              const exists = levelClasses.some((c) => c.name.toLowerCase() === fullName.toLowerCase());
              const active = selectedClassSuffixes.includes(suf);
              return (
                <button
                  key={suf}
                  type="button"
                  disabled={exists}
                  onClick={() =>
                    setSelectedClassSuffixes((prev) =>
                      prev.includes(suf) ? prev.filter((x) => x !== suf) : [...prev, suf]
                    )
                  }
                  className={`h-8 px-2 rounded-lg border text-xs font-bold truncate cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                    active
                      ? isBlack
                        ? 'bg-white text-black border-white'
                        : 'bg-[#0a0c10] text-white border-black'
                      : tk.btnSecondary
                  }`}
                  title={fullName}
                >
                  {fullName}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
        <button
          type="button"
          onClick={() => setClassModalOpen(false)}
          className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={mutating || (!classNameInput.trim() && selectedClassSuffixes.length === 0)}
          className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
        >
          {mutating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>Créer la classe</span>
        </button>
      </div>
    </form>
  );

  const termModal = renderModalWrapper(
    termModalOpen,
    () => setTermModalOpen(false),
    'Ajouter une période / trimestre',
    `Définissez les périodes d'évaluation de l'année ${school.activeAcademicYear}.`,
    <Calendar className="w-4 h-4" />,
    <form onSubmit={handleCreateTerms} className="space-y-4">
      <div>
        <label className={`block text-xs font-bold mb-1.5 ${tk.text}`}>Nom de la période</label>
        <input
          type="text"
          value={termNameInput}
          onChange={(e) => setTermNameInput(e.target.value)}
          placeholder="Ex : Trimestre 1, Semestre 2..."
          className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
          autoFocus
        />
      </div>

      <div className="space-y-2">
        <div className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>Périodes standards</div>
        <div className="grid grid-cols-3 gap-2">
          {TERM_PRESETS.map((preset) => {
            const exists = terms.some((t) => t.name.toLowerCase() === preset.toLowerCase());
            const active = selectedTermPresets.includes(preset);
            return (
              <button
                key={preset}
                type="button"
                disabled={exists}
                onClick={() =>
                  setSelectedTermPresets((prev) =>
                    prev.includes(preset) ? prev.filter((x) => x !== preset) : [...prev, preset]
                  )
                }
                className={`h-8 px-2.5 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  active
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>

      <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
        <button
          type="button"
          onClick={() => setTermModalOpen(false)}
          className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={mutating || (!termNameInput.trim() && selectedTermPresets.length === 0)}
          className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
        >
          {mutating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>Ajouter</span>
        </button>
      </div>
    </form>
  );

  const subjectModal = renderModalWrapper(
    subjectModalOpen,
    () => setSubjectModalOpen(false),
    'Nouvelle matière',
    enteredClass
      ? `Ajoutez une matière précise avec son coefficient pour ${enteredClass.name} ou pour tout l'établissement.`
      : `Ajoutez une ou plusieurs matières au programme officiel de ${school.name}.`,
    <BookOpen className="w-4 h-4" />,
    <form onSubmit={handleCreateSubjects} className="space-y-4">
      {/* Portée de la matière */}
      {enteredClass && (
        <div className={`grid grid-cols-2 gap-2 p-1.5 rounded-xl border ${tk.cardMuted}`}>
          <button
            type="button"
            onClick={() => setSubjectScope('class')}
            className={`h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
              subjectScope === 'class'
                ? isBlack
                  ? 'bg-white text-black'
                  : 'bg-[#0a0c10] text-white'
                : tk.muted
            }`}
          >
            Spécifique à {enteredClass.name}
          </button>
          <button
            type="button"
            onClick={() => setSubjectScope('global')}
            className={`h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
              subjectScope === 'global'
                ? isBlack
                  ? 'bg-white text-black'
                  : 'bg-[#0a0c10] text-white'
                : tk.muted
            }`}
          >
            Commune à toute l’école
          </button>
        </div>
      )}

      {/* Création manuelle précise */}
      <div className={`p-3.5 rounded-xl border space-y-3 ${tk.cardMuted}`}>
        <div className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
          Création personnalisée
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
          <div>
            <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Intitulé de la matière</label>
            <input
              type="text"
              value={subjectNameInput}
              onChange={(e) => setSubjectNameInput(e.target.value)}
              placeholder="Ex : Mathématiques, Comptabilité..."
              className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
              autoFocus
            />
          </div>
          <div>
            <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Coefficient</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="20"
              value={subjectCoeffInput}
              onChange={(e) => setSubjectCoeffInput(e.target.value)}
              className={`w-full h-9 px-3 rounded-lg text-xs font-bold tabular-nums ${tk.input}`}
            />
          </div>
        </div>

        {/* Boutons rapides de coefficient */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-[11px] font-semibold mr-1 ${tk.muted}`}>Coeff. rapide :</span>
          {COEFF_QUICK_VALUES.map((val) => {
            const active = Number(subjectCoeffInput) === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => setSubjectCoeffInput(String(val))}
                className={`h-7 w-8 rounded-md border text-xs font-bold tabular-nums cursor-pointer ${
                  active
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>

      {/* Catalogue officiel multi-sélection */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
            Ajout rapide depuis le programme officiel
          </span>
          {selectedSubjectPresets.length > 0 && (
            <span className="text-[11px] font-bold text-[#0051c3] tabular-nums">
              {selectedSubjectPresets.length} cochée{selectedSubjectPresets.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {SUBJECT_PRESETS.map((preset) => {
            const exists = classSubjects.some((s) => s.name.toLowerCase() === preset.name.toLowerCase());
            const active = selectedSubjectPresets.includes(preset.name);
            return (
              <button
                key={preset.name}
                type="button"
                disabled={exists}
                onClick={() =>
                  setSelectedSubjectPresets((prev) =>
                    prev.includes(preset.name) ? prev.filter((x) => x !== preset.name) : [...prev, preset.name]
                  )
                }
                className={`h-9 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  active
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.btnSecondary
                }`}
              >
                <span className="truncate">{preset.name}</span>
                <span
                  className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded border tabular-nums shrink-0 ${
                    active
                      ? isBlack
                        ? 'bg-black/10 border-black/20 text-black'
                        : 'bg-white/20 border-white/30 text-white'
                      : isBlack
                      ? 'bg-[#080a0f] border-[#2c3342] text-slate-300'
                      : 'bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  C{preset.coefficient}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
        <button
          type="button"
          onClick={() => setSubjectModalOpen(false)}
          className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={mutating || (!subjectNameInput.trim() && selectedSubjectPresets.length === 0)}
          className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
        >
          {mutating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>
            Enregistrer{' '}
            {selectedSubjectPresets.length + (subjectNameInput.trim() ? 1 : 0) > 1
              ? `(${selectedSubjectPresets.length + (subjectNameInput.trim() ? 1 : 0)})`
              : ''}
          </span>
        </button>
      </div>
    </form>
  );

  // =========================================================================
  // VUE 1 : STRUCTURE (CLASSES DU NIVEAU OU MATIÈRES DE LA CLASSE)
  // =========================================================================
  if (subSection === 'structure') {
    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {toast && (
          <div className={`shrink-0 px-4 sm:px-6 py-2 border-b text-xs font-bold flex items-center gap-2 ${
            toast.kind === 'success'
              ? isBlack
                ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : isBlack
              ? 'bg-red-950/70 border-red-800 text-red-300'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}>
            {toast.kind === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{toast.text}</span>
          </div>
        )}

        {!enteredClass ? (
          /* ----- ÉCRAN CLASSES DU NIVEAU (Modèle exact SchoolWorkspaceLayout) ----- */
          <>
            <div className={`shrink-0 border-b px-3 sm:px-7 py-3 ${tk.subheader}`}>
              <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className={`text-base sm:text-lg font-extrabold tracking-tight truncate ${tk.heading}`}>
                      {activeLevel ? activeLevel.name : 'Toutes les classes'}
                    </h2>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md border tabular-nums ${
                        isBlack
                          ? 'bg-[#141821] border-[#343e52] text-slate-200'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      {levelClasses.length} classe{levelClasses.length > 1 ? 's' : ''}
                    </span>
                  </div>
                  <p className={`text-xs mt-0.5 ${tk.muted}`}>
                    Cliquez sur une classe pour ouvrir ses trimestres et gérer ses matières avec coefficients.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative flex-1 sm:w-56">
                    <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
                    <input
                      type="text"
                      value={classSearch}
                      onChange={(e) => setClassSearch(e.target.value)}
                      placeholder="Rechercher une classe..."
                      className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs font-medium ${tk.input}`}
                    />
                    {classSearch && (
                      <button
                        type="button"
                        onClick={() => setClassSearch('')}
                        className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${tk.muted}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {canEditStructure && (
                    <button
                      type="button"
                      onClick={() => {
                        setClassNameInput('');
                        setSelectedClassSuffixes([]);
                        setClassModalOpen(true);
                      }}
                      className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Nouvelle classe</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
              <div className="max-w-6xl mx-auto space-y-5">
                {levels.length === 0 ? (
                  <div className={`rounded-2xl border-2 border-dashed p-8 text-center space-y-3 ${tk.card}`}>
                    <div
                      className={`w-12 h-12 mx-auto rounded-xl border flex items-center justify-center ${
                        isBlack ? 'bg-[#161b26] border-[#3a4458] text-blue-400' : 'bg-slate-100 border-slate-300 text-slate-800'
                      }`}
                    >
                      <Layers className="w-6 h-6" />
                    </div>
                    <h3 className={`text-sm font-extrabold ${tk.heading}`}>Aucun niveau d’étude dans {school.name}</h3>
                    <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                      Commencez par créer vos niveaux (6ème, 5ème, 4ème, 3ème, Terminale, BTS…) pour structurer vos classes et vos matières.
                    </p>
                    {canEditStructure && (
                      <button
                        type="button"
                        onClick={() => {
                          setLevelNameInput('');
                          setSelectedLevelPresets([]);
                          setLevelModalOpen(true);
                        }}
                        className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                        <span>Créer mes niveaux</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {canEditStructure && (
                      <button
                        type="button"
                        onClick={() => {
                          setClassNameInput('');
                          setSelectedClassSuffixes([]);
                          setClassModalOpen(true);
                        }}
                        className={`min-h-[132px] rounded-xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center transition cursor-pointer hover:-translate-y-0.5 ${
                          isBlack
                            ? 'border-[#475569] hover:border-white bg-[#0b0e14] hover:bg-[#121722]'
                            : 'border-slate-400 hover:border-black bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg border flex items-center justify-center mb-2 ${
                            isBlack ? 'bg-white text-black border-white' : 'bg-[#0a0c10] text-white border-black'
                          }`}
                        >
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </div>
                        <span className={`text-xs font-extrabold ${tk.heading}`}>Ajouter une classe</span>
                        <span className={`text-[10.5px] mt-0.5 ${tk.muted}`}>
                          dans {activeLevel?.name || 'cet établissement'}
                        </span>
                      </button>
                    )}

                    {filteredClasses.map((cls) => {
                      const accent = getDeterministicAccent(cls.name + cls.id);
                      const clsSubjectsCount = subjects.filter((s) => !s.parent_id || s.parent_id === cls.id).length;
                      const clsTeachersCount = workspace.teachers.filter((t) =>
                        t.assignedClasses.includes(cls.name)
                      ).length;

                      return (
                        <div
                          key={cls.id}
                          onClick={() => setEnteredClassId(cls.id)}
                          className={`group relative rounded-xl p-4 flex flex-col justify-between min-h-[132px] cursor-pointer overflow-hidden transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 ${tk.card3d}`}
                        >
                          {/* Bande d'accent gauche 4px bien marquée */}
                          <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: accent }} />

                          <div className="flex items-start justify-between gap-2 pl-2">
                            <div className="min-w-0">
                              <div className={`text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                                {activeLevel?.name || 'Classe'}
                              </div>
                              <h3
                                className={`text-sm font-extrabold mt-0.5 truncate transition-colors ${
                                  isBlack
                                    ? 'text-white group-hover:text-blue-300'
                                    : 'text-slate-950 group-hover:text-[#0051c3]'
                                }`}
                              >
                                {cls.name}
                              </h3>
                              <div className={`text-[11px] mt-1 ${tk.muted} tabular-nums`}>
                                {clsTeachersCount} professeur{clsTeachersCount > 1 ? 's' : ''} assigné
                                {clsTeachersCount > 1 ? 's' : ''}
                              </div>
                            </div>

                            {canEditStructure && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteStructure(cls);
                                }}
                                className={`w-7 h-7 rounded-lg border border-transparent flex items-center justify-center transition cursor-pointer shrink-0 ${
                                  isBlack
                                    ? 'text-slate-400 hover:text-red-400 hover:border-red-900 hover:bg-red-950/60'
                                    : 'text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50'
                                }`}
                                title={`Supprimer ${cls.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div
                            className={`mt-3 pt-2.5 pl-2 border-t flex items-center justify-between text-[11px] font-semibold ${tk.border}`}
                          >
                            <div className={`flex items-center gap-1.5 tabular-nums ${tk.muted}`}>
                              <span>{terms.length} trim.</span>
                              <span>·</span>
                              <span>{clsSubjectsCount} mat.</span>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 font-bold ${
                                isBlack ? 'text-blue-400' : 'text-[#0051c3]'
                              }`}
                            >
                              <span>Ouvrir</span>
                              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Synthèse des périodes actives en bas de la vue Niveau */}
                <div className={`rounded-xl border p-4 ${tk.card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b mb-3 border-inherit">
                    <div>
                      <h3 className={`text-xs font-extrabold uppercase tracking-wider ${tk.heading}`}>
                        Périodes d’évaluation ({school.activeAcademicYear})
                      </h3>
                      <p className={`text-[11px] mt-0.5 ${tk.muted}`}>
                        Ces trimestres/semestres apparaissent automatiquement lors des dépôts de notes des professeurs.
                      </p>
                    </div>
                    {canEditStructure && (
                      <button
                        type="button"
                        onClick={() => {
                          setTermNameInput('');
                          setSelectedTermPresets([]);
                          setTermModalOpen(true);
                        }}
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ajouter une période</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {terms.length === 0 ? (
                      <span className={`text-xs ${tk.muted}`}>Aucune période définie pour le moment.</span>
                    ) : (
                      terms.map((t) => (
                        <div
                          key={t.id}
                          className={`h-8 pl-3 pr-2 rounded-lg border text-xs font-bold inline-flex items-center gap-2 ${
                            isBlack
                              ? 'bg-[#0a0c11] border-[#343e52] text-slate-200'
                              : 'bg-slate-50 border-slate-300 text-slate-800'
                          }`}
                        >
                          <Calendar className="w-3.5 h-3.5 text-[#0051c3]" />
                          <span>{t.name}</span>
                          {canEditStructure && (
                            <button
                              type="button"
                              onClick={() => handleDeleteStructure(t)}
                              className="text-slate-400 hover:text-red-500 cursor-pointer"
                              title={`Supprimer ${t.name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* ----- ÉCRAN INTÉRIEUR D'UNE CLASSE : TRIMESTRES FIXES + CARTES 3D MATIÈRES ----- */
          <>
            <div className={`shrink-0 border-b px-3 sm:px-7 pt-3 pb-3 space-y-3 ${tk.subheader}`}>
              <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setEnteredClassId(null)}
                    className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 shrink-0 ${tk.btnSecondary}`}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Classes</span>
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className={`text-base sm:text-lg font-extrabold tracking-tight truncate ${tk.heading}`}>
                        {enteredClass.name}
                      </h2>
                      {activeLevel && (
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            isBlack
                              ? 'bg-[#141821] border-[#343e52] text-slate-200'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                          }`}
                        >
                          {activeLevel.name}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative flex-1 sm:w-52">
                    <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
                    <input
                      type="text"
                      value={subjectSearch}
                      onChange={(e) => setSubjectSearch(e.target.value)}
                      placeholder="Chercher une matière..."
                      className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs font-medium ${tk.input}`}
                    />
                    {subjectSearch && (
                      <button
                        type="button"
                        onClick={() => setSubjectSearch('')}
                        className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${tk.muted}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {canEditStructure && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectNameInput('');
                        setSubjectCoeffInput('2');
                        setSelectedSubjectPresets([]);
                        setSubjectScope('class');
                        setSubjectModalOpen(true);
                      }}
                      className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Nouvelle matière</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Barre horizontale fixe des Trimestres */}
              <div className="max-w-6xl mx-auto flex items-center gap-2 overflow-x-auto pb-0.5">
                {terms.map((term) => {
                  const selected = activeTerm?.id === term.id;
                  return (
                    <button
                      key={term.id}
                      type="button"
                      onClick={() => setSelectedTermId(term.id)}
                      className={`h-8 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer transition ${
                        selected
                          ? isBlack
                            ? 'bg-white text-black border-white'
                            : 'bg-[#0a0c10] text-white border-black'
                          : tk.btnSecondary
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          selected
                            ? isBlack
                              ? 'bg-blue-600'
                              : 'bg-blue-400'
                            : 'bg-slate-400'
                        }`}
                      />
                      <span>{term.name}</span>
                    </button>
                  );
                })}

                {canEditStructure && (
                  <button
                    type="button"
                    onClick={() => {
                      setTermNameInput('');
                      setSelectedTermPresets([]);
                      setTermModalOpen(true);
                    }}
                    className={`h-8 px-3 rounded-lg border border-dashed text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
                      isBlack
                        ? 'border-[#475569] hover:border-white text-slate-300 hover:text-white'
                        : 'border-slate-400 hover:border-black text-slate-700 hover:text-black'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Trimestre</span>
                  </button>
                )}
              </div>
            </div>

            {/* Grille 3D des Matières */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
              <div className="max-w-6xl mx-auto space-y-3">
                <div className={`flex items-center justify-between text-xs font-bold ${tk.muted}`}>
                  <span>
                    Matières officielles · {enteredClass.name}
                    {activeTerm ? ` · ${activeTerm.name}` : ''} ({filteredSubjects.length})
                  </span>
                  <span className="tabular-nums">
                    Total coefficients :{' '}
                    <strong className={tk.heading}>
                      {filteredSubjects.reduce((acc, s) => acc + Number(s.coefficient ?? 1), 0)}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {canEditStructure && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectNameInput('');
                        setSubjectCoeffInput('2');
                        setSelectedSubjectPresets([]);
                        setSubjectScope('class');
                        setSubjectModalOpen(true);
                      }}
                      className={`min-h-[124px] rounded-xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center transition cursor-pointer hover:-translate-y-0.5 ${
                        isBlack
                          ? 'border-[#475569] hover:border-white bg-[#0b0e14] hover:bg-[#121722]'
                          : 'border-slate-400 hover:border-black bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-lg border flex items-center justify-center mb-2 ${
                          isBlack ? 'bg-white text-black border-white' : 'bg-[#0a0c10] text-white border-black'
                        }`}
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <span className={`text-xs font-extrabold ${tk.heading}`}>Nouvelle matière</span>
                      <span className={`text-[10.5px] mt-0.5 ${tk.muted}`}>
                        Coefficient & programme officiel
                      </span>
                    </button>
                  )}

                  {filteredSubjects.map((subj) => {
                    const accent = getDeterministicAccent(subj.name);
                    const isGlobal = !subj.parent_id;
                    const assignedTeachers = workspace.teachers.filter(
                      (t) =>
                        t.assignedSubjects.includes(subj.name) &&
                        (t.assignedClasses.length === 0 || t.assignedClasses.includes(enteredClass.name))
                    );

                    return (
                      <div
                        key={subj.id}
                        className={`group relative rounded-xl p-4 flex flex-col justify-between min-h-[124px] overflow-hidden transition-all duration-150 hover:-translate-y-0.5 ${tk.card3d}`}
                      >
                        <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: accent }} />

                        <div className="flex items-start justify-between gap-2 pl-2">
                          <div className="min-w-0">
                            <h3 className={`text-sm font-extrabold leading-snug line-clamp-2 ${tk.heading}`}>
                              {subj.name}
                            </h3>
                            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                              <span
                                className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded border tabular-nums ${
                                  isBlack
                                    ? 'bg-[#080a0f] border-[#3a4458] text-blue-300'
                                    : 'bg-slate-100 border-slate-400 text-slate-900'
                                }`}
                              >
                                Coeff. {subj.coefficient ?? 1}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                  isBlack
                                    ? 'bg-[#0a0c11] border-[#2c3342] text-slate-400'
                                    : 'bg-slate-50 border-slate-300 text-slate-600'
                                }`}
                              >
                                {isGlobal ? 'Commune' : enteredClass.name}
                              </span>
                            </div>
                          </div>

                          {canEditStructure && (
                            <button
                              type="button"
                              onClick={() => handleDeleteStructure(subj)}
                              className={`w-7 h-7 rounded-lg border border-transparent flex items-center justify-center transition cursor-pointer shrink-0 ${
                                isBlack
                                  ? 'text-slate-400 hover:text-red-400 hover:border-red-900 hover:bg-red-950/60'
                                  : 'text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50'
                              }`}
                              title={`Supprimer ${subj.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div
                          className={`mt-3 pt-2 pl-2 border-t flex items-center justify-between text-[11px] ${tk.border}`}
                        >
                          <span className={`truncate font-medium ${tk.muted}`}>
                            {assignedTeachers.length > 0
                              ? assignedTeachers.map((t) => t.fullName).join(', ')
                              : 'Aucun professeur assigné'}
                          </span>
                          <BookOpen className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}

        {levelModal}
        {classModal}
        {termModal}
        {subjectModal}
      </div>
    );
  }

  // =========================================================================
  // VUE 2 : IDENTITÉ OFFICIELLE & LOGO
  // =========================================================================
  if (subSection === 'identity') {
    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {toast && (
          <div className={`shrink-0 px-4 sm:px-6 py-2 border-b text-xs font-bold flex items-center gap-2 ${
            toast.kind === 'success'
              ? isBlack
                ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : isBlack
              ? 'bg-red-950/70 border-red-800 text-red-300'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}>
            {toast.kind === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{toast.text}</span>
          </div>
        )}

        <div className={`shrink-0 border-b px-4 sm:px-7 py-3.5 ${tk.subheader}`}>
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
            <div>
              <h2 className={`text-base sm:text-lg font-extrabold ${tk.heading}`}>Identité officielle & Logo</h2>
              <p className={`text-xs mt-0.5 ${tk.muted}`}>
                Ces informations figurent en en-tête des relevés consolidés PDF, Word et Excel transmis à l’État.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg border text-xs font-extrabold tabular-nums ${
                isBlack ? 'bg-[#141821] border-[#3a4458] text-blue-300' : 'bg-slate-100 border-slate-400 text-slate-900'
              }`}
            >
              Code : {school.schoolCode}
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 py-5 pb-20 md:pb-8">
          <form onSubmit={handleSaveProfile} className="max-w-4xl mx-auto space-y-5">
            {/* Logo + Couleur */}
            <div className={`rounded-2xl border p-5 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center ${tk.card}`}>
              <div className="flex items-center gap-4 min-w-0">
                <div
                  className="w-20 h-20 rounded-2xl border-2 border-b-4 overflow-hidden shrink-0 flex items-center justify-center font-black text-xl text-white"
                  style={{
                    backgroundColor: currentLogoSrc ? '#ffffff' : profileForm.brandColor,
                    borderColor: getBrandDarkBorder(profileForm.brandColor),
                  }}
                >
                  {currentLogoSrc ? (
                    <img src={currentLogoSrc} alt={school.name} className="w-full h-full object-cover" />
                  ) : (
                    <span>{(profileForm.shortName || profileForm.name || 'EC').slice(0, 2).toUpperCase()}</span>
                  )}
                </div>
                <div className="min-w-0 space-y-2">
                  <div>
                    <div className={`text-sm font-extrabold truncate ${tk.heading}`}>{profileForm.name || school.name}</div>
                    <div className={`text-xs ${tk.muted}`}>Format PNG, JPG ou WEBP (max. 1,8 Mo)</div>
                  </div>
                  {isDirector && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => logoUploadRef.current?.click()}
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Importer un logo</span>
                      </button>
                      {currentLogoSrc && (
                        <button
                          type="button"
                          onClick={() => setProfileForm((p: any) => ({ ...p, newLogoBase64: '', removeLogo: true }))}
                          className={`h-8 px-3 rounded-lg text-xs ${tk.btnDanger}`}
                        >
                          Supprimer
                        </button>
                      )}
                      <input
                        ref={logoUploadRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          if (file.size > 1.8 * 1024 * 1024) {
                            showToast('error', 'Le logo doit faire moins de 1,8 Mo.');
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () =>
                            setProfileForm((p: any) => ({
                              ...p,
                              newLogoBase64: String(reader.result || ''),
                              removeLogo: false,
                            }));
                          reader.readAsDataURL(file);
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className={`text-[10.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Couleur officielle
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {SCHOOL_BRAND_COLORS.map((c) => {
                    const selected = profileForm.brandColor === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        disabled={!isDirector}
                        onClick={() => setProfileForm((p: any) => ({ ...p, brandColor: c.hex }))}
                        className={`w-8 h-8 rounded-lg border-2 flex items-center justify-center cursor-pointer transition ${
                          selected
                            ? isBlack
                              ? 'border-white scale-110 ring-2 ring-blue-400'
                              : 'border-black scale-110 ring-2 ring-slate-400'
                            : 'border-black/20 hover:scale-105'
                        }`}
                        style={{ backgroundColor: c.hex }}
                        title={c.label}
                      >
                        {selected && <Check className="w-4 h-4 text-white stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Coordonnées & Paramètres */}
            <div className={`rounded-2xl border p-5 space-y-4 ${tk.card}`}>
              <div className={`text-xs font-extrabold uppercase tracking-wider pb-2 border-b ${tk.border} ${tk.heading}`}>
                Informations officielles & Localisation
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Nom de l’établissement</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.name}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, name: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Sigle</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.shortName}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, shortName: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Devise</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.motto}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, motto: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Code Ministère / DREN</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.ministryCode}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, ministryCode: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Pays</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.country}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, country: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Ville</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.city}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, city: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Quartier / Commune</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.district}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, district: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Téléphone</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, phone: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Email officiel</label>
                  <input
                    type="email"
                    disabled={!isDirector}
                    value={profileForm.email}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, email: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Année scolaire active</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.activeAcademicYear}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, activeAcademicYear: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-bold tabular-nums ${tk.input}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Adresse postale</label>
                  <input
                    type="text"
                    disabled={!isDirector}
                    value={profileForm.address}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, address: e.target.value }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Barème officiel</label>
                  <select
                    disabled={!isDirector}
                    value={profileForm.gradingScale}
                    onChange={(e) => setProfileForm((p: any) => ({ ...p, gradingScale: Number(e.target.value) }))}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  >
                    <option value={20}>Sur 20 (/20)</option>
                    <option value={100}>Sur 100 (/100)</option>
                    <option value={10}>Sur 10 (/10)</option>
                  </select>
                </div>
              </div>

              {isDirector && (
                <div className={`pt-4 border-t ${tk.border} flex items-center justify-end`}>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-2 ${tk.btnPrimary}`}
                  >
                    {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    <span>Enregistrer les modifications</span>
                  </button>
                </div>
              )}
            </div>

            {/* Zone dangereuse Directeur */}
            {isDirector && (
              <div
                className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isBlack ? 'bg-[#190d10] border-[#7f1d1d]' : 'bg-red-50/70 border-red-300'
                }`}
              >
                <div>
                  <div className={`text-xs font-extrabold ${isBlack ? 'text-red-300' : 'text-red-800'}`}>
                    Supprimer cet espace établissement
                  </div>
                  <p className={`text-[11px] mt-0.5 ${isBlack ? 'text-red-200/80' : 'text-red-700'}`}>
                    Efface définitivement la structure, les professeurs liés, les réceptions et les documents associés.
                  </p>
                </div>
                {!confirmDeleteSchool ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSchool(true)}
                    className={`h-8 px-3.5 rounded-lg text-xs shrink-0 ${tk.btnDanger}`}
                  >
                    Supprimer l’école
                  </button>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSchool(false)}
                      className={`h-8 px-3 rounded-lg text-xs ${tk.btnSecondary}`}
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={deletingSchool}
                      onClick={handleDeleteSchool}
                      className="h-8 px-3.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white border border-red-700 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {deletingSchool && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Confirmer</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VUE 3 : ÉQUIPE ADMINISTRATIVE (RBAC)
  // =========================================================================
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {toast && (
        <div className={`shrink-0 px-4 sm:px-6 py-2 border-b text-xs font-bold flex items-center gap-2 ${
          toast.kind === 'success'
            ? isBlack
              ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
              : 'bg-emerald-50 border-emerald-300 text-emerald-800'
            : isBlack
            ? 'bg-red-950/70 border-red-800 text-red-300'
            : 'bg-red-50 border-red-300 text-red-800'
        }`}>
          {toast.kind === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      <div className={`shrink-0 border-b px-4 sm:px-7 py-3.5 ${tk.subheader}`}>
        <div className="max-w-4xl mx-auto">
          <h2 className={`text-base sm:text-lg font-extrabold ${tk.heading}`}>Équipe administrative & Droits d’accès</h2>
          <p className={`text-xs mt-0.5 ${tk.muted}`}>
            Directeur (contrôle total), Censeur (structure, professeurs, validation des notes), Secrétaire (consultation & exports).
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 py-5 pb-20 md:pb-8">
        <div className="max-w-4xl mx-auto space-y-5">
          {isDirector && (
            <form onSubmit={handleAddMember} className={`rounded-2xl border p-4 space-y-3 ${tk.card}`}>
              <div className={`text-xs font-extrabold uppercase tracking-wider ${tk.heading}`}>
                Inviter un collaborateur StudyCloud
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px_auto] gap-2.5 items-end">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Adresse email StudyCloud</label>
                  <input
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="censeur@etablissement.edu"
                    className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Rôle</label>
                  <select
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as SchoolAdminRole)}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  >
                    <option value="censor">Censeur</option>
                    <option value="secretary">Secrétaire</option>
                    <option value="director">Directeur</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={addingMember || !memberEmail.trim()}
                  className={`h-9 px-4 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
                >
                  {addingMember ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>Ajouter</span>
                </button>
              </div>
            </form>
          )}

          {/* Tableau borduré des membres */}
          <div className={`rounded-2xl border overflow-hidden ${tk.card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.tableHead}`}>
                    <th className={`px-4 py-3 border-r ${tk.border}`}>Collaborateur</th>
                    <th className={`px-4 py-3 border-r ${tk.border}`}>Email</th>
                    <th className={`px-4 py-3 border-r ${tk.border}`}>Rôle</th>
                    {isDirector && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className={`divide-y text-xs ${tk.divide}`}>
                  {workspace.members.map((m) => {
                    const isOwner = m.userId === school.ownerUserId;
                    return (
                      <tr key={m.id} className={tk.tableRowHover}>
                        <td className={`px-4 py-3 border-r font-bold ${tk.border} ${tk.heading}`}>
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center text-[11px] font-black shrink-0 ${
                                isBlack ? 'bg-[#171c26] border-[#3a4458] text-white' : 'bg-slate-900 border-black text-white'
                              }`}
                            >
                              {(m.name || m.email || 'M').slice(0, 1).toUpperCase()}
                            </div>
                            <span className="truncate">{m.name || 'Administrateur'}</span>
                            {isOwner && (
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                  isBlack
                                    ? 'bg-blue-950/60 border-blue-600/60 text-blue-300'
                                    : 'bg-blue-50 border-blue-300 text-blue-800'
                                }`}
                              >
                                Fondateur
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={`px-4 py-3 border-r ${tk.border} ${tk.muted}`}>{m.email}</td>
                        <td className={`px-4 py-3 border-r ${tk.border}`}>
                          {isDirector && !isOwner ? (
                            <select
                              value={m.role}
                              onChange={(e) => handleRoleChange(m.id, e.target.value as SchoolAdminRole)}
                              className={`h-8 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
                            >
                              <option value="director">Directeur</option>
                              <option value="censor">Censeur</option>
                              <option value="secretary">Secrétaire</option>
                            </select>
                          ) : (
                            <span className={`font-bold ${tk.heading}`}>{formatRoleLabelFr(m.role)}</span>
                          )}
                        </td>
                        {isDirector && (
                          <td className="px-4 py-3 text-right">
                            {!isOwner ? (
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(m.id)}
                                className={`h-7 px-2.5 rounded-lg text-xs ${tk.btnDanger}`}
                              >
                                Retirer
                              </button>
                            ) : (
                              <span className={`text-[11px] ${tk.subtle}`}>—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
