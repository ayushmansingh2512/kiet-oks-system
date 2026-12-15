import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, Sliders, PhoneCall, Mic, MessageSquare } from 'lucide-react';
import AppShell from '../components/AppShell';
import DocumentCards from '../components/DocumentCards';
import OksChatPanel from '../components/OksChatPanel';
import VoiceSandbox from '../components/VoiceSandbox';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';

export default function ExecutivePortal() {
  const { user } = useAuth();
  const [tab, setTab] = useState('docs');
  const [banner, setBanner] = useState('');

  const [docs, setDocs] = useState([]);
  const [docTitle, setDocTitle] = useState('');
  const [docDept, setDocDept] = useState('MCA');
  const [docTag, setDocTag] = useState('fees');
  const [docFile, setDocFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [voiceCfg, setVoiceCfg] = useState({
    twilioPhoneNumber: '',
    greetingMessage: '',
    voiceTone: 'helpful_warm',
    voiceName: 'Aoede',
    systemPromptRules: '',
    isActive: true,
  });
  const [savingCfg, setSavingCfg] = useState(false);

  const [callLogs, setCallLogs] = useState([]);
  const [selectedLog, setSelectedLog] = useState(null);

  const loadDocs = async () => {
    const { data } = await api.get('/official/docs');
    setDocs(data.docs || []);
  };
  const loadVoiceCfg = async () => {
    const { data } = await api.get('/official/voice-config');
    if (data.config) setVoiceCfg(data.config);
  };
  const loadCallLogs = async () => {
    const { data } = await api.get('/official/call-logs');
    setCallLogs(data.logs || []);
  };

  useEffect(() => {
    loadDocs().catch(() => { });
    loadVoiceCfg().catch(() => { });
    loadCallLogs().catch(() => { });
  }, []);

  const uploadOfficialDoc = async (e) => {
    e.preventDefault();
    if (!docFile) return;
    setUploading(true);
    setBanner('');
    try {
      const fd = new FormData();
      fd.append('file', docFile);
      if (docTitle.trim()) fd.append('title', docTitle.trim());
      fd.append('department', docDept);
      fd.append('domainTag', docTag);
      await api.post('/official/docs', fd);
      setDocTitle('');
      setDocFile(null);
      setBanner('Official OKS document uploaded & indexed into SQLite Graph-RAG.');
      loadDocs();
    } catch (err) {
      setBanner(err.response?.data?.error || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const deleteOfficialDoc = async (id) => {
    setBanner('');
    try {
      await api.delete(`/official/docs/${id}`);
      loadDocs();
    } catch (err) {
      setBanner(err.response?.data?.error || 'Could not delete document.');
    }
  };

  const saveVoiceConfig = async (e) => {
    e.preventDefault();
    setSavingCfg(true);
    setBanner('');
    try {
      const { data } = await api.put('/official/voice-config', {
        twilioPhoneNumber: voiceCfg.twilioPhoneNumber,
        greetingMessage: voiceCfg.greetingMessage,
        voiceTone: voiceCfg.voiceTone,
        voiceName: voiceCfg.voiceName,
        systemPromptRules: voiceCfg.systemPromptRules,
        isActive: voiceCfg.isActive,
      });
      setVoiceCfg(data.config);
      setBanner('Twilio Voice Agent configuration saved.');
    } catch (err) {
      setBanner(err.response?.data?.error || 'Failed to save config.');
    } finally {
      setSavingCfg(false);
    }
  };

  const tabs = [
    { id: 'docs', label: 'Official OKS Docs', icon: FileText },
    { id: 'voice', label: 'Voice Agent Config', icon: Sliders },
    { id: 'logs', label: 'Call Logs', icon: PhoneCall },
    { id: 'sandbox', label: 'Mic Sandbox', icon: Mic },
    { id: 'chat', label: 'OKS Chat', icon: MessageSquare },
  ];

  return (
    <AppShell title="unino+e" subtitle="Executive & Admin Console">
      <div className="cses-layout">
        <aside className="cses-sidebar">
          <div className="cses-sidebar-title">Admin Menu</div>
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                className={tab === t.id ? 'active' : ''}
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                onClick={() => {
                  setTab(t.id);
                  setBanner('');
                }}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </aside>

        <div className="cses-content">
          {banner && <div className="cses-notice">{banner}</div>}

          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              {tab === 'docs' && (
                <section>
                  <h2>Official OKS Documents (<code>official_oks</code>)</h2>
                  <div className="cses-box">
                    <form onSubmit={uploadOfficialDoc} className="cses-form-row" style={{ marginBottom: 0 }}>
                      <input
                        type="text"
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="Document title"
                      />
                      <select value={docDept} onChange={(e) => setDocDept(e.target.value)}>
                        <option value="MCA">MCA</option>
                        <option value="Admissions">Admissions</option>
                        <option value="ALL">ALL</option>
                      </select>
                      <select value={docTag} onChange={(e) => setDocTag(e.target.value)}>
                        <option value="fees">fees</option>
                        <option value="admissions">admissions</option>
                        <option value="academics">academics</option>
                        <option value="policies">policies</option>
                        <option value="culture">culture</option>
                      </select>
                      <input
                        type="file"
                        accept=".pdf,.txt,.md,.csv,.json,.docx"
                        onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      />
                      <button
                        type="submit"
                        disabled={!docFile || uploading}
                        className="cses-btn cses-btn-primary"
                      >
                        {uploading ? 'Ingesting...' : 'Upload'}
                      </button>
                    </form>
                  </div>

                  <DocumentCards
                    docs={docs}
                    contentBaseUrl="/official/docs"
                    canDelete={(d) => d.uploadedBy?._id === user?._id || user?.role === 'admin'}
                    onDelete={deleteOfficialDoc}
                    emptyText="No official OKS documents uploaded yet."
                  />
                </section>
              )}

              {tab === 'voice' && (
                <section>
                  <h2>Twilio Inbound Voice Agent Configuration</h2>
                  <div className="cses-box">
                    <form onSubmit={saveVoiceConfig}>
                      <div className="cses-field">
                        <label>
                          <input
                            type="checkbox"
                            checked={Boolean(voiceCfg.isActive)}
                            onChange={(e) => setVoiceCfg({ ...voiceCfg, isActive: e.target.checked })}
                          />{' '}
                          Agent Active
                        </label>
                      </div>
                      <div className="cses-field">
                        <label>Twilio Phone Number</label>
                        <input
                          type="text"
                          className="cses-input-full"
                          value={voiceCfg.twilioPhoneNumber || ''}
                          onChange={(e) =>
                            setVoiceCfg({ ...voiceCfg, twilioPhoneNumber: e.target.value })
                          }
                          placeholder="+1XXXXXXXXXX"
                        />
                      </div>
                      <div className="cses-form-row">
                        <div style={{ flex: 1 }}>
                          <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600 }}>
                            Voice Tone Preset
                          </label>
                          <select
                            className="cses-input-full"
                            value={voiceCfg.voiceTone || 'helpful_warm'}
                            onChange={(e) => setVoiceCfg({ ...voiceCfg, voiceTone: e.target.value })}
                          >
                            <option value="helpful_warm">helpful_warm</option>
                            <option value="formal_admissions">formal_admissions</option>
                            <option value="concise_academic">concise_academic</option>
                          </select>
                        </div>
                        <div style={{ flex: 1 }}>
                          <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600 }}>
                            Gemini Voice Name
                          </label>
                          <input
                            type="text"
                            className="cses-input-full"
                            value={voiceCfg.voiceName || 'Aoede'}
                            onChange={(e) => setVoiceCfg({ ...voiceCfg, voiceName: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="cses-field">
                        <label>Greeting Message</label>
                        <input
                          type="text"
                          className="cses-input-full"
                          value={voiceCfg.greetingMessage || ''}
                          onChange={(e) =>
                            setVoiceCfg({ ...voiceCfg, greetingMessage: e.target.value })
                          }
                        />
                      </div>
                      <div className="cses-field">
                        <label>System Prompt Rules</label>
                        <textarea
                          rows={4}
                          className="cses-input-full"
                          value={voiceCfg.systemPromptRules || ''}
                          onChange={(e) =>
                            setVoiceCfg({ ...voiceCfg, systemPromptRules: e.target.value })
                          }
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingCfg}
                        className="cses-btn cses-btn-primary"
                      >
                        {savingCfg ? 'Saving...' : 'Save Voice Config'}
                      </button>
                    </form>
                  </div>
                </section>
              )}

              {tab === 'logs' && (
                <section>
                  <h2>Inbound Call Logs</h2>
                  <table className="cses-table">
                    <thead>
                      <tr>
                        <th>Caller</th>
                        <th>Call SID</th>
                        <th>Dept</th>
                        <th>Duration</th>
                        <th>Status</th>
                        <th>Transcript</th>
                      </tr>
                    </thead>
                    <tbody>
                      {callLogs.length === 0 ? (
                        <tr>
                          <td colSpan={6}>No call logs recorded yet.</td>
                        </tr>
                      ) : (
                        callLogs.map((l) => (
                          <tr key={l._id}>
                            <td className="cses-mono">{l.callerNumber}</td>
                            <td className="cses-mono">{l.callSid}</td>
                            <td>{l.departmentDetected}</td>
                            <td>{l.durationSeconds}s</td>
                            <td>
                              <span className="cses-tag">{l.status}</span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="cses-btn"
                                onClick={() => setSelectedLog(l)}
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  {selectedLog && (
                    <div className="cses-box" style={{ marginTop: '14px' }}>
                      <h3>
                        Transcript: <span className="cses-mono">{selectedLog.callSid}</span> (
                        {selectedLog.callerNumber})
                      </h3>
                      <p>{selectedLog.summary}</p>
                      <div className="cses-chat-log" style={{ height: '200px' }}>
                        {(selectedLog.transcript || []).length === 0 ? (
                          <p>No transcript turns recorded.</p>
                        ) : (
                          selectedLog.transcript.map((t, i) => (
                            <div key={i} className="cses-chat-msg cses-mono">
                              <strong>{t.speaker}:</strong> {t.text}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {tab === 'sandbox' && <VoiceSandbox />}
              {tab === 'chat' && <OksChatPanel />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </AppShell>
  );
}
