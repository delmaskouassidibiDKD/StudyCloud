/**
 * StudyCloud — NoteFlow : Portail public de téléchargement d'un Pack Officiel État
 * Accessible sans connexion via /?noteflow_export=<shareToken>
 * Présente les métadonnées officielles de l'établissement, la synthèse des classes
 * incluses et les boutons de téléchargement direct Excel / PDF / Word.
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { DnaLogo } from '../../DnaLogo';
import {
  fetchPublicOfficialExportPack,
  resolveNoteFlowMediaUrl,
  type PublicOfficialExportPackResponse,
} from '../../../services/noteflowSchoolsApi';
import { formatBytesFr, formatDateTimeFr } from './noteflowSchoolTheme';

interface SchoolOfficialExportPublicViewProps {
  shareToken: string;
  onBackToHome: () => void;
}

export const SchoolOfficialExportPublicView: React.FC<SchoolOfficialExportPublicViewProps> = ({
  shareToken,
  onBackToHome,
}) => {
  const [data, setData] = useState<PublicOfficialExportPackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicOfficialExportPack(shareToken)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e: any) => {
        if (active) {
          setError(
            e?.message ||
              'Ce lien de dossier officiel est introuvable, expiré ou a été révoqué par la direction.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareToken]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6 text-slate-700">
        <Loader2 className="w-8 h-8 animate-spin text-[#0051c3] mb-3" />
        <p className="text-sm font-bold">Chargement du dossier officiel...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-extrabold text-slate-900">Dossier officiel indisponible</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={onBackToHome}
            className="h-9 px-4 rounded-lg bg-[#0051c3] hover:bg-[#0044a6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour à StudyCloud</span>
          </button>
        </div>
      </div>
    );
  }

  const { school, pack } = data;
  const scale = pack.summary.gradingScale || school.gradingScale || 20;

  const downloadItems = [
    pack.files.excelUrl
      ? {
          key: 'excel',
          label: 'Classeur Excel consolidé',
          sub: 'Synthèse globale + 1 onglet par classe',
          fileName: pack.files.excelFileName || 'Dossier_Officiel.xlsx',
          url: resolveNoteFlowMediaUrl(pack.files.excelUrl),
          size: pack.files.excelSizeBytes,
          icon: FileSpreadsheet,
          accent: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          btn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
        }
      : null,
    pack.files.pdfUrl
      ? {
          key: 'pdf',
          label: 'Dossier PDF officiel',
          sub: 'Document mis en page prêt à imprimer',
          fileName: pack.files.pdfFileName || 'Dossier_Officiel.pdf',
          url: resolveNoteFlowMediaUrl(pack.files.pdfUrl),
          size: pack.files.pdfSizeBytes,
          icon: Download,
          accent: 'bg-rose-50 text-rose-700 border-rose-200',
          btn: 'bg-[#0051c3] hover:bg-[#0044a6] text-white',
        }
      : null,
    pack.files.wordUrl
      ? {
          key: 'word',
          label: 'Rapport Word (.docx)',
          sub: 'Document éditable multi-classes',
          fileName: pack.files.wordFileName || 'Dossier_Officiel.docx',
          url: resolveNoteFlowMediaUrl(pack.files.wordUrl),
          size: pack.files.wordSizeBytes,
          icon: FileText,
          accent: 'bg-blue-50 text-blue-700 border-blue-200',
          btn: 'bg-slate-900 hover:bg-slate-800 text-white',
        }
      : null,
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col">
      {/* Barre supérieure institutionnelle */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DnaLogo className="w-6 h-6 shrink-0" glow={false} />
            <div className="leading-tight">
              <div className="text-xs font-black tracking-tight">
                <span className="text-orange-500">Study</span>
                <span className="text-[#0051c3]">Cloud</span>
                <span className="text-slate-400 font-semibold"> · NoteFlow Officiel</span>
              </div>
              <div className="text-[10px] font-bold text-slate-500">
                Portail de transmission sécurisée des moyennes
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToHome}
            className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>StudyCloud</span>
          </button>
        </div>
      </header>

      {/* Contenu principal */}
      <main className="flex-1 px-4 sm:px-8 py-8">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Carte en-tête Établissement */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {school.logoUrl ? (
                  <img
                    src={resolveNoteFlowMediaUrl(school.logoUrl)}
                    alt={school.name}
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-[#0051c3] text-white flex items-center justify-center shrink-0">
                    <Building2 className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md mb-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Dossier officiel vérifié</span>
                  </div>
                  <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight truncate">
                    {school.name}
                  </h1>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {[
                      school.ministryCode ? `Code État/DREN : ${school.ministryCode}` : '',
                      school.schoolCode ? `Code : ${school.schoolCode}` : '',
                      [school.district, school.city, school.country].filter(Boolean).join(', '),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <div className="text-xs font-extrabold text-[#0051c3]">{pack.title}</div>
                <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  {pack.termLabel} · Année {pack.academicYear}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Publié le {formatDateTimeFr(pack.createdAt)}
                </div>
              </div>
            </div>

            {/* 4 KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {[
                {
                  label: 'Classes incluses',
                  value: String(pack.summary.totalClasses ?? pack.selectedClasses.length),
                },
                {
                  label: 'Effectif consolidé',
                  value: String(pack.summary.totalStudents ?? 0),
                },
                {
                  label: 'Moyenne globale',
                  value:
                    pack.summary.globalAverage !== null && pack.summary.globalAverage !== undefined
                      ? `${Number(pack.summary.globalAverage).toFixed(2)} / ${scale}`
                      : '—',
                },
                {
                  label: 'Taux de réussite',
                  value:
                    pack.summary.globalPassRate !== null && pack.summary.globalPassRate !== undefined
                      ? `${Number(pack.summary.globalPassRate).toFixed(1)} %`
                      : '—',
                },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                    {kpi.label}
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-1 tabular-nums">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fichiers téléchargeables */}
          <section className="space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#0051c3]" />
              <span>Fichiers officiels disponibles au téléchargement</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {downloadItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs"
                  >
                    <div className="space-y-2.5">
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${item.accent}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">{item.label}</div>
                        <div className="text-[11.5px] text-slate-500 mt-0.5">{item.sub}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-1 truncate">
                          {item.fileName} · {formatBytesFr(item.size)}
                        </div>
                      </div>
                    </div>

                    <a
                      href={item.url}
                      download={item.fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-9 px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition ${item.btn}`}
                    >
                      <Download className="w-4 h-4" />
                      <span>Télécharger</span>
                    </a>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Tableau récapitulatif des classes incluses */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0051c3]" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  Classes incluses dans ce dossier ({pack.selectedClasses.length})
                </h2>
              </div>
              {pack.validatedOnly && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                  Relevés validés par la Direction
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 font-extrabold">Niveau</th>
                    <th className="px-4 py-2.5 font-extrabold">Classe</th>
                    <th className="px-4 py-2.5 font-extrabold text-right">Effectif</th>
                    <th className="px-4 py-2.5 font-extrabold text-right">Moyenne /{scale}</th>
                    <th className="px-4 py-2.5 font-extrabold text-right">Taux de réussite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pack.selectedClasses.map((cls, idx) => (
                    <tr key={`${cls.className}_${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-slate-600">{cls.levelName}</td>
                      <td className="px-4 py-2.5 font-extrabold text-slate-900">{cls.className}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{cls.studentCount ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                        {cls.average !== null && cls.average !== undefined
                          ? Number(cls.average).toFixed(2)
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                        {cls.passRate !== null && cls.passRate !== undefined
                          ? `${Number(cls.passRate).toFixed(1)} %`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
