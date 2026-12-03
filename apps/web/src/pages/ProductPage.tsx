import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useCart } from '../cart/useCart';
import { ColorSwatches } from '../components/ColorSwatches';
import { ApiError, designLink, fetchProduct, type Product } from '../lib/api';
import './ProductPage.css';
import { formatPrice } from '../lib/format';

export function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addItem, busy } = useCart();
  // The colour lives in the address, so a link from a card opens on it.
  const [searchParams, setSearchParams] = useSearchParams();

  // The result is tagged with the slug it belongs to, so navigating to another
  // product shows a loading state without clearing anything up front.
  const [loaded, setLoaded] = useState<{
    slug: string;
    product?: Product;
    error?: string;
  } | null>(null);

  const current = loaded?.slug === slug ? loaded : null;
  const product = current?.product ?? null;
  const error = current?.error ?? null;
  const color =
    product?.colors.find((c) => c.id === searchParams.get('color')) ?? product?.colors[0] ?? null;

  useEffect(() => {
    if (!slug) return;

    let cancelled = false;

    fetchProduct(slug)
      .then((data) => {
        if (!cancelled) setLoaded({ slug, product: data.product });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoaded({
          slug,
          error:
            err instanceof ApiError && err.status === 404
              ? 'המוצר לא נמצא'
              : 'לא הצלחנו לטעון את המוצר',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function handleAddToCart() {
    if (!product) return;

    if (!user) {
      navigate('/login');
      return;
    }

    try {
      await addItem(product.slug, 1);
      navigate('/cart');
    } catch {
      /* the cart provider already surfaced the error */
    }
  }

  if (error) {
    return (
      <section className="section">
        <div className="container product-page__error">
          <h1 className="section__title">{error}</h1>
          <Link className="btn btn--primary" to="/">
            חזרה לקטלוג
          </Link>
        </div>
      </section>
    );
  }

  if (!product) {
    return (
      <section className="section">
        <div className="container">
          <div className="product-page__skeleton" />
        </div>
      </section>
    );
  }

  return (
    <section className="section product-page">
      <div className="container">
        <nav className="product-page__crumbs" aria-label="ניווט משני">
          <Link to="/">דף הבית</Link>
          <span aria-hidden="true">›</span>
          <span>{product.name}</span>
        </nav>

        <div className="product-page__grid">
          <div className="product-page__media">
            <img
              src={color?.imageUrl ?? product.imageUrl}
              alt={color ? `${product.name}, ${color.name}` : product.name}
            />
          </div>

          <div className="product-page__info">
            <h1 className="product-page__name">{product.name}</h1>
            <p className="product-page__desc">{product.description}</p>

            <ColorSwatches
              colors={product.colors}
              selectedId={color?.id ?? null}
              size="large"
              onSelect={(c) => setSearchParams({ color: c.id }, { replace: true })}
            />
            {color && product.colors.length > 1 && (
              <p className="product-page__color">צבע: {color.name}</p>
            )}

            <div className="product-page__price">
              {formatPrice(product.basePrice)}
            </div>

            <ul className="product-page__features">
              <li>עיצוב אישי בעזרת סוכן AI</li>
              <li>תצוגה מקדימה לפני ההזמנה</li>
              <li>שמירת כל גרסאות העיצוב</li>
            </ul>

            <div className="product-page__actions">
              <button
                className="btn btn--primary"
                type="button"
                disabled={busy}
                onClick={handleAddToCart}
              >
                {busy ? 'מוסיף…' : 'הוספה לעגלה'}
              </button>
              <Link
                className="btn btn--ghost"
                to={designLink(product.slug, color?.id ?? null)}
              >
                התחילו לעצב
              </Link>
            </div>

            <p className="product-page__note">
              עיצוב אישי עם הסוכן יתווסף בשלב מאוחר יותר.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
