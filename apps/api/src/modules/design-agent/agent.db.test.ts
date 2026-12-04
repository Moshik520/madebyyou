import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../platform/prisma.js';
import { llmProvider } from '../../providers/llm/index.js';
import { sendMessage } from './agent.service.js';

/**
 * One design conversation handles one model request at a time: a double click,
 * a second tab or a retried request must not run the model twice on the same
 * chat. Runs against a real Postgres with the mock model, slowed down so the
 * requests really overlap.
 */

let userId: string;
let productId: string;

async function newProject() {
  const project = await prisma.designProject.create({
    data: { userId, productId, title: 'Concurrency test' },
  });
  return project.id;
}

/** The mock model answers instantly; real ones take seconds. */
function slowIntake() {
  const original = llmProvider.runIntake.bind(llmProvider);
  return vi.spyOn(llmProvider, 'runIntake').mockImplementation(async (input) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return original(input);
  });
}

beforeAll(async () => {
  const stamp = Date.now();
  const user = await prisma.user.create({
    data: { email: `chat-test-${stamp}@example.com`, passwordHash: 'not-used' },
  });
  userId = user.id;

  const product = await prisma.product.create({
    data: {
      slug: `chat-test-mug-${stamp}`,
      name: 'Test Mug',
      description: 'A mug that only exists in this test.',
      basePrice: '20.00',
      imageUrl: '/assets/products/ceramic-mug.png',
      printArea: { x: 0, y: 0, width: 100, height: 100, shape: 'rect' },
    },
  });
  productId = product.id;
});

beforeEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.designProject.deleteMany({ where: { userId } });
  await prisma.product.delete({ where: { id: productId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe('one model request at a time per conversation', () => {
  it('runs one of five simultaneous messages and turns the rest away', async () => {
    const projectId = await newProject();
    const intake = slowIntake();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => sendMessage(userId, projectId, 'A mug for my dad')),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.filter((r) => r.status === 'rejected');
    expect(refused).toHaveLength(4);
    for (const r of refused) {
      expect(r.reason).toMatchObject({ code: 'PROJECT_BUSY' });
    }

    expect(intake).toHaveBeenCalledTimes(1);
    const messages = await prisma.message.count({
      where: { conversation: { projectId } },
    });
    expect(messages).toBe(2); // one question, one answer
  });

  it('does not hold up a different conversation', async () => {
    const [first, second] = [await newProject(), await newProject()];
    slowIntake();

    const results = await Promise.allSettled([
      sendMessage(userId, first, 'A mug for my dad'),
      sendMessage(userId, second, 'A mug for my mum'),
    ]);

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
  });

  it('frees the conversation when the request fails', async () => {
    const projectId = await newProject();
    vi.spyOn(llmProvider, 'runIntake').mockRejectedValueOnce(new Error('model is down'));

    await expect(sendMessage(userId, projectId, 'A mug for my dad')).rejects.toThrow();
    await expect(sendMessage(userId, projectId, 'A mug for my dad')).resolves.toBeDefined();
  });

  it('does not stay blocked by a request that never finished', async () => {
    const projectId = await newProject();
    // As if the server died mid-request ten minutes ago.
    await prisma.designProject.update({
      where: { id: projectId },
      data: { busyUntil: new Date(Date.now() - 10 * 60 * 1000), busyToken: 'crashed' },
    });

    await expect(sendMessage(userId, projectId, 'A mug for my dad')).resolves.toBeDefined();
  });
});
