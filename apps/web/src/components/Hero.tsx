import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { TryDemoButton } from './TryDemoButton';
import './Hero.css';

export function Hero() {
  const { user } = useAuth();
  // A registered visitor designs from the catalog; the demo is for everyone else.
  const showDemo = !user || user.isGuest;

  return (
    <section className="hero" id="home">
      <div className="hero__inner container">
        <div className="hero__text">
          <span className="hero__badge">מעוצב על ידך, בעזרת AI</span>

          <h1 className="hero__title">
            ברוכים הבאים ל־<span dir="ltr">MadeByYou</span>
          </h1>

          <p className="hero__lead">
            מתארים לצ'אט את הרעיון, ומקבלים עיצוב אישי על ספל, בקבוק או משטח
            לעכבר. בקלות, במהירות, ובדיוק כמו שדמיינתם.
          </p>

          <div className="hero__actions">
            {/* A design starts from a product, so the main action leads to the catalog. */}
            {showDemo && <TryDemoButton />}
            <Link className={showDemo ? 'btn btn--ghost' : 'btn btn--primary'} to="/#products">
              התחילו לעצב
            </Link>
            <Link className="btn btn--ghost" to="/#how">
              איך זה עובד
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
