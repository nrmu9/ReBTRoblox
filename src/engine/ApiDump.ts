// ApiDump.data.json is generated upstream and kept verbatim.

type RawEnum = [string, string[]]
type RawMember = number | [number, number?]
type RawMeta = number | [number, number?]
/** 0 for a class with none of its own. */
type RawMembers = Record<string, RawMember> | 0
type WithSuperclass = [name: string, superclass: number, members?: RawMembers, meta?: RawMeta]
/** Name, then the superclass index when there is one, members and explorer meta. */
type RawClass = WithSuperclass | [name: string, members?: RawMembers, meta?: RawMeta]

const hasSuperclass = (entry: RawClass): entry is WithSuperclass => typeof entry[1] === "number"

export interface PropInfo {
	Group: string
	EnumType?: string
	EnumItems?: string[]
}

export interface ClassInfo {
	Name: string
	Superclass: ClassInfo | null
	Members?: Record<string, PropInfo> | undefined
	ExplorerOrder?: number | undefined
	ExplorerIcon?: number | undefined
}

// JSON.parse reads this faster than a 250 KB object literal. tsc types the text import as the parsed JSON.
import DataText from "@/engine/ApiDump.data.json" with { type: "text" }
import { must } from "@/util"

export const ApiDump = (() => {
	const Data = JSON.parse(String(DataText)) as {
		Categories: string[]
		Enums: RawEnum[]
		Classes: RawClass[]
	}
	const categories = Data.Categories
	const rawEnums = Data.Enums
	const rawClasses = Data.Classes

	const ZeroClassName = must(rawClasses[0], "base class")[0]

	const enumsByName: Record<string, string[]> = {}
	const classesByName: Record<string, ClassInfo> = {}

	let isPrepared = false

	const groupOf = (index: number): string => (index === -1 ? "HIDDEN" : (categories[index] ?? "Unknown"))

	const prepare = (): void => {
		if (isPrepared) {
			return
		}
		isPrepared = true

		for (const [name, items] of rawEnums) {
			enumsByName[name] = items
		}

		for (const entry of rawClasses) {
			const [className] = entry
			const superClass = hasSuperclass(entry) ? entry[1] : null
			const members = hasSuperclass(entry) ? entry[2] : entry[1]
			const rmd = hasSuperclass(entry) ? entry[3] : entry[2]

			const parentName = must(rawClasses[superClass || 0], "superclass")[0]
			const parent = className === parentName ? null : (classesByName[parentName] ?? null)

			let resolved: Record<string, PropInfo> | undefined

			if (members) {
				resolved = {}

				for (const [prop, value] of Object.entries(members)) {
					if (typeof value === "number") {
						resolved[prop] = { Group: groupOf(value) }
					} else {
						const [cat, enumIndex] = value
						const [enumType, enumItems] = must(rawEnums[enumIndex || 0], "enum")

						resolved[prop] = {
							Group: groupOf(cat ?? 0),
							EnumType: enumType,
							EnumItems: enumItems,
						}
					}
				}
			}

			classesByName[className] = {
				Name: className,
				Superclass: parent,
				Members: resolved,
				ExplorerOrder: typeof rmd === "number" ? rmd : Array.isArray(rmd) ? rmd[0] : undefined,
				ExplorerIcon: Array.isArray(rmd) ? rmd[1] : undefined,
			}
		}
	}

	const getPropInfo = (className: string, prop: string): PropInfo | null => {
		prepare()

		let target: ClassInfo | null = classesByName[className] ?? classesByName[ZeroClassName] ?? null

		while (target) {
			const propInfo = target.Members?.[prop]
			if (propInfo) {
				return propInfo
			}

			target = target.Superclass
		}

		return null
	}

	return {
		getEnums(): Record<string, string[]> {
			prepare()
			return enumsByName
		},

		getEnum(name: string): string[] | undefined {
			prepare()
			return enumsByName[name]
		},

		getEnumName(enumType: string, value: number): string | undefined {
			prepare()
			return enumsByName[enumType]?.[value]
		},

		getPropertyGroup(className: string, prop: string): string {
			return getPropInfo(className, prop)?.Group ?? "Unknown"
		},

		getPropertyEnumName(className: string, prop: string, value: number): string | null {
			return getPropInfo(className, prop)?.EnumItems?.[value] ?? null
		},

		getExplorerIconIndex(className: string): number {
			prepare()
			return classesByName[className]?.ExplorerIcon ?? 0
		},

		/** The class's ancestors, nearest first. */
		getSuperclasses(className: string): string[] {
			prepare()
			const names: string[] = []

			for (let target = classesByName[className]?.Superclass; target; target = target.Superclass) {
				names.push(target.Name)
			}

			return names
		},

		getExplorerOrder(className: string): number {
			prepare()
			return classesByName[className]?.ExplorerOrder ?? 2 ** 53
		},
	}
})()
