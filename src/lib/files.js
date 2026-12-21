// Attachments: which files are allowed, photo shrinking before upload, small helpers.
// Pure helpers (classify, fitSize, safeName, fmtSize) are tested in Node; the rest needs a browser.

export const MAX_FILES = 5;
export const MAX_SIZE = 10 * 1024 * 1024;   // same limit as the storage bucket (007)
export const PHOTO_MAX = 1600;              // longer side of a stored photo
export const THUMB_MAX = 400;

const DOCS = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  txt: 'text/plain',
  csv: 'text/csv',
};
const IMAGES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif' };

// <input accept>: images first → iPhone/Android offer the camera, library and files from one button
export const ACCEPT = ['image/*', ...Object.keys(DOCS).map(e => '.' + e), ...Object.values(DOCS)].join(',');

export const extOf = name => ((String(name || '').match(/\.([a-z0-9]{1,5})$/i) || [])[1] || '').toLowerCase();

// → { kind: 'image' | 'doc', mime } or { error }
export function classify(name, type, size) {
  const ext = extOf(name);
  const t = String(type || '').toLowerCase();
  if (t.startsWith('image/') || IMAGES[ext]) {
    // photos are shrunk, so the 10 MB limit only matters for documents
    return { kind: 'image', mime: t.startsWith('image/') ? t : IMAGES[ext] };
  }
  const mime = DOCS[ext] || (Object.values(DOCS).includes(t) ? t : null);
  if (!mime) return { error: `${name}: tento typ súboru sa nedá priložiť (PDF, Word, Excel, PowerPoint, TXT, CSV alebo fotka).` };
  if (size > MAX_SIZE) return { error: `${name}: súbor má ${fmtSize(size)}, najviac sa dá 10 MB.` };
  return { kind: 'doc', mime };
}

export function fitSize(w, h, max) {
  if (!w || !h) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

// file name safe for a storage path (no slashes, no diacritics, keeps the extension)
export function safeName(name, fallback = 'subor') {
  const ext = extOf(name);
  let base = String(name || '').replace(/\.[^.]*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);
  if (!base) base = fallback;
  return ext ? `${base}.${ext}` : base;
}

export function fmtSize(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} kB`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function fileBadge(mime, name) {
  const ext = extOf(name);
  if (mime === 'application/pdf') return 'PDF';
  if (/word|opendocument\.text/.test(mime)) return 'DOC';
  if (/sheet|excel|csv/.test(mime)) return 'XLS';
  if (/presentation|powerpoint/.test(mime)) return 'PPT';
  return (ext || 'súbor').toUpperCase().slice(0, 4);
}

export const isImage = f => /^image\/(jpeg|png|webp|gif)$/.test(f.mime);

/* ---------- browser only ---------- */

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 0); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

function toJpeg(src, w, h, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);       // transparent PNG → white, not black
  ctx.drawImage(src, 0, 0, w, h);
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', quality));
}

// File from the picker → ready-to-upload item.
// Photos become JPEG (max 1600 px, ~200–400 kB) + a 400 px thumbnail; documents are passed through.
export async function prepareFile(file) {
  const c = classify(file.name, file.type, file.size);
  if (c.error) throw new Error(c.error);
  const id = crypto.randomUUID();
  if (c.kind === 'doc') return { id, file, name: file.name, mime: c.mime, size: file.size, kind: 'doc' };

  let img;
  try { img = await decode(file); } catch (e) {
    throw new Error(`${file.name}: fotku sa nepodarilo otvoriť. Skús ju odfotiť znova alebo ulož ako JPG.`);
  }
  const W = img.width || img.naturalWidth; const H = img.height || img.naturalHeight;
  const big = fitSize(W, H, PHOTO_MAX); const small = fitSize(W, H, THUMB_MAX);
  const blob = await toJpeg(img, big.w, big.h, 0.82);
  const thumb = await toJpeg(img, small.w, small.h, 0.7);
  if (img.close) img.close();
  const base = String(file.name || '').replace(/\.[^.]*$/, '') || `foto-${new Date().toISOString().slice(0, 10)}`;
  // camera shots on iPhone are all called "image.jpg" → give them a date
  const name = /^image$/i.test(base) ? `foto-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.jpg` : `${base}.jpg`;
  return { id, file: blob, thumb, name, mime: 'image/jpeg', size: blob.size, width: big.w, height: big.h, kind: 'image', preview: URL.createObjectURL(thumb) };
}
