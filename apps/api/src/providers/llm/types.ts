import { z } from 'zod';

/**
 * Where the artwork comes from. This single field decides which provider
 * runs — or whether any model runs at all.
 */
export const artworkSourceSchema = z.enum([
  'GENERATE',         // no image yet — a model draws it
  'UPLOAD',           // the user's own image, used as-is
  'UPLOAD_TRANSFORM', // the user's image, reworked by a model
]);

/**
 * Where the artwork sits inside the product's print area, as fractions rather
 * than pixels — so the same design lands correctly on a bottle and on a mug,
 * whose print areas have very different shapes.
 */
export const placementSchema = z.object({
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
  scale: z.number().min(0.1).max(1).default(1),
});

export type Placement = z.infer<typeof placementSchema>;

export const defaultPlacement: Placement = { x: 0.5, y: 0.5, scale: 1 };

/**
 * What the user wants, described in product terms rather than model terms.
 *
 * There is no text field: text is placed by the customer in the text editor
 * and drawn by our code, because image models misspell letters.
 */
export const designBriefSchema = z.object({
  artworkSource: artworkSourceSchema.nullable(),
  subject: z.string().nullable(),
  style: z.string().nullable(),
  colorPalette: z.array(z.string()),
  mood: z.string().nullable(),
  negative: z.string().nullable(),
  placement: placementSchema.default(defaultPlacement),
});

export type DesignBrief = z.infer<typeof designBriefSchema>;

export const emptyBrief: DesignBrief = {
  artworkSource: null,
  subject: null,
  style: null,
  colorPalette: [],
  mood: null,
  negative: null,
  placement: defaultPlacement,
};

export const purposeCategorySchema = z.enum(['GIFT', 'EVENT', 'PERSONAL', 'BUSINESS']);
export type PurposeCategory = z.infer<typeof purposeCategorySchema>;

export const imageKindSchema = z.enum(['PERSON', 'ANIMAL', 'LOGO', 'OTHER']);
export type ImageKind = z.infer<typeof imageKindSchema>;

/** What the model reads out of the customer's opening description. */
export const intakeSchema = z.object({
  reply: z.string().min(1),
  purpose: z.string().min(1),
  purposeCategory: purposeCategorySchema,
  /** The customer said they already have a picture to use. */
  mentionsImage: z.boolean(),
  brief: designBriefSchema,
});

export type Intake = z.infer<typeof intakeSchema>;

export type IntakeInput = {
  product: { name: string; description: string };
  userMessage: string;
};

/** The contract the model must satisfy on every design turn. */
export const agentTurnSchema = z.object({
  reply: z.string().min(1),
  brief: designBriefSchema,
  status: z.enum(['NEEDS_INPUT', 'READY']),
  quickReplies: z.array(z.string()),
  needsUpload: z.boolean(),
  capability: z.enum(['NONE', 'TEXT_TO_IMAGE', 'IMAGE_TO_IMAGE']),
});

export type AgentTurn = z.infer<typeof agentTurnSchema>;

export type AgentTurnInput = {
  systemPrompt: string;
  history: { role: 'USER' | 'ASSISTANT'; content: string }[];
  brief: DesignBrief | null;
  /** What the design is for, in the customer's words. */
  purpose: string | null;
  /** Whether the user has already attached an image to this project. */
  hasSourceImage: boolean;
  /** What the uploaded image shows, when there is one. */
  imageKind: ImageKind | null;
  /** How many designs have been produced so far in this project. */
  versionCount: number;
  userMessage: string;
};

export const imageClassificationSchema = z.object({ kind: imageKindSchema });

/** One entry of the upgrade catalog, as the model sees it. */
export type UpgradeOption = { id: string; label: string; description: string };

export const upgradePickSchema = z.object({
  styles: z.array(z.string()),
});

export type UpgradePickInput = {
  /** The current design as a PNG. */
  image: Buffer;
  purpose: string | null;
  options: UpgradeOption[];
};

export interface LLMProvider {
  readonly name: string;
  /** Reads the opening description: purpose, category and a first brief. */
  runIntake(input: IntakeInput): Promise<Intake>;
  /** One turn of the design conversation. */
  runTurn(input: AgentTurnInput): Promise<AgentTurn>;
  /** Looks at an uploaded picture and says what it shows. */
  classifyImage(image: Buffer): Promise<ImageKind>;
  /** Looks at a finished design and picks catalog styles that suit it. */
  pickUpgrades(input: UpgradePickInput): Promise<string[]>;
}
