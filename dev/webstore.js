"use strict"

// Run --auth with node directly: through npm it is taken as npm's own --auth-type.
// The API only updates an existing item: upload the first version by hand.

const fs = require("node:fs")
const path = require("node:path")
const readline = require("node:readline")

const ROOT = path.join(__dirname, "..")

// Overridable so the endpoints can be pointed at a local server in a test.
const OAUTH = process.env.CWS_OAUTH_URL || "https://oauth2.googleapis.com/token"
// The v2 Publish API; v1.1 was only promised until 2026-10-15.
const API = process.env.CWS_API_URL || "https://chromewebstore.googleapis.com"

const SCOPE = "https://www.googleapis.com/auth/chromewebstore"

// A large upload is processed after it is answered; fetchStatus says when it is done.
const UPLOAD_POLL_MS = Number(process.env.CWS_POLL_MS) || 5000
const UPLOAD_POLLS = 60
// Anything else is a failure, including states that read like progress.
const PUBLISH_OK = new Set(["PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"])

const fail = (message) => {
	console.error(`::error::${message}`)
	process.exit(1)
}

const readJson = async (res) => {
	const text = await res.text()

	try {
		return JSON.parse(text)
	} catch {
		return { _raw: text }
	}
}

/** Never returned to the caller as part of anything printed. */
const getAccessToken = async ({ clientId, clientSecret, refreshToken }) => {
	const res = await fetch(OAUTH, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			refresh_token: refreshToken,
			grant_type: "refresh_token",
		}),
	})

	const json = await readJson(res)

	if (!res.ok || !json.access_token) {
		// invalid_grant: refresh tokens expire in 7 days while the consent screen is in testing.
		fail(`could not get an access token: ${json.error || res.status} ${json.error_description || ""}`)
	}

	return json.access_token
}

const itemName = ({ publisherId, itemId }) =>
	`publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}`

/** Google's error answers: { error: { code, message, status, details } }. */
const errorText = (json, res) =>
	json.error
		? `${json.error.status ?? json.error.code ?? res.status} ${json.error.message ?? ""}`
		: res.status

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const waitForUpload = async (token, item) => {
	for (let poll = 0; poll < UPLOAD_POLLS; poll++) {
		await sleep(UPLOAD_POLL_MS)

		const res = await fetch(`${API}/v2/${itemName(item)}:fetchStatus`, {
			headers: { authorization: `Bearer ${token}` },
		})
		const json = await readJson(res)
		const state = json.lastAsyncUploadState

		if (!res.ok) {
			fail(`could not read the upload's state: ${errorText(json, res)}`)
		}

		if (state !== "IN_PROGRESS") {
			return state
		}
	}

	return "IN_PROGRESS"
}

const upload = async (token, item, zip) => {
	const res = await fetch(`${API}/upload/v2/${itemName(item)}:upload`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}` },
		body: fs.readFileSync(zip),
	})

	const json = await readJson(res)
	console.log("upload:", JSON.stringify(json))

	let state = json.uploadState

	if (res.ok && state === "IN_PROGRESS") {
		state = await waitForUpload(token, item)
	}

	if (!res.ok || state !== "SUCCEEDED") {
		fail(`upload rejected: ${res.ok ? state : errorText(json, res)}`)
	}
}

const publish = async (token, item) => {
	const res = await fetch(`${API}/v2/${itemName(item)}:publish`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: "{}",
	})

	const json = await readJson(res)
	console.log("publish:", JSON.stringify(json))

	if (!res.ok || !PUBLISH_OK.has(json.state)) {
		fail(`publish rejected: ${res.ok ? (json.state ?? "no state") : errorText(json, res)}`)
	}

	console.log(json.state === "PENDING_REVIEW" ? "submitted for review" : `published (${json.state})`)
}

const auth = async () => {
	const ask = (question) => {
		const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
		return new Promise((resolve) =>
			rl.question(question, (answer) => (rl.close(), resolve(answer.trim()))),
		)
	}

	const clientId = await ask("client id: ")
	const clientSecret = await ask("client secret: ")

	const url = new URL("https://accounts.google.com/o/oauth2/auth")
	url.searchParams.set("client_id", clientId)
	url.searchParams.set("redirect_uri", "http://localhost")
	url.searchParams.set("response_type", "code")
	url.searchParams.set("scope", SCOPE)
	url.searchParams.set("access_type", "offline")
	// Google only returns a refresh token on the first consent unless it is forced.
	url.searchParams.set("prompt", "consent")

	console.log(`\nopen this, approve, then copy the "code" out of the url you land on:\n\n${url}\n`)

	const code = await ask("code: ")

	const res = await fetch(OAUTH, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			code,
			grant_type: "authorization_code",
			redirect_uri: "http://localhost",
		}),
	})

	const json = await readJson(res)

	if (!json.refresh_token) {
		fail(`no refresh token came back: ${json.error || res.status} ${json.error_description || ""}`)
	}

	console.log(`\nrefresh token:\n\n${json.refresh_token}\n`)
	console.log("put it in the CWS_REFRESH_TOKEN repository secret. it is not stored here.")
}

const run = async () => {
	const args = process.argv.slice(2)

	if (args.includes("--auth")) {
		return auth()
	}

	const env = {
		clientId: process.env.CWS_CLIENT_ID,
		clientSecret: process.env.CWS_CLIENT_SECRET,
		refreshToken: process.env.CWS_REFRESH_TOKEN,
	}
	const item = { publisherId: process.env.CWS_PUBLISHER_ID, itemId: process.env.CWS_ITEM_ID }

	for (const [name, value] of Object.entries({ ...env, ...item })) {
		if (!value) {
			fail(`missing ${name}`)
		}
	}

	const zipArg = args.find((arg) => arg.startsWith("--zip="))?.slice(6)
	const zip = zipArg
		? path.resolve(ROOT, zipArg)
		: (() => {
				const dir = path.join(ROOT, "artifacts")
				const found = fs.existsSync(dir) && fs.readdirSync(dir).find((x) => x.endsWith("-chrome.zip"))
				return found ? path.join(dir, found) : null
			})()

	if (!zip || !fs.existsSync(zip)) {
		fail("no chrome zip to upload, run npm run package first")
	}

	console.log(`uploading ${path.relative(ROOT, zip)} to item ${item.itemId}`)

	const token = await getAccessToken(env)

	await upload(token, item, zip)

	if (args.includes("--no-publish")) {
		console.log("uploaded as a draft, nothing submitted")
		return
	}

	await publish(token, item)
}

run().catch((err) => fail(String(err?.stack || err)))
