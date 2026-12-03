/**
 * Only the first name goes on a public page: never the email, never the
 * surname. A customer who gave no name is shown without one.
 */
export function publicName(name: string | null): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first.slice(0, 30) : null;
}
