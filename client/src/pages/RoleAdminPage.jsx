import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShieldCheck, Lock, Unlock, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';

export default function RoleAdminPage() {
  const [password, setPassword] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [users, setUsers] = useState([]);
  const [edits, setEdits] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const loadUsers = async (pwd) => {
    const { data } = await api.get('/admin-panel/users', {
      headers: { 'x-admin-password': pwd },
    });
    const list = data.users || [];
    setUsers(list);
    const map = {};
    for (const u of list) {
      map[u._id] = {
        role: u.role,
        department: u.department,
        isActive: u.isActive,
        isVerified: u.isVerified !== false,
      };
    }
    setEdits(map);
  };

  const handleUnlock = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await api.post('/admin-panel/verify', { password });
      await loadUsers(password);
      setUnlocked(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Invalid password.');
    } finally {
      setLoading(false);
    }
  };

  const handleFieldChange = (id, field, value) => {
    setEdits((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  };

  const handleSaveUser = async (id) => {
    setError('');
    setNotice('');
    try {
      const payload = edits[id];
      const { data } = await api.patch(`/admin-panel/users/${id}`, payload, {
        headers: { 'x-admin-password': password },
      });
      setUsers((prev) => prev.map((u) => (u._id === id ? data.user : u)));
      setNotice(
        `Updated ${data.user.email} -> role: ${data.user.role}, department: ${data.user.department}, verified: ${data.user.isVerified}`
      );
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update user.');
    }
  };

  const handleLock = () => {
    setUnlocked(false);
    setPassword('');
    setUsers([]);
    setEdits({});
    setNotice('');
    setError('');
  };

  return (
    <div>
      <header className="cses-header">
        <div className="cses-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={18} />
            <span className="cses-brand">unino+e</span>
            <span className="cses-brand-sub">Role &amp; Access Admin</span>
          </div>
          <nav className="cses-nav">
            <Link to="/login" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <ArrowLeft size={13} /> Back to Login
            </Link>
            {unlocked && (
              <button
                type="button"
                className="cses-btn"
                onClick={handleLock}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <Lock size={13} /> Lock
              </button>
            )}
          </nav>
        </div>
      </header>

      {!unlocked ? (
        <div className="cses-login-wrap">
          <div className="cses-box">
            <h2>Admin Role Manager</h2>
            <p>Enter the admin password to manage user roles and departments.</p>
            {error && <div className="cses-error">{error}</div>}
            <form onSubmit={handleUnlock}>
              <div className="cses-field">
                <label>Admin Password</label>
                <input
                  type="password"
                  className="cses-input-full"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="cses-btn cses-btn-primary cses-input-full"
              >
                {loading ? 'Verifying...' : 'Unlock'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <motion.main
          className="cses-container cses-content"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
        >
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Unlock size={17} /> Registered Users ({users.length})
          </h2>
          {error && <div className="cses-error">{error}</div>}
          {notice && <div className="cses-notice">{notice}</div>}

          <table className="cses-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Department</th>
                <th>Verified</th>
                <th>Active</th>
                <th style={{ width: '90px' }}>Save</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr>
                  <td colSpan={7}>No registered users yet.</td>
                </tr>
              ) : (
                users.map((u) => {
                  const row = edits[u._id] || {
                    role: u.role,
                    department: u.department,
                    isActive: u.isActive,
                    isVerified: u.isVerified !== false,
                  };
                  return (
                    <tr key={u._id}>
                      <td>{u.name}</td>
                      <td className="cses-mono">{u.email}</td>
                      <td>
                        <select
                          value={row.role}
                          onChange={(e) => handleFieldChange(u._id, 'role', e.target.value)}
                        >
                          <option value="student">student</option>
                          <option value="executive">executive</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={row.department}
                          onChange={(e) => handleFieldChange(u._id, 'department', e.target.value)}
                        >
                          <option value="MCA">MCA</option>
                          <option value="Admissions">Admissions</option>
                          <option value="General">General</option>
                        </select>
                      </td>
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            checked={Boolean(row.isVerified)}
                            onChange={(e) =>
                              handleFieldChange(u._id, 'isVerified', e.target.checked)
                            }
                          />{' '}
                          <span className="cses-tag">
                            {row.isVerified ? 'Verified' : 'Pending'}
                          </span>
                        </label>
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={Boolean(row.isActive)}
                          onChange={(e) => handleFieldChange(u._id, 'isActive', e.target.checked)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="cses-btn cses-btn-primary"
                          onClick={() => handleSaveUser(u._id)}
                        >
                          Save
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </motion.main>
      )}
    </div>
  );
}
