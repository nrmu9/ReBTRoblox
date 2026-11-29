import { test } from "node:test"
import assert from "node:assert/strict"
import { isUnsafeUrl, markupWithMarkers } from "@/core/html"

const markup = (pieces: TemplateStringsArray, ..._args: unknown[]) => markupWithMarkers(pieces)

test("A line break between text and a value reads as a space", () => {
	const date = "Jul 4, 2026"
	assert.equal(
		markup`<span class="btr-unlock-date">
			Unlocked
			${date}
		</span>`,
		'<span class="btr-unlock-date">Unlocked !btr0!</span>',
	)
	assert.equal(
		markup`<span>
			${date}
			ago
		</span>`,
		"<span>!btr0! ago</span>",
	)
})

test("Breaks next to tags are only indentation", () => {
	assert.equal(
		markup`<div>
			<span>${1}</span>
			<span>them.
			Those</span>
		</div>`,
		"<div><span>!btr0!</span><span>them. Those</span></div>",
	)
})

test("An address that would run script is caught, however it is written", () => {
	for (const url of [
		"javascript:alert(1)",
		"JaVaScRiPt:alert(1)",
		" javascript:alert(1)",
		"java\tscript:alert(1)",
		"java\nscript:alert(1)",
		"vbscript:msgbox(1)",
		"data:text/html,<script>alert(1)</script>",
	]) {
		assert.equal(isUnsafeUrl(url), true, JSON.stringify(url))
	}
})

test("Ordinary addresses are left alone", () => {
	for (const url of [
		"https://www.roblox.com/users/1/profile",
		"/games/920587237",
		"#",
		"rbxassetid://123",
		"data:image/png;base64,AAAA",
		"https://example.com/?q=javascript:",
	]) {
		assert.equal(isUnsafeUrl(url), false, url)
	}
})
