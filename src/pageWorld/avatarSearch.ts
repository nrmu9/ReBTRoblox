import type { InjectedTable } from "@/pageWorld/functions"
import { assertNever } from "@/util/never"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import type { InventoryItem as SearchItem } from "@/features/avatar/inventory"

type EditorItem = Record<string, unknown>

interface EditorProps {
	onItemClicked: (item: EditorItem, event: { preventDefault(): void }) => void
	isItemSelected: (item: EditorItem) => unknown
}

// Each render brings new handlers, so the latest props are the ones that see the current avatar.
let editor: EditorProps | null = null
let shown: SearchItem[] = []
let reportTimer: ReturnType<typeof setTimeout> | undefined

// The editor's own item shapes, as it builds them from avatar-inventory.
const toEditorItem = (item: SearchItem): EditorItem => {
	switch (item.kind) {
		case "Asset":
			return {
				assetType: { id: item.assetTypeId },
				itemType: "Asset",
				id: item.id,
				name: item.name,
				type: "Asset",
			}
		case "Bundle":
			return {
				itemType: "Bundle",
				id: item.id,
				isEditable: true,
				name: item.name,
				type: "Outfit",
				assets: item.assets,
			}
		default:
			return assertNever(item, "inventory item")
	}
}

const report = () => {
	clearTimeout(reportTimer)

	// Never during render: the editor reads its state then.
	reportTimer = setTimeout(() => {
		const current = editor

		if (!current || !shown.length) {
			return
		}

		const worn = shown.filter((item) => {
			try {
				return !!current.isItemSelected(toEditorItem(item))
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
		reactHook.hijackConstructor<EditorProps>(
			(props) =>
				typeof props.onItemClicked === "function" &&
				typeof props.isItemSelected === "function" &&
				"openAdvancedAccessories" in props,
			(target, thisArg, args) => {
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
			editorItem["selected"] = !!editor.isItemSelected(editorItem)
			editor.onItemClicked(editorItem, { preventDefault() {} })
		} catch (ex) {
			console.error(ex)
			contentScript.send("avatarSearchClickFailed", item?.id)
		}

		report()
	},
} satisfies InjectedTable
