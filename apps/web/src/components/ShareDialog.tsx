import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  SHOWCASE_NAME_MAX,
  SHOWCASE_TEXT_MAX,
  deleteShowcasePost,
  shareDesign,
  type ShowcasePost,
} from '../lib/api';
import './Dialog.css';
import './ShareDialog.css';

type ShareDialogProps = {
  versionId: string;
  imageUrl: string;
  /** The post for this version, when it is already shared. */
  existing: ShowcasePost | null;
  /** A visitor without an account picks the name the post is signed with. */
  askName: boolean;
  onClose: () => void;
  onChange: (versionId: string, post: ShowcasePost | null) => void;
};

/** Shares a design on the "our customers" page with a few words about it. */
export function ShareDialog({
  versionId,
  imageUrl,
  existing,
  askName,
  onClose,
  onChange,
}: ShareDialogProps) {
  const [text, setText] = useState(existing?.text ?? '');
  const [name, setName] = useState(existing?.authorName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(action: () => Promise<ShowcasePost | null>) {
    setBusy(true);
    setError(null);

    try {
      const post = await action();
      onChange(versionId, post);
      if (post) setDone(true);
      else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'לא הצלחנו לשמור');
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const signature = askName ? name.trim() : undefined;
    void run(async () => (await shareDesign(versionId, text.trim(), signature)).post);
  }

  const tooShort = text.trim().length < 2;

  return (
    <div className="placer" role="dialog" aria-label="שיתוף העיצוב" onClick={onClose}>
      <div className="placer__panel share" onClick={(event) => event.stopPropagation()}>
        <header className="placer__head">
          <h2 className="placer__title">{existing ? 'עריכת השיתוף' : 'שיתוף העיצוב'}</h2>
          <button className="placer__close" type="button" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </header>

        <img className="share__image" src={imageUrl} alt="העיצוב לשיתוף" />

        {done ? (
          <div className="share__done">
            <p>העיצוב שלכם מופיע עכשיו בעמוד הלקוחות שלנו. תודה ששיתפתם!</p>
            <div className="placer__actions">
              <button className="btn btn--ghost" type="button" onClick={onClose}>
                סגירה
              </button>
              <Link className="btn btn--primary" to="/customers">
                לעמוד הלקוחות
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {askName && (
              <>
                <label className="share__label" htmlFor="share-name">
                  השם שיופיע (לא חובה)
                </label>
                <input
                  id="share-name"
                  className="share__text share__name"
                  maxLength={SHOWCASE_NAME_MAX}
                  placeholder="למשל: נועה"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={busy}
                />
              </>
            )}
            <label className="share__label" htmlFor="share-text">
              כמה מילים על העיצוב
            </label>
            <textarea
              id="share-text"
              className="share__text"
              rows={4}
              maxLength={SHOWCASE_TEXT_MAX}
              placeholder="למשל: הכנתי ספל לאבא שלי ליום ההולדת, והוא לא מפסיק לשתות ממנו."
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={busy}
            />
            <p className="share__hint">
              <span>
                {askName
                  ? 'יופיע בעמוד "הלקוחות שלנו" עם השם שכתבתם, או בלי שם.'
                  : 'יופיע בעמוד "הלקוחות שלנו" עם השם הפרטי שלכם בלבד.'}
              </span>
              <span className="share__count">
                {text.length}/{SHOWCASE_TEXT_MAX}
              </span>
            </p>

            {error && (
              <p className="share__error" role="alert">
                {error}
              </p>
            )}

            <div className="placer__actions">
              {existing ? (
                <button
                  className="btn btn--ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => void run(async () => (await deleteShowcasePost(existing.id), null))}
                >
                  הסרה מהעמוד
                </button>
              ) : (
                <button className="btn btn--ghost" type="button" onClick={onClose}>
                  ביטול
                </button>
              )}
              <button className="btn btn--primary" type="submit" disabled={busy || tooShort}>
                {busy ? 'שומר…' : existing ? 'שמירה' : 'פרסום'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
