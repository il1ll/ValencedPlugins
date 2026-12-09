import { ToastActionCreators } from '@valenced/discord/actions'
import { getStore } from '@valenced/discord/flux'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { errorMessage } from './native'
import {
	closePreview,
	openPdfPreview,
	openTextPreview,
	openZipPreview,
} from './viewer'

const ROW_GENERATOR_PATH = 'modules/messages/native/renderer/RowGenerator.tsx'
const HANDLERS_PATH = 'modules/messages/native/MessagesHandlers.tsx'
const TAP_HANDLERS = [
	'handleTapInviteEmbed',
	'handleTapInviteEmbedAccept',
	'handleTapAttachmentTextPreview',
]
const ATTACHMENT_URL =
	/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/(?=\d)/
const MAX_TRACKED = 500

interface Attachment {
	id?: string
	filename?: string
	title?: string
	url?: string
	proxy_url?: string
	size?: number
}

interface MessageLike {
	id?: string
	attachments?: Attachment[]
	codedLinks?: unknown[]
	messageReference?: { type?: number; channel_id?: string; message_id?: string }
	messageSnapshots?: { message?: MessageLike }[]
}

const TEXT_EXTENSIONS = new Set([
	'asm',
	'bash',
	'bat',
	'c',
	'cc',
	'cfg',
	'cjs',
	'clj',
	'cmake',
	'conf',
	'cpp',
	'cs',
	'css',
	'csv',
	'cxx',
	'dart',
	'diff',
	'env',
	'erl',
	'ex',
	'exs',
	'fish',
	'fs',
	'go',
	'gradle',
	'graphql',
	'groovy',
	'h',
	'hpp',
	'hs',
	'htm',
	'html',
	'ini',
	'java',
	'jl',
	'js',
	'json',
	'json5',
	'jsonc',
	'jsx',
	'kt',
	'kts',
	'less',
	'lisp',
	'log',
	'lua',
	'm',
	'md',
	'mjs',
	'ml',
	'nim',
	'nix',
	'patch',
	'php',
	'pl',
	'properties',
	'ps1',
	'py',
	'pyw',
	'r',
	'rb',
	'rs',
	'rst',
	'sass',
	'scala',
	'scss',
	'sh',
	'sql',
	'svelte',
	'svg',
	'swift',
	'tex',
	'toml',
	'ts',
	'tsv',
	'tsx',
	'txt',
	'vb',
	'vue',
	'xml',
	'yaml',
	'yml',
	'zig',
	'zsh',
])

type PreviewKind = 'zip' | 'text' | 'pdf'

function extensionOf(name: string) {
	const dot = name.lastIndexOf('.')
	return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

function kindOf(attachment: Attachment | undefined): PreviewKind | undefined {
	const name = attachment?.filename
	if (typeof name !== 'string') return
	const extension = extensionOf(name)
	if (extension === 'zip') return 'zip'
	if (extension === 'pdf') return 'pdf'
	if (TEXT_EXTENSIONS.has(extension)) return 'text'
}

const isPreviewable = (attachment: Attachment | undefined) =>
	kindOf(attachment) !== undefined

const offsets = new Map<string, number>()

let messageStore: any
let selectedChannelStore: any

const labeled = new Set<string>()

function patchRows(message: MessageLike | undefined) {
	if (!message?.id || !Array.isArray(message.attachments)) return
	for (const attachment of message.attachments as any[]) {
		const kind = kindOf(attachment)
		if (!kind || !attachment?.id) continue
		if (kind === 'text' && attachment.textPreviewLabel) continue
		attachment.attachmentType = 'plaintext'
		attachment.textPreviewLabel = 'View'
		attachment.textPreviewHint =
			kind === 'pdf' ? 'Open PDF' : kind === 'zip' ? 'Browse ZIP' : 'View file'
		labeled.add(String(attachment.id))
		if (labeled.size > MAX_TRACKED) {
			const oldest = labeled.values().next().value
			if (oldest !== undefined) labeled.delete(oldest)
		}
	}
}

function openAttachment(attachment: Attachment) {
	const url = attachment.url ?? attachment.proxy_url
	if (
		!attachment.filename ||
		typeof url !== 'string' ||
		!ATTACHMENT_URL.test(url)
	)
		return false
	try {
		const kind = kindOf(attachment)
		if (kind === 'zip') openZipPreview(url, attachment.filename)
		else if (kind === 'pdf') openPdfPreview(url, attachment.filename)
		else openTextPreview(url, attachment.filename, attachment.size)
	} catch (error) {
		ToastActionCreators.open('FILE_PREVIEW_TOAST', {
			text: errorMessage(error, 'Could not open the preview.'),
			variant: 'critical',
		})
	}
	return true
}

function findAttachment(value: unknown, depth = 0): Attachment | undefined {
	if (!value || typeof value !== 'object' || depth > 3) return
	const candidate = value as Attachment & { fileName?: string }
	const name = candidate.filename ?? candidate.fileName
	const url = candidate.url ?? candidate.proxy_url
	if (typeof name === 'string' && typeof url === 'string')
		return { ...candidate, filename: name, url }
	for (const key of Object.keys(value as object)) {
		let child: unknown
		try {
			child = (value as any)[key]
		} catch {
			continue
		}
		const found = findAttachment(child, depth + 1)
		if (found) return found
	}
}

function attachmentFromUrl(args: unknown[]): Attachment | undefined {
	const url = args.find(
		(value): value is string =>
			typeof value === 'string' && ATTACHMENT_URL.test(value),
	)
	if (!url) return
	let filename = url.split('?')[0].split('/').pop() ?? ''
	try {
		filename = decodeURIComponent(filename)
	} catch {}
	return filename ? { filename, url } : undefined
}

function ownsPreview(attachment: Attachment) {
	const kind = kindOf(attachment)
	if (kind === 'zip' || kind === 'pdf') return true
	return (
		kind === 'text' &&
		attachment.id != null &&
		labeled.has(String(attachment.id))
	)
}

function patchPlaintextOpener(cleanup: (fn: () => void) => void) {
	cleanup(
		getModules(withProps<any>('openPlaintextFilePreview'), module => {
			if (typeof module?.openPlaintextFilePreview !== 'function') return
			cleanup(
				instead(
					module,
					'openPlaintextFilePreview',
					function (this: unknown, args, original) {
						try {
							const attachment = findAttachment(args) ?? attachmentFromUrl(args)
							if (
								attachment &&
								ownsPreview(attachment) &&
								openAttachment(attachment)
							)
								return
						} catch {}
						return Reflect.apply(original, this, args)
					},
				),
			)
		}),
	)
}

function attachmentFromEvent(handlers: any, event: unknown): boolean {
	const raw = event as
		| { nativeEvent?: Record<string, any> }
		| Record<string, any>
		| undefined
	const native: Record<string, any> | undefined =
		(raw as any)?.nativeEvent ?? (raw as any)
	if (!native || typeof native !== 'object') return false
	const id = native.attachmentId ?? native.attachment_id ?? native.id
	const url = native.url ?? native.attachmentUrl
	const known =
		(id != null && labeled.has(String(id))) ||
		(typeof url === 'string' && [...labeled].some(entry => url.includes(entry)))
	if (!known) return false
	const outer = messageFromEvent(
		handlers,
		native.messageId ?? native.message_id,
	)
	const attachments = outer ? (contentOf(outer).attachments ?? []) : []
	const attachment =
		attachments.find(item => id != null && String(item.id) === String(id)) ??
		attachments.find(
			item =>
				typeof url === 'string' && (item.url === url || item.proxy_url === url),
		) ??
		(Number.isInteger(Number(native.index))
			? attachments[Number(native.index)]
			: undefined)
	if (!attachment || !kindOf(attachment)) return false
	return openAttachment(attachment)
}

function resolveMessage(messageId: string): MessageLike | undefined {
	const channelId = selectedChannelStore?.getChannelId?.()
	let message: MessageLike | undefined = messageStore?.getMessage?.(
		channelId,
		messageId,
	)
	const reference = message?.messageReference
	if (
		reference &&
		reference.type === 0 &&
		reference.channel_id &&
		reference.channel_id !== channelId &&
		reference.message_id
	) {
		message =
			messageStore?.getMessage?.(reference.channel_id, reference.message_id) ??
			message
	}
	const snapshot = message?.messageSnapshots?.[0]?.message
	return snapshot ?? message
}

function messageFromEvent(
	handlers: any,
	rawId: unknown,
): MessageLike | undefined {
	try {
		const data = handlers?.getMessageData?.(rawId)
		const message = data?.message ?? data
		if (message && typeof message === 'object' && 'id' in message)
			return message as MessageLike
	} catch {}
	return rawId == null ? undefined : resolveMessage(String(rawId))
}

function contentOf(message: MessageLike): MessageLike {
	return message.messageSnapshots?.[0]?.message ?? message
}

function previewFromEvent(handlers: any, event: unknown): boolean {
	try {
		if (attachmentFromEvent(handlers, event)) return true
	} catch {}
	const native = (event as { nativeEvent?: Record<string, any> } | undefined)
		?.nativeEvent
	const index = Number(native?.index)
	if (!Number.isInteger(index)) return false
	const outer = messageFromEvent(handlers, native?.messageId)
	if (!outer?.id) return false
	const offset =
		offsets.get(String(outer.id)) ??
		(Array.isArray(outer.codedLinks) ? outer.codedLinks.length : 0)
	if (index < offset) return false
	const message = contentOf(outer)
	const zips = (message.attachments ?? []).filter(isPreviewable)
	const attachment = zips[index - offset]
	const url = attachment?.url ?? attachment?.proxy_url
	if (
		!attachment?.filename ||
		typeof url !== 'string' ||
		!ATTACHMENT_URL.test(url)
	)
		return false
	try {
		const kind = kindOf(attachment)
		if (kind === 'zip') openZipPreview(url, attachment.filename)
		else if (kind === 'pdf') openPdfPreview(url, attachment.filename)
		else openTextPreview(url, attachment.filename, attachment.size)
	} catch (error) {
		ToastActionCreators.open('FILE_PREVIEW_TOAST', {
			text: errorMessage(error, 'Could not open the preview.'),
			variant: 'critical',
		})
	}
	return true
}

const patchedHandlers = new WeakSet<object>()

function tapWrapper(this: unknown, args: any[], original: any) {
	if (previewFromEvent(this, args[0])) return
	return Reflect.apply(original, this, args)
}

function patchHandlers(handlers: any, cleanup: (fn: () => void) => void) {
	if (
		!handlers ||
		typeof handlers !== 'object' ||
		patchedHandlers.has(handlers)
	)
		return
	patchedHandlers.add(handlers)
	for (const key of TAP_HANDLERS)
		if (Object.hasOwn(handlers, key) && typeof handlers[key] === 'function')
			cleanup(instead(handlers, key, tapWrapper))
}

function hasTapHandler(value: any) {
	return TAP_HANDLERS.some(key => typeof value?.[key] === 'function')
}

function scanForHandlers(
	root: any,
	cleanup: (fn: () => void) => void,
	depth = 3,
) {
	const seen = new Set<object>()
	let budget = 300
	const visit = (value: any, level: number) => {
		if (!value || typeof value !== 'object' || seen.has(value) || budget <= 0)
			return
		seen.add(value)
		budget--
		if (hasTapHandler(value)) patchHandlers(value, cleanup)
		if (level >= depth) return
		let keys: string[] = []
		try {
			keys = Object.getOwnPropertyNames(value)
		} catch {}
		for (const key of keys) {
			let child: unknown
			try {
				child = value[key]
			} catch {
				continue
			}
			if (child && typeof child === 'object') visit(child, level + 1)
		}
	}
	visit(root, 0)
}

function patchEventEmitter(cleanup: (fn: () => void) => void) {
	const bridge = (globalThis as any).__fbBatchedBridge
	let emitter: any
	try {
		emitter = bridge?.getCallableModule?.('RCTEventEmitter')
	} catch {}
	if (typeof emitter?.receiveEvent !== 'function') return
	cleanup(
		instead(emitter, 'receiveEvent', function (this: unknown, args, original) {
			const [, type, nativeEvent] = args as [unknown, unknown, any]
			if (
				typeof type === 'string' &&
				/textpreview/i.test(type) &&
				nativeEvent
			) {
				try {
					console.log('[FilePreview] tap', type, JSON.stringify(nativeEvent))
					if (attachmentFromEvent(undefined, { nativeEvent })) return
				} catch {}
			}
			if (
				typeof type === 'string' &&
				/invite/i.test(type) &&
				nativeEvent &&
				typeof nativeEvent.messageId !== 'undefined' &&
				Number.isInteger(Number(nativeEvent.index))
			) {
				try {
					if (previewFromEvent(undefined, { nativeEvent })) return
				} catch {}
			}
			return Reflect.apply(original, this, args)
		}),
	)
}

function patchPrototypeMethods(
	prototype: any,
	cleanup: (fn: () => void) => void,
) {
	for (const key of Object.getOwnPropertyNames(prototype)) {
		if (key === 'constructor') continue
		const descriptor = Object.getOwnPropertyDescriptor(prototype, key)
		if (typeof descriptor?.value !== 'function') continue
		if (TAP_HANDLERS.includes(key)) {
			cleanup(instead(prototype, key, tapWrapper))
			continue
		}
		cleanup(
			instead(prototype, key, function (this: unknown, args, original) {
				scanForHandlers(this, cleanup, 2)
				return Reflect.apply(original, this, args)
			}),
		)
	}
}

const wrappedTaps = new WeakMap<object, Map<string, Function>>()

function wrappedTap(instance: any, key: string, original: Function) {
	let map = wrappedTaps.get(instance)
	if (!map) {
		map = new Map()
		wrappedTaps.set(instance, map)
	}
	const known = map.get(key)
	if (known && (known as any).__original === original) return known
	const wrapper = function (this: unknown, ...args: any[]) {
		try {
			if (previewFromEvent(instance, args[0])) return
		} catch {}
		return Reflect.apply(original, this, args)
	}
	;(wrapper as any).__original = original
	;(wrapper as any).__preview = true
	map.set(key, wrapper)
	return wrapper
}

function patchTapAccessors(prototype: any, cleanup: (fn: () => void) => void) {
	for (const key of TAP_HANDLERS) {
		const descriptor = Object.getOwnPropertyDescriptor(prototype, key)
		const getter = descriptor?.get
		if (!descriptor || !getter) continue
		Object.defineProperty(prototype, key, {
			...descriptor,
			get(this: any) {
				const value = getter.call(this)
				if (this === prototype || typeof value !== 'function') return value
				if ((value as any).__preview) return value
				const wrapper = wrappedTap(this, key, value)
				try {
					const own = Object.getOwnPropertyDescriptor(this, key)
					if (own && 'value' in own && own.configurable !== false)
						Object.defineProperty(this, key, {
							...own,
							value: wrapper,
						})
				} catch {}
				return wrapper
			},
		})
		cleanup(() => Object.defineProperty(prototype, key, descriptor))
	}
}

function patchHandlersClass(module: any, cleanup: (fn: () => void) => void) {
	const prototype = module?.MessagesHandlers?.prototype
	if (!prototype) return
	patchTapAccessors(prototype, cleanup)
	patchPrototypeMethods(prototype, cleanup)
	const descriptor = Object.getOwnPropertyDescriptor(prototype, 'params')
	const getter = descriptor?.get
	if (!descriptor || !getter) return
	Object.defineProperty(prototype, 'params', {
		...descriptor,
		get(this: unknown) {
			patchHandlers(this, cleanup)
			const result = getter.call(this)
			patchHandlers(result, cleanup)
			return result
		},
	})
	cleanup(() => Object.defineProperty(prototype, 'params', descriptor))
}

export default plugin({
	start({ cleanup }) {
		cleanup(
			getStore<any>('MessageStore', store => {
				messageStore = store
			}),
		)
		cleanup(
			getStore<any>('SelectedChannelStore', store => {
				selectedChannelStore = store
			}),
		)

		cleanup(
			getModuleWithImportedPath<any>(ROW_GENERATOR_PATH, module => {
				const prototype = module?.default?.prototype
				if (typeof prototype?.generate !== 'function') return
				cleanup(
					instead(
						prototype,
						'generate',
						function (this: unknown, args, original) {
							try {
								scanForHandlers(this, cleanup)
							} catch {}
							const row: any = Reflect.apply(original, this, args)
							try {
								patchRows(row?.message)
							} catch {}
							return row
						},
					),
				)
			}),
		)

		cleanup(
			getModuleWithImportedPath<any>(HANDLERS_PATH, module =>
				patchHandlersClass(module, cleanup),
			),
		)

		patchEventEmitter(cleanup)
		patchPlaintextOpener(cleanup)

		cleanup(() => offsets.clear())
		cleanup(closePreview)
	},
})
