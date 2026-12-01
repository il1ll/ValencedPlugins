@file:JvmName("MuteBubble")

package com.coder.mutebubble

import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeAsyncMethod
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max

private const val BUBBLE_DP = 56
private const val GAP_DP = 16
private const val POLL_MS = 3000L
private const val WAIT_MS = 25000L
private const val OWNER_KEY = "com.coder.mutebubble.owner"
private const val VIEWS_KEY = "com.coder.mutebubble.views"

private enum class Kind { MUTE, DEAFEN }

private object Registry {
    private val store: MutableMap<Any, Any> = System.getProperties()

    fun claim(owner: Any) {
        synchronized(store) {
            store[OWNER_KEY] = owner
        }
    }

    fun owns(owner: Any): Boolean = synchronized(store) { store[OWNER_KEY] === owner }

    fun release(owner: Any) {
        synchronized(store) {
            if (store[OWNER_KEY] === owner) store.remove(OWNER_KEY)
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun views(): MutableList<View> = synchronized(store) {
        (store[VIEWS_KEY] as? MutableList<View>) ?: mutableListOf<View>().also { store[VIEWS_KEY] = it }
    }

    fun add(view: View) {
        val list = views()
        synchronized(list) { list.add(view) }
    }

    fun remove(view: View) {
        val list = views()
        synchronized(list) { list.remove(view) }
    }

    fun clearForeign(windowManager: WindowManager, keep: Collection<View>) {
        val list = views()
        val stale = synchronized(list) { list.filter { it !in keep } }
        for (view in stale) {
            try {
                if (view.isAttachedToWindow) windowManager.removeViewImmediate(view)
            } catch (_: Throwable) {
            }
            synchronized(list) { list.remove(view) }
        }
    }
}

private class BubbleView(context: Context, val kind: Kind) : View(context) {
    var active = false
        set(value) {
            field = value
            invalidate()
        }

    private val density = resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.5f * density
        color = 0x33FFFFFF
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val size = (BUBBLE_DP * density).toInt()
        setMeasuredDimension(size, size)
    }

    override fun onDraw(canvas: Canvas) {
        val size = width.toFloat()
        val center = size / 2f
        val background = if (active) 0xFFDA373C.toInt() else 0xFF2B2D31.toInt()

        fill.color = background
        canvas.drawCircle(center, center, center - density, fill)
        if (!active) canvas.drawCircle(center, center, center - density, ring)

        val unit = size / 40f
        val left = center - 12f * unit
        val top = center - 12f * unit
        fun x(value: Float) = left + value * unit
        fun y(value: Float) = top + value * unit

        fill.color = 0xFFFFFFFF.toInt()
        stroke.color = 0xFFFFFFFF.toInt()
        stroke.strokeWidth = 2f * unit

        when (kind) {
            Kind.MUTE -> {
                canvas.drawRoundRect(RectF(x(9f), y(2f), x(15f), y(14f)), 3f * unit, 3f * unit, fill)
                canvas.drawArc(RectF(x(5.5f), y(5f), x(18.5f), y(17f)), 0f, 180f, false, stroke)
                canvas.drawLine(x(12f), y(17f), x(12f), y(21f), stroke)
                canvas.drawLine(x(8.5f), y(21f), x(15.5f), y(21f), stroke)
            }
            Kind.DEAFEN -> {
                canvas.drawArc(RectF(x(3.5f), y(3.5f), x(20.5f), y(20.5f)), 180f, 180f, false, stroke)
                canvas.drawLine(x(3.5f), y(12f), x(3.5f), y(15f), stroke)
                canvas.drawLine(x(20.5f), y(12f), x(20.5f), y(15f), stroke)
                canvas.drawRoundRect(RectF(x(2.5f), y(13f), x(8f), y(21f)), 2f * unit, 2f * unit, fill)
                canvas.drawRoundRect(RectF(x(16f), y(13f), x(21.5f), y(21f)), 2f * unit, 2f * unit, fill)
            }
        }

        if (active) {
            stroke.color = background
            stroke.strokeWidth = 5f * unit
            canvas.drawLine(x(4f), y(3f), x(20f), y(21f), stroke)
            stroke.color = 0xFFFFFFFF.toInt()
            stroke.strokeWidth = 2f * unit
            canvas.drawLine(x(4f), y(3f), x(20f), y(21f), stroke)
        }
    }
}

private class Floating(val kind: Kind) {
    var view: BubbleView? = null
    var params: WindowManager.LayoutParams? = null
    var savedX = -1
    var savedY = -1
}

private class BubbleController(private val context: Context) {
    private val handler = Handler(Looper.getMainLooper())
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val density = context.resources.displayMetrics.density
    private val size = (BUBBLE_DP * density).toInt()
    private val gap = (GAP_DP * density).toInt()
    val actions = Channel<String>(Channel.UNLIMITED)

    private val startedActivities = mutableSetOf<Activity>()
    private var reportedInCall = false
    private var muted = false
    private var deafened = false
    private var enabled = true
    private var bubbleEnabled = true
    private var muteEnabled = true
    private var deafenEnabled = false
    private val mute = Floating(Kind.MUTE)
    private val deafen = Floating(Kind.DEAFEN)
    private val floatings = listOf(mute, deafen)

    init {
        Registry.claim(this)
    }

    private val poll = object : Runnable {
        override fun run() {
            refresh()
            if (!Registry.owns(this@BubbleController)) return
            if (floatings.any { it.view != null } || startedActivities.isEmpty()) handler.postDelayed(this, POLL_MS)
        }
    }

    private val callbacks = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityStarted(activity: Activity) {
            startedActivities.add(activity)
            refresh()
        }

        override fun onActivityStopped(activity: Activity) {
            startedActivities.remove(activity)
            refresh()
            if (startedActivities.isEmpty()) {
                handler.removeCallbacks(poll)
                handler.postDelayed(poll, POLL_MS)
            }
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
        override fun onActivityResumed(activity: Activity) {}
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
        override fun onActivityDestroyed(activity: Activity) {
            startedActivities.remove(activity)
        }
    }

    private var attached = false

    fun attach(activity: Activity?) {
        if (activity != null && !activity.isFinishing && isProcessForeground()) {
            startedActivities.add(activity)
        }
        if (attached) return
        attached = true
        (context.applicationContext as? Application)?.registerActivityLifecycleCallbacks(callbacks)
        handler.post { Registry.clearForeign(windowManager, ownViews()) }
    }

    fun detach() {
        (context.applicationContext as? Application)?.unregisterActivityLifecycleCallbacks(callbacks)
        startedActivities.clear()
        handler.removeCallbacks(poll)
        enabled = false
        handler.post {
            hideAll()
            Registry.release(this)
        }
    }

    private fun ownViews(): List<View> = floatings.mapNotNull { it.view }

    private fun isProcessForeground(): Boolean {
        val info = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(info)
        return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    fun canDraw(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

    fun openPermissionSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (_: Throwable) {
            context.startActivity(
                Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:${context.packageName}"),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }

    fun setState(
        inCall: Boolean,
        isMuted: Boolean,
        isDeafened: Boolean,
        isEnabled: Boolean,
        showMute: Boolean,
        showDeafen: Boolean,
    ) {
        handler.post {
            bubbleEnabled = isEnabled
            reportedInCall = inCall
            muted = isMuted
            deafened = isDeafened
            muteEnabled = showMute || !showDeafen
            deafenEnabled = showDeafen
            mute.view?.active = muted
            deafen.view?.active = deafened
            refresh()
        }
    }

    private fun inCall(): Boolean =
        reportedInCall || audio.mode == AudioManager.MODE_IN_COMMUNICATION

    private fun refresh() {
        if (!Registry.owns(this)) {
            hideAll()
            handler.removeCallbacks(poll)
            return
        }
        val base = enabled && bubbleEnabled && startedActivities.isEmpty() && inCall() && canDraw()
        if (base && muteEnabled) show(mute) else hide(mute)
        if (base && deafenEnabled) show(deafen) else hide(deafen)
    }

    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

    private fun other(floating: Floating) = if (floating === mute) deafen else mute

    private fun defaultPosition(floating: Floating): Pair<Int, Int> {
        val x = (12 * density).toInt()
        val y = (180 * density).toInt()
        if (floating.kind == Kind.MUTE) return x to y
        val partner = mute.params
        val baseX = partner?.x ?: if (mute.savedX >= 0) mute.savedX else x
        val baseY = partner?.y ?: if (mute.savedY >= 0) mute.savedY else y
        return baseX to baseY + size + gap
    }

    private fun separate(floating: Floating, x: Int, y: Int): Pair<Int, Int> {
        val partner = other(floating).params ?: return x to y
        if (other(floating).view == null) return x to y
        val minimum = (size + gap).toFloat()
        val dx = (x - partner.x).toFloat()
        val dy = (y - partner.y).toFloat()
        val distance = hypot(dx, dy)
        if (distance >= minimum) return x to y
        if (distance < 1f) return partner.x to partner.y + size + gap
        val scale = minimum / distance
        return (partner.x + dx * scale).toInt() to (partner.y + dy * scale).toInt()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun show(floating: Floating) {
        if (floating.view != null) return

        val (startX, startY) =
            if (floating.savedX >= 0 && floating.savedY >= 0) floating.savedX to floating.savedY
            else defaultPosition(floating)
        val (x, y) = separate(floating, startX, startY)

        val layout = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            this.x = max(0, x)
            this.y = max(0, y)
        }

        val view = BubbleView(context, floating.kind).apply {
            active = if (floating.kind == Kind.MUTE) muted else deafened
        }
        val touchSlop = ViewConfiguration.get(context).scaledTouchSlop

        var downX = 0f
        var downY = 0f
        var originX = 0
        var originY = 0
        var dragging = false

        view.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    originX = layout.x
                    originY = layout.y
                    dragging = false
                    view.alpha = 0.8f
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (!dragging && (abs(dx) > touchSlop || abs(dy) > touchSlop)) dragging = true
                    if (dragging) {
                        val (nextX, nextY) = separate(floating, originX + dx.toInt(), originY + dy.toInt())
                        layout.x = nextX
                        layout.y = nextY
                        try {
                            windowManager.updateViewLayout(view, layout)
                        } catch (_: Throwable) {
                        }
                    }
                }
                MotionEvent.ACTION_UP -> {
                    view.alpha = 1f
                    if (dragging) {
                        floating.savedX = layout.x
                        floating.savedY = layout.y
                    } else {
                        onTap(floating, view)
                    }
                }
                MotionEvent.ACTION_CANCEL -> view.alpha = 1f
            }
            true
        }

        try {
            Registry.clearForeign(windowManager, ownViews())
            windowManager.addView(view, layout)
            Registry.add(view)
            floating.view = view
            floating.params = layout
        } catch (_: Throwable) {
            floating.view = null
            floating.params = null
        }
    }

    private fun hide(floating: Floating) {
        val view = floating.view ?: return
        floating.params?.let {
            floating.savedX = it.x
            floating.savedY = it.y
        }
        try {
            windowManager.removeViewImmediate(view)
        } catch (_: Throwable) {
        }
        Registry.remove(view)
        floating.view = null
        floating.params = null
    }

    private fun hideAll() {
        for (floating in floatings) hide(floating)
    }

    private fun onTap(floating: Floating, view: BubbleView) {
        vibrate()
        when (floating.kind) {
            Kind.MUTE -> {
                muted = !muted
                view.active = muted
                actions.trySend("toggleMute")
            }
            Kind.DEAFEN -> {
                deafened = !deafened
                view.active = deafened
                if (deafened) mute.view?.active = true
                actions.trySend("toggleDeafen")
            }
        }
    }

    private fun vibrate() {
        val vibrator = context.getSystemService(Vibrator::class.java) ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(30, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(30)
            }
        } catch (_: Throwable) {
        }
    }
}

private var controller: BubbleController? = null

private fun currentApplication(): Context? =
    try {
        Class.forName("android.app.ActivityThread")
            .getMethod("currentApplication")
            .invoke(null) as? Context
    } catch (_: Throwable) {
        null
    }

private fun ensureController(context: Context? = null): BubbleController? {
    controller?.let { return it }
    val appContext = (context ?: currentApplication())?.applicationContext ?: return null
    return BubbleController(appContext).also {
        controller = it
        it.attach(null)
    }
}

@Suppress("UNUSED")
val muteBubble = plugin {
    start {
        ensureController()

        withAppContext { context ->
            val bubble = ensureController(context) ?: return@withAppContext
            withAppActivity { activity -> bubble.attach(activity) }
        }

        registerNativeAsyncMethod("com.coder.mutebubble.setState") { args ->
            val inCall = args.getOrNull(0) as? Boolean ?: false
            val muted = args.getOrNull(1) as? Boolean ?: false
            val deafened = args.getOrNull(2) as? Boolean ?: false
            val enabled = args.getOrNull(3) as? Boolean ?: true
            val showMute = args.getOrNull(4) as? Boolean ?: true
            val showDeafen = args.getOrNull(5) as? Boolean ?: false
            ensureController()?.setState(inCall, muted, deafened, enabled, showMute, showDeafen)
            true
        }

        registerNativeAsyncMethod("com.coder.mutebubble.nextAction") {
            val bubble = ensureController() ?: return@registerNativeAsyncMethod "none"
            withTimeoutOrNull(WAIT_MS) { bubble.actions.receive() } ?: "none"
        }

        registerNativeAsyncMethod("com.coder.mutebubble.canDrawOverlays") {
            ensureController()?.canDraw() ?: false
        }

        registerNativeAsyncMethod("com.coder.mutebubble.openOverlaySettings") {
            val bubble = ensureController() ?: return@registerNativeAsyncMethod false
            Handler(Looper.getMainLooper()).post {
                try {
                    bubble.openPermissionSettings()
                } catch (_: Throwable) {
                }
            }
            true
        }
    }

    stop {
        controller?.detach()
        controller?.actions?.trySend("stop")
        controller = null
    }
}
