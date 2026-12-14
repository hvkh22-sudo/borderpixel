/**
 * Test stand-in for the `cloudflare:workers` runtime module (aliased in vitest.config.ts), so the
 * Durable Object class in src/index.ts can be constructed in Node with a fake DurableObjectState.
 */
export abstract class DurableObject<Env = unknown> {
  protected ctx: DurableObjectState;
  protected env: Env;
  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}
