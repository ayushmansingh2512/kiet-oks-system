import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { GoogleLogin } from '@react-oauth/google';
import { GraduationCap, ShieldCheck, LogIn, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { saveSession } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('MCA');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { name, email, password, department };
      const { data } = await api.post(endpoint, payload);
      if (data.pendingVerification) {
        setNotice(data.message);
        setMode('login');
      } else {
        saveSession(data.token, data.user);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setError('');
    try {
      const { data } = await api.post('/auth/google', {
        idToken: credentialResponse.credential,
      });
      saveSession(data.token, data.user);
    } catch (err) {
      setError(err.response?.data?.error || 'Google Sign-In failed.');
    }
  };

  return (
    <div>
      <header className="cses-header">
        <div className="cses-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <GraduationCap size={18} />
            <span className="cses-brand">unino+e</span>
            <span className="cses-brand-sub">KIET OKS &amp; AI Voice Platform</span>
          </div>
          <nav className="cses-nav">
            <Link to="/role-admin" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <ShieldCheck size={14} /> Role Admin
            </Link>
          </nav>
        </div>
      </header>

      <motion.div
        className="cses-login-wrap"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
      >
        <div className="cses-box">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <LogIn size={17} /> Sign In
          </h2>
          <div className="cses-notice">
            <strong>@kiet.edu</strong> accounts sign in immediately. <strong>@gmail.com</strong>{' '}
            accounts require Role Admin verification.
          </div>

          {notice && <div className="cses-notice">{notice}</div>}
          {error && <div className="cses-error">{error}</div>}

          <div style={{ marginBottom: '12px' }}>
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => setError('Google Sign-In was cancelled or failed.')}
            />
          </div>

          <div className="cses-form-row">
            <button
              type="button"
              className={`cses-btn ${mode === 'login' ? 'cses-btn-primary' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              Login
            </button>
            <button
              type="button"
              className={`cses-btn ${mode === 'register' ? 'cses-btn-primary' : ''}`}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {mode === 'register' && (
              <div className="cses-field">
                <label>Full Name</label>
                <input
                  type="text"
                  className="cses-input-full"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ayushman Singh"
                />
              </div>
            )}

            <div className="cses-field">
              <label>KIET Email</label>
              <input
                type="email"
                className="cses-input-full"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@kiet.edu"
              />
            </div>

            <div className="cses-field">
              <label>Password</label>
              <input
                type="password"
                className="cses-input-full"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {mode === 'register' && (
              <div className="cses-field">
                <label>Department</label>
                <select
                  className="cses-input-full"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                >
                  <option value="MCA">MCA</option>
                  <option value="Admissions">Admissions</option>
                  <option value="General">General</option>
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="cses-btn cses-btn-primary cses-input-full"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              {mode === 'login' ? <LogIn size={14} /> : <UserPlus size={14} />}
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create @kiet.edu Account'}
            </button>
          </form>
        </div>
      </motion.div>
    </div>
  );
}
