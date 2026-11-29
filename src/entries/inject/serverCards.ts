import { reactHook } from "@/entries/inject/react"
import type { ServerDetails } from "@/core/messages"
import {
	formatUptime,
	performanceOf,
	SERVER_BLOCK_TEXT,
	serverBlock,
	type ServerBlock,
} from "@/feat/servers/format"

// Page world: a changed React render survives rerenders, where DOM changes would be undone.

const UPTIME_TICK = 30e3

/** Row height plus gap, as css/gamedetails.css sets them. */
const INFO_ROW_HEIGHT = 20

/** Read once at page start: hooks can't come and go between renders. */
export interface CardOptions {
	uptime: boolean
	version: boolean
	fullId: boolean
	fullIndicators: boolean
	performance: boolean
	misc: boolean
	address: boolean
}

export const cardOptions = (gamedetails: Record<string, unknown>): CardOptions | null =>
	gamedetails.serverList
		? {
				uptime: !!gamedetails.serverUptime,
				version: !!gamedetails.serverVersion,
				fullId: !!gamedetails.fullServerId,
				fullIndicators: !!gamedetails.fullServerIndicators,
				performance: !!gamedetails.serverPerformance,
				misc: !!gamedetails.miscIndicators,
				address: !!gamedetails.serverAddress,
			}
		: null

let versionState: any = null

const versionRange = () => (versionState ??= reactHook.createGlobalState({ newest: 0, oldest: 0 }))

export const noteServerVersion = (details: ServerDetails | null | undefined) => {
	const version = details?.info?.placeVersion

	if (!version) {
		return
	}

	const state = versionRange()
	const { newest, oldest } = state.value

	if (version > newest || !oldest || version < oldest) {
		state.set({ newest: Math.max(newest, version), oldest: oldest ? Math.min(oldest, version) : version })
	}
}

const Uptime = ({ startedAt }: { startedAt: number }) => {
	const [now, setNow] = React.useState(Date.now())

	React.useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), UPTIME_TICK)
		return () => clearInterval(timer)
	}, [])

	return formatUptime(now - startedAt)
}

const infoRow = (key: string, icon: string, text: unknown, title?: string) =>
	React.createElement(
		"div",
		{ key, className: `btr-server-info-row btr-server-${key}`, title },
		React.createElement("span", { className: `icon icon-${icon}`, "aria-hidden": true }),
		React.createElement("span", { className: "btr-server-info-text text-overflow" }, text),
	)

const BLOCK_ICON: Record<ServerBlock, string> = {
	full: "regular-person",
	paid: "regular-shopping-basket",
	private: "regular-lock-closed",
	ended: "regular-circle-slash",
	denied: "regular-circle-slash",
}

const blockOf = (props: any, details: ServerDetails | null, options: CardOptions): ServerBlock | null => {
	const block = serverBlock(details?.status, details?.message)
	const full = block === "full" || (props.maxPlayers > 0 && props.currentPlayersCount >= props.maxPlayers)

	if (full) {
		return options.fullIndicators ? "full" : null
	}

	return block && options.misc ? block : null
}

const infoRows = (
	props: any,
	details: ServerDetails | null,
	options: CardOptions,
	versions: any,
	block: any,
) => {
	const rows: unknown[] = []
	const info = details?.info

	if (options.performance) {
		const performance = performanceOf(props.fps)

		if (performance) {
			rows.push(
				infoRow(
					"performance",
					performance.low ? "filled-wifi-signal-poor" : "filled-wifi-signal-good",
					`${performance.percent}% performance`,
					`The server runs at ${Math.round(props.fps)} frames a second`,
				),
			)
		}
	}

	if (options.uptime && info?.startedAt) {
		rows.push(
			infoRow(
				"uptime",
				"regular-clock",
				React.createElement(Uptime, { startedAt: info.startedAt }),
				`Running since ${new Date(info.startedAt).toLocaleString()}`,
			),
		)
	}

	if (options.version && info?.placeVersion) {
		const newest = versions.newest > versions.oldest && info.placeVersion === versions.newest
		rows.push(
			infoRow(
				"version",
				"regular-tag",
				`Version ${info.placeVersion}${newest ? " (newest)" : ""}`,
				newest ? "Runs the newest version among the servers looked up here" : undefined,
			),
		)
	}

	if (block) {
		rows.push(infoRow("block", BLOCK_ICON[block as ServerBlock], SERVER_BLOCK_TEXT[block as ServerBlock]))
	}

	return rows
}

/** Roblox's private server list uses a different card; tag rows for the content script. */
export const tagPrivateServerRows = () => {
	reactHook.hijackConstructor(
		(props: any) => "vipServerId" in props && "onJoinClick" in props,
		(target: any, thisArg: any, args: any[]) => {
			const result = target.apply(thisArg, args)
			const id = args[0]?.vipServerId

			if (
				result?.props &&
				(typeof id === "number" || typeof id === "string") &&
				reactHook.canChangeProps()
			) {
				result.props["data-btr-private-server-id"] = String(id)
				result.props["data-btr-private-server-owner"] = String(args[0]?.isOwner === true)
			}

			return result
		},
	)
}

interface Found {
	parent: any
	element: any
}

const locate = (root: any, test: (element: any) => boolean, depth = 6): Found | null => {
	for (const child of [root?.props?.children].flat(16)) {
		if (!child?.props) {
			continue
		}

		if (test(child)) {
			return { parent: root, element: child }
		}

		const found = depth > 0 ? locate(child, test, depth - 1) : null

		if (found) {
			return found
		}
	}

	return null
}

const hasClass = (name: string) => (element: any) =>
	typeof element.props.className === "string" && element.props.className.split(/\s+/).includes(name)

const insertAfter = ({ parent, element }: Found, addition: unknown) => {
	const siblings = [parent.props.children].flat(16)
	siblings.splice(siblings.indexOf(element) + 1, 0, reactHook.insertable(addition))
	parent.props.children = siblings
}

export const useServerVersions = () => reactHook.useGlobalState(versionRange())

export const extendServerCard = (
	result: any,
	props: any,
	details: ServerDetails | null,
	options: CardOptions,
	versions: { newest: number; oldest: number },
) => {
	const block = blockOf(props, details, options)
	const rows = infoRows(props, details, options, versions, block)
	const status = locate(result, hasClass("rbx-game-status"))

	// Reserve the rows every server can have, so Join buttons in a line stay level.
	const reserved = [options.performance, options.uptime, options.version].filter(Boolean).length

	if ((rows.length || reserved) && status) {
		insertAfter(
			status,
			React.createElement(
				"div",
				{
					key: "btr-server-info",
					className: "btr-server-info text-info",
					style: { minHeight: `${reserved * INFO_ROW_HEIGHT}px` },
				},
				rows,
			),
		)
	}

	let id = locate(result, hasClass("server-id-text"))
	const serverDetails =
		!id && options.fullId && props.id ? locate(result, hasClass("game-server-details")) : null

	// Friends' servers come without an ID line; they get one like the others.
	if (serverDetails) {
		const element = React.createElement("div", {
			key: "btr-server-id",
			className: "server-id-text text-info xsmall",
		})

		serverDetails.element.props.children = [serverDetails.element.props.children, element].flat(16)
		id = { parent: serverDetails.element, element }
	}

	if (id && props.id) {
		if (options.fullId) {
			const friends = props.serverListType === "friends"

			id.element.props.className += " btr-server-id-full"
			// Someone could find a friend's server from its ID, as on a stream.
			id.element.props.children = [
				"ID: ",
				React.createElement(
					"span",
					{
						key: "id",
						className: friends ? "btr-server-id-spoiler" : undefined,
						title: friends ? "Point at it to show it" : undefined,
					},
					props.id,
				),
			]
		}

		if (options.address) {
			const dataCenter = details?.info?.dataCenterId

			insertAfter(
				id,
				React.createElement(
					"div",
					{ key: "btr-server-address", className: "btr-server-address text-info xsmall" },
					React.createElement("span", { title: "Server IP" }, details?.address ?? "---"),
					React.createElement(
						"span",
						{ title: "Datacenter ID" },
						dataCenter ? `DC ${dataCenter}` : "---",
					),
				),
			)
		}
	}

	const join = block === "full" ? locate(result, hasClass("game-server-join-btn")) : null

	if (join && typeof join.element.props.children === "string") {
		join.element.props.children = "Join (Full)"
		join.element.props.className += " btr-server-full-join"
	}
}
