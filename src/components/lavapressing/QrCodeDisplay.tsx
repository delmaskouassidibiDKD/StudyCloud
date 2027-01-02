import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Maximize2, Printer, QrCode } from 'lucide-react';
import { LpModal } from './LpModal';
import { LP_BTN_PRIMARY, LP_BTN_SECONDARY } from './LpUi';

interface QrCodeDisplayProps {
  value: string;
  label?: string;
  sublabel?: string;
  size?: number;
  showActions?: boolean;
  fileName?: string;
}

export const QrCodeDisplay: React.FC<QrCodeDisplayProps> = ({
  value,
  label,
  sublabel,
  size = 180,
  showActions = true,
  fileName = 'qr-code-pressing.png',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: Math.max(240, size * 2),
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
  };

  const escapeHtml = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const handlePrint = () => {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
    const safeTitle = escapeHtml(label || 'QR Code');
    const safeLabel = escapeHtml(label || '');
    const safeSublabel = escapeHtml(sublabel || '');
    const safeDataUrl = escapeHtml(dataUrl);
    const w = window.open('', '_blank', 'width=420,height=520');
    if (!w) return;
    w.document.write(`
      <!doctype html><html lang="fr"><head><meta charset="utf-8" /><title>${safeTitle}</title>
      <style>body{font-family:Inter,Arial,sans-serif;text-align:center;padding:28px;color:#0F172A}
      img{width:240px;height:240px;border:1px solid #E5E7EB;border-radius:14px;padding:10px}
      h2{margin:14px 0 4px;font-size:18px}p{margin:0;font-size:13px;color:#64748B}</style></head>
      <body><img src="${safeDataUrl}" alt="QR Code" /><h2>${safeLabel}</h2><p>${safeSublabel}</p>
      <script>window.onload=function(){setTimeout(function(){window.print()},250)}</script></body></html>
    `);
    w.document.close();
  };

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <div
        className="lp-preserve-white rounded-md border border-slate-300 bg-white p-3 shadow-xs flex items-center justify-center"
        style={{ width: size + 24, height: size + 24 }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={label || 'QR Code'}
            style={{ width: size, height: size }}
            className="object-contain select-none"
          />
        ) : (
          <div className="text-xs text-slate-400">Génération QR...</div>
        )}
      </div>

      {(label || sublabel) && (
        <div className="text-center">
          {label && <div className="text-sm font-semibold text-slate-900">{label}</div>}
          {sublabel && <div className="text-xs text-slate-500 mt-0.5">{sublabel}</div>}
        </div>
      )}

      {showActions && dataUrl && (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button type="button" onClick={handleDownload} className={LP_BTN_SECONDARY}>
            <Download className="w-3.5 h-3.5" />
            Télécharger
          </button>
          <button type="button" onClick={() => setEnlarged(true)} className={LP_BTN_SECONDARY}>
            <Maximize2 className="w-3.5 h-3.5" />
            Agrandir
          </button>
          <button type="button" onClick={handlePrint} className={LP_BTN_SECONDARY}>
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      )}

      <LpModal
        open={enlarged && Boolean(dataUrl)}
        onClose={() => setEnlarged(false)}
        title={label || 'QR Code'}
        subtitle={sublabel}
        icon={<QrCode className="w-5 h-5" />}
        maxWidth="sm"
      >
        <div className="text-center space-y-4">
          <div className="lp-preserve-white inline-flex p-4 rounded-md border border-slate-300 bg-white">
            <img src={dataUrl} alt={label || 'QR Code'} className="w-60 h-60 object-contain" />
          </div>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={handleDownload} className={LP_BTN_PRIMARY}>
              <Download className="w-4 h-4" />
              Enregistrer PNG
            </button>
            <button type="button" onClick={handlePrint} className={LP_BTN_SECONDARY}>
              <Printer className="w-4 h-4" />
              Imprimer
            </button>
          </div>
        </div>
      </LpModal>
    </div>
  );
};
