import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import LoginPage from './pages/LoginPage';
import StudentPortal from './pages/StudentPortal';
import ExecutivePortal from './pages/ExecutivePortal';
import RoleAdminPage from './pages/RoleAdminPage';

function ProtectedRoute({ children, allowRoles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div>Verifying @kiet.edu session...</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (allowRoles && !allowRoles.includes(user.role)) {
    return <Navigate to="/student" replace />;
  }
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div>Loading unino+e...</div>;
  }

  const defaultHome =
    user?.role === 'executive' || user?.role === 'admin' ? '/executive' : '/student';

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to={defaultHome} replace /> : <LoginPage />}
      />
      <Route path="/role-admin" element={<RoleAdminPage />} />
      <Route
        path="/student"
        element={
          <ProtectedRoute allowRoles={['student', 'executive', 'admin']}>
            <StudentPortal />
          </ProtectedRoute>
        }
      />
      <Route
        path="/executive"
        element={
          <ProtectedRoute allowRoles={['executive', 'admin']}>
            <ExecutivePortal />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowRoles={['executive', 'admin']}>
            <ExecutivePortal />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to={user ? defaultHome : '/login'} replace />} />
    </Routes>
  );
}
