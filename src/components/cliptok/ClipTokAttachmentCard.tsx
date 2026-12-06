import React from 'react';
import { FileText, FileSpreadsheet, Presentation, File, Download, Film } from 'lucide-react';

interface ClipTokAttachmentCardProps {
  kind: 'video' | 'document';
  url: string;
  fileName: string;
  fileSize?: number;
  durationSec?: number;
  isMine: boolean;
  isLight?: boolean;
}

function formatFileSize(bytes?: number): string {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(1)} Mo`;
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  if (!s) return '';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const ClipTokAttachmentCard: React.FC<ClipTokAttachmentCardProps> = ({
  kind,
  url,
  fileName,
  fileSize,
  durationSec,
  isMine,
  isLight = false,
}) => {
  const ext = (fileName.split('.').pop() || '').toLowerCase();

  if (kind === 'video') {
    const durLabel = formatDuration(durationSec);
    return (
      <div className="rounded-xl overflow-hidden border border-white/15 bg-black/40 max-w-[290px]">
        <div className="relative">
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            className="max-h-64 w-full object-contain bg-black rounded-t-xl"
          />
          {durLabel && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-white text-[10px] font-bold inline-flex items-center gap-1 pointer-events-none">
              <Film className="w-3 h-3 text-[#E879F9]" />
              {durLabel}
            </span>
          )}
        </div>
        <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] bg-black/30 text-white/90">
          <span className="truncate font-semibold">{fileName}</span>
          <a
            href={`${url}${url.includes('?') ? '&' : '?'}download=1`}
            target="_blank"
            rel="noopener noreferrer"
            download={fileName}
            className="p-1 rounded-lg hover:bg-white/15 shrink-0"
            title="Télécharger la vidéo"
          >
            <Download className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  // Carte Document (PDF, Word, Excel, PowerPoint, Texte...)
  let badgeColor = 'bg-slate-500/20 text-slate-200 border-slate-400/30';
  let DocIcon = File;
  if (ext === 'pdf') {
    badgeColor = 'bg-rose-500/20 text-rose-300 border-rose-400/35';
    DocIcon = FileText;
  } else if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) {
    badgeColor = 'bg-sky-500/20 text-sky-300 border-sky-400/35';
    DocIcon = FileText;
  } else if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) {
    badgeColor = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35';
    DocIcon = FileSpreadsheet;
  } else if (['ppt', 'pptx', 'odp'].includes(ext)) {
    badgeColor = 'bg-amber-500/20 text-amber-300 border-amber-400/35';
    DocIcon = Presentation;
  }

  const sizeLabel = formatFileSize(fileSize);

  return (
    <a
      href={`${url}${url.includes('?') ? '&' : '?'}download=1`}
      target="_blank"
      rel="noopener noreferrer"
      download={fileName}
      className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition min-w-[215px] max-w-[300px] ${
        isMine
          ? 'bg-black/20 hover:bg-black/30 border-white/20 text-white'
          : isLight
          ? 'bg-slate-100 hover:bg-slate-200/80 border-slate-200 text-slate-900'
          : 'bg-[#120D1E]/90 hover:bg-[#19122B] border-[#A855F7]/30 text-white'
      }`}
    >
      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${badgeColor}`}>
        <DocIcon className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-extrabold truncate">{fileName}</div>
        <div className={`text-[10px] font-semibold mt-0.5 ${isMine ? 'text-white/75' : isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
          {ext ? ext.toUpperCase() : 'DOC'}
          {sizeLabel ? ` • ${sizeLabel}` : ''}
        </div>
      </div>
      <div
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
          isMine ? 'bg-white/15 text-white' : isLight ? 'bg-white text-slate-700 shadow-sm' : 'bg-white/10 text-[#E9D5FF]'
        }`}
        title="Télécharger"
      >
        <Download className="w-3.5 h-3.5" />
      </div>
    </a>
  );
};
