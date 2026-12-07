import { toast } from "@/ui/toast"
import { rememberName } from "@/features/hiding/names"
import { isCreator, type HideEntry } from "@/features/hiding/rules"
import { isListedHidden, setHidden } from "@/features/hiding/store"

const hiddenText = (entry: HideEntry, name: string) =>
	isCreator(entry) ? `Games and items by ${name} are hidden` : `${name} is hidden`

/** Hides or unhides it, with a notice that can take a hide back. */
export const flipHidden = (entry: HideEntry, name: string, placeId?: number): void => {
	if (isListedHidden(entry)) {
		setHidden(entry, false)
		toast({ text: isCreator(entry) ? `Games and items by ${name} show again` : `${name} shows again` })
		return
	}

	rememberName(entry, name, placeId)

	if (!setHidden(entry, true)) {
		toast({ text: "Your hidden list is full. Unhide some in Settings first.", tone: "alert" })
		return
	}

	const notice = toast({
		text: hiddenText(entry, name),
		action: {
			label: "Undo",
			run: () => {
				setHidden(entry, false)
				void notice.close()
			},
		},
	})
}
