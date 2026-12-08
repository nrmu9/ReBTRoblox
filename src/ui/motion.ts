import { removeAfterAnimations } from "@/dom/leave"

/**
 * Closes the way Roblox's dialogs do. Each part gets [data-state=closed], whose css plays the exit.
 * root is removed once its own animation ends. With none, as under reduced motion, it goes at once.
 */
export const exit = (root: Element, parts: readonly Element[] = [root]): Promise<void> => {
	if (!root.isConnected) {
		return Promise.resolve()
	}

	for (const part of parts) {
		part.setAttribute("data-state", "closed")
	}

	return removeAfterAnimations(root)
}
