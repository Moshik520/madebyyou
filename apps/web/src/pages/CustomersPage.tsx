import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import {
  deleteShowcasePost,
  fetchMyShowcase,
  fetchShowcase,
  type ShowcasePost,
} from '../lib/api';
import './CustomersPage.css';

/** Designs customers made in the chat and chose to share, in their own words. */
export function CustomersPage() {
  // Whoever is chatting, signed in or not, can take down their own posts here.
  const { chatUser } = useAuth();
  const [posts, setPosts] = useState<ShowcasePost[] | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchShowcase()
      .then((data) => {
        if (!cancelled) setPosts(data.posts);
      })
      .catch(() => {
        if (!cancelled) setError('לא הצלחנו לטעון את העיצובים');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!chatUser) return;
    let cancelled = false;

    fetchMyShowcase()
      .then((data) => {
        if (!cancelled) setMine(new Set(data.posts.map((p) => p.id)));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [chatUser]);

  async function handleRemove(postId: string) {
    if (!window.confirm('להסיר את העיצוב מהעמוד?')) return;

    try {
      await deleteShowcasePost(postId);
      setPosts((prev) => prev?.filter((p) => p.id !== postId) ?? prev);
    } catch {
      setError('לא הצלחנו להסיר את העיצוב');
    }
  }

  return (
    <section className="section customers">
      <div className="container">
        <h1 className="section__title">הלקוחות שלנו</h1>
        <p className="section__subtitle">
          עיצובים אמיתיים שלקוחות יצרו בצ׳אט, ומה שהם כתבו עליהם.
        </p>

        {error && (
          <p className="customers__error" role="alert">
            {error}
          </p>
        )}

        {posts === null && !error && <p className="customers__status">טוען…</p>}

        {posts?.length === 0 && (
          <div className="customers__empty">
            <p>עוד אין כאן עיצובים. עיצבתם משהו? אפשר לשתף אותו מהצ׳אט בכפתור "שיתוף".</p>
            <Link className="btn btn--primary" to="/#products">
              להתחיל לעצב
            </Link>
          </div>
        )}

        {posts && posts.length > 0 && (
          <ul className="customers__grid">
            {posts.map((post) => (
              <li className="testimonial" key={post.id}>
                {post.imageUrl && (
                  <div className="testimonial__media">
                    <img
                      src={post.imageUrl}
                      alt={`עיצוב על ${post.productName}`}
                      loading="lazy"
                    />
                  </div>
                )}
                <figure className="testimonial__body">
                  <blockquote className="testimonial__quote">{post.text}</blockquote>
                  <figcaption className="testimonial__meta">
                    <span className="testimonial__author">{post.authorName ?? 'לקוח/ה'}</span>
                    <span aria-hidden="true">·</span>
                    <Link to={`/products/${post.productSlug}`}>{post.productName}</Link>
                  </figcaption>
                </figure>
                {mine.has(post.id) && (
                  <button
                    className="testimonial__remove"
                    type="button"
                    onClick={() => void handleRemove(post.id)}
                  >
                    הסרה
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
