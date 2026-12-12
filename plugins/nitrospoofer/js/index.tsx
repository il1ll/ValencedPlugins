import { ToastActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { callNativeMethod } from '@valenced/modules/native'
import { instead } from '@valenced/patcher'
import { patchAppIcons } from './appicons'
import { isBoostLocked, patchBoostLocked } from './boost'
import SettingsPage from './settings'
import { bindStorage, defaults, real, settings } from './shared'
import { patchPremium, withoutSpoof } from './spoof'
import { patchThemes } from './themes'
import type { Settings } from './shared'

interface Sound {
	soundId?: string
	guildId?: string
	volume?: number
	available?: boolean
	name?: string
}

type CanUse = (user: unknown, sound: Sound, channel: unknown) => boolean

interface SoundboardActions {
	canUseSoundboardSound: CanUse
	playSound: (sound: Sound, channelId: string, ...rest: unknown[]) => unknown
}

interface SectionLock {
	isSoundboardSectionNitroLocked: (...args: unknown[]) => boolean
}

const call = callNativeMethod as unknown as (
	name: string,
	args: unknown[],
) => Promise<unknown>

const S = Stores as any

function toast(text: string, critical = false) {
	ToastActionCreators.open('NITRO_SPOOFER', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function errorText(error: unknown) {
	const raw = error instanceof Error ? error.message : String(error ?? '')
	const first = raw.split('\n')[0] ?? ''
	return (
		first.replace(/^.*SoundError:\s*/, '').trim() ||
		'Could not play this sound.'
	)
}

function selfMuted() {
	try {
		return Boolean(S.MediaEngineStore?.isSelfMute?.())
	} catch {
		return false
	}
}

let muteActions:
	| { setSelfMute?: (context: string, mute: boolean) => unknown }
	| undefined
let unmutedByUs = false
let remuteAt = 0
let remuteTimer: ReturnType<typeof setTimeout> | undefined

function setMute(mute: boolean) {
	try {
		muteActions?.setSelfMute?.('default', mute)
	} catch {}
}

function scheduleRemute(durationMs: number) {
	remuteAt = Math.max(remuteAt, Date.now() + durationMs + 400)
	if (remuteTimer) clearTimeout(remuteTimer)
	remuteTimer = setTimeout(finishMuted, Math.max(0, remuteAt - Date.now()))
}

function finishMuted() {
	remuteTimer = undefined
	if (!unmutedByUs) return
	unmutedByUs = false
	remuteAt = 0
	if (!selfMuted()) setMute(true)
	setTimeout(() => {
		if (!unmutedByUs)
			void call('com.coder.nitrospoofer.silence', [false]).catch(() => {})
	}, 300)
}

function resetMuted() {
	if (remuteTimer) clearTimeout(remuteTimer)
	remuteTimer = undefined
	if (unmutedByUs && !selfMuted()) setMute(true)
	unmutedByUs = false
	remuteAt = 0
	void call('com.coder.nitrospoofer.silence', [false]).catch(() => {})
}

async function inject(sound: Sound, channelId: string) {
	const id = sound.soundId
	if (!id || !/^\d+$/.test(id)) {
		toast('This sound cannot be played.', true)
		return
	}
	const s = settings()
	const muted = unmutedByUs || selfMuted()
	try {
		if (muted) await call('com.coder.nitrospoofer.silence', [true])
		const gain =
			(typeof sound.volume === 'number' ? sound.volume : 1) * (s.volume / 100)
		const duration =
			Number(
				await call('com.coder.nitrospoofer.play', [id, gain, s.hearSelf]),
			) || 0
		if (muted) {
			if (!unmutedByUs) {
				unmutedByUs = true
				setMute(false)
			}
			scheduleRemute(duration)
		}
	} catch (error) {
		if (muted && !unmutedByUs)
			void call('com.coder.nitrospoofer.silence', [false]).catch(() => {})
		toast(errorText(error), true)
	}
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage, logger }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		cleanup(() => {
			resetMuted()
			bindStorage(undefined)
			muteActions = undefined
			void call('com.coder.nitrospoofer.stop', []).catch(() => {})
		})

		patchPremium(cleanup)
		patchBoostLocked(cleanup)
		patchAppIcons(cleanup)
		patchThemes(cleanup)

		cleanup(
			getModules(real(withProps<any>('setSelfMute', 'toggleSelfMute')), mod => {
				muteActions = mod as typeof muteActions
			}),
		)

		cleanup(
			getModules(
				real(withProps<SectionLock>('isSoundboardSectionNitroLocked')),
				mod => {
					cleanup(
						instead(
							mod as SectionLock,
							'isSoundboardSectionNitroLocked',
							(args, fn) =>
								settings().soundboard
									? false
									: Reflect.apply(fn, undefined, args),
						),
					)
				},
			),
		)

		cleanup(
			getModules(
				real(
					withProps<SoundboardActions>('canUseSoundboardSound', 'playSound'),
				),
				mod => {
					const actions = mod as SoundboardActions
					const original = actions.canUseSoundboardSound
					const allowed = (sound: Sound, channelId: string) => {
						try {
							const user = S.UserStore?.getCurrentUser?.()
							const channel = S.ChannelStore?.getChannel?.(channelId)
							return withoutSpoof(() => original(user, sound, channel))
						} catch (error) {
							logger.error('Soundboard check failed', error)
							return false
						}
					}
					cleanup(
						instead(actions, 'canUseSoundboardSound', (args, fn) => {
							if (Reflect.apply(fn, undefined, args)) return true
							const s = settings()
							if (!s.soundboard) return false
							const sound = args[1] as Sound | undefined
							if (!sound?.soundId) return false
							return sound.available !== false || s.boostLocked
						}),
					)
					cleanup(
						instead(actions, 'playSound', (args, fn) => {
							const [sound, channelId] = args as [Sound, string]
							if (!settings().soundboard || !sound || !channelId)
								return Reflect.apply(fn, undefined, args)
							if (!isBoostLocked(sound.soundId) && allowed(sound, channelId))
								return Reflect.apply(fn, undefined, args)
							void inject(sound, channelId)
							return undefined
						}),
					)
				},
			),
		)
	},
	SettingsComponent: SettingsPage,
})
