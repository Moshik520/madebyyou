import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who a request is for, available to code deep below the route without
 * passing it down by hand. The model providers use it to charge each call to
 * the right user and to hold guests to their shared budget.
 */
export type RequestContext = {
  userId: string;
  /** Filled in on first use, so requests that never call a model skip the lookup. */
  guest?: boolean;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}
