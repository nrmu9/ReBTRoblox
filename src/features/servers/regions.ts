import type { ServerLocation } from "@/platform/messages"
import { must } from "@/util"

// No browser APIs, so the unit tests can use them.

/** "" plays anywhere, "DE" anywhere in a country, "US/Los Angeles" in one city. */
export type RegionPick = string

export interface RegionPlace {
	code: string
	country: string
	city: string
	/** A US state's code, shown with its cities. */
	state: string | null
}

export interface RegionCountry {
	code: string
	name: string
	cities: RegionPlace[]
}

export interface RegionContinent {
	name: string
	countries: RegionCountry[]
}

const CONTINENT_OF: Record<string, string> = {
	US: "North America",
	CA: "North America",
	MX: "North America",
	BR: "South America",
	AR: "South America",
	CL: "South America",
	PE: "South America",
	GB: "Europe",
	IE: "Europe",
	NL: "Europe",
	DE: "Europe",
	FR: "Europe",
	IT: "Europe",
	ES: "Europe",
	CH: "Europe",
	SE: "Europe",
	FI: "Europe",
	DK: "Europe",
	PL: "Europe",
	IN: "Asia",
	SG: "Asia",
	JP: "Asia",
	KR: "Asia",
	HK: "Asia",
	TW: "Asia",
	CN: "Asia",
	ID: "Asia",
	MY: "Asia",
	TH: "Asia",
	PH: "Asia",
	AE: "Middle East",
	SA: "Middle East",
	BH: "Middle East",
	OM: "Middle East",
	IL: "Middle East",
	AU: "Oceania",
	NZ: "Oceania",
	ZA: "Africa",
	NG: "Africa",
}

const CONTINENT_ORDER = [
	"North America",
	"South America",
	"Europe",
	"Asia",
	"Middle East",
	"Oceania",
	"Africa",
	"Other",
]

const byName = (a: string, b: string) => a.localeCompare(b)

/** Roblox's own and AWS data centers in one country are one choice. */
export const placeOf = (location: ServerLocation | null | undefined): RegionPlace | null =>
	location?.country?.code && location.city
		? {
				code: location.country.code,
				country: location.country.name.replace(/\s*\(AWS\)$/, ""),
				city: location.city,
				state: location.country.code === "US" ? (location.region?.code ?? null) : null,
			}
		: null

export const pickOf = (place: RegionPlace, withCity: boolean): RegionPick =>
	withCity ? `${place.code}/${place.city}` : place.code

export const matchesPick = (location: ServerLocation | null | undefined, pick: RegionPick): boolean => {
	const place = placeOf(location)

	if (!place || !pick) {
		return false
	}

	const [code, city] = pick.split("/", 2)
	return place.code === code && (!city || place.city === city)
}

export const placeLabel = (place: RegionPlace) => (place.state ? `${place.city}, ${place.state}` : place.city)

/** For "Finding a server in ...": the country, or the city with its state or country. */
export const pickName = (pick: RegionPick, places: readonly RegionPlace[]): string => {
	const [code, city] = pick.split("/", 2)
	const country = places.find((place) => place.code === code)

	if (!city) {
		return country?.country ?? code ?? ""
	}

	const place = places.find((entry) => entry.code === code && entry.city === city)

	if (place?.state) {
		return placeLabel(place)
	}

	return country ? `${city}, ${country.country}` : city
}

export const shortPick = (pick: RegionPick): string => pick.split("/", 1)[0] ?? ""

const placeKey = (place: RegionPlace) => `${place.code}/${place.city}`

export const uniquePlaces = (places: Iterable<RegionPlace>): RegionPlace[] => {
	const seen = new Map<string, RegionPlace>()

	for (const place of places) {
		const known = seen.get(placeKey(place))

		// Roblox's entry for a city has its state. An AWS one may not.
		if (!known || (!known.state && place.state)) {
			seen.set(placeKey(place), place)
		}
	}

	return [...seen.values()]
}

/** Continents in a fixed order, then countries and cities by name. */
export const groupRegions = (places: Iterable<RegionPlace>): RegionContinent[] => {
	const continents = new Map<string, Map<string, RegionCountry>>()

	for (const place of uniquePlaces(places)) {
		const continent = CONTINENT_OF[place.code] ?? "Other"
		const countries = continents.get(continent) ?? new Map<string, RegionCountry>()
		continents.set(continent, countries)

		const country = countries.get(place.code) ?? { code: place.code, name: place.country, cities: [] }
		countries.set(place.code, country)
		country.cities.push(place)
	}

	for (const countries of continents.values()) {
		for (const country of countries.values()) {
			country.cities.sort((a, b) => byName(a.city, b.city))
		}
	}

	return CONTINENT_ORDER.filter((name) => continents.has(name)).map((name) => ({
		name,
		countries: [...must(continents.get(name), name).values()].toSorted((a, b) => byName(a.name, b.name)),
	}))
}
