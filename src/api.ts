// In-memory session token holder (never stored in localStorage or sessionStorage)
let sessionToken: string | null = null;

export function setAuthToken(token: string | null): void {
  sessionToken = token;
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  const isFormData = options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    throw new ApiError(data?.error || `Request failed (${response.status})`, response.status);
  }
  return data as T;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateShort(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildPublicShareUrl(shareToken: string, baseUrl?: string | null): string {
  const origin = baseUrl || window.location.origin;
  return `${origin}/api/share/${encodeURIComponent(shareToken)}?download=1`;
}

export function buildPublicViewUrl(paperId: string, baseUrl?: string | null): string {
  const origin = baseUrl || window.location.origin;
  return `${origin}/?paper=${encodeURIComponent(paperId)}`;
}

export async function triggerPaperDownload(
  paperId: string,
  fileName: string,
  useSignedUrl = true
): Promise<void> {
  let downloadUrl = `/api/papers/${encodeURIComponent(paperId)}/download`;
  if (useSignedUrl) {
    const res = await apiRequest<{ url: string }>(`/api/papers/${encodeURIComponent(paperId)}/signed-url`, {
      method: 'POST',
      body: JSON.stringify({ disposition: 'download' }),
    });
    downloadUrl = res.url;
  }
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function getPaperPreviewUrl(
  paperId: string,
  useSignedUrl = true
): Promise<string> {
  if (!useSignedUrl) {
    return `/api/papers/${encodeURIComponent(paperId)}/preview`;
  }
  const res = await apiRequest<{ url: string }>(`/api/papers/${encodeURIComponent(paperId)}/signed-url`, {
    method: 'POST',
    body: JSON.stringify({ disposition: 'preview' }),
  });
  return res.url;
}
