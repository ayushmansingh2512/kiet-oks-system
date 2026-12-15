import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { GraduationCap, LogOut, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function AppShell({ title, subtitle, children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  const isPrivileged = user?.role === 'executive' || user?.role === 'admin';
  const onAdminRoute =
    location.pathname.startsWith('/executive') || location.pathname.startsWith('/admin');

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const initials = (user?.name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const handleTogglePortal = () => {
    const target = onAdminRoute ? '/student' : '/executive';
    navigate(target);
    setOpen(false);
  };

  return (
    <div>
      <header className="cses-header">
        <div className="cses-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <GraduationCap size={18} />
            <span className="cses-brand">{title}</span>
          </div>

          <nav className="cses-nav">
            <div className="cses-profile-wrap" ref={menuRef}>
              <motion.button
                type="button"
                className="cses-nav-circle"
                title="Profile"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.94 }}
                onClick={() => setOpen((v) => !v)}
              >
                {user?.avatar ? (
                  <img src={user.avatar} alt={user.name} className="cses-profile-img" />
                ) : (
                  <span>{initials || <UserIcon size={15} />}</span>
                )}
              </motion.button>

              <AnimatePresence>
                {open && (
                  <motion.div
                    className="cses-glass-menu-top"
                    initial={{ opacity: 0, y: -10, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                  >
                    <div className="cses-glass-head">
                      <div style={{ fontWeight: 800, fontSize: '14px' }}>{user?.name}</div>
                      <div className="cses-mono" style={{ fontSize: '11.5px', color: '#3f3f46' }}>
                        {user?.email}
                      </div>
                    </div>

                    <div className="cses-profile-meta">
                      <div>
                        <span>Role</span>
                        <span className="cses-tag">{user?.role}</span>
                      </div>
                      <div>
                        <span>Department</span>
                        <span className="cses-tag">{user?.department}</span>
                      </div>
                      <div>
                        <span>Status</span>
                        <span className="cses-stamp-ok">
                          {user?.isVerified === false ? 'Pending' : 'Verified'}
                        </span>
                      </div>
                    </div>

                    {isPrivileged && (
                      <div className="cses-glass-switch">
                        <div className="cses-switch-row">
                          <span style={{ fontSize: '12px', fontWeight: 700 }}>
                            {onAdminRoute ? 'Admin View' : 'Student View'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={onAdminRoute}
                            onClick={handleTogglePortal}
                            className={`cses-pill-toggle ${onAdminRoute ? 'is-admin' : 'is-student'}`}
                            title="Switch between Student and Admin portal"
                          >
                            <motion.span
                              className="cses-pill-thumb"
                              layout
                              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                            >
                              {onAdminRoute ? <Shield size={13} /> : <GraduationCap size={13} />}
                            </motion.span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="cses-glass-foot">
                      <button
                        type="button"
                        className="cses-btn cses-btn-danger cses-input-full"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                        onClick={logout}
                      >
                        <LogOut size={13} /> Sign Out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </nav>
        </div>
      </header>

      <main className="cses-container">{children}</main>
    </div>
  );
}
