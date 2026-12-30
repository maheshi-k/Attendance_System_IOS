import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { ToastContainer } from "react-toastify";
import { useCallback } from "react";
import { useAuth } from "./context/AuthContext";
import "react-toastify/dist/ReactToastify.css";

import LoginPage from "./components/auth/LoginPage";
// import ForgotPasswordPage from "./components/auth/ForgotPasswordPage";
import ForgotPasswordSuportPage from "./components/auth/ForgotPwSupport";
import ResetPasswordPage from "./components/auth/ResetPasswordPage";
import HomePage from "./components/home/HomePage";
import AttendanceHistory from "./pages/AttendanceHistory";
import LeavePage from "./pages/LeavePage";
import ProfilePage from "./pages/ProfilePage";
import NotFound from "./pages/NotFound";
import EmployeeLayout from "./layouts/EmployeeLayout";
import AttendanceScan from "./pages/AttendanceScan";

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, logout } = useAuth();

  const handleLogout = useCallback(() => {
    logout();

    navigate("/login", {
      replace: true,
    });
  }, [logout, navigate]);

  return (
    <>
      <Routes>
        {/* Login */}
        <Route
          path="/login"
          element={
            isAuthenticated ? (
              <Navigate
                to={new URLSearchParams(location.search).get("returnTo") || "/"}
                replace
              />
            ) : (
              <LoginPage />
            )
          }
        />
        <Route path="/forgot-password" element={<ForgotPasswordSuportPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        <Route path="/attendance/scan" element={<AttendanceScan />} />

        {/* Authenticated pages */}
        {isAuthenticated && (
          <Route element={<EmployeeLayout onLogout={handleLogout} />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/attendance-history" element={<AttendanceHistory />} />
            <Route path="/leave" element={<LeavePage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
        )}

        {/* Unauthenticated users trying to access app */}
        {!isAuthenticated && (
          <Route path="*" element={<Navigate to="/login" replace />} />
        )}

        {/* Authenticated 404 */}
        {isAuthenticated && <Route path="*" element={<NotFound />} />}
      </Routes>

      <ToastContainer position="bottom-right" autoClose={3000} />
    </>
  );
}

export default App;
