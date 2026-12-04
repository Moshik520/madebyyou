import { createContext } from 'react';
import type { AuthUser } from '../lib/api';

export type AuthState = {
  /** The signed-in account. Null for a visitor, even one chatting anonymously. */
  user: AuthUser | null;
  /**
   * Whoever the design chat runs as: the account, or an anonymous session
   * opened for a visitor who started designing without signing in.
   */
  chatUser: AuthUser | null;
  /** true until the stored token has been checked against the API */
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name?: string) => Promise<void>;
  /** Opens an anonymous chat session unless there already is one. */
  ensureChatSession: () => Promise<void>;
  signOut: () => void;
};

export const AuthContext = createContext<AuthState | null>(null);
