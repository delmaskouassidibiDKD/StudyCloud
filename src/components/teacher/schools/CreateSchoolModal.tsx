/**
 * StudyCloud — NoteFlow : Modale guidée de création d'un Établissement Scolaire
 * Style MaintPro épuré (mode clair & mode sombre), avec possibilité de pré-remplir
 * un modèle de niveaux (Collège, Lycée, Collège + Lycée, Université ou Vide).
 */

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Building2, Check, Loader2, Sparkles, Upload, X } from 'lucide-react';
import {
  applySchoolStructurePlan,
  createSchoolSpace,
  type SchoolStructurePlanInput,
} from '../../../services/noteflowSchoolsApi';
import { getNfTokens, SCHOOL_BRAND_COLORS, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';

interface CreateSchoolModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (schoolId: string) => void;
}

type PresetKind = 'none' | 'college' | 'lycee' | 'college_lycee' | 'primaire' | 'universite';

const STRUCTURE_PRESETS: Record<
  PresetKind,
  { label: string; desc: string; plan?: SchoolStructurePlanInput }
> = {
  none: {
    label: 'Structure vierge',
    desc: 'Je créerai mes niveaux, classes et matières moi-même ou avec l’IA',
  },
  college: {
    label: 'Collège (6e à 3e)',
    desc: '4 niveaux, 2 classes par niveau, 3 trimestres & matières de base',
    plan: {
      levels: [
        { name: '6e', classes: ['6e 1', '6e 2'] },
        { name: '5e', classes: ['5e 1', '5e 2'] },
        { name: '4e', classes: ['4e 1', '4e 2'] },
        { name: '3e', classes: ['3e 1', '3e 2'] },
      ],
      terms: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'],
      globalSubjects: [
        { name: 'Mathématiques', coefficient: 3, targetLevels: ['6e', '5e', '4e', '3e'] },
        { name: 'Français', coefficient: 3, targetLevels: ['6e', '5e', '4e', '3e'] },
        { name: 'Anglais', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e'] },
        { name: 'Histoire-Géographie', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e'] },
        { name: 'SVT', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e'] },
        { name: 'Physique-Chimie', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e'] },
      ],
    },
  },
  lycee: {
    label: 'Lycée (2nde à Tle)',
    desc: '2nde, 1ère, Terminale + séries A/C/D & matières principales',
    plan: {
      levels: [
        { name: '2nde', classes: ['2nde A1', '2nde C1'] },
        { name: '1ère', classes: ['1ère A1', '1ère C1', '1ère D1'] },
        { name: 'Terminale', classes: ['Tle A1', 'Tle C1', 'Tle D1'] },
      ],
      terms: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'],
      globalSubjects: [
        { name: 'Mathématiques', coefficient: 4, targetLevels: ['2nde', '1ère', 'Terminale'] },
        { name: 'Français', coefficient: 3, targetLevels: ['2nde', '1ère', 'Terminale'] },
        { name: 'Philosophie', coefficient: 3, targetLevels: ['1ère', 'Terminale'] },
        { name: 'Physique-Chimie', coefficient: 3, targetLevels: ['2nde', '1ère', 'Terminale'] },
        { name: 'SVT', coefficient: 3, targetLevels: ['2nde', '1ère', 'Terminale'] },
        { name: 'Anglais', coefficient: 2, targetLevels: ['2nde', '1ère', 'Terminale'] },
        { name: 'Histoire-Géographie', coefficient: 2, targetLevels: ['2nde', '1ère', 'Terminale'] },
      ],
    },
  },
  college_lycee: {
    label: 'Collège + Lycée (6e à Tle)',
    desc: 'Tous les niveaux du secondaire, 3 trimestres et matières communes',
    plan: {
      levels: [
        { name: '6e', classes: ['6e 1', '6e 2'] },
        { name: '5e', classes: ['5e 1', '5e 2'] },
        { name: '4e', classes: ['4e 1', '4e 2'] },
        { name: '3e', classes: ['3e 1', '3e 2'] },
        { name: '2nde', classes: ['2nde A1', '2nde C1'] },
        { name: '1ère', classes: ['1ère A1', '1ère D1'] },
        { name: 'Terminale', classes: ['Tle A1', 'Tle D1'] },
      ],
      terms: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'],
      globalSubjects: [
        { name: 'Mathématiques', coefficient: 3, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
        { name: 'Français', coefficient: 3, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
        { name: 'Anglais', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
        { name: 'Histoire-Géographie', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
        { name: 'Physique-Chimie', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
        { name: 'SVT', coefficient: 2, targetLevels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'] },
      ],
    },
  },
  primaire: {
    label: 'Primaire (CP1 à CM2)',
    desc: 'CP1, CP2, CE1, CE2, CM1, CM2 + 3 trimestres',
    plan: {
      levels: [
        { name: 'CP1', classes: ['CP1 A'] },
        { name: 'CP2', classes: ['CP2 A'] },
        { name: 'CE1', classes: ['CE1 A'] },
        { name: 'CE2', classes: ['CE2 A'] },
        { name: 'CM1', classes: ['CM1 A'] },
        { name: 'CM2', classes: ['CM2 A'] },
      ],
      terms: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'],
      globalSubjects: [
        { name: 'Lecture / Français', coefficient: 2, targetLevels: ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'] },
        { name: 'Mathématiques', coefficient: 2, targetLevels: ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'] },
        { name: 'Éveil / Sciences', coefficient: 1, targetLevels: ['CE1', 'CE2', 'CM1', 'CM2'] },
      ],
    },
  },
  universite: {
    label: 'Université / Supérieur',
    desc: 'Licence 1 à Master 2 + 2 semestres',
    plan: {
      levels: [
        { name: 'Licence 1', classes: ['L1 Groupe A', 'L1 Groupe B'] },
        { name: 'Licence 2', classes: ['L2 Groupe A'] },
        { name: 'Licence 3', classes: ['L3 Groupe A'] },
        { name: 'Master 1', classes: ['M1 Promotion A'] },
        { name: 'Master 2', classes: ['M2 Promotion A'] },
      ],
      terms: ['Semestre 1', 'Semestre 2'],
    },
  },
};

export const CreateSchoolModal: React.FC<CreateSchoolModalProps> = ({ open, onClose, onCreated }) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState("Côte d'Ivoire");
  const [ministryCode, setMinistryCode] = useState('');
  const [academicYear, setAcademicYear] = useState('2026 - 2027');
  const [gradingScale, setGradingScale] = useState('20');
  const [brandColor, setBrandColor] = useState('#0051c3');
  const [logoBase64, setLogoBase64] = useState<string | null>(null);
  const [preset, setPreset] = useState<PresetKind>('college_lycee');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || typeof document === 'undefined') return null;

  const handleLogoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 580 * 1024) {
      setError('Logo trop volumineux (580 Ko maximum).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setLogoBase64(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError("Saisissez le nom officiel de l'établissement.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await createSchoolSpace({
        name: name.trim(),
        shortName: shortName.trim(),
        city: city.trim(),
        country: country.trim(),
        ministryCode: ministryCode.trim(),
        activeAcademicYear: academicYear.trim() || '2026 - 2027',
        gradingScale: Number(gradingScale) || 20,
        brandColor,
        logoBase64,
      });

      const chosenPreset = STRUCTURE_PRESETS[preset];
      if (chosenPreset?.plan) {
        await applySchoolStructurePlan(created.school.id, {
          ...chosenPreset.plan,
          academicYear: academicYear.trim() || '2026 - 2027',
        }).catch(() => {});
      }

      onCreated(created.school.id);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Impossible de créer l'établissement.");
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100060] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={() => !submitting && onClose()}
    >
      <div
        className={`w-full max-w-2xl max-h-[92vh] rounded-xl overflow-hidden flex flex-col ${tk.modalPanel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0051c3] text-white flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-sm font-bold truncate ${tk.heading}`}>Créer un espace Établissement</h2>
              <p className={`text-xs truncate ${tk.muted}`}>
                Configurez votre école puis gérez vos niveaux, matières, professeurs et réceptions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                isBlack
                  ? 'bg-rose-950/50 border-rose-800 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Identité de base */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-8">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>
                Nom officiel de l’établissement *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Lycée Moderne d'Abidjan, Collège Sainte-Marie..."
                className={`w-full h-10 px-3 rounded-lg text-sm ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Sigle / Abréviation</label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder="Ex: LMA"
                className={`w-full h-10 px-3 rounded-lg text-sm ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Année scolaire active</label>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026 - 2027"
                className={`w-full h-10 px-3 rounded-lg text-sm font-mono ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Ville</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ex: Abidjan, Dakar..."
                className={`w-full h-10 px-3 rounded-lg text-sm ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Pays</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Côte d'Ivoire"
                className={`w-full h-10 px-3 rounded-lg text-sm ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-5">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>
                Code Ministère / État (facultatif)
              </label>
              <input
                type="text"
                value={ministryCode}
                onChange={(e) => setMinistryCode(e.target.value)}
                placeholder="Ex: MEN-2026-0412"
                className={`w-full h-10 px-3 rounded-lg text-sm font-mono ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-3">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Barème</label>
              <select
                value={gradingScale}
                onChange={(e) => setGradingScale(e.target.value)}
                className={`w-full h-10 px-3 rounded-lg text-sm ${tk.input}`}
              >
                <option value="20">Sur 20</option>
                <option value="10">Sur 10</option>
                <option value="100">Sur 100</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1.5 ${tk.text}`}>Logo (optionnel)</label>
              <label
                className={`h-10 px-3 rounded-lg flex items-center justify-center gap-2 text-xs cursor-pointer ${tk.btnSecondary}`}
              >
                {logoBase64 ? (
                  <>
                    <img src={logoBase64} alt="Logo" className="w-5 h-5 rounded object-cover" />
                    <span className="truncate">Logo chargé</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Importer logo</span>
                  </>
                )}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoPick} />
              </label>
            </div>
          </div>

          {/* Couleur d'identité */}
          <div>
            <label className={`block text-xs font-semibold mb-2 ${tk.text}`}>Couleur officielle</label>
            <div className="flex flex-wrap gap-2">
              {SCHOOL_BRAND_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setBrandColor(c.hex)}
                  style={{ backgroundColor: c.hex }}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                    brandColor === c.hex ? 'ring-2 ring-offset-2 ring-blue-500 scale-105' : 'opacity-80 hover:opacity-100'
                  }`}
                  title={c.label}
                >
                  {brandColor === c.hex && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>

          {/* Modèle de structure initiale */}
          <div className={`p-4 rounded-xl border space-y-3 ${tk.cardMuted}`}>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
              <span className={`text-xs font-bold ${tk.heading}`}>
                Démarrage rapide : pré-remplir les niveaux, classes et matières ?
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(STRUCTURE_PRESETS) as PresetKind[]).map((key) => {
                const item = STRUCTURE_PRESETS[key];
                const active = preset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                      active
                        ? isBlack
                          ? 'bg-blue-950/40 border-blue-500 text-white'
                          : 'bg-blue-50/70 border-[#0051c3] text-slate-900'
                        : isBlack
                        ? 'bg-[#111827] border-slate-800 hover:border-slate-700'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold ${tk.heading}`}>{item.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400 shrink-0" />}
                    </div>
                    <p className={`text-[11px] mt-0.5 leading-snug ${tk.muted}`}>{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`pt-3 border-t flex items-center justify-end gap-2.5 ${tk.border}`}>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting || name.trim().length < 2}
              className={`h-9 px-5 rounded-lg text-xs flex items-center gap-2 ${tk.btnPrimary}`}
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Building2 className="w-3.5 h-3.5" />}
              <span>{submitting ? 'Création en cours...' : "Créer l'établissement"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
