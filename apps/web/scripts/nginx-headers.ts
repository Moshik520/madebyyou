/**
 * Prints security-headers.ts as nginx `add_header` lines. Run when the web
 * image is built: node scripts/nginx-headers.ts > security-headers.conf
 */
import { securityHeaders } from '../security-headers.ts';

for (const [name, value] of Object.entries(securityHeaders)) {
  if (value.includes('"')) throw new Error(`${name} contains a double quote`);
  // `always`: also on redirects and errors, not only 2xx responses.
  console.log(`add_header ${name} "${value}" always;`);
}
