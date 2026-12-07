import { test } from "node:test"
import assert from "node:assert/strict"
import { openSelfClosed } from "@/dom/angularTemplates"

test("self-closed tags are opened and closed for the HTML parser", () => {
	assert.equal(openSelfClosed('<div class="x"/>'), '<div class="x"></div>')
	assert.equal(openSelfClosed("<span ng-bind='a'/>text"), "<span ng-bind='a'></span>text")
})

test("void elements stay as they are, so <br/> doesn't turn into two breaks", () => {
	assert.equal(openSelfClosed("a<br/>b<img src='x'/>"), "a<br/>b<img src='x'/>")
	assert.equal(openSelfClosed("<BR />"), "<BR />")
})
