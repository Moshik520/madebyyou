import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';

/** The product a demo opens on, so a visitor lands straight in the chat. */
const DEMO_PRODUCT = 'ceramic-mug';

type Props = {
  className?: string;
  /** Where to start; defaults to the demo product. */
  to?: string;
  label?: string;
};

/**
 * One click into the design chat, no registration: opens an anonymous chat
 * session and goes to the designer. Meant for someone arriving from the CV.
 */
export function TryDemoButton({
  className = 'btn btn--primary',
  to = `/products/${DEMO_PRODUCT}/design`,
  label = 'נסו את הדמו בלי הרשמה',
}: Props) {
  const { ensureChatSession } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);

    try {
      await ensureChatSession();
      navigate(to);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'לא הצלחנו לפתוח את הדמו');
      setBusy(false);
    }
  }

  return (
    <>
      <button className={className} type="button" onClick={() => void start()} disabled={busy}>
        {busy ? 'פותח…' : label}
      </button>
      {error && (
        <p role="alert" style={{ flexBasis: '100%', margin: 0, color: '#b42318', fontWeight: 600 }}>
          {error}
        </p>
      )}
    </>
  );
}
