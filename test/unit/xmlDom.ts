// Just enough of DOMParser for the XML model parser to run in Node.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

const decode = (text: string) =>
	text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, name: string) => {
		if (name[0] === "#") {
			return String.fromCodePoint(
				name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10),
			)
		}
		return ENTITIES[name] ?? whole
	})

class FakeNode {
	childNodes: FakeNode[] = []

	constructor(
		readonly nodeName: string,
		readonly nodeValue: string | null = null,
	) {}

	get textContent(): string {
		return this.nodeValue ?? this.childNodes.map((node) => node.textContent).join("")
	}
}

class FakeElement extends FakeNode {
	readonly attrs = new Map<string, string>()

	get children() {
		return this.childNodes.filter((node): node is FakeElement => node instanceof FakeElement)
	}

	get className() {
		return this.attrs.get("class") ?? ""
	}

	get attributes() {
		return {
			getNamedItem: (name: string) => (this.attrs.has(name) ? { value: this.attrs.get(name) } : null),
		}
	}

	getAttribute(name: string) {
		return this.attrs.get(name) ?? null
	}
}

const TOKEN =
	/<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

const parseXml = (source: string) => {
	const root = new FakeElement("#document")
	const stack: FakeElement[] = [root]

	for (const match of source.matchAll(TOKEN)) {
		const parent = stack[stack.length - 1]!
		const [, cdata, close, open, attrs, selfClose, text] = match

		if (cdata !== undefined) {
			parent.childNodes.push(new FakeNode("#cdata-section", cdata))
		} else if (close !== undefined) {
			if (stack.pop()?.nodeName !== close) {
				throw new Error(`mismatched </${close}>`)
			}
		} else if (open !== undefined) {
			const element = new FakeElement(open)

			for (const attr of (attrs ?? "").matchAll(ATTR)) {
				element.attrs.set(attr[1]!, decode(attr[2] ?? attr[3] ?? ""))
			}

			parent.childNodes.push(element)

			if (!selfClose) {
				stack.push(element)
			}
		} else if (text !== undefined) {
			parent.childNodes.push(new FakeNode("#text", decode(text)))
		}
	}

	return { documentElement: root.children[0] }
}

export const installXmlDom = () => {
	Object.assign(globalThis, {
		window: globalThis,
		Node: FakeNode,
		DOMParser: class {
			parseFromString(source: string) {
				return parseXml(source)
			}
		},
	})
}
