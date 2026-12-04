import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { TryDemoButton } from './TryDemoButton';
import './Hero.css';

export function Hero() {
  const { user } = useAuth();
  // A registered visitor designs from the catalog; the demo is for everyone else.
  const showDemo = !user;

  return (
    <section className="hero" id="home">
      <div className="hero__inner container">
        <div className="hero__text">
          <h1 className="hero__title">
            ברוכים הבאים ל־<span dir="ltr">MadeByYou</span>
          </h1>

          <p className="hero__tagline">הרעיון שלכם, על מוצר שאפשר להחזיק ביד.</p>

          {/* Product names are left out on purpose, so the copy holds as the catalog grows. */}
          <p className="hero__lead">
            מתנה שאין לאף אחד אחר, מוצר עם הלוגו של העסק שלכם, או רעיון שרק מחכה
            שמישהו יוציא אותו לאור. ספרו לצ'אט מה יש לכם בראש, ותוך דקות תראו אותו
            מוכן על המוצר. בלי מעצב, בלי תוכנות, ובלי לדעת לצייר.
          </p>

          <ul className="hero__uses" aria-label="למה זה מתאים">
            <li>מיתוג לעסק שלכם</li>
            <li>מתנה שאי אפשר לקנות בחנות</li>
            <li>רעיון בלי כיוון? נמצא לו אחד</li>
          </ul>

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
