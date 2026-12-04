const KEY = 'signupRef';

/**
 * Remembers where the visitor came from (?ref=cv on the CV link), so it can be
 * saved with the account they open later, even after moving between pages.
 */
export function captureSignupRef(): void {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref && /^[a-z0-9_-]{1,32}$/i.test(ref)) localStorage.setItem(KEY, ref);
  } catch {
    // Storage blocked: the visit simply goes untracked.
  }
}

export function signupRef(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}
