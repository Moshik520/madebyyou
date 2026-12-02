import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useCart } from '../cart/useCart';
import { BriefCard } from '../components/BriefCard';
import { PlacementEditor } from '../components/PlacementEditor';
import { TextEditor } from '../components/TextEditor';
import {
  attachSource,
  chooseMode,
  chooseSourceAction,
  fetchConversation,
  fetchDesignProject,
  placeDesignVersion,
  requestUpgrades,
  saveTextLayers,
  selectUpgrade,
  sendAgentMessage,
  uploadImage,
  type AgentTurn,
  type ChatUpdate,
  type Conversation,
  type DesignMode,
  type DesignProject,
  type DesignVersion,
  type Placement,
  type SourceAction,
  type TextLayer,
} from '../lib/api';
import './DesignerPage.css';

/**
 * Moving, editing text or picking an upgrade creates a new version derived from
 * the old one rather than changing it. A chat bubble should still show the
 * current state, so it follows the lineage forward to the newest descendant.
 */
function buildLatestByAncestor(versions: DesignVersion[]): Map<string, DesignVersion> {
  const childOf = new Map<string, DesignVersion>();

  for (const version of versions) {
    if (version.derivedFromVersionId) childOf.set(version.derivedFromVersionId, version);
  }

  const latest = new Map<string, DesignVersion>();

  for (const version of versions) {
    let current = version;
    while (childOf.has(current.id)) current = childOf.get(current.id)!;
    latest.set(version.id, current);
  }

  return latest;
}

const OPENING_LINE =
  'היי! ספרו לי קצת על הרעיון: מה מטרת העיצוב, ואיך הייתם מדמיינים אותו?';

type Phase = 'intake' | 'mode' | 'upload' | 'sourceAction' | 'chat' | 'done';

/** Where the conversation stands decides what the page offers next. */
function phaseOf(c: Conversation): Phase {
  if (!c.purpose) return 'intake';
  if (!c.mode) return 'mode';
  if (c.mode === 'UPLOAD' && !c.sourceImage) return 'upload';
  if (c.mode === 'UPLOAD' && !c.brief.artworkSource) return 'sourceAction';
  if (c.mode === 'GENERATE' || c.brief.artworkSource === 'UPLOAD_TRANSFORM') return 'chat';
  return 'done';
}

const MODE_BUTTONS: { mode: DesignMode; label: string }[] = [
  { mode: 'GENERATE', label: 'ליצור מאפס' },
  { mode: 'UPLOAD', label: 'להעלות תמונה שלי' },
  { mode: 'TEXT', label: 'רק טקסט' },
];

const SOURCE_BUTTONS: { action: SourceAction; label: string }[] = [
  { action: 'TRANSFORM', label: 'לשנות את התמונה' },
  { action: 'TEXT', label: 'להוסיף טקסט' },
  { action: 'AS_IS', label: 'כמו שהיא' },
];

export function DesignerPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user, loading } = useAuth();
  const { addItem, busy: cartBusy } = useCart();
  const navigate = useNavigate();

  const [project, setProject] = useState<DesignProject | null>(null);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [turn, setTurn] = useState<AgentTurn | null>(null);
  const [mentionsImage, setMentionsImage] = useState(false);

  const [placing, setPlacing] = useState<DesignVersion | null>(null);
  const [texting, setTexting] = useState<DesignVersion | null>(null);
  const [saving, setSaving] = useState(false);

  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pendingMode = useRef<Promise<unknown> | null>(null);

  const canUseChat = Boolean(user?.aiAccess);

  const latestByAncestor = useMemo(
    () => buildLatestByAncestor(conv?.versions ?? []),
    [conv?.versions],
  );

  const versionById = useMemo(
    () => new Map((conv?.versions ?? []).map((v) => [v.id, v])),
    [conv?.versions],
  );

  useEffect(() => {
    if (!projectId || loading || !user?.aiAccess) return;

    let cancelled = false;

    Promise.all([fetchDesignProject(projectId), fetchConversation(projectId)])
      .then(([p, c]) => {
        if (cancelled) return;
        setProject(p.project);
        setConv(c);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'לא הצלחנו לטעון את העיצוב');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, loading, user?.aiAccess]);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conv?.messages.length, busy]);

  /** Runs one server action, then renders whatever state the server returned. */
  async function act(
    label: string,
    action: () => Promise<ChatUpdate | Conversation>,
    options: { offerUpgrades?: boolean } = {},
  ): Promise<ChatUpdate | null> {
    if (!projectId) return null;

    setBusy(label);
    setError(null);

    try {
      const before = conv?.versions.length ?? 0;
      const data = (await action()) as ChatUpdate;

      setConv(data);
      setTurn(data.turn ?? null);
      if (data.mentionsImage !== undefined) setMentionsImage(data.mentionsImage);

      if (data.openTextEditorFor) {
        const version = data.versions.find((v) => v.id === data.openTextEditorFor);
        if (version) setTexting(version);
      }

      // A brand-new design gets three upgrade offers right away, while the
      // per-design allowance lasts.
      const fresh = data.versions.length > before ? data.versions.at(-1) : undefined;

      if (
        options.offerUpgrades &&
        fresh &&
        !fresh.derivedFromVersionId &&
        fresh.artworkUrl &&
        !data.openTextEditorFor &&
        data.upgradeRoundsLeft > 0
      ) {
        void act('upgrades', () => requestUpgrades(projectId, fresh.id));
      }

      return data;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'משהו השתבש. אפשר לנסות שוב.');
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function send(content: string) {
    const text = content.trim();
    if (!projectId || !text || busy) return;

    setDraft('');
    const result = await act('send', () => sendAgentMessage(projectId, text), {
      offerUpgrades: true,
    });
    if (!result) setDraft(text);
  }

  function handleMode(mode: DesignMode) {
    if (!projectId) return;

    // The file picker opens straight from the click, while the browser still
    // counts it as the user's gesture; the server catches up in the meantime.
    if (mode === 'UPLOAD') fileRef.current?.click();

    pendingMode.current = act('mode', () => chooseMode(projectId, mode), {
      offerUpgrades: true,
    });
  }

  async function handleFile(file: File | undefined) {
    if (!file || !projectId) return;

    setBusy('upload');
    setError(null);

    try {
      await pendingMode.current;
      const { asset } = await uploadImage(file);
      await act('upload', () => attachSource(projectId, asset.id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'העלאת התמונה נכשלה');
      setBusy(null);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handlePlace(placement: Placement) {
    if (!projectId || !placing) return;

    setSaving(true);
    const ok = await act('place', () => placeDesignVersion(projectId, placing.id, placement));
    setSaving(false);
    if (ok) setPlacing(null);
  }

  async function handleText(layers: TextLayer[]) {
    if (!projectId || !texting) return;

    setSaving(true);
    const ok = await act('text', () => saveTextLayers(projectId, texting.id, layers));
    setSaving(false);
    if (ok) setTexting(null);
  }

  async function handleAddToCart(version: DesignVersion) {
    if (!project) return;

    try {
      await addItem(project.product.slug, 1, version.id);
      navigate('/cart');
    } catch {
      /* the cart provider already surfaced the error */
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  if (loading) return null;

  if (!user) return <Navigate to="/login" replace />;

  const newChat = project ? (
    <Link className="chat__new" to={`/products/${project.product.slug}/design`}>
      צ'אט חדש
    </Link>
  ) : null;

  if (!canUseChat) {
    return (
      <section className="designer-chat">
        <div className="container">
          <div className="chat chat--closed" role="note">
            <h1 className="chat__title">סוכן העיצוב</h1>
            <p>הצ'אט פתוח כרגע לחשבונות מאושרים בלבד.</p>
            <Link className="btn btn--primary" to="/">
              חזרה לקטלוג
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (error && !conv) {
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

  const phase = conv ? phaseOf(conv) : 'intake';
  const showComposer = phase === 'intake' || phase === 'chat';
  const working = busy !== null;

  return (
    <section className="designer-chat">
      <div className="container">
        <nav className="product-page__crumbs" aria-label="ניווט משני">
          <Link to="/">דף הבית</Link>
          <span aria-hidden="true">›</span>
          {project ? (
            <Link to={`/products/${project.product.slug}`}>{project.product.name}</Link>
          ) : (
            <span>מוצר</span>
          )}
          <span aria-hidden="true">›</span>
          <span>עיצוב</span>
        </nav>

        <div className="designer-chat__layout">
          <div className="chat">
            <header className="chat__head">
              {project && (
                <img className="chat__thumb" src={project.product.imageUrl} alt={project.product.name} />
              )}
              <div>
                <h1 className="chat__title">סוכן העיצוב</h1>
                <p className="chat__subtitle">{project ? project.product.name : 'טוען…'}</p>
              </div>
              {newChat}
            </header>

            <div className="chat__messages">
              <div className="bubble bubble--agent">{OPENING_LINE}</div>

              {conv?.messages.map((message) => {
                const base = message.designVersionId
                  ? versionById.get(message.designVersionId)
                  : undefined;
                const version = base ? latestByAncestor.get(base.id) : undefined;
                const round = message.upgradeRoundId
                  ? conv.upgradeRounds.find((r) => r.id === message.upgradeRoundId)
                  : undefined;

                return (
                  <div
                    className={message.role === 'USER' ? 'bubble bubble--user' : 'bubble bubble--agent'}
                    key={message.id}
                  >
                    {message.content}

                    {version?.mockupUrl && (
                      <figure className="bubble__design">
                        <img
                          src={version.mockupUrl}
                          alt={`גרסה ${version.versionNumber}`}
                          loading="lazy"
                        />
                        <figcaption>
                          <span>
                            גרסה {version.versionNumber}
                            {version.printUrl && (
                              <>
                                {' · '}
                                <a href={version.printUrl} target="_blank" rel="noreferrer">
                                  קובץ ההדפסה
                                </a>
                              </>
                            )}
                          </span>

                          <span className="bubble__buttons">
                            {version.artworkUrl && (
                              <button
                                className="bubble__place"
                                type="button"
                                disabled={working}
                                onClick={() => setPlacing(version)}
                              >
                                מיקום וגודל
                              </button>
                            )}
                            <button
                              className="bubble__place"
                              type="button"
                              disabled={working}
                              onClick={() => setTexting(version)}
                            >
                              טקסט
                            </button>
                            {conv.upgradeRoundsLeft > 0 && (
                              <button
                                className="bubble__place"
                                type="button"
                                disabled={working}
                                onClick={() =>
                                  void act('upgrades', () => requestUpgrades(projectId!, version.id))
                                }
                              >
                                הצעות שדרוג
                              </button>
                            )}
                            <button
                              className="bubble__cart"
                              type="button"
                              disabled={cartBusy}
                              onClick={() => void handleAddToCart(version)}
                            >
                              {cartBusy ? 'מוסיף…' : 'הוספה לעגלה'}
                            </button>
                          </span>
                        </figcaption>
                      </figure>
                    )}

                    {round && (
                      <div className="bubble__upgrades">
                        {round.previews.map((preview) => (
                          <button
                            key={preview.id}
                            type="button"
                            className="upgrade"
                            disabled={working}
                            onClick={() =>
                              void act('select', () => selectUpgrade(projectId!, preview.id))
                            }
                          >
                            <img src={preview.mockupUrl} alt={preview.label} loading="lazy" />
                            <span>{preview.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {working && (
                <div className="bubble bubble--agent bubble--typing" aria-label="עובד על זה">
                  {busy === 'upgrades' ? (
                    <span className="bubble__status">מכין שלוש הצעות שדרוג…</span>
                  ) : (
                    <>
                      <span />
                      <span />
                      <span />
                    </>
                  )}
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {error && conv && (
              <div className="chat__error" role="alert">
                {error}
              </div>
            )}

            {phase === 'mode' && (
              <div className="chat__choices" role="group" aria-label="איך מתחילים">
                {MODE_BUTTONS.map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    className={mode === 'UPLOAD' && mentionsImage ? 'choice is-suggested' : 'choice'}
                    disabled={working}
                    onClick={() => handleMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {phase === 'upload' && (
              <div className="chat__choices">
                <button
                  type="button"
                  className="choice is-suggested"
                  disabled={working}
                  onClick={() => fileRef.current?.click()}
                >
                  {busy === 'upload' ? 'מעלה…' : 'בחירת תמונה'}
                </button>
              </div>
            )}

            {phase === 'sourceAction' && (
              <div className="chat__choices" role="group" aria-label="מה לעשות עם התמונה">
                {SOURCE_BUTTONS.map(({ action, label }) => (
                  <button
                    key={action}
                    type="button"
                    className="choice"
                    disabled={working}
                    onClick={() =>
                      void act('source', () => chooseSourceAction(projectId!, action), {
                        offerUpgrades: action === 'AS_IS',
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {phase === 'chat' && turn && turn.quickReplies.length > 0 && !working && (
              <div className="chat__quick">
                {turn.quickReplies.map((reply) => (
                  <button className="quick-reply" type="button" key={reply} onClick={() => void send(reply)}>
                    {reply}
                  </button>
                ))}
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />

            {showComposer && (
              <form className="chat__composer" onSubmit={handleSubmit}>
                <input
                  id="chat-message"
                  className="chat__input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={phase === 'intake' ? 'ספרו על הרעיון…' : 'כתבו מה תרצו על המוצר…'}
                  aria-label="הודעה"
                  disabled={working}
                  autoFocus
                />
                <button className="chat__send" type="submit" disabled={working || draft.trim().length === 0}>
                  {busy === 'send' ? '…' : 'שליחה'}
                </button>
              </form>
            )}
          </div>

          <BriefCard brief={conv?.brief ?? emptyBrief} purpose={conv?.purpose ?? null} />
        </div>
      </div>

      {placing && project && placing.artworkUrl && (
        <PlacementEditor
          productImageUrl={project.product.imageUrl}
          printArea={project.product.printArea}
          artworkUrl={placing.artworkUrl}
          initial={placing.placement}
          busy={saving}
          onCancel={() => setPlacing(null)}
          onSave={(placement) => void handlePlace(placement)}
        />
      )}

      {texting && project && conv && (
        <TextEditor
          productImageUrl={project.product.imageUrl}
          printArea={project.product.printArea}
          artworkUrl={texting.artworkUrl}
          placement={texting.placement}
          initialLayers={texting.textLayers}
          fontOptions={conv.fontOptions}
          busy={saving}
          onCancel={() => setTexting(null)}
          onSave={(layers) => void handleText(layers)}
        />
      )}
    </section>
  );
}

const emptyBrief = {
  artworkSource: null,
  subject: null,
  style: null,
  colorPalette: [],
  mood: null,
  negative: null,
};
