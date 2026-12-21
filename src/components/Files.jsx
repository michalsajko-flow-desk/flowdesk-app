import React, { useEffect, useState } from 'react';
import { signedUrls } from '../api/actions.js';
import { fileBadge, fmtSize, isImage } from '../lib/files.js';
import { Icon } from './ui.jsx';

// signed links for private files; documents get a link that downloads under the original name
export function useSignedUrls(files, withDocs = true) {
  const [urls, setUrls] = useState({});
  const sig = files.map(f => f.id).join(',');
  useEffect(() => {
    if (!files.length) return undefined;
    let alive = true;
    const imgs = files.filter(isImage).map(f => f.thumb || f.path);
    const docs = withDocs ? files.filter(f => !isImage(f)) : [];
    const names = Object.fromEntries(docs.map(f => [f.path, f.name]));
    Promise.all([
      imgs.length ? signedUrls(imgs) : {},
      docs.length ? signedUrls(docs.map(f => f.path), names) : {},
    ]).then(([a, b]) => { if (alive) setUrls({ ...a, ...b }); }).catch(() => {});
    return () => { alive = false; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

// attachments under a message (or the gallery in the task panel)
export function FileList({ files, onPhoto, compact }) {
  const urls = useSignedUrls(files);
  if (!files || !files.length) return null;
  const photos = files.filter(isImage);
  const docs = files.filter(f => !isImage(f));
  return (
    <div className={`files ${compact ? 'is-compact' : ''}`}>
      {photos.length > 0 && (
        <div className="file-photos">
          {photos.map(f => {
            const src = urls[f.thumb || f.path];
            return (
              <button key={f.id} className="file-photo" title={f.name} onClick={() => onPhoto && onPhoto(f)}
                style={f.width && f.height ? { aspectRatio: `${f.width} / ${f.height}` } : undefined}>
                {src ? <img src={src} alt={f.name} loading="lazy" /> : <span className="file-ph" />}
              </button>
            );
          })}
        </div>
      )}
      {docs.map(f => (
        <a key={f.id} className="file-doc" href={urls[f.path] || undefined} target="_blank" rel="noopener noreferrer"
          aria-disabled={!urls[f.path]} onClick={e => { if (!urls[f.path]) e.preventDefault(); }}>
          <span className={`file-badge b-${fileBadge(f.mime, f.name).toLowerCase()}`}>{fileBadge(f.mime, f.name)}</span>
          <span className="file-name ellipsis">{f.name}</span>
          <span className="muted small">{fmtSize(f.size)}</span>
        </a>
      ))}
    </div>
  );
}

// full-size photo
export function PhotoViewer({ file, onClose }) {
  const [url, setUrl] = useState(null);
  const [dl, setDl] = useState(null);
  useEffect(() => {
    let alive = true;
    signedUrls([file.path]).then(u => alive && setUrl(u[file.path])).catch(() => {});
    signedUrls([file.path], { [file.path]: file.name }).then(u => alive && setDl(u[file.path])).catch(() => {});
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { alive = false; window.removeEventListener('keydown', onKey); };
  }, [file, onClose]);
  return (
    <div className="viewer" role="dialog" aria-label={file.name} onClick={onClose}>
      <div className="viewer-bar" onClick={e => e.stopPropagation()}>
        <span className="ellipsis">{file.name}</span>
        {dl && <a className="btn btn-sm" href={dl} target="_blank" rel="noopener noreferrer">Stiahnuť</a>}
        <button className="icon-btn" aria-label="Zavrieť" onClick={onClose}><Icon name="close" /></button>
      </div>
      {url ? <img src={url} alt={file.name} onClick={e => e.stopPropagation()} /> : <div className="viewer-wait">Načítavam…</div>}
    </div>
  );
}

// chips above the composer: files waiting to be sent
export function PendingFiles({ items, onRemove, disabled }) {
  if (!items.length) return null;
  return (
    <div className="pending-files">
      {items.map(p => (
        <div key={p.key} className={`pfile ${p.status === 'prep' ? 'is-prep' : ''}`}>
          {p.item && p.item.preview ? <img src={p.item.preview} alt="" />
            : <span className="file-badge">{p.status === 'prep' ? '…' : fileBadge(p.item ? p.item.mime : '', p.name)}</span>}
          <span className="pfile-name ellipsis">{p.status === 'prep' ? 'Spracúvam…' : p.name}</span>
          {!disabled && <button aria-label={`Odobrať ${p.name}`} onClick={() => onRemove(p.key)}><Icon name="close" size={12} /></button>}
        </div>
      ))}
    </div>
  );
}
