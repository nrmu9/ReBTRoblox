// Declared here so the typecheck needs no Node type definitions for the extension's code.

declare const process: { env: Record<string, string | undefined> }
declare function setImmediate(callback: () => void): unknown

declare module "node:test" {
	type MockTimers = {
		enable(options?: {
			apis?: ("setTimeout" | "setInterval" | "setImmediate" | "Date")[]
			now?: number
		}): void
		tick(ms?: number): void
		reset(): void
	}

	export type TestContext = {
		mock: { timers: MockTimers }
		after(fn: () => unknown): void
	}

	export const test: (name: string, fn: (t: TestContext) => unknown) => void
}

declare module "node:assert/strict" {
	const assert: {
		ok(value: unknown, message?: string): asserts value
		equal(actual: unknown, expected: unknown, message?: string): void
		deepEqual(actual: unknown, expected: unknown, message?: string): void
		throws(fn: () => unknown, message?: string): void
		match(value: string, pattern: RegExp, message?: string): void
		rejects(promise: Promise<unknown>, message?: string): Promise<void>
	}

	export default assert
}

declare module "node:fs" {
	export const readFileSync: {
		(path: string, encoding: "utf8"): string
		(path: string): Uint8Array
	}
	export const readdirSync: (path: string, options?: { recursive?: boolean }) => string[]
}

declare module "node:path" {
	export const resolve: (...paths: string[]) => string
}
