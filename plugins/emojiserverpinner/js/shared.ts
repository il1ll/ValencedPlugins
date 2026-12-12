import { ToastActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'

export const S = Stores as any

export type Kind = 'emoji' | 'sticker'

export interface Settings {
	separate: boolean
	emojiPins: string[]
	stickerPins: string[]
}

export const defaults: Settings = {
	separate: false,
	emojiPins: [],
	stickerPins: [],
}

let storage: JsonStorage<Settings> | undefined
const listeners = new Set<() => void>()

export function bindStorage(value: JsonStorage<Settings> | undefined) {
	storage = value
}

export const settings = (): Settings => ({ ...defaults, ...storage?.cache })

export const useSettings = (): Settings => ({ ...defaults, ...storage?.use() })

export function onPinsChanged(listener: () => void) {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export async function save(patch: Partial<Settings>) {
	await storage?.set(patch)
	for (const listener of listeners) listener()
}

export function listKey(kind: Kind): 'emojiPins' | 'stickerPins' {
	return kind === 'sticker' && settings().separate ? 'stickerPins' : 'emojiPins'
}

export function pinsFor(kind: Kind): string[] {
	return settings()[listKey(kind)] ?? []
}

export function guildName(id: string) {
	return S.GuildStore?.getGuild?.(id)?.name ?? 'Unknown server'
}

export function toast(text: string) {
	ToastActionCreators.open('EMOJI_SERVER_PINNER', { text, variant: 'success' } as any)
}

export async function togglePin(kind: Kind, guildId: string) {
	const key = listKey(kind)
	const pins = settings()[key] ?? []
	const pinned = pins.includes(guildId)
	await save({ [key]: pinned ? pins.filter(id => id !== guildId) : [...pins, guildId] } as Partial<Settings>)
	toast(pinned ? `Unpinned ${guildName(guildId)}` : `Pinned ${guildName(guildId)}`)
}

export function reorder<T>(list: T[], pins: string[], idOf: (item: T) => string | undefined): T[] {
	if (!pins.length) return list
	const head: T[] = []
	const pinned: T[] = []
	const rest: T[] = []
	let seenGuild = false
	for (const item of list) {
		const id = idOf(item)
		if (id === undefined) {
			if (seenGuild) rest.push(item)
			else head.push(item)
			continue
		}
		seenGuild = true
		if (pins.includes(id)) pinned.push(item)
		else rest.push(item)
	}
	pinned.sort((a, b) => pins.indexOf(idOf(a)!) - pins.indexOf(idOf(b)!))
	return [...head, ...pinned, ...rest]
}
