import React, { createContext, useContext, useEffect, useState } from 'react';
import { authApi, getStoredToken, setStoredToken } from '../services/api';
import type {
  EmailVerificationPayload,
  EmailVerificationResponse,
  LoginPayload,
  RegisterPayload,
  UserProfileUpdatePayload,
  User,
} from '../types/api';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<EmailVerificationResponse>;
  verifyEmail: (payload: EmailVerificationPayload) => Promise<void>;
  updateProfile: (payload: UserProfileUpdatePayload) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const bootstrap = async () => {
      const existing = getStoredToken();
      if (!existing) {
        setIsLoading(false);
        return;
      }
      try {
        const profile = await authApi.me();
        setUser(profile);
        setToken(existing);
      } catch {
        setStoredToken(null);
        setToken(null);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    bootstrap();
  }, []);

  const login = async (payload: LoginPayload) => {
    const res = await authApi.login(payload);
    setStoredToken(res.access_token);
    setToken(res.access_token);
    setUser(res.user);
  };

  const register = async (payload: RegisterPayload) => authApi.register(payload);

  const verifyEmail = async (payload: EmailVerificationPayload) => {
    const res = await authApi.verifyEmail(payload);
    setStoredToken(res.access_token);
    setToken(res.access_token);
    setUser(res.user);
  };

  const updateProfile = async (payload: UserProfileUpdatePayload) => {
    const updatedUser = await authApi.updateProfile(payload);
    setUser(updatedUser);
    return updatedUser;
  };

  const logout = async () => {
    try {
      if (getStoredToken()) {
        await authApi.logout();
      }
    } catch {
      // Stateless JWT logout; clear client token regardless
    } finally {
      setStoredToken(null);
      setToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: Boolean(token && user),
        login,
        register,
        verifyEmail,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
