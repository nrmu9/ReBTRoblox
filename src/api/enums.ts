// Roblox's enums as its JSON sends them. No imports, so the page world can use them too.

type ValueOf<T> = T[keyof T]

/** userPresenceType. */
export const Presence = { Offline: 0, Online: 1, InGame: 2, InStudio: 3 } as const
export type Presence = ValueOf<typeof Presence>

/** A thumbnail's state. Only Completed has an image to show. */
export const ThumbnailState = {
	Completed: "Completed",
	Pending: "Pending",
	Blocked: "Blocked",
	InReview: "InReview",
	Error: "Error",
	TemporarilyUnavailable: "TemporarilyUnavailable",
} as const
export type ThumbnailState = ValueOf<typeof ThumbnailState>

export const THUMBNAIL_STATES: readonly ThumbnailState[] = Object.values(ThumbnailState)

/** Who made something: a person or a community. */
export const CreatorType = { User: "User", Group: "Group" } as const
export type CreatorType = ValueOf<typeof CreatorType>

/** One creator, such as "Group:7". */
export type CreatorKey = `${CreatorType}:${number}`

export const creatorKey = (type: CreatorType, id: number): CreatorKey => `${type}:${id}`

/** A join or server lookup's status. Only the ones acted on are named. */
export const JoinStatus = { Ended: 5, Full: 6, Denied: 12, ServerFull: 22 } as const
export type JoinStatus = ValueOf<typeof JoinStatus>

/** Both statuses mean the server has no room. */
export const FULL_STATUSES: readonly JoinStatus[] = [JoinStatus.Full, JoinStatus.ServerFull]

/** accessFilter for a creator's games. */
export const AccessFilter = { All: 1, Public: 2 } as const
export type AccessFilter = ValueOf<typeof AccessFilter>

/** assetTypeId. An enum, unlike the others, so bundles inline the ids they use instead of carrying the table. */
export enum AssetType {
	Image = 1,
	TShirt = 2,
	Audio = 3,
	Mesh = 4,
	Lua = 5,
	HTML = 6,
	Text = 7,
	Hat = 8,
	Place = 9,
	Model = 10,
	Shirt = 11,
	Pants = 12,
	Decal = 13,
	Avatar = 16,
	Head = 17,
	Face = 18,
	Gear = 19,
	Badge = 21,
	GroupEmblem = 22,
	Animation = 24,
	Arms = 25,
	Legs = 26,
	Torso = 27,
	RightArm = 28,
	LeftArm = 29,
	LeftLeg = 30,
	RightLeg = 31,
	Package = 32,
	YouTubeVideo = 33,
	GamePass = 34,
	App = 35,
	Code = 37,
	Plugin = 38,
	MeshPart = 40,
	HairAccessory = 41,
	FaceAccessory = 42,
	NeckAccessory = 43,
	ShoulderAccessory = 44,
	FrontAccessory = 45,
	BackAccessory = 46,
	WaistAccessory = 47,
	ClimbAnimation = 48,
	DeathAnimation = 49,
	FallAnimation = 50,
	IdleAnimation = 51,
	JumpAnimation = 52,
	RunAnimation = 53,
	SwimAnimation = 54,
	WalkAnimation = 55,
	PoseAnimation = 56,
	EarAccessory = 57,
	EyeAccessory = 58,
	EmoteAnimation = 61,
	Video = 62,
	TexturePack = 63,
	TShirtAccessory = 64,
	ShirtAccessory = 65,
	PantsAccessory = 66,
	JacketAccessory = 67,
	SweaterAccessory = 68,
	ShortsAccessory = 69,
	LeftShoeAccessory = 70,
	RightShoeAccessory = 71,
	DressSkirtAccessory = 72,
	FontFamily = 73,
	EyebrowAccessory = 76,
	EyelashAccessory = 77,
	MoodAnimation = 78,
	DynamicHead = 79,
	FaceMakeup = 88,
	LipMakeup = 89,
	EyeMakeup = 90,
	AvatarBackground = 92,
	TextDocument = 93,
}

/** itemType in the avatar inventory. A bundle is listed by the outfit it puts on. */
export const AvatarItemType = { Asset: 1, Bundle: 2 } as const
export type AvatarItemType = ValueOf<typeof AvatarItemType>

/** Home's rows by topicId. The same in every language. */
export const HomeTopic = { Favorites: 100000001, Continue: 100000003 } as const
export type HomeTopic = ValueOf<typeof HomeTopic>
