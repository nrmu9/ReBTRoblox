// Declared here so the typecheck needs no Node type definitions for the extension's code.

declare const process: { env: Record<string, string | undefined> }

declare module "node:test" {
	export const test: (name: string, fn: () => unknown) => void
}

declare module "node:assert/strict" {
	const assert: {
		ok(value: unknown, message?: string): asserts value
		equal(actual: unknown, expected: unknown, message?: string): void
		deepEqual(actual: unknown, expected: unknown, message?: string): void
		throws(fn: () => unknown, message?: string): void
		rejects(promise: Promise<unknown>, message?: string): Promise<void>
	}

	export default assert
}

declare module "node:fs" {
	export const readFileSync: (path: string, encoding: "utf8") => string
	export const readdirSync: (path: string, options?: { recursive?: boolean }) => string[]
}

declare module "node:path" {
	export const resolve: (...paths: string[]) => string
}
