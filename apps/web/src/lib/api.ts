import { getToken } from './token';

const API_BASE = '/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type ApiErrorBody = {
  error?: { code?: string; message?: string };
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = body as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      parsed?.error?.code ?? 'UNKNOWN',
      parsed?.error?.message ?? 'הבקשה נכשלה',
    );
  }

  return body as T;
}

/* ---------- Products ---------- */

/** A colour a product comes in, with its own photo. */
export type ProductColor = {
  id: string;
  name: string;
  hex: string;
  imageUrl: string;
};

export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  /** Decimal string, e.g. "24.90" — never a JS number. */
  basePrice: string;
  imageUrl: string;
  colors: ProductColor[];
};

/** The link that starts a design, carrying the chosen colour. */
export function designLink(slug: string, colorId: string | null): string {
  return colorId ? `/products/${slug}/design?color=${colorId}` : `/products/${slug}/design`;
}

export function fetchProducts(): Promise<{ products: Product[] }> {
  return request('/products');
}

export function fetchProduct(idOrSlug: string): Promise<{ product: Product }> {
  return request(`/products/${encodeURIComponent(idOrSlug)}`);
}

/* ---------- Auth ---------- */

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  /** Approved by the admin: model calls are outside the shared daily budget. */
  aiAccess: boolean;
  /** An anonymous chat session for a visitor who is not signed in. */
  isGuest: boolean;
};

export function login(
  email: string,
  password: string,
): Promise<{ token: string; user: AuthUser }> {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function register(
  email: string,
  password: string,
  name?: string,
  ref?: string,
): Promise<{ user: AuthUser }> {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name, ref }),
  });
}

/** Hands an anonymous visitor's designs to the account they just signed in to. */
export function adoptGuest(guestToken: string): Promise<{ moved: number }> {
  return request('/auth/adopt-guest', {
    method: 'POST',
    body: JSON.stringify({ guestToken }),
  });
}

/** Opens an anonymous chat session for a visitor who is not signed in. */
export function startGuest(ref?: string): Promise<{ token: string; user: AuthUser }> {
  return request('/auth/guest', {
    method: 'POST',
    body: JSON.stringify({ ref }),
  });
}

export function fetchMe(): Promise<{ user: AuthUser }> {
  return request('/auth/me');
}

/* ---------- Cart ---------- */

export type CartItem = {
  id: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  product: {
    id: string;
    slug: string;
    name: string;
    imageUrl: string;
  };
  design: {
    id: string;
    versionNumber: number;
    mockupUrl: string | null;
  } | null;
};

export type Cart = {
  id: string;
  items: CartItem[];
  itemCount: number;
  subtotal: string;
};

export function fetchCart(): Promise<{ cart: Cart }> {
  return request('/cart');
}

export function addToCart(
  productId: string,
  quantity = 1,
  designVersionId?: string,
): Promise<{ cart: Cart }> {
  return request('/cart/items', {
    method: 'POST',
    body: JSON.stringify(
      designVersionId
        ? { productId, quantity, designVersionId }
        : { productId, quantity },
    ),
  });
}

export function updateCartItem(
  itemId: string,
  quantity: number,
): Promise<{ cart: Cart }> {
  return request(`/cart/items/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export function removeCartItem(itemId: string): Promise<{ cart: Cart }> {
  return request(`/cart/items/${itemId}`, { method: 'DELETE' });
}

/* ---------- Orders ---------- */

export type OrderStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';

export type OrderItem = {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  colorName: string | null;
  imageUrl: string;
  unitPrice: string;
  quantity: number;
  lineTotal: string;
};

export type Order = {
  id: string;
  status: OrderStatus;
  currency: string;
  subtotal: string;
  total: string;
  paymentRef: string | null;
  createdAt: string;
  items: OrderItem[];
};

/**
 * `idempotencyKey` stays the same for every retry of one checkout, so the
 * server returns the order it already made instead of making a second one.
 */
export function createOrder(idempotencyKey: string): Promise<{ order: Order }> {
  return request('/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export function fetchOrders(): Promise<{ orders: Order[] }> {
  return request('/orders');
}

export function fetchOrder(orderId: string): Promise<{ order: Order }> {
  return request(`/orders/${orderId}`);
}

export function payOrder(
  orderId: string,
  cardToken: string,
): Promise<{ order: Order }> {
  return request(`/orders/${orderId}/pay`, {
    method: 'POST',
    body: JSON.stringify({ cardToken }),
  });
}

/* ---------- Design agent ---------- */

export type ArtworkSource = 'GENERATE' | 'UPLOAD' | 'UPLOAD_TRANSFORM';

export type Placement = { x: number; y: number; scale: number };

export type DesignBrief = {
  artworkSource: ArtworkSource | null;
  subject: string | null;
  style: string | null;
  colorPalette: string[];
  mood: string | null;
  negative: string | null;
  placement?: Placement;
};

export type AgentTurn = {
  reply: string;
  brief: DesignBrief;
  status: 'NEEDS_INPUT' | 'READY';
  quickReplies: string[];
  needsUpload: boolean;
  capability: 'NONE' | 'TEXT_TO_IMAGE' | 'IMAGE_TO_IMAGE';
};

export type ChatMessage = {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  designVersionId: string | null;
  upgradeRoundId: string | null;
  createdAt: string;
};

export type PrintArea = {
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: string;
};

export type FontId =
  | 'amatic'
  | 'suez'
  | 'rubik'
  | 'frank'
  | 'secular'
  | 'karantina'
  | 'heebo'
  | 'assistant';

/** A line of text the customer placed. Positions are fractions of the print area. */
export type TextLayer = {
  id: string;
  content: string;
  font: FontId;
  color: string;
  x: number;
  y: number;
  /** Font size as a fraction of the print area's height. */
  size: number;
  /** Makes the text stand out from the picture behind it. */
  effect: TextEffect;
  effectColor: string;
};

export type TextEffect = 'none' | 'outline' | 'shadow' | 'glow';

export type DesignMode = 'GENERATE' | 'UPLOAD' | 'TEXT';
export type SourceAction = 'TRANSFORM' | 'TEXT' | 'AS_IS';
export type ImageKind = 'PERSON' | 'ANIMAL' | 'LOGO' | 'OTHER';

export type DesignProject = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  colorId: string | null;
  product: {
    id: string;
    slug: string;
    name: string;
    imageUrl: string;
    printArea: PrintArea;
    colors: ProductColor[];
  };
};

/** The photo the design sits on: the chosen colour's, or the product's own. */
export function projectPhoto(project: DesignProject): string {
  return (
    project.product.colors.find((c) => c.id === project.colorId)?.imageUrl ??
    project.product.imageUrl
  );
}

export function createDesignProject(
  productId: string,
  colorId?: string | null,
): Promise<{ project: DesignProject }> {
  return request('/design-projects', {
    method: 'POST',
    body: JSON.stringify(colorId ? { productId, colorId } : { productId }),
  });
}

/** Puts the design on another colour of the product. */
export function chooseProductColor(projectId: string, colorId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/color`, { colorId });
}

export function fetchDesignProject(
  projectId: string,
): Promise<{ project: DesignProject }> {
  return request(`/design-projects/${projectId}`);
}

export type DesignVersion = {
  id: string;
  versionNumber: number;
  imagePrompt: string | null;
  provider: string;
  placement: Placement;
  textLayers: TextLayer[];
  upgradeStyle: string | null;
  derivedFromVersionId: string | null;
  createdAt: string;
  artworkUrl: string | null;
  mockupUrl: string | null;
  printUrl: string | null;
};

export type UpgradeRound = {
  id: string;
  baseVersionId: string;
  previews: { id: string; style: string; label: string; mockupUrl: string }[];
};

/** The whole state of a design chat, as the server sees it. */
export type Conversation = {
  brief: DesignBrief;
  mode: DesignMode | null;
  purpose: string | null;
  purposeCategory: 'GIFT' | 'EVENT' | 'PERSONAL' | 'BUSINESS' | null;
  imageKind: ImageKind | null;
  currentVersionId: string | null;
  sourceImage: { id: string; url: string } | null;
  fontOptions: FontId[];
  upgradeRoundsLeft: number;
  messages: ChatMessage[];
  versions: DesignVersion[];
  upgradeRounds: UpgradeRound[];
};

/** Every chat action answers with the whole conversation, plus what just happened. */
export type ChatUpdate = Conversation & {
  turn?: AgentTurn | null;
  mentionsImage?: boolean;
  openTextEditorFor?: string;
};

const post = (path: string, body?: unknown): Promise<ChatUpdate> =>
  request(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });

export function fetchConversation(projectId: string): Promise<Conversation> {
  return request(`/design-projects/${projectId}/conversation`);
}

export function sendAgentMessage(projectId: string, content: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/messages`, { content });
}

export function chooseMode(projectId: string, mode: DesignMode): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/mode`, { mode });
}

export function attachSource(projectId: string, assetId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/source`, { assetId });
}

export function chooseSourceAction(
  projectId: string,
  action: SourceAction,
): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/source-action`, { action });
}

/** One save from the editor: the picture's place and size, and the text. */
export function saveDesignEdit(
  projectId: string,
  versionId: string,
  edit: { placement: Placement; layers: TextLayer[] },
): Promise<ChatUpdate> {
  return request(`/design-projects/${projectId}/versions/${versionId}/design`, {
    method: 'PUT',
    body: JSON.stringify(edit),
  });
}

export function requestUpgrades(projectId: string, versionId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/versions/${versionId}/upgrades`);
}

export function selectUpgrade(projectId: string, previewId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/upgrades/${previewId}/select`);
}

/** Carry on from an earlier version. */
export function returnToVersion(projectId: string, versionId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/versions/${versionId}/current`);
}

export type UploadedAsset = {
  id: string;
  url: string;
  width?: number;
  height?: number;
};

/**
 * Multipart upload: the browser sets its own Content-Type with a boundary, so
 * the JSON header the shared client adds must not be sent here.
 */
export async function uploadImage(file: File): Promise<{ asset: UploadedAsset }> {
  const body = new FormData();
  body.append('file', file);

  const token = getToken();
  const headers: Record<string, string> = {};

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch('/api/uploads', { method: 'POST', body, headers });
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = payload as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      parsed?.error?.code ?? 'UNKNOWN',
      parsed?.error?.message ?? 'העלאת התמונה נכשלה',
    );
  }

  return payload as { asset: UploadedAsset };
}

/* ---------- Our customers ---------- */

/** A design a customer shared on the "our customers" page. */
export type ShowcasePost = {
  id: string;
  designVersionId: string;
  text: string;
  /** First name only, or null when the customer gave none. */
  authorName: string | null;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  createdAt: string;
};

export const SHOWCASE_TEXT_MAX = 280;
export const SHOWCASE_NAME_MAX = 30;

export function fetchShowcase(): Promise<{ posts: ShowcasePost[] }> {
  return request('/showcase');
}

export function fetchMyShowcase(): Promise<{ posts: ShowcasePost[] }> {
  return request('/showcase/mine');
}

/** Shares a version, or updates the words on it if it is already shared. */
/** `name` signs the post for a visitor without an account; an account signs with its own name. */
export function shareDesign(
  versionId: string,
  text: string,
  name?: string,
): Promise<{ post: ShowcasePost }> {
  return request(`/showcase/versions/${versionId}`, {
    method: 'PUT',
    body: JSON.stringify({ text, name }),
  });
}

export function deleteShowcasePost(postId: string): Promise<null> {
  return request(`/showcase/${postId}`, { method: 'DELETE' });
}
