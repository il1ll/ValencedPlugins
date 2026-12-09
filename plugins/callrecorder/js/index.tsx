import { ToastActionCreators } from '@valenced/discord/actions'
import { registerJSMethod } from '@valenced/modules/native'
import SettingsComponent from './settings'
import {
	call,
	describeCall,
	keepStore,
	listeners,
	store,
	voiceChannelId,
	watchNavigation,
} from './shared'
import type { Recording } from './shared'

let running = false
let recording = false
let channel: string | null = null
let queue: Promise<unknown> = Promise.resolve()
let lastInCall: boolean | null = null
let lastMuted: boolean | null = null

function enqueue(task: () => Promise<unknown>) {
	queue = queue.then(task).catch(() => {})
	return queue
}

function toast(text: string, critical = false) {
	ToastActionCreators.open('CALL_RECORDER', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function syncInCall() {
	if (!running) return
	const id = voiceChannelId()
	const inCall = !!id
	if (inCall !== lastInCall) {
		lastInCall = inCall
		call('setInCall', [inCall]).catch(() => {
			lastInCall = null
		})
	}
	if (recording && channel && id !== channel) void enqueue(stopRecording)
}

function syncMuted() {
	if (!recording) return
	const engine = store('MediaEngineStore')
	const muted = !!(engine?.isSelfMute?.() || engine?.isSelfDeaf?.())
	if (muted === lastMuted) return
	lastMuted = muted
	call('setMuted', [muted]).catch(() => {
		lastMuted = null
	})
}

async function startRecording() {
	const ready = await call<boolean>('ready', []).catch(() => true)
	if (!ready) {
		toast('Restart Discord to record calls', true)
		return
	}
	const id = voiceChannelId()
	const info = id ? describeCall(id) : null
	const ok = await call<boolean>('start', [
		JSON.stringify({
			title: info?.title ?? 'Voice Call',
			subtitle: info?.subtitle ?? '',
			kind: info?.kind ?? '',
			channelId: id ?? '',
			guildId: info?.guildId ?? '',
			userId: info?.userId ?? '',
			icon: info?.icon ?? '',
			separate: false,
		}),
	])
	if (!ok) {
		toast('Could not start recording', true)
		return
	}
	recording = true
	channel = id
	lastMuted = null
	syncMuted()
}

async function stopRecording() {
	if (!recording) return
	recording = false
	channel = null
	const raw = await call<string>('stop', [])
	for (const listener of listeners) listener()
	if (!raw) return
	const meta = JSON.parse(raw) as Partial<Recording> & {
		error?: string
		silent?: boolean
	}
	if (meta.error) toast('Recording failed', true)
	else if (meta.silent)
		toast('Recording saved, but no call audio was captured', true)
	else toast('Recording saved')
}

function toggle() {
	return enqueue(() => (recording ? stopRecording() : startRecording()))
}

registerJSMethod('com.coder.callrecorder.onTap', () => {
	void toggle()
})

export default plugin({
	async start({ cleanup }) {
		running = true
		lastInCall = null
		try {
			watchNavigation(cleanup)
		} catch {}

		try {
			const raw = await call<string>('state', [])
			const state = JSON.parse(raw)
			if (state?.recording) {
				recording = true
				channel = voiceChannelId()
			}
		} catch {}

		const watch = (name: string, listener: () => void) => {
			try {
				cleanup(
					keepStore(name, found => {
						try {
							found.addChangeListener(listener)
							cleanup(() => found.removeChangeListener(listener))
							listener()
						} catch {}
					}),
				)
			} catch {}
		}

		const keep = (name: string) => {
			try {
				cleanup(keepStore(name))
			} catch {}
		}

		watch('SelectedChannelStore', syncInCall)
		watch('RTCConnectionStore', syncInCall)
		watch('MediaEngineStore', syncMuted)
		for (const name of [
			'UserStore',
			'ChannelStore',
			'GuildStore',
			'GuildMemberStore',
		])
			keep(name)

		cleanup(() => {
			running = false
			lastInCall = null
			call('setInCall', [false]).catch(() => {})
			if (recording) void enqueue(stopRecording)
		})
	},
	SettingsComponent,
})
