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

export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  /** Decimal string, e.g. "24.90" — never a JS number. */
  basePrice: string;
  imageUrl: string;
};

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
  /** Approved for the real Claude chat and image models. */
  aiAccess: boolean;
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
): Promise<{ user: AuthUser }> {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify(name ? { email, password, name } : { email, password }),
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

export function createOrder(): Promise<{ order: Order }> {
  return request('/orders', { method: 'POST' });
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
};

export type DesignMode = 'GENERATE' | 'UPLOAD' | 'TEXT';
export type SourceAction = 'TRANSFORM' | 'TEXT' | 'AS_IS';
export type ImageKind = 'PERSON' | 'ANIMAL' | 'LOGO' | 'OTHER';

export type DesignProject = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  product: {
    id: string;
    slug: string;
    name: string;
    imageUrl: string;
    printArea: PrintArea;
  };
};

export function createDesignProject(
  productId: string,
  title?: string,
): Promise<{ project: DesignProject }> {
  return request('/design-projects', {
    method: 'POST',
    body: JSON.stringify(title ? { productId, title } : { productId }),
  });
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

export function placeDesignVersion(
  projectId: string,
  versionId: string,
  placement: Placement,
): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/versions/${versionId}/placement`, placement);
}

export function saveTextLayers(
  projectId: string,
  versionId: string,
  layers: TextLayer[],
): Promise<ChatUpdate> {
  return request(`/design-projects/${projectId}/versions/${versionId}/text`, {
    method: 'PUT',
    body: JSON.stringify({ layers }),
  });
}

export function requestUpgrades(projectId: string, versionId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/versions/${versionId}/upgrades`);
}

export function selectUpgrade(projectId: string, previewId: string): Promise<ChatUpdate> {
  return post(`/design-projects/${projectId}/upgrades/${previewId}/select`);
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
