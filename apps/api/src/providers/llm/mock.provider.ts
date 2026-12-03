import type {
  AgentTurn,
  AgentTurnInput,
  Intake,
  IntakeInput,
  LLMProvider,
  PurposeCategory,
} from './types.js';
import { emptyBrief } from './types.js';

/**
 * A deterministic stand-in for the real agent.
 *
 * Tests cannot assert on a model whose wording changes between runs, and CI
 * should not spend money. Rather than replaying a canned script, it derives
 * each answer from what it is handed, so the conversation still advances and
 * the same input always produces the same output.
 */

const CATEGORY_WORDS: [PurposeCategory, RegExp][] = [
  ['GIFT', /מתנה|ליום הולדת של|לאבא|לאמא|לסבא|לסבתא/],
  ['EVENT', /אירוע|חתונה|מסיבה|רווקות|בר מצווה|בת מצווה|טיול שנתי/],
  ['BUSINESS', /עסק|חברה|לוגו|צוות|מותג/],
];

function intake(input: IntakeInput): Intake {
  const message = input.userMessage.trim();
  const category =
    CATEGORY_WORDS.find(([, words]) => words.test(message))?.[0] ?? 'PERSONAL';

  return {
    reply: 'הבנתי, נשמע רעיון טוב. עכשיו אפשר לבחור איך להתחיל.',
    purpose: message.slice(0, 80),
    purposeCategory: category,
    mentionsImage: /תמונה|צילום/.test(message),
    brief: { ...emptyBrief, subject: message },
  };
}

/** The buttons send a sentence like this; it is not a description. */
const isChoice = (message: string) => message.startsWith('בחרתי');

function nextTurn(input: AgentTurnInput): AgentTurn {
  const brief = input.brief ?? emptyBrief;
  const message = input.userMessage.trim();
  const artworkSource = brief.artworkSource ?? 'GENERATE';
  const capability =
    artworkSource === 'UPLOAD_TRANSFORM' ? 'IMAGE_TO_IMAGE' : 'TEXT_TO_IMAGE';

  // Nothing known yet, or the customer just picked a path: ask for a style.
  if (!brief.subject || (!brief.style && isChoice(message))) {
    return {
      reply:
        artworkSource === 'UPLOAD_TRANSFORM'
          ? 'יפה. איך תרצו לשנות את התמונה?'
          : 'יפה. באיזה סגנון תרצו שזה ייראה?',
      brief: {
        ...brief,
        artworkSource,
        subject: brief.subject ?? message,
      },
      status: 'NEEDS_INPUT',
      quickReplies:
        artworkSource === 'UPLOAD_TRANSFORM'
          ? ['קריקטורה', 'איור', 'תלת-ממד']
          : ['גיאומטרי', 'מינימליסטי', 'קריקטורה'],
      needsUpload: false,
      capability: 'NONE',
    };
  }

  // Subject known: this message is the style, and that is enough to start.
  return {
    reply:
      input.versionCount > 0
        ? 'עדכנתי. מכין גרסה חדשה.'
        : 'מעולה, מתחיל לעבוד על זה.',
    brief: { ...brief, artworkSource, style: brief.style ?? message },
    status: 'READY',
    quickReplies: [],
    needsUpload: false,
    capability,
  };
}

export const mockLLMProvider: LLMProvider = {
  name: 'mock',
  runIntake: (input) => Promise.resolve(intake(input)),
  runTurn: (input) => Promise.resolve(nextTurn(input)),
  classifyImage: () => Promise.resolve('OTHER'),
  // Keeps the text where the customer put it.
  pickUpgrades: (input) =>
    Promise.resolve(
      (input.fixedStyles ?? input.options.slice(0, 3).map((option) => option.id)).map((id) => ({
        id,
        textLayout: [],
      })),
    ),
};
