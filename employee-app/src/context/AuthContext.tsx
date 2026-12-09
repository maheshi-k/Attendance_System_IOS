import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { loginEmployee } from "../services/auth.service";

import {
  getAuthToken,
  saveAuthSession,
  clearAuthSession,
} from "../utils/authStorage";

import { isTokenExpired, getTokenExpirationTime } from "../utils/jwt";

import { SESSION_EXPIRED_EVENT } from "../utils/authFetch";

type Employee = Record<string, unknown>;

type AuthContextType = {
  isAuthenticated: boolean;
  employee: Employee | null;

  login: (
    email: string,
    password: string,
    rememberMe: boolean,
  ) => Promise<void>;

  logout: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Check existing authentication session
function getInitialAuthSession() {
  const token = getAuthToken();

  if (!token || isTokenExpired(token)) {
    clearAuthSession();

    return {
      isAuthenticated: false,
      employee: null,
    };
  }

  const storedEmployee =
    localStorage.getItem("attendance_employee") ||
    sessionStorage.getItem("attendance_employee");

  if (!storedEmployee) {
    clearAuthSession();

    return {
      isAuthenticated: false,
      employee: null,
    };
  }

  try {
    const employee = JSON.parse(storedEmployee) as Employee;

    if (!employee || typeof employee !== "object" || Array.isArray(employee)) {
      throw new Error("Invalid stored employee");
    }

    return {
      isAuthenticated: true,
      employee,
    };
  } catch {
    clearAuthSession();

    return {
      isAuthenticated: false,
      employee: null,
    };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialSession] = useState(getInitialAuthSession);

  const [isAuthenticated, setIsAuthenticated] = useState(
    initialSession.isAuthenticated,
  );

  const [employee, setEmployee] = useState<Employee | null>(
    initialSession.employee,
  );

  const login = useCallback(
    async (email: string, password: string, rememberMe: boolean) => {
      const authData = await loginEmployee({
        email_1: email.trim(),
        password,
      });

      if (!authData.token || isTokenExpired(authData.token)) {
        throw new Error("Invalid or expired login session.");
      }

      saveAuthSession(
        authData.token,
        authData.employee,
        authData.permissions ?? [],
        rememberMe,
      );

      setEmployee(authData.employee);
      setIsAuthenticated(true);
    },
    [],
  );

  const logout = useCallback(() => {
    clearAuthSession();

    setEmployee(null);
    setIsAuthenticated(false);
  }, []);

  // Handle session expiration reported by authenticated API requests
  useEffect(() => {
    const handleSessionExpired = (event: Event) => {
      const expiredToken = (event as CustomEvent<{ token: string }>).detail
        ?.token;

      if (!expiredToken || getAuthToken() !== expiredToken) {
        return;
      }

      logout();
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);

    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    };
  }, [logout]);

  // Automatically log out when the stored JWT expires
  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    const token = getAuthToken();

    if (!token) {
      logout();
      return;
    }

    const expirationTime = getTokenExpirationTime(token);

    if (expirationTime === null) {
      logout();
      return;
    }

    const checkExpiration = () => {
      // Ignore callbacks from a previous login session
      if (getAuthToken() !== token) {
        return;
      }

      if (isTokenExpired(token)) {
        logout();
      }
    };

    // Check immediately when this effect starts
    checkExpiration();

    const remainingTime = expirationTime - Date.now();

    if (remainingTime <= 0) {
      checkExpiration();
      return;
    }

    // Browser timers cannot reliably handle arbitrarily long delays.
    // Check at least once per minute until the JWT expires.
    const intervalId = window.setInterval(checkExpiration, 60 * 1000);

    // Also check when the employee returns to the browser tab.
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkExpiration();
      }
    };

    window.addEventListener("focus", checkExpiration);

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);

      window.removeEventListener("focus", checkExpiration);

      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isAuthenticated, logout]);

  // Synchronize authentication when localStorage changes in another tab
  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      // Only respond to changes in this application's localStorage.
      if (event.storageArea !== localStorage) {
        return;
      }

      // Ignore unrelated storage changes.
      if (
        event.key !== null &&
        event.key !== "attendance_token" &&
        event.key !== "attendance_employee"
      ) {
        return;
      }

      const token = getAuthToken();

      // Another tab logged out or the stored JWT expired.
      if (!token || isTokenExpired(token)) {
        logout();
      }
    };

    window.addEventListener("storage", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, [logout]);

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        employee,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
