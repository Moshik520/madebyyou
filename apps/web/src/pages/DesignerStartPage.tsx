import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { TryDemoButton } from '../components/TryDemoButton';
import { createDesignProject } from '../lib/api';

/**
 * Entry point for "start designing". Creates the project, then redirects to a
 * stable /design/:projectId URL so a refresh resumes the same conversation
 * instead of creating a second project.
 */
export function DesignerStartPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const colorId = searchParams.get('color');
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (loading || !user || !slug) return;

    // StrictMode runs effects twice in development — this guard keeps us from
    // creating two projects.
    if (started.current) return;
    started.current = true;

    createDesignProject(slug, colorId)
      .then((data) => navigate(`/design/${data.project.id}`, { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'לא הצלחנו לפתוח עיצוב');
      });
  }, [loading, user, slug, colorId, navigate]);

  if (loading) return null;

  // Signed out: the chat needs an account, and a demo guest account is one click.
  if (!user) {
    const here = location.pathname + location.search;

    return (
      <section className="section">
        <div className="container" style={{ textAlign: 'center' }}>
          <h1 className="section__title">כדי לעצב צריך חשבון</h1>
          <p className="section__subtitle" style={{ marginInline: 'auto' }}>
            אפשר לנסות את הצ'אט מיד כאורח, בלי הרשמה, או להתחבר לחשבון קיים.
          </p>
          <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
            <TryDemoButton to={here} label="נסו כאורח" />
            <Link className="btn btn--ghost" to="/login">
              התחברות
            </Link>
          </div>
        </div>
      </section>
    );
  }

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
