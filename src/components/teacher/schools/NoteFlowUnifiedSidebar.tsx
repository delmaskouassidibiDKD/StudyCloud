/**
 * StudyCloud — NoteFlow : Barre latérale unique style MaintPro (Professeur / École)
 * Remplace l'ancien rail double-menu par une navigation claire à 2 modes distincts :
 *  - Mode Professeur : Mes classes & notes + Gérer mes envois
 *  - Mode École      : Sélecteur d'établissement + Tableau de bord, Structure & Matières,
 *                      Professeurs & Accès, Réception des notes, Envoi à l'État, Paramètres & Équipe
 */

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Inbox,
  Landmark,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  Plus,
  Send,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { NoteFlow3DIcon } from '../../HomeApp3DIcons';
import { DelmasRobot } from '../../DelmasRobot';
import type { TeacherDashboardTab } from '../../../utils/teacherNavPersistence';
import { useViewerExpandLevel } from '../../../utils/viewerExpandManager';
import { resolveNoteFlowMediaUrl, type SchoolSpaceSummary } from '../../../services/noteflowSchoolsApi';
import { formatRoleLabelFr, getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';

export type NoteFlowSpaceMode = 'teacher' | 'school';

export function isSchoolModeTab(tab: TeacherDashboardTab): boolean {
  return (
    tab === 'school_overview' ||
    tab === 'schools' ||
    tab === 'teachers' ||
    tab === 'submissions' ||
    tab === 'official_exports' ||
    tab === 'school_settings'
  );
}

interface NoteFlowUnifiedSidebarProps {
  activeTab: TeacherDashboardTab;
  onSelectTab: (tab: TeacherDashboardTab) => void;
  onBackToStudyCloud: () => void;
  schools: SchoolSpaceSummary[];
  selectedSchoolId: string | null;
  onSelectSchool: (schoolId: string) => void;
  onOpenCreateSchool: () => void;
  pendingSubmissionsCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenSchoolAi?: () => void;
}

export const NoteFlowUnifiedSidebar: React.FC<NoteFlowUnifiedSidebarProps> = ({
  activeTab,
  onSelectTab,
  onBackToStudyCloud,
  schools,
  selectedSchoolId,
  onSelectSchool,
  onOpenCreateSchool,
  pendingSubmissionsCount = 0,
  mobileOpen,
  onCloseMobile,
  onOpenSchoolAi,
}) => {
  const { isBlack, toggleBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);
  const viewerExpandLevel = useViewerExpandLevel();
  const [collapsed, setCollapsed] = useState(false);
  const [schoolDropdownOpen, setSchoolDropdownOpen] = useState(false);

  const mode: NoteFlowSpaceMode = isSchoolModeTab(activeTab) ? 'school' : 'teacher';
  const activeSchool = schools.find((s) => s.id === selectedSchoolId) || schools[0] || null;

  const teacherNav: Array<{
    id: TeacherDashboardTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Mes classes & notes', icon: GraduationCap },
    { id: 'teacher_dispatch', label: 'Gérer mes envois', icon: Send },
  ];

  const schoolNav: Array<{
    id: TeacherDashboardTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'school_overview', label: 'Tableau de bord', icon: LayoutDashboard },
    { id: 'schools', label: 'Structure & Matières', icon: Layers },
    { id: 'teachers', label: 'Professeurs & Accès', icon: Users },
    {
      id: 'submissions',
      label: 'Réception des notes',
      icon: Inbox,
      badge: pendingSubmissionsCount > 0 ? pendingSubmissionsCount : undefined,
    },
    { id: 'official_exports', label: 'Envoi au Ministère', icon: Landmark },
    { id: 'school_settings', label: 'Paramètres & Collaborateurs', icon: Settings },
  ];

  const handleModeSwitch = (nextMode: NoteFlowSpaceMode) => {
    if (nextMode === 'teacher') {
      if (isSchoolModeTab(activeTab)) onSelectTab('dashboard');
    } else {
      if (!isSchoolModeTab(activeTab)) onSelectTab('school_overview');
    }
  };

  const handleNavClick = (tab: TeacherDashboardTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && collapsed;

    return (
      <div className={`flex flex-col h-full select-none ${tk.sidebar}`}>
        {/* 1. En-tête StudyCloud NoteFlow */}
        <div
          className={`h-14 px-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${tk.border}`}
        >
          <button
            type="button"
            onClick={onBackToStudyCloud}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer group text-left"
            title="Retour à StudyCloud"
          >
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 shadow-xs transition group-hover:scale-105 ${
                isBlack
                  ? 'bg-[#0f172a] border-slate-600/90'
                  : 'bg-slate-100 border-slate-300'
              }`}
            >
              <NoteFlow3DIcon className="w-6 h-6" />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 leading-none">
                  <span className={`font-extrabold text-sm tracking-tight ${tk.heading}`}>NoteFlow</span>
                </div>
                <span className={`text-[10px] font-medium block mt-0.5 truncate ${tk.muted}`}>
                  StudyCloud Éducation
                </span>
              </div>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
              aria-label="Fermer le menu"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className={`w-7 h-7 rounded-md border flex items-center justify-center transition cursor-pointer ${
                isBlack
                  ? 'border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800'
                  : 'border-slate-300 text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title={isCompact ? 'Déplier la barre latérale' : 'Réduire la barre latérale'}
            >
              {isCompact ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* 2. Sélecteur de Mode : Professeur / École */}
        <div className={`px-3 pt-3 pb-2.5 border-b shrink-0 ${tk.border}`}>
          {isCompact ? (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => handleModeSwitch('teacher')}
                title="Espace Professeur"
                className={`h-9 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  mode === 'teacher'
                    ? 'bg-[#0051c3] text-white shadow-xs'
                    : isBlack
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('school')}
                title="Espace École"
                className={`h-9 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  mode === 'school'
                    ? 'bg-[#0051c3] text-white shadow-xs'
                    : isBlack
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div
              className={`grid grid-cols-2 p-1 rounded-lg border ${
                isBlack ? 'bg-[#0b1120] border-slate-700' : 'bg-slate-100 border-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => handleModeSwitch('teacher')}
                className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  mode === 'teacher'
                    ? isBlack
                      ? 'bg-[#1e293b] text-white shadow-xs border border-slate-600'
                      : 'bg-white text-[#0051c3] shadow-xs border border-slate-300'
                    : isBlack
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                <span>Professeur</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('school')}
                className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  mode === 'school'
                    ? isBlack
                      ? 'bg-[#1e293b] text-white shadow-xs border border-slate-600'
                      : 'bg-white text-[#0051c3] shadow-xs border border-slate-300'
                    : isBlack
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span>École</span>
              </button>
            </div>
          )}

          {/* Sélecteur d'établissement (uniquement en mode École) */}
          {mode === 'school' && !isCompact && (
            <div className="mt-2.5 relative">
              {schools.length > 0 && activeSchool ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSchoolDropdownOpen((o) => !o)}
                    className={`w-full px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                      isBlack
                        ? 'bg-[#0b1120] border-slate-700 hover:border-slate-500'
                        : 'bg-slate-50 border-slate-300 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {activeSchool.logoUrl ? (
                        <img
                          src={resolveNoteFlowMediaUrl(activeSchool.logoUrl)}
                          alt=""
                          className="w-7 h-7 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div
                          className="w-7 h-7 rounded-md flex items-center justify-center text-white text-[11px] font-bold shrink-0"
                          style={{ backgroundColor: activeSchool.brandColor || '#0051c3' }}
                        >
                          {(activeSchool.shortName || activeSchool.name).slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`text-xs font-bold truncate ${tk.heading}`}>{activeSchool.name}</span>
                          {activeSchool.isCollaborator && (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-extrabold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0">
                              Collab.
                            </span>
                          )}
                        </div>
                        <div className={`text-[10px] truncate ${tk.muted}`}>
                          {activeSchool.activeAcademicYear} · {formatRoleLabelFr(activeSchool.myRole)}
                        </div>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${tk.muted} ${
                        schoolDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {schoolDropdownOpen && (
                    <div
                      className={`absolute left-0 right-0 mt-1.5 rounded-lg border p-1.5 z-40 shadow-lg space-y-1.5 ${
                        isBlack ? 'bg-[#111827] border-slate-600' : 'bg-white border-slate-300'
                      }`}
                    >
                      <div className="max-h-56 overflow-y-auto space-y-1">
                        {schools.filter((s) => !s.isCollaborator).length > 0 && (
                          <div className="space-y-0.5">
                            <div className={`px-2 pt-0.5 text-[9.5px] font-bold uppercase tracking-wider ${tk.subtle}`}>
                              Mes écoles
                            </div>
                            {schools
                              .filter((s) => !s.isCollaborator)
                              .map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectSchool(s.id);
                                    setSchoolDropdownOpen(false);
                                  }}
                                  className={`w-full px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                                    s.id === activeSchool.id
                                      ? isBlack
                                        ? 'bg-blue-600/20 text-blue-300 font-semibold'
                                        : 'bg-blue-50 text-[#0051c3] font-semibold'
                                      : isBlack
                                      ? 'text-slate-300 hover:bg-slate-800'
                                      : 'text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <span className="truncate">{s.name}</span>
                                  <span className="text-[10px] opacity-75 shrink-0 font-mono">{s.schoolCode}</span>
                                </button>
                              ))}
                          </div>
                        )}

                        {schools.filter((s) => s.isCollaborator).length > 0 && (
                          <div className={`space-y-0.5 ${schools.filter((s) => !s.isCollaborator).length > 0 ? `pt-1 border-t ${tk.border}` : ''}`}>
                            <div className="px-2 pt-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-500">
                              Écoles en collaboration
                            </div>
                            {schools
                              .filter((s) => s.isCollaborator)
                              .map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectSchool(s.id);
                                    setSchoolDropdownOpen(false);
                                  }}
                                  className={`w-full px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                                    s.id === activeSchool.id
                                      ? isBlack
                                        ? 'bg-emerald-600/20 text-emerald-300 font-semibold'
                                        : 'bg-emerald-50 text-emerald-700 font-semibold'
                                      : isBlack
                                      ? 'text-slate-300 hover:bg-slate-800'
                                      : 'text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <span className="truncate">{s.name}</span>
                                  <span className="text-[9.5px] font-bold opacity-80 shrink-0">
                                    {formatRoleLabelFr(s.myRole)}
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>
                      <div className={`pt-1 border-t ${tk.border}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setSchoolDropdownOpen(false);
                            onOpenCreateSchool();
                          }}
                          className={`w-full px-2 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                            isBlack
                              ? 'text-blue-400 hover:bg-slate-800'
                              : 'text-[#0051c3] hover:bg-blue-50'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Nouvel établissement</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCreateSchool}
                  className={`w-full h-9 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Créer mon école</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 3. Navigation contextuelle (Professeur OU École — jamais mélangés) */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {!isCompact && (
            <div className={`px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider ${tk.subtle}`}>
              {mode === 'teacher' ? 'Espace Professeur' : 'Administration École'}
            </div>
          )}

          {(mode === 'teacher' ? teacherNav : schoolNav).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                title={isCompact ? item.label : undefined}
                className={`w-full flex items-center ${
                  isCompact ? 'justify-center px-0' : 'justify-between px-3'
                } h-10 rounded-lg text-xs font-semibold transition cursor-pointer relative ${
                  isActive
                    ? isBlack
                      ? 'bg-blue-600/20 text-blue-300 border border-blue-500/30'
                      : 'bg-blue-50 text-[#0051c3] border border-blue-200/70'
                    : isBlack
                    ? 'text-slate-300 hover:bg-slate-800/80 hover:text-white border border-transparent'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? (isBlack ? 'text-blue-400' : 'text-[#0051c3]') : ''
                    }`}
                  />
                  {!isCompact && <span className="truncate">{item.label}</span>}
                </div>
                {!isCompact && 'badge' in item && Number(item.badge) > 0 ? (
                  <span
                    className={`min-w-[20px] h-5 px-1.5 rounded-md text-[10px] font-bold flex items-center justify-center tabular-nums ${
                      isBlack ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {Number(item.badge)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* 4. Pied de barre latérale : Assistant Delmas (robot bleu en mode École) + Mode clair/sombre + Retour StudyCloud */}
        <div className={`p-2.5 border-t space-y-1.5 shrink-0 ${tk.border}`}>
          {mode === 'school' && onOpenSchoolAi && (
            <button
              type="button"
              onClick={() => {
                onOpenSchoolAi();
                onCloseMobile();
              }}
              title="Assistant Delmas (IA connectée à votre école)"
              className={`w-full h-10 rounded-xl border flex items-center ${
                isCompact ? 'justify-center px-0' : 'justify-between px-2.5'
              } text-xs font-bold transition cursor-pointer shadow-xs ${
                isBlack
                  ? 'bg-gradient-to-r from-[#0e1e3a] via-[#12264a] to-[#0e1c36] border-blue-500/50 text-blue-200 hover:border-blue-400 hover:text-white'
                  : 'bg-gradient-to-r from-blue-50 via-sky-50 to-indigo-50 border-blue-300 text-[#0044a8] hover:border-blue-500'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="shrink-0 flex items-center justify-center">
                  <DelmasRobot size={24} variant="blue" />
                </span>
                {!isCompact && (
                  <span className="truncate">Assistant Delmas</span>
                )}
              </span>
              {!isCompact && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isBlack
                      ? 'bg-blue-500/25 text-blue-200'
                      : 'bg-blue-600 text-white'
                  }`}
                >
                  IA
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleBlack}
            title={isBlack ? 'Passer en mode clair' : 'Passer en mode sombre'}
            className={`w-full h-9 rounded-lg border flex items-center ${
              isCompact ? 'justify-center px-0' : 'justify-between px-3'
            } text-xs font-semibold transition cursor-pointer ${
              isBlack
                ? 'bg-[#0b1120] border-slate-700 text-slate-200 hover:bg-slate-800'
                : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-2">
              {isBlack ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              {!isCompact && <span>{isBlack ? 'Mode clair' : 'Mode sombre'}</span>}
            </span>
            {!isCompact && (
              <span className={`text-[10px] font-semibold ${tk.subtle}`}>
                {isBlack ? 'Sombre' : 'Clair'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onBackToStudyCloud}
            title="Retour à StudyCloud"
            className={`w-full h-9 rounded-lg flex items-center ${
              isCompact ? 'justify-center px-0' : 'gap-2 px-3'
            } text-xs font-semibold transition cursor-pointer ${
              isBlack
                ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                : 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            {!isCompact && <span className="truncate">Retour à StudyCloud</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r h-full z-30 transition-all duration-200 ${
          collapsed ? 'w-[70px]' : 'w-64'
        } ${tk.border}`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Drawer — portail dégagé au-dessus de la barre basse StudyCloud (comme MaintPro / Axio) */}
      {mobileOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`md:hidden fixed inset-x-0 top-0 ${
              viewerExpandLevel >= 3
                ? 'bottom-0'
                : 'bottom-[calc(64px+env(safe-area-inset-bottom,0px))]'
            } z-[100040] bg-slate-950/60 backdrop-blur-[1px] flex`}
            onClick={onCloseMobile}
          >
            <div
              className={`w-72 max-w-[85vw] h-full border-r shadow-2xl ${tk.border}`}
              onClick={(e) => e.stopPropagation()}
            >
              {renderSidebarBody(true)}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

/**
 * En-tête mobile + bureau unifié pour les pages NoteFlow (style MaintPro 56px)
 */
export const NoteFlowSectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  schoolName?: string;
  academicYear?: string;
  onOpenMobileMenu: () => void;
  actions?: React.ReactNode;
}> = ({ title, subtitle, schoolName, academicYear, onOpenMobileMenu, actions }) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  return (
    <header
      className={`h-14 px-3 sm:px-6 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0 backdrop-blur-sm ${tk.topbar}`}
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className={`md:hidden w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
          aria-label="Ouvrir le menu NoteFlow"
        >
          <Menu className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className={`text-sm sm:text-base font-bold truncate ${tk.heading}`}>{title}</h1>
            {schoolName && (
              <span className={`hidden sm:inline text-xs truncate ${tk.muted}`}>
                / {schoolName}
              </span>
            )}
            {academicYear && (
              <span
                className={`hidden lg:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                  isBlack
                    ? 'bg-slate-800 border-slate-700 text-slate-300'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {academicYear}
              </span>
            )}
          </div>
          {subtitle && <p className={`text-[11px] truncate ${tk.muted}`}>{subtitle}</p>}
        </div>
      </div>

      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
};
