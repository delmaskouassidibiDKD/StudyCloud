import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Maximize2, Printer, X } from 'lucide-react';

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
      color: { dark: '#111827', light: '#FFFFFF' },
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

  const handlePrint = () => {
    if (!dataUrl) return;
    const w = window.open('', '_blank', 'width=420,height=520');
    if (!w) return;
    w.document.write(`
      <!doctype html><html><head><title>${label || 'QR Code'}</title>
      <style>body{font-family:Inter,Arial,sans-serif;text-align:center;padding:28px;color:#111827}
      img{width:240px;height:240px;border:1px solid #E5E7EB;border-radius:12px;padding:10px}
      h2{margin:14px 0 4px;font-size:18px}p{margin:0;font-size:13px;color:#64748B}</style></head>
      <body><img src="${dataUrl}" alt="QR Code" /><h2>${label || ''}</h2><p>${sublabel || ''}</p>
      <script>window.onload=function(){setTimeout(function(){window.print()},250)}</script></body></html>
    `);
    w.document.close();
  };

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <div
        className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm flex items-center justify-center"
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
          {sublabel && <div className="text-xs text-slate-500">{sublabel}</div>}
        </div>
      )}

      {showActions && dataUrl && (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger
          </button>
          <button
            type="button"
            onClick={() => setEnlarged(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Agrandir
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      )}

      {enlarged && dataUrl && (
        <div
          className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEnlarged(false)}
        >
          <div
            className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl text-center relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setEnlarged(false)}
              className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={dataUrl} alt={label || 'QR Code'} className="w-64 h-64 mx-auto object-contain" />
            {label && <div className="mt-3 text-base font-bold text-slate-900">{label}</div>}
            {sublabel && <div className="mt-1 text-xs text-slate-500">{sublabel}</div>}
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
              >
                <Download className="w-4 h-4" />
                Enregistrer PNG
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="w-4 h-4" />
                Imprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
