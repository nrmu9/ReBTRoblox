/** Startup milestones, as Performance marks named btr:<name>; dev builds only. */
export type StartupMark =
	"inject" | "inject-ready" | "content" | "main" | "settings" | "page-code" | "features"

export const mark = (name: StartupMark): void => {
	if (__DEV__) {
		performance.mark(`btr:${name}`)
	}
}
