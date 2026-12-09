import { hijackXHR } from "@/pageWorld/hooks"

const results: { name: string; pass: boolean; detail: string }[] = []
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail })

const report = (extra = "") => {
	const lines = results.map(
		(r) => (r.pass ? "PASS " : "FAIL ") + r.name + (r.detail ? " (" + r.detail + ")" : ""),
	)
	const out = document.createElement("pre")
	out.id = "results"
	out.textContent = lines.join("\n") + extra
	document.body.append(out)
	document.title = extra ? "ERROR" : results.every((r) => r.pass) ? "ALL PASS" : "SOME FAIL"
}

const ANSWER = "data:application/json," + encodeURIComponent('{"purchased":true}')

let seen: string[] = []

const run = async () => {
	hijackXHR((request) => {
		if (request.url === ANSWER) {
			request.onRead.push((json) => seen.push(JSON.stringify(json)))
		}
	})

	const handlers: Record<string, (xhr: XMLHttpRequest, done: () => void) => void> = {
		onreadystatechange: (xhr, done) => {
			xhr.onreadystatechange = () => xhr.readyState === XMLHttpRequest.DONE && done()
		},
		onload: (xhr, done) => {
			xhr.onload = done
		},
		onloadend: (xhr, done) => {
			xhr.onloadend = done
		},
	}

	for (const [name, setHandler] of Object.entries(handlers)) {
		seen = []

		await new Promise<void>((resolve) => {
			const xhr = new XMLHttpRequest()
			xhr.open("GET", ANSWER)
			setHandler(xhr, () => {
				seen.push("page")
				setTimeout(resolve, 50)
			})
			xhr.send()
		})

		const order = seen.join(" ")
		check(`an onRead hook runs before the page's ${name}`, order === '{"purchased":true} page', order)
	}
}

run()
	.then(() => report())
	.catch((err) => report("\nTHREW: " + String((err instanceof Error && err.stack) || err)))
