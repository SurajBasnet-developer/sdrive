import {
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  Presentation,
  Smartphone,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatBytes,
  formatDateShort,
  getPaperPreviewUrl,
  triggerPaperDownload,
} from '../api';
import type { PaperItem } from '../types';

interface PdfPreviewModalProps {
  paper: PaperItem;
  canGuestDownload: boolean;
  isAuthenticated: boolean;
  onClose: () => void;
  onDownloaded: () => void;
  onRequireLogin: () => void;
  onShareDevice: (paper: PaperItem) => void;
}

const SAFE_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const SAFE_TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.json']);

function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

function getPreviewIcon(ext: string, docKind?: string) {
  if (docKind === 'spreadsheet' || ext === '.xls' || ext === '.xlsx' || ext === '.csv') {
    return FileSpreadsheet;
  }
  if (docKind === 'presentation' || ext === '.ppt' || ext === '.pptx') {
    return Presentation;
  }
  if (docKind === 'archive' || ext === '.zip') {
    return FileArchive;
  }
  if (docKind === 'image' || SAFE_IMAGE_EXTENSIONS.has(ext) || ext === '.svg') {
    return ImageIcon;
  }
  if (docKind === 'text' || SAFE_TEXT_EXTENSIONS.has(ext)) {
    return FileCode;
  }
  if (docKind === 'pdf' || docKind === 'document' || ext === '.pdf' || ext === '.doc' || ext === '.docx' || ext === '.rtf') {
    return FileText;
  }
  return File;
}

export function PdfPreviewModal({
  paper,
  canGuestDownload,
  isAuthenticated,
  onClose,
  onDownloaded,
  onRequireLogin,
  onShareDevice,
}: PdfPreviewModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const ext = getFileExtension(paper.fileName);
  const isPdf = ext === '.pdf' || paper.mimeType === 'application/pdf';
  // Explicitly disallow inline rendering of SVG to prevent active script execution
  const isSafeImage = SAFE_IMAGE_EXTENSIONS.has(ext);
  const isSafeText = SAFE_TEXT_EXTENSIONS.has(ext);
  const canInlinePreview = isPdf || isSafeImage || isSafeText;
  const downloadAllowed = isAuthenticated || (paper.visibility === 'public' && canGuestDownload);
  const PreviewIcon = getPreviewIcon(ext, paper.docKind);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setTextContent(null);

    if (!canInlinePreview) {
      setPreviewUrl(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    getPaperPreviewUrl(paper.id, true)
      .then(async (url) => {
        if (cancelled) return;
        setPreviewUrl(url);
        if (isSafeText) {
          const resp = await fetch(url);
          if (!resp.ok) throw new Error('Unable to load text preview.');
          const txt = await resp.text();
          if (!cancelled) setTextContent(txt);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to preview document.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [paper.id, paper.visibility, canInlinePreview, isSafeText]);

  const handleDownload = async () => {
    if (!downloadAllowed) {
      onRequireLogin();
      return;
    }
    setDownloading(true);
    try {
      await triggerPaperDownload(paper.id, paper.fileName, true);
      onDownloaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-3 backdrop-blur-[2px] md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${paper.title}`}
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">{paper.title}</h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              <span className="font-mono uppercase tabular-nums">{ext.replace('.', '') || 'FILE'}</span>
              <span aria-hidden="true"> · </span>
              <span>{paper.categoryName}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{formatBytes(paper.fileSize)}</span>
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{formatDateShort(paper.updatedAt)}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onShareDevice(paper)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5" />
              Other Device
            </button>
            {previewUrl && canInlinePreview && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Tab
              </a>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadAllowed ? (downloading ? 'Downloading…' : 'Download') : 'Sign in to Download'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Content Body + Details Rail */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="relative min-h-0 flex-1 bg-slate-100">
            {loading && (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                Loading document preview…
              </div>
            )}

            {!loading && !canInlinePreview && (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-slate-200 bg-white text-zinc-900">
                  <PreviewIcon className="h-8 w-8" />
                </div>
                <p className="mt-4 text-sm font-semibold text-slate-900">{paper.fileName}</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
                  Browser preview isn’t available for{' '}
                  <span className="font-mono uppercase">{ext.replace('.', '') || 'this'}</span> files
                  for safety and compatibility. Download it to open on your device.
                </p>
                {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={downloading}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadAllowed ? (downloading ? 'Downloading…' : 'Download to Open') : 'Sign in to Download'}
                </button>
              </div>
            )}

            {!loading && canInlinePreview && error && (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <FileText className="h-9 w-9 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-900">Preview unavailable</p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">{error}</p>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download File
                </button>
              </div>
            )}

            {!loading && !error && previewUrl && isPdf && (
              <iframe
                src={`${previewUrl}#toolbar=1&navpanes=0`}
                title={paper.title}
                className="h-full w-full border-0 bg-white"
              />
            )}

            {!loading && !error && previewUrl && isSafeImage && (
              <div className="flex h-full items-center justify-center overflow-auto p-6">
                <img
                  src={previewUrl}
                  alt={paper.title}
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full rounded border border-slate-200 bg-white object-contain"
                />
              </div>
            )}

            {!loading && !error && isSafeText && textContent !== null && (
              <pre className="h-full overflow-auto bg-white p-6 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                {textContent}
              </pre>
            )}
          </div>

          {/* Quiet Metadata Side Rail */}
          <aside className="w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-white p-5 lg:w-72 lg:border-l lg:border-t-0">
            <h3 className="text-xs font-semibold text-slate-900">File Details</h3>
            {paper.description && (
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{paper.description}</p>
            )}
            <dl className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Type</dt>
                <dd className="font-mono font-medium uppercase text-slate-900">
                  {ext.replace('.', '') || paper.docKind || 'file'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Size</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatBytes(paper.fileSize)}
                </dd>
              </div>
              {paper.courseCode && paper.courseCode !== ext.replace('.', '').toUpperCase() && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Code</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {paper.courseCode}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Category</dt>
                <dd className="text-right font-medium text-slate-900">{paper.categoryName}</dd>
              </div>
              {paper.semester && paper.semester !== 'General' && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Term</dt>
                  <dd className="font-medium text-slate-900 tabular-nums">
                    {paper.semester} {paper.year}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Access</dt>
                <dd className="inline-flex items-center gap-1 font-medium text-slate-900">
                  {paper.visibility === 'restricted' && <Lock className="h-3 w-3 text-amber-700" />}
                  {paper.visibility === 'public' ? 'Public' : 'Restricted'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Downloads</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {paper.downloadCount}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Views</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {paper.viewCount}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Owner</dt>
                <dd className="text-right font-medium text-slate-900">{paper.uploadedByName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Modified</dt>
                <dd className="font-mono text-slate-700 tabular-nums">
                  {formatDateShort(paper.updatedAt)}
                </dd>
              </div>
              <div className="pt-2">
                <dt className="text-slate-500">File Name</dt>
                <dd className="mt-1 break-all font-mono text-[11px] text-slate-700">
                  {paper.fileName}
                </dd>
              </div>
              {paper.tags.length > 0 && (
                <div className="pt-2">
                  <dt className="text-slate-500">Tags</dt>
                  <dd className="mt-1 text-slate-700">{paper.tags.join(' · ')}</dd>
                </div>
              )}
            </dl>
          </aside>
        </div>
      </div>
    </div>
  );
}
