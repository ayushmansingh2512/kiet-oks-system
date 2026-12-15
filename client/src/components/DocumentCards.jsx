import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, FileText, Trash2, X } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../lib/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

function DocThumbnail({ doc, contentBaseUrl }) {
  const canvasRef = useRef(null);
  const [pdfRendered, setPdfRendered] = useState(false);
  const [textPreview, setTextPreview] = useState('');
  const isPdf =
    doc.mimeType === 'application/pdf' ||
    (doc.originalName || '').toLowerCase().endsWith('.pdf');
  const isText =
    (doc.mimeType || '').startsWith('text/') ||
    /\.(txt|md|csv|json)$/i.test(doc.originalName || '');

  useEffect(() => {
    let active = true;
    setPdfRendered(false);

    if (isPdf) {
      api
        .get(`${contentBaseUrl}/${doc._id}/content`, { responseType: 'arraybuffer' })
        .then(async (res) => {
          if (!active) return;
          const pdf = await pdfjsLib.getDocument({ data: res.data }).promise;
          const page = await pdf.getPage(1);
          if (!active || !canvasRef.current) return;

          const unscaled = page.getViewport({ scale: 1 });
          const targetWidth = 280;
          const scale = targetWidth / unscaled.width;
          const viewport = page.getViewport({ scale });

          const canvas = canvasRef.current;
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (active) setPdfRendered(true);
        })
        .catch(() => {});
    } else if (isText) {
      api
        .get(`${contentBaseUrl}/${doc._id}/content`, { responseType: 'text' })
        .then((res) => {
          if (!active) return;
          setTextPreview(String(res.data || '').slice(0, 420));
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [doc._id, contentBaseUrl, isPdf, isText]);

  return (
    <div className="cses-doc-thumb-sheet">
      {isPdf ? (
        <>
          <canvas
            ref={canvasRef}
            style={{ display: pdfRendered ? 'block' : 'none' }}
          />
          {!pdfRendered && (
            <div style={{ textAlign: 'center', color: '#57606a', padding: '8px' }}>
              <FileText size={28} />
              <div style={{ fontSize: '10px', marginTop: '6px' }} className="cses-mono">
                PDF
              </div>
            </div>
          )}
        </>
      ) : isText && textPreview ? (
        <pre
          style={{
            margin: 0,
            padding: '8px',
            fontSize: '7px',
            lineHeight: 1.35,
            color: '#222',
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {textPreview}
        </pre>
      ) : (
        <div style={{ textAlign: 'center', color: '#57606a', padding: '8px' }}>
          <FileText size={28} />
          <div style={{ fontSize: '10px', marginTop: '6px' }} className="cses-mono">
            {(doc.originalName || '').split('.').pop()?.toUpperCase() || 'DOC'}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DocumentCards({
  docs,
  contentBaseUrl,
  canDelete,
  onDelete,
  emptyText = 'No documents uploaded yet.',
}) {
  const [activeDoc, setActiveDoc] = useState(null);
  const [modalBlobUrl, setModalBlobUrl] = useState('');
  const [modalText, setModalText] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(false);

  const closeModal = () => {
    if (modalBlobUrl) URL.revokeObjectURL(modalBlobUrl);
    setModalBlobUrl('');
    setModalText('');
    setActiveDoc(null);
  };

  const openDocument = async (doc) => {
    setActiveDoc(doc);
    setLoadingDoc(true);
    setModalBlobUrl('');
    setModalText('');

    const isText =
      (doc.mimeType || '').startsWith('text/') ||
      /\.(txt|md|csv|json)$/i.test(doc.originalName || '');

    try {
      const res = await api.get(`${contentBaseUrl}/${doc._id}/content`, {
        responseType: isText ? 'text' : 'blob',
      });
      if (isText) {
        setModalText(String(res.data || ''));
      } else {
        const url = URL.createObjectURL(res.data);
        setModalBlobUrl(url);
      }
    } catch {
      setModalText('Unable to load document preview.');
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleDownload = async () => {
    if (!activeDoc) return;
    let url = modalBlobUrl;
    let tempUrl = false;
    if (!url) {
      const res = await api.get(`${contentBaseUrl}/${activeDoc._id}/content`, {
        responseType: 'blob',
      });
      url = URL.createObjectURL(res.data);
      tempUrl = true;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = activeDoc.originalName || activeDoc.title || 'document';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (tempUrl) URL.revokeObjectURL(url);
  };

  if (!docs || docs.length === 0) {
    return <p>{emptyText}</p>;
  }

  return (
    <>
      <div className="cses-doc-grid">
        {docs.map((doc) => {
          const deletable = canDelete ? canDelete(doc) : true;
          return (
            <motion.div
              key={doc._id}
              className="cses-doc-card"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              <div className="cses-doc-card-head">
                <span
                  className="cses-doc-title"
                  title={doc.title}
                  onClick={() => openDocument(doc)}
                >
                  {doc.title || doc.originalName}
                </span>
              </div>

              <div className="cses-doc-preview" onClick={() => openDocument(doc)}>
                <DocThumbnail doc={doc} contentBaseUrl={contentBaseUrl} />
              </div>

              <div className="cses-doc-card-foot">
                <span>
                  {(doc.sizeBytes / 1024).toFixed(1)} KB •{' '}
                  <span className="cses-tag">{doc.ingestionStatus}</span>
                </span>
                {deletable && (
                  <button
                    type="button"
                    className="cses-icon-btn"
                    onClick={() => onDelete(doc._id)}
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      <AnimatePresence>
        {activeDoc && (
          <motion.div
            className="cses-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeModal}
          >
            <motion.div
              className="cses-modal"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="cses-modal-head">
                <span>{activeDoc.title || activeDoc.originalName}</span>
                <button type="button" className="cses-icon-btn" onClick={closeModal}>
                  <X size={16} />
                </button>
              </div>

              <div className="cses-modal-body">
                {loadingDoc ? (
                  <p>Loading document...</p>
                ) : modalText ? (
                  <pre
                    style={{
                      width: '100%',
                      maxHeight: '480px',
                      overflow: 'auto',
                      background: '#fff',
                      border: '1px solid #d8dee4',
                      padding: '12px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {modalText}
                  </pre>
                ) : (activeDoc.mimeType === 'application/pdf' ||
                    (activeDoc.originalName || '').toLowerCase().endsWith('.pdf')) &&
                  modalBlobUrl ? (
                  <iframe src={modalBlobUrl} title={activeDoc.title} />
                ) : (
                  <div style={{ textAlign: 'center', color: '#57606a' }}>
                    <FileText size={42} />
                    <p style={{ marginTop: '10px' }}>
                      Preview is not supported inline for{' '}
                      <span className="cses-mono">{activeDoc.originalName}</span>. Click Download to
                      open it.
                    </p>
                  </div>
                )}
              </div>

              <div className="cses-modal-foot">
                <span style={{ fontSize: '12px', color: '#57606a' }}>
                  {(activeDoc.sizeBytes / 1024).toFixed(1)} KB • {activeDoc.department} •{' '}
                  {activeDoc.domainTag}
                </span>
                <button
                  type="button"
                  className="cses-btn cses-btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  onClick={handleDownload}
                >
                  <Download size={13} /> Download
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
