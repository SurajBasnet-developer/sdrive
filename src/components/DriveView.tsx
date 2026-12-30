import {
  AlertCircle,
  ChevronRight,
  Download,
  Eye,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  MoreVertical,
  Pencil,
  Presentation,
  RotateCcw,
  Smartphone,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type DragEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { apiRequest, formatBytes, formatDateShort } from '../api';
import type {
  DocKind,
  DriveBreadcrumb,
  DriveViewMode,
  FolderItem,
  PaperItem,
  PublicUser,
} from '../types';

interface DriveViewProps {
  driveView: DriveViewMode;
  currentFolderId: string | null;
  folders: FolderItem[];
  files: PaperItem[];
  breadcrumbs: DriveBreadcrumb[];
  loading: boolean;
  error: string | null;
  searchQuery: string;
  fileTypeFilter: string;
  sortBy: string;
  layoutMode: 'list' | 'grid';
  user: PublicUser | null;
  canWrite: boolean;
  allowedExtensions: string[];
  maxFileSizeMB: number;
  onNavigateFolder: (folderId: string | null) => void;
  onFileTypeFilterChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onLayoutModeChange: (mode: 'list' | 'grid') => void;
  onClearSearch: () => void;
  onPreviewFile: (file: PaperItem) => void;
  onDownloadFile: (file: PaperItem) => void;
  onShareFile: (file: PaperItem) => void;
  onEditFileDetails: (file: PaperItem) => void;
  onOpenNewFolder: () => void;
  onTriggerBatchUpload: (files: File[]) => void;
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
  openNewFolderSignal: number;
}

type MoveTarget =
  | { type: 'file'; item: PaperItem }
  | { type: 'folder'; item: FolderItem };

type DeleteConfirmTarget =
  | { type: 'file'; item: PaperItem; permanent: boolean }
  | { type: 'folder'; item: FolderItem; permanent: boolean }
  | { type: 'empty-trash' };

function getDocIcon(docKind?: DocKind, fileName?: string) {
  const ext = (fileName || '').toLowerCase();
  if (docKind === 'spreadsheet' || ext.endsWith('.xls') || ext.endsWith('.xlsx') || ext.endsWith('.csv')) {
    return { Icon: FileSpreadsheet, colorClass: 'text-emerald-700', tileClass: 'bg-emerald-50' };
  }
  if (docKind === 'presentation' || ext.endsWith('.ppt') || ext.endsWith('.pptx')) {
    return { Icon: Presentation, colorClass: 'text-amber-700', tileClass: 'bg-amber-50' };
  }
  if (docKind === 'image' || /\.(png|jpg|jpeg|webp|gif|svg)$/.test(ext)) {
    return { Icon: ImageIcon, colorClass: 'text-sky-700', tileClass: 'bg-sky-50' };
  }
  if (docKind === 'archive' || ext.endsWith('.zip')) {
    return { Icon: FileArchive, colorClass: 'text-zinc-600', tileClass: 'bg-stone-100' };
  }
  if (docKind === 'text' || /\.(txt|md|json|rtf)$/.test(ext)) {
    return { Icon: FileCode, colorClass: 'text-zinc-700', tileClass: 'bg-stone-100' };
  }
  if (docKind === 'pdf' || ext.endsWith('.pdf')) {
    return { Icon: FileText, colorClass: 'text-rose-700', tileClass: 'bg-rose-50' };
  }
  if (docKind === 'document' || /\.(doc|docx)$/.test(ext)) {
    return { Icon: FileText, colorClass: 'text-indigo-700', tileClass: 'bg-indigo-50' };
  }
  return { Icon: File, colorClass: 'text-zinc-500', tileClass: 'bg-stone-100' };
}

function formatFileExt(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot + 1).toUpperCase() : 'FILE';
}

export function DriveView({
  driveView,
  currentFolderId,
  folders,
  files,
  breadcrumbs,
  loading,
  error,
  searchQuery,
  fileTypeFilter,
  sortBy,
  layoutMode,
  user,
  canWrite,
  allowedExtensions,
  maxFileSizeMB,
  onNavigateFolder,
  onFileTypeFilterChange,
  onSortChange,
  onLayoutModeChange,
  onClearSearch,
  onPreviewFile,
  onDownloadFile,
  onShareFile,
  onEditFileDetails,
  onTriggerBatchUpload,
  onRefresh,
  onToast,
  openNewFolderSignal,
}: DriveViewProps) {
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [dragOverCanvas, setDragOverCanvas] = useState(false);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | 'root' | null>(null);
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);

  // Modals
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<MoveTarget | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [allFolders, setAllFolders] = useState<FolderItem[]>([]);
  const [moveDestId, setMoveDestId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<DeleteConfirmTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (openNewFolderSignal > 0) {
      setNewFolderName('');
      setModalError(null);
      setShowNewFolderModal(true);
    }
  }, [openNewFolderSignal]);

  useEffect(() => {
    if (!openMenuKey) return;
    const handleClick = () => setOpenMenuKey(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuKey(null);
    };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuKey]);

  const canModifyFile = (file: PaperItem) =>
    Boolean(user && (user.role === 'admin' || (user.role === 'faculty' && file.uploadedBy === user.id)));

  const openMoveModal = async (target: MoveTarget) => {
    setOpenMenuKey(null);
    setModalError(null);
    setMoveTarget(target);
    setMoveDestId(target.type === 'file' ? target.item.folderId ?? null : target.item.parentId ?? null);
    try {
      const res = await apiRequest<{ folders: FolderItem[] }>('/api/drive?view=my-drive&q=');
      // Fetch root folders plus walk visible folder tree via a simple helper
      const collected: FolderItem[] = [];
      const visited = new Set<string>();
      const queue: Array<string | null> = [null];
      while (queue.length > 0 && collected.length < 200) {
        const pid = queue.shift()!;
        const r = pid === null
          ? res
          : await apiRequest<{ folders: FolderItem[] }>(`/api/drive?view=my-drive&folderId=${encodeURIComponent(pid)}`);
        for (const f of r.folders) {
          if (!visited.has(f.id)) {
            visited.add(f.id);
            collected.push(f);
            queue.push(f.id);
          }
        }
      }
      setAllFolders(collected);
    } catch {
      setAllFolders(folders);
    }
  };

  // Exclude a folder and all its descendants when moving a folder
  const getExcludedFolderIds = (target: MoveTarget | null): Set<string> => {
    const excluded = new Set<string>();
    if (!target || target.type !== 'folder') return excluded;
    excluded.add(target.item.id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of allFolders) {
        if (f.parentId && excluded.has(f.parentId) && !excluded.has(f.id)) {
          excluded.add(f.id);
          changed = true;
        }
      }
    }
    return excluded;
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    setModalError(null);
    try {
      await apiRequest('/api/folders', {
        method: 'POST',
        body: JSON.stringify({
          name: newFolderName.trim(),
          parentId: driveView === 'my-drive' ? currentFolderId : null,
        }),
      });
      setShowNewFolderModal(false);
      setNewFolderName('');
      onToast('Folder created.');
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to create folder.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    setModalError(null);
    try {
      if (renameTarget.type === 'folder') {
        await apiRequest(`/api/folders/${encodeURIComponent(renameTarget.item.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ name: renameValue.trim() }),
        });
      } else {
        await apiRequest(`/api/papers/${encodeURIComponent(renameTarget.item.id)}/drive`, {
          method: 'PUT',
          body: JSON.stringify({ title: renameValue.trim() }),
        });
      }
      setRenameTarget(null);
      onToast('Renamed successfully.');
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not rename item.');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSubmit = async () => {
    if (!moveTarget) return;
    setBusy(true);
    setModalError(null);
    try {
      if (moveTarget.type === 'folder') {
        await apiRequest(`/api/folders/${encodeURIComponent(moveTarget.item.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ parentId: moveDestId }),
        });
      } else {
        await apiRequest(`/api/papers/${encodeURIComponent(moveTarget.item.id)}/drive`, {
          method: 'PUT',
          body: JSON.stringify({ folderId: moveDestId }),
        });
      }
      setMoveTarget(null);
      onToast('Moved successfully.');
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not move item.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStarFile = async (file: PaperItem) => {
    setOpenMenuKey(null);
    try {
      await apiRequest(`/api/papers/${encodeURIComponent(file.id)}/drive`, {
        method: 'PUT',
        body: JSON.stringify({ isStarred: !file.isStarred }),
      });
      onToast(file.isStarred ? 'Removed from Starred.' : 'Added to Starred.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update star.');
    }
  };

  const handleToggleStarFolder = async (folder: FolderItem) => {
    setOpenMenuKey(null);
    try {
      await apiRequest(`/api/folders/${encodeURIComponent(folder.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ isStarred: !folder.isStarred }),
      });
      onToast(folder.isStarred ? 'Removed from Starred.' : 'Added to Starred.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update star.');
    }
  };

  const handleToggleVisibility = async (file: PaperItem) => {
    setOpenMenuKey(null);
    const nextVis = file.visibility === 'public' ? 'restricted' : 'public';
    try {
      await apiRequest(`/api/papers/${encodeURIComponent(file.id)}/drive`, {
        method: 'PUT',
        body: JSON.stringify({ visibility: nextVis }),
      });
      onToast(nextVis === 'public' ? 'File is now public and downloadable anywhere.' : 'File restricted to signed-in users.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not change visibility.');
    }
  };

  const handleMoveToTrash = async (target: { type: 'file' | 'folder'; id: string; name: string }) => {
    setOpenMenuKey(null);
    try {
      if (target.type === 'folder') {
        await apiRequest(`/api/folders/${encodeURIComponent(target.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ isTrashed: true }),
        });
      } else {
        await apiRequest(`/api/papers/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
      }
      onToast(`Moved "${target.name}" to Trash.`);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not move to Trash.');
    }
  };

  const handleRestore = async (target: { type: 'file' | 'folder'; id: string; name: string }) => {
    setOpenMenuKey(null);
    try {
      if (target.type === 'folder') {
        await apiRequest(`/api/folders/${encodeURIComponent(target.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ isTrashed: false }),
        });
      } else {
        await apiRequest(`/api/papers/${encodeURIComponent(target.id)}/drive`, {
          method: 'PUT',
          body: JSON.stringify({ isTrashed: false }),
        });
      }
      onToast(`Restored "${target.name}".`);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not restore item.');
    }
  };

  const handleConfirmPermanentAction = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    setModalError(null);
    try {
      if (confirmTarget.type === 'empty-trash') {
        const res = await apiRequest<{ removedFiles: number }>('/api/trash/empty', { method: 'POST' });
        onToast(`Trash emptied (${res.removedFiles} file(s) permanently removed).`);
      } else if (confirmTarget.type === 'folder') {
        await apiRequest(`/api/folders/${encodeURIComponent(confirmTarget.item.id)}`, { method: 'DELETE' });
        onToast(`Permanently deleted folder "${confirmTarget.item.name}".`);
      } else {
        await apiRequest(`/api/papers/${encodeURIComponent(confirmTarget.item.id)}?permanent=1`, {
          method: 'DELETE',
        });
        onToast(`Permanently deleted "${confirmTarget.item.title}".`);
      }
      setConfirmTarget(null);
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  // Drag-and-drop external files onto the Drive canvas
  const isExternalFileDrag = (e: DragEvent) =>
    Array.from(e.dataTransfer.types || []).includes('Files');

  const handleCanvasDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!canWrite || driveView === 'trash' || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOverCanvas(true);
  };

  const handleCanvasDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!canWrite || driveView === 'trash' || !isExternalFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleCanvasDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!canWrite || driveView === 'trash' || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOverCanvas(false);
  };

  const handleCanvasDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!canWrite || driveView === 'trash' || !isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragOverCanvas(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      onTriggerBatchUpload(dropped);
    }
  };

  // Drag internal file or folder onto a target folder or breadcrumb
  const handleTargetDragOver = (e: DragEvent, targetId: string | 'root') => {
    if (!canWrite || driveView === 'trash') return;
    if (!draggingFileId && !draggingFolderId) return;
    if (draggingFolderId && draggingFolderId === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverFolderId(targetId);
  };

  const handleTargetDrop = async (e: DragEvent, targetId: string | null) => {
    e.preventDefault();
    setDragOverFolderId(null);
    const fileId = e.dataTransfer.getData('text/pv-file-id') || draggingFileId;
    const folderId = e.dataTransfer.getData('text/pv-folder-id') || draggingFolderId;
    setDraggingFileId(null);
    setDraggingFolderId(null);

    if (!canWrite || driveView === 'trash') return;

    if (fileId) {
      try {
        await apiRequest(`/api/papers/${encodeURIComponent(fileId)}/drive`, {
          method: 'PUT',
          body: JSON.stringify({ folderId: targetId }),
        });
        onToast('File moved.');
        await onRefresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not move file.');
      }
    } else if (folderId && folderId !== targetId) {
      try {
        await apiRequest(`/api/folders/${encodeURIComponent(folderId)}`, {
          method: 'PUT',
          body: JSON.stringify({ parentId: targetId }),
        });
        onToast('Folder moved.');
        await onRefresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not move folder.');
      }
    }
  };

  const isEmpty = folders.length === 0 && files.length === 0;
  const isTrash = driveView === 'trash';
  const excludedIds = getExcludedFolderIds(moveTarget);

  const renderFolderMenu = (folder: FolderItem) => {
    const key = `folder-${folder.id}`;
    if (openMenuKey !== key) return null;
    return (
      <div
        className="absolute right-2 top-9 z-30 w-44 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {isTrash ? (
          <>
            <button
              type="button"
              onClick={() => void handleRestore({ type: 'folder', id: folder.id, name: folder.name })}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Restore
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                setModalError(null);
                setConfirmTarget({ type: 'folder', item: folder, permanent: true });
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete permanently
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                onNavigateFolder(folder.id);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Folder className="h-3.5 w-3.5" /> Open
            </button>
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => void handleToggleStarFolder(folder)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Star className={`h-3.5 w-3.5 ${folder.isStarred ? 'fill-amber-500 text-amber-500' : ''}`} />
                  {folder.isStarred ? 'Remove star' : 'Add to Starred'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKey(null);
                    setModalError(null);
                    setRenameTarget({ type: 'folder', item: folder });
                    setRenameValue(folder.name);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </button>
                <button
                  type="button"
                  onClick={() => void openMoveModal({ type: 'folder', item: folder })}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Move to…
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => void handleMoveToTrash({ type: 'folder', id: folder.id, name: folder.name })}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Move to Trash
                </button>
              </>
            )}
          </>
        )}
      </div>
    );
  };

  const renderFileMenu = (file: PaperItem) => {
    const key = `file-${file.id}`;
    if (openMenuKey !== key) return null;
    const modifiable = canModifyFile(file);
    return (
      <div
        className="absolute right-2 top-9 z-30 w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {isTrash ? (
          modifiable ? (
            <>
              <button
                type="button"
                onClick={() => void handleRestore({ type: 'file', id: file.id, name: file.title })}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restore
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuKey(null);
                  setModalError(null);
                  setConfirmTarget({ type: 'file', item: file, permanent: true });
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete permanently
              </button>
            </>
          ) : (
            <p className="px-3 py-1.5 text-[11px] text-slate-500">Read-only item</p>
          )
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                onPreviewFile(file);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" /> Preview
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                onDownloadFile(file);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                onShareFile(file);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5" /> Send to device (QR)
            </button>
            {modifiable && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => void handleToggleStarFile(file)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Star className={`h-3.5 w-3.5 ${file.isStarred ? 'fill-amber-500 text-amber-500' : ''}`} />
                  {file.isStarred ? 'Remove star' : 'Add to Starred'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKey(null);
                    setModalError(null);
                    setRenameTarget({ type: 'file', item: file });
                    setRenameValue(file.title);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </button>
                <button
                  type="button"
                  onClick={() => void openMoveModal({ type: 'file', item: file })}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Move to…
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKey(null);
                    onEditFileDetails(file);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" /> Edit details
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleVisibility(file)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {file.visibility === 'public' ? (
                    <>
                      <Lock className="h-3.5 w-3.5" /> Make restricted
                    </>
                  ) : (
                    <>
                      <Globe className="h-3.5 w-3.5" /> Make public
                    </>
                  )}
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => void handleMoveToTrash({ type: 'file', id: file.id, name: file.title })}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Move to Trash
                </button>
              </>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div
      className="relative min-h-[calc(100vh-11rem)] space-y-5"
      onDragEnter={handleCanvasDragEnter}
      onDragOver={handleCanvasDragOver}
      onDragLeave={handleCanvasDragLeave}
      onDrop={handleCanvasDrop}
    >
      {/* Hidden file input for empty-state upload */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={allowedExtensions.join(',')}
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) onTriggerBatchUpload(picked);
        }}
      />

      {/* Full-canvas drop overlay */}
      {dragOverCanvas && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/25 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-zinc-900 bg-white px-10 py-8 text-center shadow-2xl">
            <Upload className="mx-auto h-8 w-8 text-zinc-900" />
            <p className="mt-3 font-display text-sm font-semibold text-zinc-900">Drop files to upload</p>
            <p className="mt-1 text-xs text-zinc-500">
              Up to 10 files at once · Max {maxFileSizeMB} MB each
            </p>
          </div>
        </div>
      )}

      {/* Breadcrumbs + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200/80 pb-4">
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            const targetKey = crumb.id ?? 'root';
            const isDropTarget = dragOverFolderId === targetKey;
            return (
              <div key={crumb.id ?? `crumb-${idx}`} className="flex items-center gap-1 min-w-0">
                {idx > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />}
                <button
                  type="button"
                  onClick={() => {
                    if (driveView === 'my-drive') onNavigateFolder(crumb.id);
                  }}
                  onDragOver={(e) => {
                    if (driveView === 'my-drive') handleTargetDragOver(e, targetKey);
                  }}
                  onDragLeave={() => setDragOverFolderId((cur) => (cur === targetKey ? null : cur))}
                  onDrop={(e) => {
                    if (driveView === 'my-drive') void handleTargetDrop(e, crumb.id);
                  }}
                  className={`truncate rounded-lg px-2 py-1 text-left transition-colors ${
                    isLast
                      ? 'font-display text-xl font-semibold tracking-tight text-zinc-900'
                      : 'text-sm font-medium text-zinc-500 hover:bg-stone-200/60 hover:text-zinc-900 cursor-pointer'
                  } ${isDropTarget ? 'bg-zinc-900/10 ring-1 ring-zinc-900' : ''}`}
                >
                  {crumb.name}
                </button>
              </div>
            );
          })}
          {searchQuery.trim() !== '' && (
            <span className="ml-2 text-xs text-zinc-500">
              · Results for “{searchQuery.trim()}”{' '}
              <button
                type="button"
                onClick={onClearSearch}
                className="font-medium text-zinc-900 hover:underline cursor-pointer"
              >
                Clear
              </button>
            </span>
          )}
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {isTrash && canWrite && !isEmpty && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setConfirmTarget({ type: 'empty-trash' });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Empty Trash
            </button>
          )}

          <select
            aria-label="Filter by file type"
            value={fileTypeFilter}
            onChange={(e) => onFileTypeFilterChange(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-zinc-900 focus:outline-none"
          >
            <option value="all">All types</option>
            <option value="pdf">PDF</option>
            <option value="document">Documents</option>
            <option value="spreadsheet">Spreadsheets</option>
            <option value="presentation">Presentations</option>
            <option value="image">Images</option>
            <option value="text">Text & Code</option>
            <option value="archive">Archives</option>
          </select>

          <select
            aria-label="Sort items"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-zinc-900 focus:outline-none"
          >
            <option value="name">Name (A–Z)</option>
            <option value="modified">Last modified</option>
            <option value="size">File size</option>
            <option value="downloads">Downloads</option>
          </select>

          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onLayoutModeChange('list')}
              aria-label="List view"
              title="List view"
              className={`inline-flex h-7 w-7 items-center justify-center rounded transition-colors cursor-pointer ${
                layoutMode === 'list' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onLayoutModeChange('grid')}
              aria-label="Grid view"
              title="Grid view"
              className={`inline-flex h-7 w-7 items-center justify-center rounded transition-colors cursor-pointer ${
                layoutMode === 'grid' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Trash notice */}
      {isTrash && (
        <div className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
          Items in Trash can be restored or permanently deleted. Deleting a folder removes its
          contents from the server disk.
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg border border-slate-200 bg-white" />
            ))}
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 last:border-b-0">
                <div className="h-3.5 w-56 animate-pulse rounded bg-slate-200" />
                <div className="h-3.5 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!loading && isEmpty && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <Folder className="mx-auto h-9 w-9 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            {isTrash
              ? 'Trash is empty'
              : searchQuery.trim()
              ? 'No matching files or folders'
              : driveView === 'starred'
              ? 'No starred items yet'
              : 'This folder is empty'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {isTrash
              ? 'Files and folders you move to Trash will appear here.'
              : searchQuery.trim()
              ? 'Try a different keyword or reset the file type filter.'
              : canWrite
              ? 'Drag and drop files here, or create a folder to organize your documents.'
              : 'No documents are available in this view.'}
          </p>
          {canWrite && !isTrash && !searchQuery.trim() && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setNewFolderName('');
                  setModalError(null);
                  setShowNewFolderModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New Folder
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Files
              </button>
            </div>
          )}
        </div>
      )}

      {/* Folders Section */}
      {!loading && folders.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-medium text-slate-500">Folders</h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {folders.map((folder) => {
              const isDropTarget = dragOverFolderId === folder.id;
              return (
                <div
                  key={folder.id}
                  draggable={canWrite && !isTrash}
                  onDragStart={(e) => {
                    setDraggingFolderId(folder.id);
                    e.dataTransfer.setData('text/pv-folder-id', folder.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDraggingFolderId(null);
                    setDragOverFolderId(null);
                  }}
                  onDragOver={(e) => handleTargetDragOver(e, folder.id)}
                  onDragLeave={() => setDragOverFolderId((cur) => (cur === folder.id ? null : cur))}
                  onDrop={(e) => void handleTargetDrop(e, folder.id)}
                  onClick={() => {
                    if (!isTrash) onNavigateFolder(folder.id);
                  }}
                  className={`group relative flex items-center justify-between gap-2 rounded-xl border bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all ${
                    isTrash ? '' : 'cursor-pointer hover:border-stone-300 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]'
                  } ${
                    isDropTarget
                      ? 'border-zinc-900 bg-stone-50 ring-1 ring-zinc-900'
                      : 'border-stone-200/90'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-zinc-700">
                      <Folder className="h-4.5 w-4.5 fill-stone-200/80" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-zinc-900">{folder.name}</p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {folder.itemCount} {folder.itemCount === 1 ? 'item' : 'items'}
                        {folder.isStarred ? ' · Starred' : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`More actions for ${folder.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const key = `folder-${folder.id}`;
                      setOpenMenuKey((cur) => (cur === key ? null : key));
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 cursor-pointer"
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                  {renderFolderMenu(folder)}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Files Section */}
      {!loading && files.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-medium text-slate-500">
            Files · <span className="font-mono tabular-nums">{files.length}</span>
          </h2>

          {layoutMode === 'list' ? (
            <div className="overflow-x-auto rounded-xl border border-stone-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-100 bg-stone-50/70 text-zinc-500">
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Owner</th>
                    <th className="px-4 py-3 font-medium">Modified</th>
                    <th className="px-4 py-3 text-right font-medium">Size</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {files.map((file) => {
                    const { Icon, colorClass, tileClass } = getDocIcon(file.docKind, file.fileName);
                    const modifiable = canModifyFile(file);
                    return (
                      <tr
                        key={file.id}
                        draggable={modifiable && !isTrash}
                        onDragStart={(e) => {
                          setDraggingFileId(file.id);
                          e.dataTransfer.setData('text/pv-file-id', file.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDraggingFileId(null);
                          setDragOverFolderId(null);
                        }}
                        className="group transition-colors hover:bg-stone-50/80"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tileClass}`}>
                              <Icon className={`h-4 w-4 ${colorClass}`} />
                            </div>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isTrash) onPreviewFile(file);
                                }}
                                className={`block truncate text-left font-medium text-zinc-900 ${
                                  isTrash ? '' : 'hover:underline cursor-pointer'
                                }`}
                              >
                                {file.title}
                              </button>
                              <p className="truncate text-[11px] text-slate-500">
                                <span className="font-mono uppercase">{formatFileExt(file.fileName)}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{file.categoryName}</span>
                                {file.visibility === 'restricted' && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="inline-flex items-center gap-0.5 text-amber-700">
                                      <Lock className="h-2.5 w-2.5" /> Restricted
                                    </span>
                                  </>
                                )}
                                {file.isStarred && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="text-amber-600">Starred</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                          {file.uploadedByName}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatDateShort(file.updatedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-slate-600 tabular-nums">
                          {formatBytes(file.fileSize)}
                        </td>
                        <td className="relative whitespace-nowrap px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-0.5">
                            {!isTrash && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onPreviewFile(file)}
                                  title="Preview"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDownloadFile(file)}
                                  title="Download"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded text-zinc-900 hover:bg-slate-200/60 cursor-pointer"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onShareFile(file)}
                                  title="Send to another device (QR)"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 cursor-pointer"
                                >
                                  <Smartphone className="h-3.5 w-3.5" />
                                </button>
                                {modifiable && (
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleStarFile(file)}
                                    title={file.isStarred ? 'Remove star' : 'Star file'}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-200/60 hover:text-amber-500 cursor-pointer"
                                  >
                                    <Star
                                      className={`h-3.5 w-3.5 ${
                                        file.isStarred ? 'fill-amber-500 text-amber-500' : ''
                                      }`}
                                    />
                                  </button>
                                )}
                              </>
                            )}
                            <button
                              type="button"
                              aria-label={`More actions for ${file.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                const key = `file-${file.id}`;
                                setOpenMenuKey((cur) => (cur === key ? null : key));
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 cursor-pointer"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {renderFileMenu(file)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              {files.map((file) => {
                const { Icon, colorClass, tileClass } = getDocIcon(file.docKind, file.fileName);
                const modifiable = canModifyFile(file);
                return (
                  <article
                    key={file.id}
                    draggable={modifiable && !isTrash}
                    onDragStart={(e) => {
                      setDraggingFileId(file.id);
                      e.dataTransfer.setData('text/pv-file-id', file.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDraggingFileId(null);
                      setDragOverFolderId(null);
                    }}
                    className="relative flex flex-col justify-between rounded-xl border border-stone-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:border-stone-300 hover:shadow-[0_6px_18px_rgba(15,23,42,0.05)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!isTrash) onPreviewFile(file);
                        }}
                        className={`flex min-w-0 items-center gap-2 text-left ${isTrash ? '' : 'cursor-pointer'}`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${colorClass}`} />
                        <span className="truncate text-xs font-semibold text-zinc-900">{file.title}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`More actions for ${file.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const key = `file-${file.id}`;
                          setOpenMenuKey((cur) => (cur === key ? null : key));
                        }}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-stone-100 cursor-pointer"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isTrash) onPreviewFile(file);
                      }}
                      className={`my-3 flex h-28 w-full flex-col items-center justify-center rounded-lg border border-stone-100 ${tileClass} ${
                        isTrash ? '' : 'transition-opacity hover:opacity-90 cursor-pointer'
                      }`}
                    >
                      <Icon className={`h-8 w-8 ${colorClass}`} />
                      <span className="mt-1.5 font-mono text-[10px] font-medium text-zinc-600">
                        {formatFileExt(file.fileName)}
                      </span>
                    </button>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate font-mono tabular-nums">{formatBytes(file.fileSize)}</span>
                      <div className="flex items-center gap-1.5">
                        {file.visibility === 'restricted' && (
                          <Lock className="h-3 w-3 text-amber-700" aria-label="Restricted" />
                        )}
                        {file.isStarred && (
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" aria-label="Starred" />
                        )}
                        {!isTrash && (
                          <button
                            type="button"
                            onClick={() => onDownloadFile(file)}
                            title="Download"
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-900 hover:bg-slate-100 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {renderFileMenu(file)}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* NEW FOLDER MODAL */}
      {showNewFolderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowNewFolderModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">New Folder</h3>
              <button
                type="button"
                onClick={() => setShowNewFolderModal(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFolder} className="mt-4 space-y-4">
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <input
                type="text"
                autoFocus
                required
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Untitled folder"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Creating…' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RENAME MODAL */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setRenameTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Rename {renameTarget.type === 'folder' ? 'Folder' : 'File'}
              </h3>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRenameSubmit} className="mt-4 space-y-4">
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <input
                type="text"
                autoFocus
                required
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Saving…' : 'Rename'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MOVE TO FOLDER MODAL */}
      {moveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setMoveTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 truncate pr-4">
                Move “{moveTarget.type === 'folder' ? moveTarget.item.name : moveTarget.item.title}”
              </h3>
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && <p className="mt-2 text-xs text-red-700">{modalError}</p>}
            <ul className="mt-4 max-h-64 space-y-0.5 overflow-y-auto rounded-md border border-slate-200 p-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => setMoveDestId(null)}
                  className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs cursor-pointer ${
                    moveDestId === null
                      ? 'bg-zinc-900 text-white font-medium'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                  My Drive (root)
                </button>
              </li>
              {allFolders
                .filter((f) => !excludedIds.has(f.id))
                .map((f) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => setMoveDestId(f.id)}
                      className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs cursor-pointer ${
                        moveDestId === f.id
                          ? 'bg-zinc-900 text-white font-medium'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </button>
                  </li>
                ))}
            </ul>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleMoveSubmit()}
                disabled={busy}
                className="rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Moving…' : 'Move Here'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM PERMANENT DELETE / EMPTY TRASH MODAL */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-slate-900">
              {confirmTarget.type === 'empty-trash'
                ? 'Empty Trash?'
                : `Delete permanently?`}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {confirmTarget.type === 'empty-trash'
                ? 'All trashed files and folders will be permanently removed from server storage. This cannot be undone.'
                : confirmTarget.type === 'folder'
                ? `"${confirmTarget.item.name}" and everything inside it will be permanently deleted.`
                : `"${confirmTarget.item.title}" will be permanently deleted from server storage.`}
            </p>
            {modalError && <p className="mt-2 text-xs text-red-700">{modalError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmPermanentAction()}
                disabled={busy}
                className="rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Deleting…' : confirmTarget.type === 'empty-trash' ? 'Empty Trash' : 'Delete Forever'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
