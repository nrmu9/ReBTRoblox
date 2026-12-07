import { test } from "node:test"
import assert from "node:assert/strict"
import { getSettingDef, SETTING_PATHS } from "@/features/settings"
import {
	decodeJson,
	encodeJson,
	parseJson,
	readIdList,
	readStringList,
	recordOf,
	type JsonCodec,
} from "@/platform/settings/json"

const jsonPaths = SETTING_PATHS.filter((path) => getSettingDef(path)?.json)

test("every JSON setting stores its default as an empty string and reads it back", () => {
	assert.ok(jsonPaths.length >= 16)

	for (const path of jsonPaths) {
		const def = getSettingDef(path)!
		const codec = def.json!

		assert.equal(def.value, "", path)
		assert.equal(encodeJson(codec, codec.default), "", path)
		assert.deepEqual(decodeJson(codec, ""), codec.default, path)
		assert.deepEqual(decodeJson(codec, "{broken"), codec.default, path)
	}
})

test("text that is empty, broken or the wrong shape gives the fallback", () => {
	assert.deepEqual(parseJson("", readIdList, []), [])
	assert.deepEqual(parseJson(undefined, readIdList, []), [])
	assert.deepEqual(parseJson("[1", readIdList, []), [])
	assert.deepEqual(parseJson('{"a":1}', readIdList, []), [])
	assert.deepEqual(parseJson('[1,0,-2,1.5,"3",4]', readIdList, []), [1, 4])
	assert.deepEqual(parseJson('["a",2]', readStringList, []), ["a", "2"])
})

test("a value is stored as its JSON text unless it writes the same as the default", () => {
	const ids: JsonCodec<readonly number[]> = { default: [], read: readIdList }
	assert.equal(encodeJson(ids, [3, 1]), "[3,1]")
	assert.equal(encodeJson(ids, []), "")

	const counted: JsonCodec<number> = {
		default: 0,
		read: () => null,
		write: (count) => (count ? [count] : null),
	}
	assert.equal(encodeJson(counted, 2), "[2]")
	assert.equal(encodeJson(counted, 0), "")
})

test("a record keeps the values its reader takes, and a __proto__ key stays a plain key", () => {
	const read = recordOf(readStringList)
	const record = read(JSON.parse('{"a":["x",1],"b":5,"__proto__":["y"]}'))

	assert.deepEqual(Object.keys(record ?? {}), ["a", "__proto__"])
	assert.deepEqual(record?.["a"], ["x", "1"])
	assert.equal(Object.getPrototypeOf(record), Object.prototype)
	assert.equal(read([]), null)
	assert.equal(read("x"), null)
})
