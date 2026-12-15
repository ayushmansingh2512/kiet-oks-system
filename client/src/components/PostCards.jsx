import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Trash2, X } from 'lucide-react';

export default function PostCards({ posts, canDelete, onDelete }) {
  const [activePost, setActivePost] = useState(null);

  if (!posts || posts.length === 0) {
    return <p>No community posts yet.</p>;
  }

  return (
    <>
      <div className="cses-doc-grid">
        {posts.map((p) => {
          const deletable = canDelete ? canDelete(p) : false;
          return (
            <motion.div
              key={p._id}
              className="cses-doc-card"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              <div className="cses-doc-card-head">
                <span
                  className="cses-doc-title"
                  title={p.title}
                  onClick={() => setActivePost(p)}
                >
                  {p.title}
                </span>
              </div>

              <div className="cses-doc-preview" onClick={() => setActivePost(p)}>
                <div className="cses-doc-thumb-sheet" style={{ justifyContent: 'flex-start' }}>
                  <div
                    style={{
                      padding: '8px',
                      width: '100%',
                      fontSize: '8px',
                      lineHeight: 1.4,
                      color: '#222',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: '4px', fontSize: '8.5px' }}>
                      {p.title}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {p.content}
                    </div>
                  </div>
                </div>
              </div>

              <div className="cses-doc-card-foot">
                <span>
                  {p.department} • <span className="cses-tag">{p.ingestionStatus}</span>
                </span>
                {deletable && (
                  <button
                    type="button"
                    className="cses-icon-btn"
                    onClick={() => onDelete(p._id)}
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
        {activePost && (
          <motion.div
            className="cses-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActivePost(null)}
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
                <span>{activePost.title}</span>
                <button
                  type="button"
                  className="cses-icon-btn"
                  onClick={() => setActivePost(null)}
                >
                  <X size={16} />
                </button>
              </div>

              <div
                className="cses-modal-body"
                style={{ alignItems: 'flex-start', justifyContent: 'flex-start' }}
              >
                <div
                  style={{
                    width: '100%',
                    background: '#ffffff',
                    border: '1px solid #d8dee4',
                    padding: '16px',
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.6,
                  }}
                >
                  {activePost.content}
                </div>
              </div>

              <div className="cses-modal-foot">
                <span style={{ fontSize: '12px', color: '#57606a' }}>
                  by {activePost.author?.name || 'Student'} • {activePost.department}
                </span>
                <span className="cses-tag">{activePost.ingestionStatus}</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
