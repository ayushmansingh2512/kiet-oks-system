import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquare, CheckSquare, FolderLock, Users } from 'lucide-react';
import AppShell from '../components/AppShell';
import DocumentCards from '../components/DocumentCards';
import PostCards from '../components/PostCards';
import OksChatPanel from '../components/OksChatPanel';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';

export default function StudentPortal() {
  const { user } = useAuth();
  const [tab, setTab] = useState('chat');

  const [todos, setTodos] = useState([]);
  const [todoTitle, setTodoTitle] = useState('');
  const [todoPriority, setTodoPriority] = useState('medium');

  const [files, setFiles] = useState([]);
  const [fileTitle, setFileTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [posts, setPosts] = useState([]);
  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState('');
  const [postDept, setPostDept] = useState('MCA');
  const [banner, setBanner] = useState('');
  const postTextareaRef = useRef(null);

  const loadTodos = async () => {
    const { data } = await api.get('/student/todos');
    setTodos(data.items || []);
  };
  const loadFiles = async () => {
    const { data } = await api.get('/student/files');
    setFiles(data.files || []);
  };
  const loadPosts = async () => {
    const { data } = await api.get('/student/posts');
    setPosts(data.posts || []);
  };

  useEffect(() => {
    loadTodos().catch(() => { });
    loadFiles().catch(() => { });
    loadPosts().catch(() => { });
  }, []);

  const addTodo = async (e) => {
    e.preventDefault();
    if (!todoTitle.trim()) return;
    await api.post('/student/todos', { title: todoTitle, priority: todoPriority });
    setTodoTitle('');
    loadTodos();
  };

  const toggleTodo = async (item) => {
    await api.patch(`/student/todos/${item._id}`, { completed: !item.completed });
    loadTodos();
  };

  const deleteTodo = async (id) => {
    await api.delete(`/student/todos/${id}`);
    loadTodos();
  };

  const uploadPersonalFile = async (e) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setBanner('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      if (fileTitle.trim()) fd.append('title', fileTitle.trim());
      await api.post('/student/files', fd);
      setFileTitle('');
      setSelectedFile(null);
      setBanner('Personal file uploaded & queued for OKS indexing.');
      loadFiles();
    } catch (err) {
      setBanner(err.response?.data?.error || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const deletePersonalFile = async (id) => {
    await api.delete(`/student/files/${id}`);
    loadFiles();
  };

  const createPost = async (e) => {
    e.preventDefault();
    setBanner('');
    try {
      await api.post('/student/posts', {
        title: postTitle,
        content: postContent,
        department: postDept,
        domainTag: 'culture',
      });
      setPostTitle('');
      setPostContent('');
      if (postTextareaRef.current) {
        postTextareaRef.current.style.height = 'auto';
      }
      setBanner('Community post published & indexed into student_post sub-graph.');
      loadPosts();
    } catch (err) {
      setBanner(err.response?.data?.error || 'Could not publish post.');
    }
  };

  const deletePost = async (id) => {
    setBanner('');
    try {
      await api.delete(`/student/posts/${id}`);
      loadPosts();
    } catch (err) {
      setBanner(err.response?.data?.error || 'Could not delete post.');
    }
  };

  const tabs = [
    { id: 'chat', label: 'OKS Chat', icon: MessageSquare },
    { id: 'todos', label: 'Checklist / To-Dos', icon: CheckSquare },
    { id: 'vault', label: 'Personal Vault', icon: FolderLock },
    { id: 'posts', label: 'Community Posts', icon: Users },
  ];

  return (
    <AppShell title="unino+e" subtitle="Student Portal">
      <div className="cses-layout">
        <aside className="cses-sidebar">
          <div className="cses-sidebar-title">Student Menu</div>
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
              {tab === 'chat' && <OksChatPanel />}

              {tab === 'todos' && (
                <section>
                  <h2>Personal Checklist / To-Dos</h2>
                  <div className="cses-box">
                    <form onSubmit={addTodo} className="cses-form-row" style={{ marginBottom: 0 }}>
                      <input
                        type="text"
                        style={{ flex: 1, minWidth: '200px' }}
                        value={todoTitle}
                        onChange={(e) => setTodoTitle(e.target.value)}
                        placeholder="Add personal checklist item..."
                      />
                      <select value={todoPriority} onChange={(e) => setTodoPriority(e.target.value)}>
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                      <button type="submit" className="cses-btn cses-btn-primary">
                        Add
                      </button>
                    </form>
                  </div>

                  <table className="cses-table">
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}>Done</th>
                        <th>Task</th>
                        <th style={{ width: '90px' }}>Priority</th>
                        <th style={{ width: '80px' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {todos.length === 0 ? (
                        <tr>
                          <td colSpan={4}>No checklist items yet.</td>
                        </tr>
                      ) : (
                        todos.map((item) => (
                          <tr key={item._id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={item.completed}
                                onChange={() => toggleTodo(item)}
                              />
                            </td>
                            <td>{item.completed ? <s>{item.title}</s> : item.title}</td>
                            <td>
                              <span className="cses-tag">{item.priority}</span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="cses-btn cses-btn-danger"
                                onClick={() => deleteTodo(item._id)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>
              )}

              {tab === 'vault' && (
                <section>
                  <h2>Personal Vault (<code>student_personal</code>)</h2>
                  <div className="cses-box">
                    <form onSubmit={uploadPersonalFile} className="cses-form-row" style={{ marginBottom: 0 }}>
                      <input
                        type="text"
                        value={fileTitle}
                        onChange={(e) => setFileTitle(e.target.value)}
                        placeholder="Document title (optional)"
                      />
                      <input
                        type="file"
                        accept=".pdf,.txt,.md,.csv,.json,.docx"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      />
                      <button
                        type="submit"
                        disabled={!selectedFile || uploading}
                        className="cses-btn cses-btn-primary"
                      >
                        {uploading ? 'Uploading...' : 'Upload'}
                      </button>
                    </form>
                  </div>

                  <DocumentCards
                    docs={files}
                    contentBaseUrl="/student/files"
                    onDelete={deletePersonalFile}
                    emptyText="No private files uploaded yet."
                  />
                </section>
              )}

              {tab === 'posts' && (
                <section>
                  <h2>Department Community Posts (<code>student_post</code>)</h2>
                  <div className="cses-box">
                    <form onSubmit={createPost}>
                      <div className="cses-form-row">
                        <input
                          type="text"
                          required
                          minLength={3}
                          style={{ flex: 1, minWidth: '200px' }}
                          value={postTitle}
                          onChange={(e) => setPostTitle(e.target.value)}
                          placeholder="Post title (e.g., MCA Coding Club Timings)"
                        />
                        <select value={postDept} onChange={(e) => setPostDept(e.target.value)}>
                          <option value="MCA">MCA</option>
                          <option value="Admissions">Admissions</option>
                          <option value="General">General</option>
                        </select>
                      </div>
                      <div className="cses-field">
                        <textarea
                          ref={postTextareaRef}
                          required
                          minLength={10}
                          rows={3}
                          className="cses-input-full"
                          style={{ minHeight: '84px', maxHeight: '420px', resize: 'vertical' }}
                          value={postContent}
                          onChange={(e) => {
                            setPostContent(e.target.value);
                            e.target.style.height = 'auto';
                            e.target.style.height = `${Math.min(e.target.scrollHeight, 420)}px`;
                          }}
                          placeholder="Share campus life tips, club schedules, or peer guidance..."
                        />
                      </div>
                      <button type="submit" className="cses-btn cses-btn-primary">
                        Publish Post
                      </button>
                    </form>
                  </div>

                  <PostCards
                    posts={posts}
                    canDelete={(p) =>
                      p.author?._id === user?._id ||
                      ['executive', 'admin'].includes(user?.role)
                    }
                    onDelete={deletePost}
                  />
                </section>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </AppShell>
  );
}
