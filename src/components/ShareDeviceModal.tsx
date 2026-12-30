import { Check, Copy, Download, Link2, Lock, Smartphone, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import {
  apiRequest,
  buildPublicShareUrl,
  formatBytes,
  formatDateTime,
} from '../api';
import type { PaperItem } from '../types';

interface ShareDeviceModalProps {
  paper: PaperItem;
  publicBaseUrl?: string | null;
  allowGuestDownload?: boolean;
  isAuthenticated: boolean;
  onClose: () => void;
  onRequireLogin: () => void;
}

export function ShareDeviceModal({
  paper,
  publicBaseUrl,
  allowGuestDownload = false,
  isAuthenticated,
  onClose,
  onRequireLogin,
}: ShareDeviceModalProps) {
  const origin = publicBaseUrl || window.location.origin;
  const requiresSignedLink = !allowGuestDownload || paper.visibility === 'restricted';

  const [downloadUrl, setDownloadUrl] = useState<string>(
    requiresSignedLink ? '' : buildPublicShareUrl(paper.shareToken, origin)
  );
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!downloadUrl) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(downloadUrl, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#18181B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [downloadUrl]);

  const handleGenerateTemporaryLink = async () => {
    if (!isAuthenticated) {
      onRequireLogin();
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await apiRequest<{ url: string; expiresAt: string }>(
        `/api/papers/${encodeURIComponent(paper.id)}/signed-url`,
        {
          method: 'POST',
          body: JSON.stringify({ disposition: 'download', ttlMinutes: 15 }),
        }
      );
      setDownloadUrl(`${origin}${res.url}`);
      setExpiresAt(res.expiresAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate device link.');
    } finally {
      setGenerating(false);
    }
  };

  const copyValue = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setError('Could not copy link to clipboard.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Download ${paper.title} on another device`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-100 px-6 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-zinc-900">
              <Smartphone className="h-4 w-4 text-zinc-700" />
              Send to Another Device
            </h2>
            <p className="mt-0.5 truncate text-xs text-zinc-500">
              {paper.fileName} ·{' '}
              <span className="font-mono tabular-nums">{formatBytes(paper.fileSize)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-stone-100 hover:text-zinc-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          {requiresSignedLink && !downloadUrl ? (
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-6 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-sm">
                <Lock className="h-5 w-5 text-zinc-800" />
              </div>
              <p className="mt-3 text-sm font-semibold text-zinc-900">Private File</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Public downloads are turned off. Generate a one-time, 15-minute signed link and QR
                code to grab this file on your phone or tablet.
              </p>
              <button
                type="button"
                onClick={() => void handleGenerateTemporaryLink()}
                disabled={generating}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                {isAuthenticated
                  ? generating
                    ? 'Generating…'
                    : 'Generate 15-Minute Link'
                  : 'Sign In to Create Link'}
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
              <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white p-2 shadow-xs">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code to download ${paper.title}`}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-zinc-400">Preparing QR…</span>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-3 text-left">
                <div>
                  <p className="text-xs font-semibold text-zinc-900">Scan to download</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                    Open your phone camera and scan this QR code to save the file directly.
                    {expiresAt && (
                      <>
                        {' '}
                        Expires{' '}
                        <span className="font-mono text-zinc-700 tabular-nums">
                          {formatDateTime(expiresAt)}
                        </span>
                        .
                      </>
                    )}
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-600">
                    Temporary Download Link
                  </label>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={downloadUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2 font-mono text-[11px] text-zinc-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void copyValue(downloadUrl)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-stone-50 cursor-pointer"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {requiresSignedLink && (
                  <button
                    type="button"
                    onClick={() => void handleGenerateTemporaryLink()}
                    disabled={generating}
                    className="text-xs font-medium text-zinc-700 hover:text-zinc-900 hover:underline cursor-pointer"
                  >
                    Refresh 15-minute link
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-stone-100 pt-4">
            {downloadUrl ? (
              <a
                href={downloadUrl}
                download={paper.fileName}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-900 hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                Download here
              </a>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-stone-50 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
