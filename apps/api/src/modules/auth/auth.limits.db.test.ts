import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../platform/prisma.js';

/**
 * Login and registration limits, over real HTTP against the whole app.
 * Requests carry X-Forwarded-For the way nginx sends them, so each test can
 * act as a different client.
 */

let server: Server;
let base: string;
const email = `limits-test-${Date.now()}@example.com`;
const password = 'correct-password-123';

function login(ip: string, body: { email: string; password: string }) {
  return fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;

  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(201);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
});

describe('login rate limits', () => {
  it('turns away an IP after 10 attempts a minute, with Retry-After', async () => {
    const ip = '203.0.113.10';
    for (let i = 0; i < 10; i++) {
      const res = await login(ip, { email: `nobody${i}@example.com`, password: 'wrong' });
      expect(res.status).toBe(401);
    }

    const blocked = await login(ip, { email: 'nobody@example.com', password: 'wrong' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('does not hold one client against another', async () => {
    // A different address, right after the previous test filled its limit.
    const res = await login('203.0.113.11', { email, password });
    expect(res.status).toBe(200);
  });

  it('locks an account after 5 wrong passwords, even for the right one, from any IP', async () => {
    // Spread over five addresses, as an attacker would.
    for (let i = 0; i < 5; i++) {
      const res = await login(`198.51.100.${i}`, { email, password: 'guess' });
      expect(res.status).toBe(401);
    }

    const rightPassword = await login('198.51.100.99', { email, password });
    expect(rightPassword.status).toBe(429);
  });
});
