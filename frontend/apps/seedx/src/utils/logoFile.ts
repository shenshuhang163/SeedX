const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const ALLOWED_LOGO_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

const ALLOWED_LOGO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const BLOCKED_LOGO_EXTENSIONS = new Set(['.svg', '.svgz']);

function fileExtension(name: string) {
  const normalized = name.trim().toLowerCase();
  const dot = normalized.lastIndexOf('.');
  if (dot < 0 || dot === normalized.length - 1) return '';
  return normalized.slice(dot);
}

/** 拒绝 SVG（含伪装 MIME / 扩展名），仅允许栅格图。 */
export function getLogoFileRejectReason(file: File): 'size' | 'format' | null {
  if (file.size > MAX_LOGO_BYTES) return 'size';

  const ext = fileExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  if (mime === 'image/svg+xml' || mime.includes('svg') || BLOCKED_LOGO_EXTENSIONS.has(ext)) {
    return 'format';
  }

  if (!ALLOWED_LOGO_TYPES.has(mime)) return 'format';
  if (ext && !ALLOWED_LOGO_EXTENSIONS.has(ext)) return 'format';

  return null;
}
