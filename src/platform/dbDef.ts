import type { Reader } from "@/platform/pageLocalValues"

// A database's stores and indexes, apart from src/platform/idb.ts so declaring one doesn't load it.

export type KeyPath = string | readonly string[]

export interface StoreDef<V = unknown> {
	read: Reader<V>
	keyPath?: KeyPath
	autoIncrement?: true
	/** Index name to key path. */
	indexes?: Readonly<Record<string, KeyPath>>
}

export type StoreDefs = Readonly<Record<string, StoreDef>>

export interface DbDef<S extends StoreDefs = StoreDefs> {
	name: string
	version: number
	stores: S
}

export const defineDb = <const S extends StoreDefs>(def: DbDef<S>): DbDef<S> => def
