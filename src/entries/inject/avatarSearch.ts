import type { InjectedTable } from "@/entries/inject/functions"
import { contentScript } from "@/entries/inject/messaging"
import { reactHook } from "@/entries/inject/react"

interface SearchItem {
	id: number
	name: string
	kind: "Asset" | "Bundle"
	assetTypeId: number
	assets?: unknown[]
}

interface EditorProps {
	onItemClicked: (item: any, event: { preventDefault(): void }) => void
	isItemSelected: (item: any) => boolean
}

// Each render brings new handlers, so the latest props are the ones that see the current avatar.
let editor: EditorProps | null = null
let shown: SearchItem[] = []
let reportTimer: ReturnType<typeof setTimeout> | undefined

// The editor's own item shapes, as it builds them from avatar-inventory.
const toEditorItem = (item: SearchItem): any =>
	item.kind === "Asset"
		? {
				assetType: { id: item.assetTypeId },
				itemType: "Asset",
				id: item.id,
				name: item.name,
				type: "Asset",
			}
		: {
				itemType: "Bundle",
				id: item.id,
				isEditable: true,
				name: item.name,
				type: "Outfit",
				assets: item.assets ?? [],
			}

const report = () => {
	clearTimeout(reportTimer)

	// Never during render: the editor reads its state then.
	reportTimer = setTimeout(() => {
		if (!editor || !shown.length) {
			return
		}

		const worn = shown.filter((item) => {
			try {
				return !!editor!.isItemSelected(toEditorItem(item))
			} catch {
				return false
			}
		})

		contentScript.send(
			"avatarSearchWorn",
			worn.map((item) => item.id),
		)
	}, 50)
}

export const avatarSearchFunctions = {
	avatarSearch: () => {
		reactHook.hijackConstructor(
			(props: any) =>
				typeof props.onItemClicked === "function" &&
				typeof props.isItemSelected === "function" &&
				"openAdvancedAccessories" in props,
			(target: any, thisArg: any, args: any[]) => {
				editor = args[0]
				report()
				return target.apply(thisArg, args)
			},
		)
	},
	avatarSearchShow: (items: SearchItem[]) => {
		shown = Array.isArray(items) ? items : []
		report()
	},
	// Exactly what a click on the item's card in the editor's grid does.
	avatarSearchClick: (item: SearchItem) => {
		if (!editor) {
			contentScript.send("avatarSearchClickFailed", item?.id)
			return
		}

		const editorItem = toEditorItem(item)

		try {
			editorItem.selected = !!editor.isItemSelected(editorItem)
			editor.onItemClicked(editorItem, { preventDefault() {} })
		} catch (ex) {
			console.error(ex)
			contentScript.send("avatarSearchClickFailed", item?.id)
		}

		report()
	},
} satisfies InjectedTable
