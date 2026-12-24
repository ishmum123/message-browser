declare module 'bun:test' {
  export interface Matchers<T = unknown> {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toStrictEqual(expected: unknown): void;
    toBeDefined(): void;
    toBeUndefined(): void;
    toBeNull(): void;
    toBeTruthy(): void;
    toBeFalsy(): void;
    toBeGreaterThan(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    toBeLessThan(expected: number): void;
    toBeLessThanOrEqual(expected: number): void;
    toContain(expected: unknown): void;
    toMatch(expected: string | RegExp): void;
    toHaveLength(expected: number): void;
    toThrow(expected?: string | RegExp | Error): void;
    toBeInstanceOf(expected: new (...args: never[]) => unknown): void;
    not: Matchers<T>;
    resolves: Matchers<Awaited<T>>;
    rejects: Matchers<unknown>;
  }

  export function expect<T = unknown>(actual: T): Matchers<T>;
  export function describe(name: string, fn: () => void): void;
  export function test(
    name: string,
    fn: () => void | Promise<void>,
    timeoutMs?: number,
  ): void;
  export function it(
    name: string,
    fn: () => void | Promise<void>,
    timeoutMs?: number,
  ): void;
  export function beforeAll(fn: () => void | Promise<void>): void;
  export function afterAll(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
}
