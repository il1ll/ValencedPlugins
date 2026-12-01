@file:JvmName("TextAnimationPlugin")

package com.coder.textanimation

import android.content.SharedPreferences
import android.graphics.Canvas
import android.text.InputType
import android.text.method.PasswordTransformationMethod
import android.widget.EditText
import android.widget.TextView
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeMethod
import com.coder.textanimation.engine.Main
import com.coder.textanimation.engine.TtcuzPlugin
import org.json.JSONObject
import java.io.File

private const val LEGACY_FILE = "settings.json"
private const val CHAT_INPUT = "com.discord.chat.input.views.DCDChatInput"
private val unhooks = mutableListOf<XC_MethodHook.Unhook>()
private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())

@Volatile private var engine: Main? = null
@Volatile private var chatInputClass: Class<*>? = null
@Volatile private var preview = false

private fun prefs(): SharedPreferences? = TtcuzPlugin.store()

private fun handles(view: EditText): Boolean {
	val p = prefs() ?: return false
	if (!p.getBoolean("enabled", true)) return false
	if (view.transformationMethod is PasswordTransformationMethod) return false
	val variation = view.inputType and InputType.TYPE_MASK_VARIATION
	if (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
		variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD ||
		variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
		variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD
	) return false
	return view.javaClass === chatInputClass || p.getBoolean("everywhere", false) || preview
}

private fun settingsMap(): Map<String, Any?> {
	val out = HashMap<String, Any?>()
	prefs()?.all?.forEach { (key, value) -> if (value is Boolean || value is Number) out[key] = value }
	out["cursorSupported"] = true
	return out
}

private fun applySettings(patch: Map<*, *>, clear: Boolean = false) {
	val p = prefs() ?: return
	val edit = p.edit()
	if (clear) {
		val keep = p.all.filterKeys { it == "everywhere" || it == "enabled" || it == "migrated" }
		edit.clear()
		keep.forEach { (key, value) -> if (value is Boolean) edit.putBoolean(key, value) }
	}
	for ((key, value) in patch) {
		val name = key as? String ?: continue
		when (value) {
			is Boolean -> edit.putBoolean(name, value)
			is Number -> edit.putInt(name, Math.round(value.toDouble()).toInt())
			null -> edit.remove(name)
		}
	}
	edit.commit()
}

private fun migrate(file: File) {
	val p = prefs() ?: return
	if (!file.exists() || p.getBoolean("migrated", false)) return
	runCatching {
		val old = JSONObject(file.readText())
		val edit = p.edit()
		if (old.has("duration")) edit.putInt("duration", old.getInt("duration").coerceIn(80, 800))
		if (old.has("slide")) edit.putBoolean("slide", old.getBoolean("slide"))
		if (old.has("slideDp")) edit.putInt("slide_dp", old.getInt("slideDp"))
		if (old.has("blur")) edit.putBoolean("blur", old.getBoolean("blur"))
		if (old.has("pop")) edit.putBoolean("scale", old.getBoolean("pop"))
		if (old.optBoolean("tilt", false)) edit.putInt("tilt", 20)
		if (old.has("cursor")) edit.putBoolean("caret", old.getBoolean("cursor"))
		if (old.has("cursorTrail")) edit.putBoolean("liquid", old.getBoolean("cursorTrail"))
		if (old.has("everywhere")) edit.putBoolean("everywhere", old.getBoolean("everywhere"))
		when (old.optString("deleteFx")) {
			"off" -> edit.putBoolean("particles", false).putBoolean("ghosts", false)
			"drop" -> edit.putInt("style", 4)
			"dust" -> edit.putInt("style", 0)
		}
		edit.putBoolean("migrated", true).commit()
	}
}

private val drawHook = object : XC_MethodHook() {
	override fun beforeHookedMethod(param: MethodHookParam) {
		val view = param.thisObject as? EditText ?: return
		val main = engine ?: return
		runCatching {
			if (handles(view)) {
				if (!main.attached(view)) {
					main.attachOne(view)
					main.watchSendNear(view)
				}
			} else if (main.attached(view)) {
				main.detachInput(view)
			}
		}.onFailure { XposedBridge.log("[TextAnimation] attach failed: $it") }
	}
}

val textAnimationPlugin = plugin {
	start {
		migrate(File(storageDir, LEGACY_FILE))

		chatInputClass = runCatching { classLoader.loadClass(CHAT_INPUT) }
			.onFailure { log.w("$CHAT_INPUT not found; only 'every text field' will animate") }
			.getOrNull()

		mainHandler.post {
			runCatching {
				Main.enabled = true
				engine = Main().also { it.onStart() }
			}.onFailure { log.e("could not start the animation engine", it) }
		}

		runCatching {
			val onDraw = TextView::class.java.getDeclaredMethod("onDraw", Canvas::class.java)
			unhooks += XposedBridge.hookMethod(onDraw, drawHook)
		}.onFailure {
			log.e("could not hook TextView.onDraw", it)
			errors.tryEmit(it)
		}

		registerNativeMethod("${manifest.id}.getSettings") { _ -> settingsMap() }
		registerNativeMethod("${manifest.id}.setSettings") { args ->
			applySettings(args.firstOrNull() as? Map<*, *> ?: emptyMap<Any, Any>())
			mainHandler.post { runCatching { engine?.reloadConfig() } }
			settingsMap()
		}
		registerNativeMethod("${manifest.id}.resetSettings") { args ->
			applySettings(args.firstOrNull() as? Map<*, *> ?: emptyMap<Any, Any>(), clear = true)
			mainHandler.post { runCatching { engine?.reloadConfig() } }
			settingsMap()
		}
		registerNativeMethod("${manifest.id}.setPreview") { args ->
			preview = args.firstOrNull() as? Boolean ?: false
			true
		}
	}

	stop {
		unhooks.forEach { it.unhook() }
		unhooks.clear()
		preview = false
		mainHandler.post {
			runCatching {
				Main.enabled = false
				engine?.onStop()
				engine = null
			}
		}
	}
}
