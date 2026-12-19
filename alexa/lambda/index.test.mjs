import { describe, expect, it } from 'vitest';
import { createHandler, splitItems, sayList } from './index.mjs';

const addRequest = (value) => ({
  request: { type: 'IntentRequest', intent: { name: 'AddItemIntent', slots: { items: { name: 'items', value } } } },
});

describe('alexa skill', () => {
  it('splits what was said into items', () => {
    expect(splitItems('milk eggs and bread')).toEqual(['Milk eggs', 'Bread']);
    expect(splitItems('milk, eggs, and bread.')).toEqual(['Milk', 'Eggs', 'Bread']);
    expect(splitItems('and tomatoes and')).toEqual(['Tomatoes']);
    expect(splitItems('')).toEqual([]);
    expect(splitItems(undefined)).toEqual([]);
  });

  it('reads the list back naturally', () => {
    expect(sayList(['Milk'])).toBe('milk');
    expect(sayList(['Milk', 'Eggs'])).toBe('milk and eggs');
    expect(sayList(['Milk', 'Eggs', 'Bread'])).toBe('milk, eggs and bread');
  });

  it('gets a token, then adds one task per item', async () => {
    const calls = [];
    const post = async (url, body, headers) => {
      calls.push({ url, body, headers });
      return url.includes('securetoken') ? { id_token: 'ID' } : { name: 'x' };
    };
    const res = await createHandler(post)(addRequest('milk and eggs'));
    expect(res.response.outputSpeech.text).toBe('Added milk and eggs.');
    expect(res.response.shouldEndSession).toBe(true);

    expect(calls[0].url).toContain('securetoken.googleapis.com');
    expect(calls[0].body).toContain('grant_type=refresh_token');
    const writes = calls.slice(1);
    expect(writes).toHaveLength(2);
    expect(writes[0].url).toMatch(/\/documents\/lists\/[^/]+\/tasks$/);
    expect(writes[0].headers.Authorization).toBe('Bearer ID');
    const [a, b] = writes.map((w) => JSON.parse(w.body).fields);
    expect(a.title.stringValue).toBe('Milk');
    expect(a.completed.booleanValue).toBe(false);
    expect(b.title.stringValue).toBe('Eggs');
    // The last item said is the newest, so the app puts it on top.
    expect(Date.parse(b.createdAt.timestampValue)).toBeGreaterThan(Date.parse(a.createdAt.timestampValue));
  });

  it("says sorry when Strabido can't be reached", async () => {
    const post = async () => {
      throw new Error('nope');
    };
    const orig = console.error;
    console.error = () => {};
    const res = await createHandler(post)(addRequest('milk'));
    console.error = orig;
    expect(res.response.outputSpeech.text).toMatch(/^Sorry/);
  });

  it('asks what to add when opened without a request', async () => {
    const res = await createHandler(async () => ({}))({ request: { type: 'LaunchRequest' } });
    expect(res.response.shouldEndSession).toBe(false);
    expect(res.response.reprompt).toBeDefined();
  });
});
