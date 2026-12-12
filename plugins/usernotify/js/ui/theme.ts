import { Tokens } from '@valenced/discord/common/tokens'
import { Stores } from '@valenced/discord/flux'

const HEX = /^#[0-9a-f]{3,8}$/i

export function token(name: string, fallback?: string): string | undefined {
	if (HEX.test(name)) return name
	try {
		const module: any = Tokens
		const definition = module?.default?.colors?.[name]
		if (typeof definition === 'string') return definition
		const resolve = module?.default?.internal?.resolveSemanticColor
		const theme = (Stores as any)?.ThemeStore?.theme ?? 'dark'
		if (definition != null && typeof resolve === 'function') {
			const value = resolve(theme, definition)
			if (typeof value === 'string') return value
		}
	} catch {}
	return fallback
}

export const colors = {
	get text() {
		return token('TEXT_DEFAULT')
	},
	get heading() {
		return token('MOBILE_TEXT_HEADING_PRIMARY') ?? token('TEXT_STRONG')
	},
	get muted() {
		return token('TEXT_MUTED')
	},
	get brand() {
		return token('BRAND_500', '#5865F2')
	},
	get surface() {
		return token('BACKGROUND_SURFACE_HIGH')
	},
	get chip() {
		return token('BACKGROUND_MOD_SUBTLE')
	},
	get border() {
		return token('BORDER_SUBTLE')
	},
	get toast() {
		return (
			token('MOBILE_TOAST_BACKGROUND_DEFAULT') ??
			token('BACKGROUND_SURFACE_HIGH')
		)
	},
}
