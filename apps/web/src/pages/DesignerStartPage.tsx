import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { createDesignProject } from '../lib/api';

/**
 * Entry point for "start designing". Creates the project, then redirects to a
 * stable /design/:projectId URL so a refresh resumes the same conversation
 * instead of creating a second project. A visitor who is not signed in gets an
 * anonymous chat session first, so the chat works without an account.
 */
export function DesignerStartPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const colorId = searchParams.get('color');
  const { chatUser, loading, ensureChatSession } = useAuth();
  const navigate = useNavigate();

  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (loading || !slug) return;

    // StrictMode runs effects twice in development; this guard keeps us from
    // creating two projects.
    if (started.current) return;
    started.current = true;

    const session = chatUser ? Promise.resolve() : ensureChatSession();

    session
      .then(() => createDesignProject(slug, colorId))
      .then((data) => navigate(`/design/${data.project.id}`, { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'לא הצלחנו לפתוח עיצוב');
      });
  }, [loading, chatUser, ensureChatSession, slug, colorId, navigate]);

  if (loading) return null;

  if (error) {
    return (
      <section className="section">
        <div className="container" style={{ textAlign: 'center' }}>
          <h1 className="section__title">{error}</h1>
          <Link className="btn btn--primary" to="/">
            חזרה לקטלוג
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="container" style={{ textAlign: 'center' }}>
        <p className="section__subtitle" style={{ marginInline: 'auto' }}>
          פותח עיצוב חדש…
        </p>
      </div>
    </section>
  );
}
