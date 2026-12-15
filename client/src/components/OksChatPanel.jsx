import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { MessageSquare, Send, GitBranch, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';

marked.setOptions({
  breaks: true,
  gfm: true,
});

function renderAnswerHtml(markdownText) {
  const rawHtml = marked.parse(String(markdownText || ''));
  const cleanHtml = DOMPurify.sanitize(rawHtml);
  return cleanHtml.replace(
    /\[(\d+(?:,\s*\d+)*)\]/g,
    '<span class="cite-badge">[$1]</span>'
  );
}

const WELCOME_MESSAGE = {
  role: 'assistant',
  text: 'Ask anything about **KIET fees**, **MCA admissions**, **policies**, **campus culture**, or your **personal vault files**.',
};

export default function OksChatPanel() {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [department, setDepartment] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState('');
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    api
      .get('/oks/history')
      .then(({ data }) => {
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(data.messages);
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleClear = async () => {
    try {
      await api.delete('/oks/history');
      setMessages([WELCOME_MESSAGE]);
    } catch {
      // ignore
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || loading) return;

    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setQuery('');
    setLoading(true);

    try {
      const { data } = await api.post('/oks/query', {
        query: trimmed,
        scope: scope || undefined,
        department: department || undefined,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer,
          routing: data.routing,
          sources: data.sources,
          triples: data.graph_triples,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err.response?.data?.error || 'Failed to query OKS AI Engine.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncNote('');
    try {
      const { data } = await api.post('/oks/sync');
      setSyncNote(
        `Synced ${data.docsSynced} doc(s), ${data.postsSynced} post(s)` +
        (data.docsFailed || data.postsFailed
          ? ` (${data.docsFailed + data.postsFailed} failed)`
          : '')
      );
    } catch (err) {
      setSyncNote(err.response?.data?.error || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="claude-chat-wrap">
      <div className="claude-chat-box">
        <div className="claude-chat-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <MessageSquare size={16} />
            <span>UNI Assistant</span>
            {syncNote && <span className="cses-tag">{syncNote}</span>}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">Auto Scope</option>
              <option value="official_oks">official_oks</option>
              <option value="student_post">student_post</option>
              <option value="student_personal">student_personal</option>
            </select>
            <select value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Auto Dept</option>
              <option value="MCA">MCA</option>
              <option value="Admissions">Admissions</option>
              <option value="ALL">ALL</option>
            </select>
            <button
              type="button"
              className="cses-btn"
              disabled={syncing}
              onClick={handleSync}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <RefreshCw size={13} /> {syncing ? 'Syncing...' : 'Sync Index'}
            </button>
            <button
              type="button"
              className="cses-btn cses-btn-danger"
              onClick={handleClear}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <Trash2 size={13} /> Clear
            </button>
          </div>
        </div>

        <div className="claude-chat-stream">
          {messages.map((m, idx) =>
            m.role === 'user' ? (
              <motion.div
                key={idx}
                className="msg-user"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
              >
                {m.text}
              </motion.div>
            ) : (
              <motion.div
                key={idx}
                className="msg-bot"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
              >
                <div className="oks-stamp">UNI</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    className="chat-answer"
                    dangerouslySetInnerHTML={{ __html: renderAnswerHtml(m.text) }}
                  />
                  {m.routing && (
                    <div
                      style={{
                        marginTop: '8px',
                        display: 'flex',
                        gap: '6px',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                      }}
                    >
                      <span className="chip">
                        <GitBranch size={11} />
                        {m.routing.scope} / {m.routing.department} / {m.routing.domain_tag}
                      </span>
                      <span className="chip">
                        {m.sourcesCount ?? m.sources?.length ?? 0} source(s) ·{' '}
                        {m.triplesCount ?? m.triples?.length ?? 0} triple(s)
                      </span>
                    </div>
                  )}
                </div>
              </motion.div>
            )
          )}

          {loading && (
            <div className="msg-bot">
              <div className="oks-stamp">UNI</div>
              <div className="chat-answer" style={{ color: '#52525b' }}>
                Thinking &amp; searching KIET UNI...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={handleAsk} className="claude-composer-wrap">
        <div className="claude-composer">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask about KIET admissions, MCA, fees, or your uploaded docs..."
          />
          <button
            type="submit"
            disabled={loading}
            className="cses-btn cses-btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          >
            <Send size={13} /> Ask
          </button>
        </div>
      </form>
    </section>
  );
}
