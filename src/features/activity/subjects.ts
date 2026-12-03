// Ids no user can have: negative, odd for communities and even for games.
export const groupSubject = (groupId: number): number => -(groupId * 2 + 1)
export const gameSubject = (universeId: number): number => -(universeId * 2 + 2)
