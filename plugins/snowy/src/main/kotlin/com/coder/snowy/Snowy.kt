@file:JvmName("Snowy")

package com.coder.snowy

import android.app.Activity
import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeAsyncMethod
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

private const val TAG = "com.coder.snowy.view"
private const val MAX_PARTICLES = 400
private const val TWO_PI = (2 * PI).toFloat()

private enum class Effect(val key: String) {
    CLASSIC("classic"),
    CRYSTAL("crystal"),
    MINECRAFT("minecraft"),
    RAIN("rain"),
    PIXEL_RAIN("pixelrain"),
    SAKURA("sakura"),
    LEAVES("leaves"),
    CONFETTI("confetti"),
    STARS("stars"),
    HEARTS("hearts"),
    BUBBLES("bubbles"),
    FIREFLIES("fireflies"),
    ;

    companion object {
        fun of(key: String?) = entries.firstOrNull { it.key == key } ?: CRYSTAL
    }
}

private val COLORS = mapOf(
    "white" to 0xFFFFFFFF.toInt(),
    "ice" to 0xFFCDEBFF.toInt(),
    "silver" to 0xFFDADDE3.toInt(),
    "gold" to 0xFFFFD873.toInt(),
    "pink" to 0xFFFFB3D9.toInt(),
    "red" to 0xFFFF5C5C.toInt(),
    "green" to 0xFF7CE38B.toInt(),
    "purple" to 0xFFC49BFF.toInt(),
)

private val NATURAL = mapOf(
    Effect.CLASSIC to intArrayOf(0xFFFFFFFF.toInt()),
    Effect.CRYSTAL to intArrayOf(0xFFFFFFFF.toInt(), 0xFFE3F3FF.toInt()),
    Effect.MINECRAFT to intArrayOf(0xFFFFFFFF.toInt()),
    Effect.RAIN to intArrayOf(0xFFA9C4E8.toInt()),
    Effect.PIXEL_RAIN to intArrayOf(0xFF6F93D8.toInt()),
    Effect.SAKURA to intArrayOf(0xFFFFC4DD.toInt(), 0xFFFFADD0.toInt(), 0xFFFFE0EC.toInt()),
    Effect.LEAVES to intArrayOf(0xFFE8742A.toInt(), 0xFFD9481F.toInt(), 0xFFF2B33D.toInt(), 0xFFB5651D.toInt()),
    Effect.CONFETTI to intArrayOf(0xFFFF5C5C.toInt(), 0xFFFFD34D.toInt(), 0xFF5CD68A.toInt(), 0xFF5CA8FF.toInt(), 0xFFC77DFF.toInt(), 0xFFFF8AD8.toInt()),
    Effect.STARS to intArrayOf(0xFFFFF4C2.toInt(), 0xFFFFFFFF.toInt()),
    Effect.HEARTS to intArrayOf(0xFFFF5C7A.toInt(), 0xFFFF8FB1.toInt()),
    Effect.BUBBLES to intArrayOf(0xFFBDE6FF.toInt()),
    Effect.FIREFLIES to intArrayOf(0xFFE8FF7A.toInt()),
)

private data class Config(
    val enabled: Boolean = true,
    val effect: Effect = Effect.CRYSTAL,
    val amount: Int = 90,
    val speed: Float = 1f,
    val size: Float = 1f,
    val wind: Float = 0f,
    val sway: Float = 0.5f,
    val opacity: Float = 0.85f,
    val color: Int? = null,
) {
    fun active(): Boolean = enabled

    fun palette(): IntArray = color?.let { intArrayOf(it) } ?: NATURAL[effect] ?: intArrayOf(Color.WHITE)

    companion object {
        fun parse(json: JSONObject) = Config(
            enabled = json.optBoolean("enabled", true),
            effect = Effect.of(json.optString("style")),
            amount = json.optInt("amount", 90).coerceIn(5, MAX_PARTICLES),
            speed = json.optDouble("speed", 1.0).toFloat().coerceIn(0.1f, 4f),
            size = json.optDouble("size", 1.0).toFloat().coerceIn(0.3f, 4f),
            wind = json.optDouble("wind", 0.0).toFloat().coerceIn(-1f, 1f),
            sway = json.optDouble("sway", 0.5).toFloat().coerceIn(0f, 1f),
            opacity = json.optDouble("opacity", 0.85).toFloat().coerceIn(0.05f, 1f),
            color = COLORS[json.optString("color")],
        )
    }
}

private class Particle {
    var x = 0f
    var y = 0f
    var depth = 1f
    var layer = 0
    var speed = 0f
    var phase = 0f
    var phaseSpeed = 0f
    var angle = 0f
    var spin = 0f
    var shade = 1f
    var pattern = 0
    var tint = 0
    var wanderX = 0f
    var wanderY = 0f
}

private val PIXEL_FLAKES = arrayOf(
    arrayOf("#"),
    arrayOf("#"),
    arrayOf("#"),
    arrayOf("#.", ".#"),
    arrayOf(".#", "#."),
    arrayOf(".#.", "###", ".#."),
    arrayOf(".#.", "###", ".#."),
    arrayOf("#.#", ".#.", "#.#"),
    arrayOf("#.#", ".#.", "#.#"),
    arrayOf(".#.", "#.#", ".#."),
    arrayOf("##", "##"),
)

private val PIXEL_DROPS = arrayOf(
    arrayOf("+", "#", "#", "#"),
    arrayOf("+", "#", "#", "#", "#"),
    arrayOf("+", "+", "#", "#", "#", "#"),
)

private val MINECRAFT_LAYERS = floatArrayOf(0.55f, 0.75f, 1f)
private const val MINECRAFT_BANDS = 4

private class Painter(private val density: Float) {
    private val soft = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val block = Paint().apply { isAntiAlias = false }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()
    private val rect = RectF()

    private fun shadeOf(color: Int, factor: Float): Int =
        Color.argb(
            Color.alpha(color),
            (Color.red(color) * factor).toInt().coerceIn(0, 255),
            (Color.green(color) * factor).toInt().coerceIn(0, 255),
            (Color.blue(color) * factor).toInt().coerceIn(0, 255),
        )

    fun pixelSize(cfg: Config, p: Particle) =
        if (cfg.effect == Effect.MINECRAFT) max(1f, ((0.7f + 4.3f * p.depth * p.depth) * density * cfg.size).roundToInt().toFloat())
        else max(1f, floor((1.1f + 1.9f * p.depth) * density * cfg.size))

    fun draw(canvas: Canvas, p: Particle, x: Float, y: Float, cfg: Config, time: Float) {
        val palette = cfg.palette()
        val color = palette[p.tint % palette.size]
        val baseAlpha = cfg.opacity * (0.45f + 0.55f * p.depth) * p.shade
        val s = cfg.size
        when (cfg.effect) {
            Effect.CLASSIC -> {
                soft.color = color
                soft.alpha = alpha(baseAlpha)
                canvas.drawCircle(x, y, (1.4f + 2.6f * p.depth) * density * s, soft)
            }
            Effect.CRYSTAL -> {
                val arm = (3f + 5f * p.depth) * density * s
                line.color = color
                line.alpha = alpha(baseAlpha)
                line.strokeWidth = max(1f, 0.9f * density * s * p.depth)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(p.angle)
                for (i in 0 until 6) {
                    canvas.drawLine(0f, 0f, 0f, -arm, line)
                    canvas.drawLine(0f, -arm * 0.55f, -arm * 0.28f, -arm * 0.8f, line)
                    canvas.drawLine(0f, -arm * 0.55f, arm * 0.28f, -arm * 0.8f, line)
                    canvas.rotate(60f)
                }
                canvas.restore()
            }
            Effect.MINECRAFT -> {
                val gray = if (cfg.color == null) shadeOf(color, p.shade) else color
                drawPixels(canvas, PIXEL_FLAKES[p.pattern % PIXEL_FLAKES.size], x, y, pixelSize(cfg, p), gray, cfg.opacity * (0.55f + 0.45f * p.depth))
            }
            Effect.PIXEL_RAIN -> drawPixels(canvas, PIXEL_DROPS[p.pattern % PIXEL_DROPS.size], x, y, pixelSize(cfg, p), color, baseAlpha * 0.8f)
            Effect.RAIN -> {
                val length = (12f + 16f * p.depth) * density * s
                val slant = cfg.wind * 0.45f
                line.color = color
                line.alpha = alpha(baseAlpha * 0.75f)
                line.strokeWidth = max(1f, 1.1f * density * p.depth * s)
                canvas.drawLine(x, y, x - slant * length, y - length, line)
            }
            Effect.SAKURA -> {
                val size = (4f + 4f * p.depth) * density * s
                val flip = 0.35f + 0.65f * abs(cos(time * p.phaseSpeed + p.phase))
                soft.color = color
                soft.alpha = alpha(baseAlpha)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(p.angle)
                canvas.scale(flip, 1f)
                path.reset()
                path.moveTo(0f, -size)
                path.cubicTo(size * 0.9f, -size * 0.6f, size * 0.7f, size * 0.7f, 0f, size)
                path.cubicTo(-size * 0.7f, size * 0.7f, -size * 0.9f, -size * 0.6f, 0f, -size)
                path.close()
                canvas.drawPath(path, soft)
                soft.color = shadeOf(color, 0.82f)
                soft.alpha = alpha(baseAlpha)
                canvas.drawCircle(0f, -size * 0.78f, size * 0.14f, soft)
                canvas.restore()
            }
            Effect.LEAVES -> {
                val size = (5f + 5f * p.depth) * density * s
                val flip = 0.3f + 0.7f * abs(cos(time * p.phaseSpeed + p.phase))
                soft.color = color
                soft.alpha = alpha(baseAlpha)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(p.angle)
                canvas.scale(flip, 1f)
                path.reset()
                path.moveTo(0f, -size)
                path.quadTo(size * 0.85f, -size * 0.2f, 0f, size)
                path.quadTo(-size * 0.85f, -size * 0.2f, 0f, -size)
                path.close()
                canvas.drawPath(path, soft)
                line.color = shadeOf(color, 0.7f)
                line.alpha = alpha(baseAlpha)
                line.strokeWidth = max(1f, 0.8f * density)
                canvas.drawLine(0f, -size * 0.8f, 0f, size * 1.25f, line)
                canvas.restore()
            }
            Effect.CONFETTI -> {
                val w = (2.5f + 2.5f * p.depth) * density * s
                val h = w * 1.8f
                val flip = cos(time * p.phaseSpeed * 2.2f + p.phase)
                soft.color = if (flip < 0) shadeOf(color, 0.75f) else color
                soft.alpha = alpha(baseAlpha)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(p.angle)
                canvas.scale(max(0.12f, abs(flip)), 1f)
                rect.set(-w / 2, -h / 2, w / 2, h / 2)
                canvas.drawRect(rect, soft)
                canvas.restore()
            }
            Effect.STARS -> {
                val twinkle = 0.35f + 0.65f * (0.5f + 0.5f * sin(time * p.phaseSpeed * 2.4f + p.phase))
                val size = (3f + 4f * p.depth) * density * s * (0.75f + 0.25f * twinkle)
                soft.color = color
                soft.alpha = alpha(baseAlpha * twinkle)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(p.angle * 0.2f)
                path.reset()
                path.moveTo(0f, -size)
                path.quadTo(0f, 0f, size, 0f)
                path.quadTo(0f, 0f, 0f, size)
                path.quadTo(0f, 0f, -size, 0f)
                path.quadTo(0f, 0f, 0f, -size)
                path.close()
                canvas.drawPath(path, soft)
                canvas.restore()
            }
            Effect.HEARTS -> {
                val size = (4f + 4f * p.depth) * density * s
                soft.color = color
                soft.alpha = alpha(baseAlpha)
                canvas.save()
                canvas.translate(x, y)
                canvas.rotate(sin(time * p.phaseSpeed + p.phase) * 14f)
                path.reset()
                path.moveTo(0f, size * 0.95f)
                path.cubicTo(-size * 1.3f, size * 0.05f, -size * 0.75f, -size * 1.05f, 0f, -size * 0.35f)
                path.cubicTo(size * 0.75f, -size * 1.05f, size * 1.3f, size * 0.05f, 0f, size * 0.95f)
                path.close()
                canvas.drawPath(path, soft)
                canvas.restore()
            }
            Effect.BUBBLES -> {
                val radius = (3.5f + 6f * p.depth) * density * s
                line.color = color
                line.alpha = alpha(baseAlpha * 0.8f)
                line.strokeWidth = max(1f, 1f * density)
                canvas.drawCircle(x, y, radius, line)
                soft.color = Color.WHITE
                soft.alpha = alpha(baseAlpha * 0.7f)
                canvas.drawCircle(x - radius * 0.38f, y - radius * 0.38f, radius * 0.18f, soft)
            }
            Effect.FIREFLIES -> {
                val blink = 0.25f + 0.75f * (0.5f + 0.5f * sin(time * p.phaseSpeed * 1.8f + p.phase))
                val radius = (2f + 2f * p.depth) * density * s
                val halo = radius * 4f
                glow.shader = RadialGradient(
                    x, y, halo,
                    Color.argb(alpha(baseAlpha * blink * 0.55f), Color.red(color), Color.green(color), Color.blue(color)),
                    Color.argb(0, Color.red(color), Color.green(color), Color.blue(color)),
                    Shader.TileMode.CLAMP,
                )
                canvas.drawCircle(x, y, halo, glow)
                glow.shader = null
                soft.color = color
                soft.alpha = alpha(baseAlpha * blink)
                canvas.drawCircle(x, y, radius, soft)
            }
        }
    }

    private fun alpha(value: Float) = (255 * value).roundToInt().coerceIn(0, 255)

    private fun drawPixels(canvas: Canvas, pattern: Array<String>, x: Float, y: Float, pixel: Float, color: Int, opacity: Float) {
        val rows = pattern.size
        val cols = pattern[0].length
        val left = (x - cols * pixel / 2f).roundToInt().toFloat()
        val top = (y - rows * pixel / 2f).roundToInt().toFloat()
        for (r in 0 until rows) {
            val row = pattern[r]
            for (c in 0 until cols) {
                val cell = row[c]
                if (cell == '.') continue
                block.color = if (cell == '+') shadeOf(color, 0.8f) else color
                block.alpha = alpha(if (cell == '+') opacity * 0.75f else opacity)
                val px = left + c * pixel
                val py = top + r * pixel
                canvas.drawRect(px, py, px + pixel, py + pixel, block)
            }
        }
    }
}

private class Motion(private val density: Float) {
    fun spawn(p: Particle, cfg: Config, random: Random, width: Int, height: Int, anywhere: Boolean) {
        val effect = cfg.effect
        if (effect == Effect.MINECRAFT) {
            val r = random.nextFloat()
            p.depth = 0.18f + 0.82f * r * r
            p.layer = min(MINECRAFT_BANDS - 1, (p.depth * MINECRAFT_BANDS).toInt())
        } else if (effect == Effect.PIXEL_RAIN) {
            p.layer = random.nextInt(MINECRAFT_LAYERS.size)
            p.depth = MINECRAFT_LAYERS[p.layer]
        } else {
            p.layer = 0
            p.depth = 0.45f + random.nextFloat() * 0.55f
        }
        val rising = effect == Effect.BUBBLES || effect == Effect.HEARTS
        val margin = 30f * density
        p.x = random.nextFloat() * width
        p.y = when {
            anywhere -> random.nextFloat() * height
            rising -> height + random.nextFloat() * margin
            else -> -random.nextFloat() * margin
        }
        val base = when (effect) {
            Effect.CLASSIC, Effect.CRYSTAL -> 38f + random.nextFloat() * 34f
            Effect.MINECRAFT -> 34f + random.nextFloat() * 10f
            Effect.RAIN -> 520f + random.nextFloat() * 260f
            Effect.PIXEL_RAIN -> 360f + random.nextFloat() * 60f
            Effect.SAKURA -> 34f + random.nextFloat() * 22f
            Effect.LEAVES -> 46f + random.nextFloat() * 30f
            Effect.CONFETTI -> 70f + random.nextFloat() * 50f
            Effect.STARS -> 12f + random.nextFloat() * 10f
            Effect.HEARTS -> 28f + random.nextFloat() * 22f
            Effect.BUBBLES -> 30f + random.nextFloat() * 30f
            Effect.FIREFLIES -> 0f
        }
        p.speed = base * density * p.depth
        p.phase = random.nextFloat() * TWO_PI
        p.phaseSpeed = 0.6f + random.nextFloat() * 1.2f
        p.angle = random.nextFloat() * 360f
        p.spin = (random.nextFloat() - 0.5f) * when (effect) {
            Effect.CONFETTI -> 360f
            Effect.LEAVES, Effect.SAKURA -> 160f
            else -> 70f
        }
        p.shade = when (effect) {
            Effect.MINECRAFT -> min(0.95f, 0.58f + 0.3f * p.depth + random.nextFloat() * 0.12f)
            Effect.PIXEL_RAIN -> 0.8f + random.nextFloat() * 0.2f
            else -> 0.55f + random.nextFloat() * 0.45f
        }
        p.pattern = random.nextInt(64)
        p.tint = random.nextInt(64)
        p.wanderX = (random.nextFloat() - 0.5f) * 30f * density
        p.wanderY = (random.nextFloat() - 0.5f) * 30f * density
    }

    fun step(p: Particle, cfg: Config, time: Float, dt: Float, width: Int, height: Int, random: Random) {
        val effect = cfg.effect
        val wind = cfg.wind * 70f * density
        val margin = 40f * density
        when (effect) {
            Effect.FIREFLIES -> {
                p.wanderX += (random.nextFloat() - 0.5f) * 60f * density * dt
                p.wanderY += (random.nextFloat() - 0.5f) * 60f * density * dt
                p.wanderX = p.wanderX.coerceIn(-28f * density, 28f * density)
                p.wanderY = p.wanderY.coerceIn(-28f * density, 28f * density)
                p.x += (p.wanderX * cfg.speed + wind * 0.3f) * dt
                p.y += p.wanderY * cfg.speed * dt
                if (p.y < -margin) p.y += height + margin * 2
                if (p.y > height + margin) p.y -= height + margin * 2
            }
            Effect.BUBBLES, Effect.HEARTS -> {
                p.y -= p.speed * cfg.speed * dt
                p.x += (wind * p.depth * cfg.speed + cos(time * p.phaseSpeed + p.phase) * cfg.sway * 14f * density) * dt
                if (p.y < -margin) spawn(p, cfg, random, width, height, false)
            }
            Effect.RAIN, Effect.PIXEL_RAIN -> {
                p.y += p.speed * cfg.speed * dt
                p.x += wind * 2.2f * p.depth * cfg.speed * dt
                if (p.y > height + margin) spawn(p, cfg, random, width, height, false)
            }
            else -> {
                p.y += p.speed * cfg.speed * dt
                val flutter = when (effect) {
                    Effect.LEAVES, Effect.SAKURA -> 22f
                    Effect.MINECRAFT -> 0f
                    else -> 10f
                }
                p.x += (wind * p.depth * cfg.speed + cos(time * p.phaseSpeed + p.phase) * cfg.sway * flutter * density) * dt
                p.angle += p.spin * dt
                if (p.y > height + margin) spawn(p, cfg, random, width, height, false)
            }
        }
        if (p.x < -margin) p.x += width + margin * 2
        if (p.x > width + margin) p.x -= width + margin * 2
    }

    fun offsetX(p: Particle, cfg: Config, time: Float): Float = when (cfg.effect) {
        Effect.MINECRAFT -> sin(time * p.phaseSpeed * 0.6f + p.phase) * cfg.sway * 12f * density * p.depth
        Effect.CLASSIC, Effect.CRYSTAL -> sin(time * p.phaseSpeed + p.phase) * cfg.sway * 18f * density * p.depth
        Effect.STARS -> sin(time * p.phaseSpeed * 0.5f + p.phase) * cfg.sway * 8f * density
        else -> 0f
    }
}

private class SnowView(context: Context) : View(context) {
    private val density = resources.displayMetrics.density
    private val random = Random(SystemClock.elapsedRealtimeNanos())
    private val particles = ArrayList<Particle>()
    private val painter = Painter(density)
    private val motion = Motion(density)
    private var last = 0L
    private var time = 0f
    var config = Config()
        set(value) {
            val reset = field.effect != value.effect
            field = value
            if (reset) particles.clear()
            sync()
            last = 0L
            invalidate()
        }

    init {
        tag = TAG
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        setWillNotDraw(false)
    }

    override fun onTouchEvent(event: MotionEvent?): Boolean = false

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        particles.clear()
        sync()
    }

    private fun sync() {
        if (width == 0 || height == 0) return
        val target = config.amount
        while (particles.size > target) particles.removeAt(particles.size - 1)
        while (particles.size < target) particles.add(Particle().also { motion.spawn(it, config, random, width, height, true) })
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        last = 0L
        postInvalidateOnAnimation()
    }

    override fun onDraw(canvas: Canvas) {
        val cfg = config
        if (!cfg.active() || width == 0 || height == 0) {
            last = 0L
            return
        }
        val now = SystemClock.uptimeMillis()
        val dt = if (last == 0L) 0f else min(0.05f, (now - last) / 1000f)
        last = now
        time += dt
        for (p in particles) {
            motion.step(p, cfg, time, dt, width, height, random)
            painter.draw(canvas, p, p.x + motion.offsetX(p, cfg, time), p.y, cfg, time)
        }
        postInvalidateOnAnimation()
    }
}

private object Preview {
    fun render(context: Context, cfg: Config, widthDp: Int, heightDp: Int): String {
        val density = context.resources.displayMetrics.density
        val width = (widthDp * density).toInt().coerceIn(80, 2000)
        val height = (heightDp * density).toInt().coerceIn(40, 1000)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val background = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1E1F22.toInt() }
        val radius = 12f * density
        canvas.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), radius, radius, background)
        val painter = Painter(density)
        val motion = Motion(density)
        val random = Random(7)
        val shown = cfg.copy(opacity = max(cfg.opacity, 0.6f))
        val count = when (cfg.effect) {
            Effect.RAIN, Effect.PIXEL_RAIN -> 22
            Effect.MINECRAFT -> 60
            else -> 14
        }
        canvas.save()
        val clip = Path().apply { addRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), radius, radius, Path.Direction.CW) }
        canvas.clipPath(clip)
        val inset = 14f * density
        for (i in 0 until count) {
            val p = Particle()
            motion.spawn(p, shown, random, width, height, true)
            p.x = inset + (width - inset * 2) * ((i + random.nextFloat() * 0.8f) / count)
            p.y = inset + random.nextFloat() * (height - inset * 2)
            if (cfg.effect != Effect.MINECRAFT) p.shade = max(p.shade, 0.85f)
            painter.draw(canvas, p, p.x, p.y, shown, 1.3f + i * 0.37f)
        }
        canvas.restore()
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        bitmap.recycle()
        return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }
}

private object Snow {
    private val main = Handler(Looper.getMainLooper())
    private var app: Application? = null
    private var view: SnowView? = null
    private var activity: Activity? = null
    var config = Config()
        private set

    private val callbacks = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityResumed(activity: Activity) = attach(activity)
        override fun onActivityDestroyed(activity: Activity) {
            if (Snow.activity === activity) detach()
        }
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
        override fun onActivityStarted(activity: Activity) {}
        override fun onActivityStopped(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    }

    fun install(application: Application) {
        if (app != null) return
        app = application
        application.registerActivityLifecycleCallbacks(callbacks)
    }

    fun uninstall() {
        main.post {
            app?.unregisterActivityLifecycleCallbacks(callbacks)
            app = null
            detach()
        }
    }

    private fun removeStale(decor: ViewGroup) {
        for (i in decor.childCount - 1 downTo 0) {
            val child = decor.getChildAt(i)
            if (child !== view && child.tag == TAG) decor.removeViewAt(i)
        }
    }

    fun attach(target: Activity) {
        main.post {
            val decor = target.window?.decorView as? ViewGroup ?: return@post
            removeStale(decor)
            if (activity === target && view?.parent === decor) {
                view?.bringToFront()
                view?.postInvalidateOnAnimation()
                return@post
            }
            detach()
            activity = target
            val snow = SnowView(target).also { it.config = config }
            decor.addView(snow, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            view = snow
        }
    }

    fun detach() {
        view?.let { (it.parent as? ViewGroup)?.removeView(it) }
        view = null
        activity = null
    }

    fun configure(next: Config) {
        main.post {
            config = next
            view?.let {
                it.config = next
                it.postInvalidateOnAnimation()
            }
        }
    }
}

private fun currentApplication(): Application? =
    try {
        Class.forName("android.app.ActivityThread").getMethod("currentApplication").invoke(null) as? Application
    } catch (_: Throwable) {
        null
    }

private fun parseArgs(args: List<Any?>): JSONObject =
    runCatching { JSONObject(args.getOrNull(0) as? String ?: "{}") }.getOrDefault(JSONObject())

@Suppress("UNUSED")
val snowy = plugin {
    start {
        currentApplication()?.let { Snow.install(it) }
        withAppContext { context ->
            (context.applicationContext as? Application ?: currentApplication())?.let { Snow.install(it) }
        }
        withAppActivity { activity ->
            (activity.application ?: currentApplication())?.let { Snow.install(it) }
            Snow.attach(activity)
        }

        registerNativeAsyncMethod("com.coder.snowy.configure") { args ->
            Snow.configure(Config.parse(parseArgs(args)))
            true
        }

        registerNativeAsyncMethod("com.coder.snowy.preview") { args ->
            val app = currentApplication() ?: throw IllegalStateException("No context")
            val cfg = Config.parse(parseArgs(args))
            val width = (args.getOrNull(1) as? Number)?.toInt() ?: 320
            val height = (args.getOrNull(2) as? Number)?.toInt() ?: 110
            withContext(Dispatchers.Default) { Preview.render(app, cfg, width, height) }
        }
    }

    stop {
        Snow.uninstall()
    }
}
