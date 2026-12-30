import { AlertCircle, FileUp, Upload, X } from 'lucide-react';
import { type DragEvent, type FormEvent, useEffect, useState } from 'react';
import { apiRequest, formatBytes } from '../api';
import type { CategoryItem, PaperItem, PaperVisibility, PublicSettings } from '../types';

interface UploadPaperModalProps {
  categories: CategoryItem[];
  settings: PublicSettings;
  editingPaper?: PaperItem | null;
  folderId?: string | null;
  onClose: () => void;
  onSaved: (paper: PaperItem) => void;
}

export function UploadPaperModal({
  categories,
  settings,
  editingPaper,
  folderId,
  onClose,
  onSaved,
}: UploadPaperModalProps) {
  const isEditing = Boolean(editingPaper);

  const [title, setTitle] = useState(editingPaper?.title || '');
  const [categoryId, setCategoryId] = useState(editingPaper?.categoryId || categories[0]?.id || '');
  const [visibility, setVisibility] = useState<PaperVisibility>(
    editingPaper?.visibility || settings.defaultVisibility || 'restricted'
  );
  const [tags, setTags] = useState(editingPaper?.tags.join(', ') || '');
  const [description, setDescription] = useState(editingPaper?.description || '');
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      if (!title.trim()) {
        const clean = dropped.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setTitle(clean);
      }
      setError(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isEditing && !file) {
      setError('Please choose a file to upload.');
      return;
    }

    if (file && file.size > settings.maxFileSizeMB * 1024 * 1024) {
      setError(`File exceeds the ${settings.maxFileSizeMB} MB upload limit.`);
      return;
    }

    const extLabel = file?.name.split('.').pop()?.toUpperCase() || 'DOC';

    setSubmitting(true);
    try {
      if (isEditing && editingPaper) {
        const res = await apiRequest<{ paper: PaperItem }>(`/api/papers/${editingPaper.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title,
            categoryId,
            visibility,
            tags,
            description,
          }),
        });
        onSaved(res.paper);
      } else {
        const formData = new FormData();
        formData.append('file', file!);
        formData.append('title', title);
        formData.append('courseCode', extLabel);
        formData.append('subject', categories.find((c) => c.id === categoryId)?.name || 'Personal');
        formData.append('categoryId', categoryId);
        formData.append('examType', 'Assignment');
        formData.append('year', String(new Date().getFullYear()));
        formData.append('semester', 'Personal');
        formData.append('duration', '—');
        formData.append('maxMarks', '100');
        formData.append('visibility', visibility);
        formData.append('tags', tags);
        formData.append('description', description);
        if (folderId) {
          formData.append('folderId', folderId);
        }

        const res = await apiRequest<{ paper: PaperItem }>('/api/papers', {
          method: 'POST',
          body: formData,
        });
        onSaved(res.paper);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save file.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit file details' : 'Upload file with details'}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900">
              {isEditing ? 'Edit File Details' : 'Upload File'}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {isEditing
                ? 'Update name, collection, tags, or notes.'
                : `Max ${settings.maxFileSizeMB} MB per file · Saved privately`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-stone-100 hover:text-zinc-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {!isEditing && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
                dragActive
                  ? 'border-zinc-900 bg-stone-100/80'
                  : 'border-stone-300 bg-stone-50/60'
              }`}
            >
              <FileUp className="mx-auto h-6 w-6 text-zinc-400" />
              {file ? (
                <div className="mt-2">
                  <p className="text-sm font-medium text-zinc-900">{file.name}</p>
                  <p className="mt-0.5 font-mono text-xs text-zinc-500 tabular-nums">
                    {formatBytes(file.size)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="mt-2 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                  >
                    Remove file
                  </button>
                </div>
              ) : (
                <div className="mt-2">
                  <label className="cursor-pointer text-xs font-semibold text-zinc-900 hover:underline">
                    Choose a file
                    <input
                      type="file"
                      accept={settings.allowedExtensions.join(',')}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setFile(f);
                          if (!title.trim()) {
                            const clean = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
                            setTitle(clean);
                          }
                          setError(null);
                        }
                      }}
                      className="sr-only"
                    />
                  </label>
                  <span className="text-xs text-zinc-500"> or drag and drop here</span>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="doc-title" className="block text-xs font-medium text-zinc-700">
              File Title
            </label>
            <input
              id="doc-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Passport Scan, 2025 Tax Receipt, Project Notes"
              className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="doc-cat" className="block text-xs font-medium text-zinc-700">
                Collection
              </label>
              <select
                id="doc-cat"
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="doc-visibility" className="block text-xs font-medium text-zinc-700">
                Access
              </label>
              <select
                id="doc-visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as PaperVisibility)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              >
                <option value="restricted">Private (Signed-in users only)</option>
                <option value="public">Standard (Follows Drive policy)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="doc-tags" className="block text-xs font-medium text-zinc-700">
              Tags (comma-separated)
            </label>
            <input
              id="doc-tags"
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="finance, receipts, travel, personal"
              className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
            />
          </div>

          <div>
            <label htmlFor="doc-desc" className="block text-xs font-medium text-zinc-700">
              Notes
            </label>
            <textarea
              id="doc-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or context for this file…"
              className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-stone-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {submitting ? 'Saving…' : isEditing ? 'Save Changes' : 'Upload File'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
