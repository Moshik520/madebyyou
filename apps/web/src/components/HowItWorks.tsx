import './HowItWorks.css';

const steps = [
  {
    image: '/how/1-product.webp',
    title: 'בוחרים מוצר וצבע',
    text: 'ספל, בקבוק, משטח לעכבר ועוד. לוחצים "התחילו לעצב" ונכנסים לצ׳אט.',
  },
  {
    image: '/how/2-idea.webp',
    title: 'מספרים את הרעיון',
    text: 'כותבים במילים שלכם מה רוצים ולמי. הצ׳אט מסכם ומציע איך להתחיל: מאפס, מתמונה שלכם או רק טקסט.',
  },
  {
    image: '/how/3-sketch.webp',
    title: 'מקבלים סקיצה על המוצר',
    text: 'תוך כמה שניות העיצוב מופיע על המוצר עצמו, כך שרואים בדיוק איך הוא ייראה.',
  },
  {
    image: '/how/4-editor.webp',
    title: 'עורכים ומוסיפים טקסט',
    text: 'בעורך מזיזים ומגדילים את העיצוב, ומוסיפים טקסט עם פונט, צבע ואפקט לבחירתכם.',
  },
  {
    image: '/how/5-upgrades.webp',
    title: 'בוחרים שדרוג',
    text: 'רוצים יותר? הצ׳אט מציע שלושה שדרוגים עם מסגרת, אפקט וסגנון לטקסט.',
  },
  {
    image: '/how/6-order.webp',
    title: 'מוסיפים לעגלה',
    text: 'כל גרסה נשמרת בשיחה. כשהעיצוב מוכן, מוסיפים לעגלה ומזמינים.',
  },
];

export function HowItWorks() {
  return (
    <section className="how section" id="how">
      <div className="container">
        <h2 className="section__title">איך זה עובד?</h2>
        <p className="section__subtitle">
          שיחה אחת, מהרעיון שבראש ועד מוצר שמגיע אליכם הביתה.
        </p>

        <ol className="how__grid">
          {steps.map((step, i) => (
            <li className="how__card" key={step.image}>
              {/* The screenshot sits in a browser-window frame, so it reads
                  as a picture of the app rather than part of the card. */}
              <div className="how__shot">
                <div className="how__window">
                  <div className="how__bar" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <img
                    className="how__image"
                    src={step.image}
                    alt=""
                    width={1100}
                    height={500}
                    loading="lazy"
                  />
                </div>
              </div>
              <div className="how__body">
                <span className="how__number">{i + 1}</span>
                <h3 className="how__title">{step.title}</h3>
                <p className="how__text">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
