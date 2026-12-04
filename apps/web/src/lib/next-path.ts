/**
 * Where to go after signing in, from ?next=. Only a path on this site is
 * accepted, so a crafted link cannot send someone to another domain.
 */
export function nextPath(search: string): string {
  const next = new URLSearchParams(search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}
