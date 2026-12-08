/** The default of a switch that handles every case. Fails to compile when a case is missing. */
export const assertNever = (value: never, what = "value"): never => {
	throw new Error(`Unexpected ${what}: ${String(value)}`)
}
