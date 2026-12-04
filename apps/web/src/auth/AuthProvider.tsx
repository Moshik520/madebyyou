import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  adoptGuest,
  ApiError,
  fetchMe,
  login as loginRequest,
  register as registerRequest,
  startGuest,
  type AuthUser,
} from '../lib/api';
import { signupRef } from '../lib/signup-ref';
import { clearToken, getToken, setToken } from '../lib/token';
import { AuthContext, type AuthState } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  // Whoever the stored token belongs to: an account or an anonymous session.
  const [session, setSession] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // On first load: if a token is stored, ask the API who it belongs to.
  // The token may be expired or the account deleted: the server decides.
  useEffect(() => {
    let cancelled = false;

    // Both branches settle asynchronously, so loading is never flipped during
    // the effect body itself — which would cause a cascading render.
    const check = getToken()
      ? fetchMe()
          .then((data) => {
            if (!cancelled) setSession(data.user);
          })
          .catch((err: unknown) => {
            // Only the server saying the token is no good signs the user out.
            // A dropped connection, a server error or a request cancelled by
            // leaving the page says nothing about the token, so it is kept.
            if (err instanceof ApiError && err.status === 401) clearToken();
          })
      : Promise.resolve();

    void check.finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  /** Starts using an account's token, bringing along any anonymous designs. */
  const adopt = useCallback(
    async (token: string, account: AuthUser) => {
      const anonymousToken = session?.isGuest ? getToken() : null;

      setToken(token);
      setSession(account);

      if (anonymousToken) {
        // Best effort: failing to move the designs must not fail the sign-in.
        await adoptGuest(anonymousToken).catch(() => undefined);
      }
    },
    [session],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const data = await loginRequest(email, password);
      await adopt(data.token, data.user);
    },
    [adopt],
  );

  const signUp = useCallback(
    async (email: string, password: string, name?: string) => {
      await registerRequest(email, password, name, signupRef());
      // Registration does not return a token, so sign in right after.
      const data = await loginRequest(email, password);
      await adopt(data.token, data.user);
    },
    [adopt],
  );

  const ensureChatSession = useCallback(async () => {
    if (session) return;
    const data = await startGuest(signupRef());
    setToken(data.token);
    setSession(data.user);
  }, [session]);

  const signOut = useCallback(() => {
    clearToken();
    setSession(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user: session && !session.isGuest ? session : null,
      chatUser: session,
      loading,
      signIn,
      signUp,
      ensureChatSession,
      signOut,
    }),
    [session, loading, signIn, signUp, ensureChatSession, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
