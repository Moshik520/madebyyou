import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useCart } from '../cart/useCart';
import { ColorSwatches } from '../components/ColorSwatches';
import { DesignEditor } from '../components/DesignEditor';
import { ShareDialog } from '../components/ShareDialog';
import '../components/Dialog.css';
import {
  ApiError,
  attachSource,
  chooseMode,
  chooseProductColor,
  chooseSourceAction,
  fetchConversation,
  fetchDesignProject,
  fetchMyShowcase,
  projectPhoto,
  requestUpgrades,
  returnToVersion,
  saveDesignEdit,
  selectUpgrade,
  sendAgentMessage,
  uploadImage,
  type AgentTurn,
  type ChatUpdate,
  type Conversation,
  type DesignMode,
  type DesignProject,
  type DesignVersion,
  type ShowcasePost,
  type Placement,
  type SourceAction,
  type TextLayer,
  type UpgradeRound,
} from '../lib/api';

type UpgradePreview = UpgradeRound['previews'][number];
import './DesignerPage.css';

/** The server's answer when this design is already busy with a model request. */
function isStillWorking(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'PROJECT_BUSY';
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
  const { user, chatUser, loading } = useAuth();
  const { addItem, busy: cartBusy } = useCart();
  const navigate = useNavigate();

  const [project, setProject] = useState<DesignProject | null>(null);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [turn, setTurn] = useState<AgentTurn | null>(null);
  const [mentionsImage, setMentionsImage] = useState(false);

  const [editing, setEditing] = useState<DesignVersion | null>(null);
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState<UpgradePreview | null>(null);
  const [sharing, setSharing] = useState<DesignVersion | null>(null);
  // The customer's shared posts by version, so a shared version offers editing.
  const [shared, setShared] = useState<Map<string, ShowcasePost>>(new Map());

  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pendingMode = useRef<Promise<unknown> | null>(null);

  const versionById = useMemo(
    () => new Map((conv?.versions ?? []).map((v) => [v.id, v])),
    [conv?.versions],
  );

  useEffect(() => {
    if (!projectId || loading || !chatUser) return;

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
  }, [projectId, loading, chatUser]);

  useEffect(() => {
    if (!chatUser) return;
    let cancelled = false;

    fetchMyShowcase()
      .then((data) => {
        if (!cancelled) setShared(new Map(data.posts.map((p) => [p.designVersionId, p])));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [chatUser]);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conv?.messages.length, busy]);

  /** Runs one server action, then renders whatever state the server returned. */
  async function act(
    label: string,
    action: () => Promise<ChatUpdate | Conversation>,
  ): Promise<ChatUpdate | null> {
    if (!projectId) return null;

    setBusy(label);
    setError(null);

    try {
      const data = (await action()) as ChatUpdate;

      setConv(data);
      setTurn(data.turn ?? null);
      if (data.mentionsImage !== undefined) setMentionsImage(data.mentionsImage);

      if (data.openTextEditorFor) {
        const version = data.versions.find((v) => v.id === data.openTextEditorFor);
        if (version) setEditing(version);
      }

      setBusy(null);
      return data;
    } catch (err: unknown) {
      // A repeat of a request that is still running (a double click, another
      // tab). The first one will update the page, so this one is dropped quietly
      // and leaves the busy state alone.
      if (isStillWorking(err)) return null;

      setError(err instanceof Error ? err.message : 'משהו השתבש. אפשר לנסות שוב.');
      setBusy(null);
      return null;
    }
  }

  async function send(content: string) {
    const text = content.trim();
    if (!projectId || !text || busy) return;

    setDraft('');
    const result = await act('send', () => sendAgentMessage(projectId, text));
    if (!result) setDraft(text);
  }

  function handleMode(mode: DesignMode) {
    if (!projectId) return;

    // The file picker opens straight from the click, while the browser still
    // counts it as the user's gesture; the server catches up in the meantime.
    if (mode === 'UPLOAD') fileRef.current?.click();

    pendingMode.current = act('mode', () => chooseMode(projectId, mode));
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
      if (!isStillWorking(err)) {
        setError(err instanceof Error ? err.message : 'העלאת התמונה נכשלה');
        setBusy(null);
      }
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleEdit(edit: { placement: Placement; layers: TextLayer[] }) {
    if (!projectId || !editing) return;

    setSaving(true);
    const ok = await act('edit', () => saveDesignEdit(projectId, editing.id, edit));
    setSaving(false);
    if (ok) setEditing(null);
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

  if (!chatUser) return <Navigate to="/login" replace />;

  const newChat = project ? (
    <Link
      className="chat__new"
      to={`/products/${project.product.slug}/design${project.colorId ? `?color=${project.colorId}` : ''}`}
    >
      צ'אט חדש
    </Link>
  ) : null;

  /** Puts the design on another colour; the current version is redrawn on it. */
  async function handleColor(colorId: string) {
    if (!projectId || !project || colorId === project.colorId) return;

    const ok = await act('color', () => chooseProductColor(projectId, colorId));
    if (ok) setProject({ ...project, colorId });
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
                <img className="chat__thumb" src={projectPhoto(project)} alt={project.product.name} />
              )}
              <div>
                <h1 className="chat__title">סוכן העיצוב</h1>
                <p className="chat__subtitle">{project ? project.product.name : 'טוען…'}</p>
              </div>
              {project && (
                <ColorSwatches
                  colors={project.product.colors}
                  selectedId={project.colorId}
                  disabled={working}
                  onSelect={(c) => void handleColor(c.id)}
                />
              )}
              {newChat}
            </header>

            <div className="chat__messages">
              <div className="bubble bubble--agent">{OPENING_LINE}</div>

              {conv?.messages.map((message) => {
                // Each message keeps the version it was written with, so the
                // chat reads as a history the customer can scroll back through.
                const version = message.designVersionId
                  ? versionById.get(message.designVersionId)
                  : undefined;
                const isCurrent = version?.id === conv.currentVersionId;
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
                      <figure className={isCurrent ? 'bubble__design is-current' : 'bubble__design'}>
                        <img
                          src={version.mockupUrl}
                          alt={`גרסה ${version.versionNumber}`}
                          loading="lazy"
                        />
                        <figcaption>
                          <span>
                            גרסה {version.versionNumber}
                            {isCurrent && <span className="bubble__current"> · הגרסה הנוכחית</span>}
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
                            {!isCurrent && (
                              <button
                                className="bubble__place"
                                type="button"
                                disabled={working}
                                onClick={() =>
                                  void act('current', () => returnToVersion(projectId!, version.id))
                                }
                              >
                                לבחור בגרסה הזו
                              </button>
                            )}
                            <button
                              className="bubble__place"
                              type="button"
                              disabled={working}
                              onClick={() => setEditing(version)}
                            >
                              עריכה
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
                            {version.mockupUrl && (
                              <button
                                className="bubble__place"
                                type="button"
                                onClick={() => setSharing(version)}
                              >
                                {shared.has(version.id) ? 'עריכת השיתוף' : 'שיתוף'}
                              </button>
                            )}
                            {user ? (
                              <button
                                className="bubble__cart"
                                type="button"
                                disabled={cartBusy}
                                onClick={() => void handleAddToCart(version)}
                              >
                                {cartBusy ? 'מוסיף…' : 'הוספה לעגלה'}
                              </button>
                            ) : (
                              // Ordering needs an account; the design comes along.
                              <Link
                                className="bubble__cart"
                                to={`/register?next=${encodeURIComponent(`/design/${projectId}`)}`}
                              >
                                הרשמה להזמנה
                              </Link>
                            )}
                          </span>
                        </figcaption>
                      </figure>
                    )}

                    {round && (
                      <div className="bubble__upgrades">
                        {round.previews.map((preview) => (
                          <div className="upgrade" key={preview.id}>
                            <button
                              type="button"
                              className="upgrade__view"
                              aria-label={`הגדלה: ${preview.label}`}
                              onClick={() => setViewing(preview)}
                            >
                              <img src={preview.mockupUrl} alt={preview.label} loading="lazy" />
                              <span>{preview.label}</span>
                            </button>
                            <button
                              type="button"
                              className="upgrade__pick"
                              disabled={working}
                              onClick={() =>
                                void act('select', () => selectUpgrade(projectId!, preview.id))
                              }
                            >
                              בחירה
                            </button>
                          </div>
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
                      void act('source', () => chooseSourceAction(projectId!, action))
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

        </div>
      </div>

      {sharing?.mockupUrl && (
        <ShareDialog
          versionId={sharing.id}
          imageUrl={sharing.mockupUrl}
          existing={shared.get(sharing.id) ?? null}
          askName={!user}
          onClose={() => setSharing(null)}
          onChange={(versionId, post) =>
            setShared((prev) => {
              const next = new Map(prev);
              if (post) next.set(versionId, post);
              else next.delete(versionId);
              return next;
            })
          }
        />
      )}

      {viewing && (
        <UpgradeViewer
          preview={viewing}
          busy={working}
          onClose={() => setViewing(null)}
          onPick={() => {
            const picked = viewing;
            setViewing(null);
            void act('select', () => selectUpgrade(projectId!, picked.id));
          }}
        />
      )}

      {editing && project && conv && (
        <DesignEditor
          productImageUrl={projectPhoto(project)}
          printArea={project.product.printArea}
          artworkUrl={editing.artworkUrl}
          initialPlacement={editing.placement}
          initialLayers={editing.textLayers}
          fontOptions={conv.fontOptions}
          busy={saving}
          onCancel={() => setEditing(null)}
          onSave={(edit) => void handleEdit(edit)}
        />
      )}
    </section>
  );
}


/** An upgrade preview at full size, so the details can be judged before picking. */
function UpgradeViewer({
  preview,
  busy,
  onClose,
  onPick,
}: {
  preview: UpgradePreview;
  busy: boolean;
  onClose: () => void;
  onPick: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="placer" role="dialog" aria-label={preview.label} onClick={onClose}>
      <div className="placer__panel viewer" onClick={(event) => event.stopPropagation()}>
        <header className="placer__head">
          <h2 className="placer__title">{preview.label}</h2>
          <button className="placer__close" type="button" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </header>

        <img className="viewer__image" src={preview.mockupUrl} alt={preview.label} />

        <div className="placer__actions">
          <button className="btn btn--ghost" type="button" onClick={onClose}>
            סגירה
          </button>
          <button className="btn btn--primary" type="button" onClick={onPick} disabled={busy}>
            בחירה
          </button>
        </div>
      </div>
    </div>
  );
}
