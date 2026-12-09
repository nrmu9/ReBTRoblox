import { HYDRATED } from "@/dom/hydration"
import { hijackFunction } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"

/** Tells the content script when the page changes its address without a reload. */
export const watchHistory = () => {
	for (const key of ["pushState", "replaceState"] as const) {
		hijackFunction(history, key, (target, thisArg, args) => {
			const result = target.apply(thisArg, args)

			// A page routes only once it has hydrated. Pages outside the new shell never get the mark,
			// so a page they route to would otherwise wait for it.
			if (key === "pushState" && !document.documentElement.hasAttribute(HYDRATED)) {
				reactHook.hydrated = true
				document.documentElement.setAttribute(HYDRATED, "routed")
			}

			contentScript.send("stateChange")
			return result
		})
	}
}
