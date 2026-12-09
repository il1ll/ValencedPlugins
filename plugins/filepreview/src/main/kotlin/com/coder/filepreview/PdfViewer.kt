package com.coder.filepreview

import android.animation.ValueAnimator
import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.text.InputType
import android.text.TextUtils
import android.view.GestureDetector
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.OverScroller
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val MIN_ZOOM = 1f
private const val MAX_ZOOM = 6f
private const val MAX_BITMAP_EDGE = 4096
private const val CACHE_PAGES = 8

private fun Context.dp(value: Float) = value * resources.displayMetrics.density
private fun Context.dpi(value: Float) = dp(value).roundToInt()

private class Glyph(context: Context, private val kind: String) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = Color.WHITE
    }
    private val path = Path()
    var active = false
        set(value) {
            field = value
            invalidate()
        }

    override fun onDraw(canvas: Canvas) {
        val s = min(width, height) / 24f
        paint.strokeWidth = 2f * s
        paint.color = if (active) 0xFFFFD166.toInt() else Color.WHITE
        fun l(a: Float, b: Float, c: Float, d: Float) = canvas.drawLine(a * s, b * s, c * s, d * s, paint)
        when (kind) {
            "close" -> { l(6f, 6f, 18f, 18f); l(18f, 6f, 6f, 18f) }
            "save" -> { l(12f, 4f, 12f, 15f); l(7.5f, 10.5f, 12f, 15f); l(16.5f, 10.5f, 12f, 15f); l(5f, 19.5f, 19f, 19.5f) }
            "open" -> {
                path.reset()
                path.moveTo(13f * s, 5f * s); path.lineTo(19f * s, 5f * s); path.lineTo(19f * s, 11f * s)
                canvas.drawPath(path, paint)
                l(19f, 5f, 11f, 13f)
                path.reset()
                path.moveTo(16f * s, 14f * s); path.lineTo(16f * s, 19f * s); path.lineTo(5f * s, 19f * s); path.lineTo(5f * s, 8f * s); path.lineTo(10f * s, 8f * s)
                canvas.drawPath(path, paint)
            }
            "night" -> {
                path.reset()
                path.addCircle(12f * s, 12f * s, 7.5f * s, Path.Direction.CW)
                canvas.drawPath(path, paint)
                paint.style = Paint.Style.FILL
                path.reset()
                path.addArc(RectF(4.5f * s, 4.5f * s, 19.5f * s, 19.5f * s), -90f, 180f)
                path.close()
                canvas.drawPath(path, paint)
                paint.style = Paint.Style.STROKE
            }
        }
    }
}

private class PdfView(context: Context, private val onChrome: () -> Unit, private val onPage: (Int) -> Unit) : View(context) {
    private var renderer: PdfRenderer? = null
    private var descriptor: ParcelFileDescriptor? = null
    private val thread = HandlerThread("pdf-render").apply { start() }
    private val worker = Handler(thread.looper)
    private val main = Handler(Looper.getMainLooper())
    private var sizes: List<Pair<Float, Float>> = emptyList()
    private var tops = FloatArray(0)
    private var heights = FloatArray(0)
    private var contentHeight = 0f
    private val margin = context.dp(10f)
    private val gap = context.dp(12f)
    private var zoom = 1f
    private var offX = 0f
    private var offY = 0f
    private val cache = LinkedHashMap<Int, Pair<Bitmap, Int>>(16, 0.75f, true)
    private val pending = HashSet<String>()
    private val pagePaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val placeholder = Paint().apply { color = 0xFF2B2D31.toInt() }
    private val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x40000000 }
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x33FFFFFF }
    private val thumb = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xCCFFFFFF.toInt() }
    private val bubble = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xEE111214.toInt() }
    private val bubbleText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val scroller = OverScroller(context)
    private var scrubbing = false
    private var scrubVisible = 0f
    private val hideScrub = Runnable { scrubVisible = 0f; invalidate() }
    private var lastPage = -1
    private var zoomAnimator: ValueAnimator? = null
    var night = false
        set(value) {
            field = value
            pagePaint.colorFilter = if (value) ColorMatrixColorFilter(
                ColorMatrix(floatArrayOf(
                    -0.9f, 0f, 0f, 0f, 235f,
                    0f, -0.9f, 0f, 0f, 235f,
                    0f, 0f, -0.9f, 0f, 235f,
                    0f, 0f, 0f, 1f, 0f,
                )),
            ) else null
            invalidate()
        }
    val pageCount get() = sizes.size

    init {
        bubbleText.textSize = context.dp(15f)
        setBackgroundColor(0xFF1E1F22.toInt())
    }

    fun open(file: File, done: (String?) -> Unit) {
        worker.post {
            val result = runCatching {
                val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                val pdf = PdfRenderer(fd)
                val list = (0 until pdf.pageCount).map { index ->
                    pdf.openPage(index).use { page -> page.width.toFloat() to page.height.toFloat() }
                }
                Triple(fd, pdf, list)
            }
            main.post {
                result.onSuccess { (fd, pdf, list) ->
                    descriptor = fd
                    renderer = pdf
                    sizes = list
                    layoutPages()
                    invalidate()
                    done(null)
                }.onFailure { error ->
                    done(
                        when (error) {
                            is SecurityException -> "This PDF is password protected."
                            else -> "This PDF could not be opened."
                        },
                    )
                }
            }
        }
    }

    fun release() {
        main.removeCallbacksAndMessages(null)
        worker.post {
            runCatching { renderer?.close() }
            runCatching { descriptor?.close() }
            renderer = null
            descriptor = null
            thread.quitSafely()
        }
        for ((bitmap, _) in cache.values) bitmap.recycle()
        cache.clear()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val page = currentPage()
        layoutPages()
        if (sizes.isNotEmpty() && oldw > 0) jumpTo(page, false)
    }

    private fun layoutPages() {
        if (width == 0 || sizes.isEmpty()) return
        val available = width - margin * 2
        tops = FloatArray(sizes.size)
        heights = FloatArray(sizes.size)
        var y = margin
        sizes.forEachIndexed { index, (w, h) ->
            tops[index] = y
            heights[index] = available * h / max(1f, w)
            y += heights[index] + gap
        }
        contentHeight = y - gap + margin
        clamp()
    }

    private fun maxX() = max(0f, width * zoom - width)
    private fun maxY() = max(0f, contentHeight * zoom - height)

    private fun clamp() {
        offX = offX.coerceIn(0f, maxX())
        offY = offY.coerceIn(0f, maxY())
    }

    fun currentPage(): Int {
        if (tops.isEmpty()) return 0
        val center = (offY + height * 0.4f) / zoom
        var index = 0
        for (i in tops.indices) if (tops[i] <= center) index = i
        return index
    }

    fun jumpTo(page: Int, animate: Boolean) {
        if (tops.isEmpty()) return
        val index = page.coerceIn(0, tops.size - 1)
        val target = ((tops[index] - margin) * zoom).coerceIn(0f, maxY())
        scroller.forceFinished(true)
        if (animate) {
            val start = offY
            ValueAnimator.ofFloat(0f, 1f).apply {
                duration = 320
                interpolator = DecelerateInterpolator(2f)
                addUpdateListener {
                    offY = start + (target - start) * (it.animatedValue as Float)
                    invalidate()
                }
                start()
            }
        } else {
            offY = target
            invalidate()
        }
    }


    private fun animateZoom(target: Float, fx: Float, fy: Float) {
        zoomAnimator?.cancel()
        val from = zoom
        zoomAnimator = ValueAnimator.ofFloat(from, target).apply {
            duration = 260
            interpolator = DecelerateInterpolator(1.8f)
            addUpdateListener { zoomAround(it.animatedValue as Float, fx, fy) }
            start()
        }
    }

    private fun zoomAround(next: Float, fx: Float, fy: Float) {
        val z = next.coerceIn(MIN_ZOOM, MAX_ZOOM)
        offX = (offX + fx) * z / zoom - fx
        offY = (offY + fy) * z / zoom - fy
        zoom = z
        clamp()
        invalidate()
    }

    private val scale = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
            zoomAnimator?.cancel()
            scroller.forceFinished(true)
            return true
        }

        override fun onScale(detector: ScaleGestureDetector): Boolean {
            zoomAround(zoom * detector.scaleFactor, detector.focusX, detector.focusY)
            return true
        }
    })

    private val gestures = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean {
            scroller.forceFinished(true)
            return true
        }

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
            offX += dx
            offY += dy
            clamp()
            showScrub()
            invalidate()
            return true
        }

        override fun onFling(e1: MotionEvent?, e2: MotionEvent, vx: Float, vy: Float): Boolean {
            scroller.fling(offX.roundToInt(), offY.roundToInt(), (-vx).roundToInt(), (-vy).roundToInt(), 0, maxX().roundToInt(), 0, maxY().roundToInt())
            postInvalidateOnAnimation()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
            animateZoom(if (zoom > 1.3f) 1f else 2.5f, e.x, e.y)
            return true
        }

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            onChrome()
            return true
        }
    })

    private fun showScrub() {
        scrubVisible = 1f
        removeCallbacks(hideScrub)
        postDelayed(hideScrub, 1400)
    }

    private fun scrubZone(x: Float) = x > width - context.dp(30f) && maxY() > height

    private fun scrubTo(y: Float) {
        val top = context.dp(70f)
        val bottom = height - context.dp(70f)
        val fraction = ((y - top) / max(1f, bottom - top)).coerceIn(0f, 1f)
        offY = fraction * maxY()
        clamp()
        invalidate()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN && scrubZone(event.x)) {
            scrubbing = true
            scroller.forceFinished(true)
            parent?.requestDisallowInterceptTouchEvent(true)
        }
        if (scrubbing) {
            scrubVisible = 1f
            removeCallbacks(hideScrub)
            scrubTo(event.y)
            if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
                scrubbing = false
                postDelayed(hideScrub, 1400)
                invalidate()
            }
            return true
        }
        scale.onTouchEvent(event)
        if (!scale.isInProgress) gestures.onTouchEvent(event)
        return true
    }

    override fun computeScroll() {
        if (scroller.computeScrollOffset()) {
            offX = scroller.currX.toFloat()
            offY = scroller.currY.toFloat()
            clamp()
            postInvalidateOnAnimation()
        }
    }

    private fun bucket(): Int = when {
        zoom < 1.6f -> 1
        zoom < 3.2f -> 2
        else -> 3
    }

    private fun request(index: Int, quality: Int) {
        val pdf = renderer ?: return
        val key = "$index:$quality"
        if (key in pending) return
        val available = width - margin * 2
        val (pw, ph) = sizes[index]
        var targetW = (available * quality).roundToInt()
        var targetH = (targetW * ph / max(1f, pw)).roundToInt()
        val edge = max(targetW, targetH)
        if (edge > MAX_BITMAP_EDGE) {
            val ratio = MAX_BITMAP_EDGE.toFloat() / edge
            targetW = (targetW * ratio).roundToInt()
            targetH = (targetH * ratio).roundToInt()
        }
        if (targetW <= 0 || targetH <= 0) return
        pending.add(key)
        worker.post {
            val bitmap = runCatching {
                val current = renderer ?: return@runCatching null
                val out = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
                out.eraseColor(Color.WHITE)
                current.openPage(index).use { page -> page.render(out, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                out
            }.getOrNull()
            main.post {
                pending.remove(key)
                if (bitmap == null) return@post
                if (renderer == null || renderer !== pdf) {
                    bitmap.recycle()
                    return@post
                }
                cache.put(index, bitmap to quality)?.first?.takeIf { it !== bitmap }?.recycle()
                trim()
                invalidate()
            }
        }
    }

    private fun trim() {
        val visible = visibleRange()
        while (cache.size > CACHE_PAGES) {
            val victim = cache.keys.firstOrNull { it !in visible } ?: break
            cache.remove(victim)?.first?.recycle()
        }
    }

    private fun visibleRange(): IntRange {
        if (tops.isEmpty()) return IntRange.EMPTY
        val top = offY / zoom - context.dp(200f)
        val bottom = (offY + height) / zoom + context.dp(200f)
        var first = -1
        var last = -1
        for (i in tops.indices) {
            if (tops[i] + heights[i] < top) continue
            if (tops[i] > bottom) break
            if (first == -1) first = i
            last = i
        }
        return if (first == -1) IntRange.EMPTY else first..last
    }

    override fun onDraw(canvas: Canvas) {
        if (sizes.isEmpty() || width == 0) return
        val quality = bucket()
        val available = width - margin * 2
        canvas.save()
        canvas.translate(-offX, -offY)
        canvas.scale(zoom, zoom)
        val range = visibleRange()
        for (index in range) {
            val top = tops[index]
            val h = heights[index]
            val box = RectF(margin, top, margin + available, top + h)
            canvas.drawRect(box.left + 2f, box.top + 3f, box.right + 2f, box.bottom + 3f, shadow)
            val entry = cache[index]
            if (entry != null && !entry.first.isRecycled) {
                canvas.drawBitmap(entry.first, null, box, pagePaint)
                if (entry.second < quality) request(index, quality)
            } else {
                canvas.drawRect(box, placeholder)
                request(index, quality)
            }
        }
        canvas.restore()

        val page = currentPage()
        if (page != lastPage) {
            lastPage = page
            onPage(page)
        }

        if (scrubVisible > 0f && maxY() > height) {
            val x = width - context.dp(8f)
            val top = context.dp(70f)
            val bottom = height - context.dp(70f)
            canvas.drawRoundRect(RectF(x - context.dp(2f), top, x + context.dp(2f), bottom), context.dp(2f), context.dp(2f), track)
            val ty = top + (bottom - top) * (offY / max(1f, maxY()))
            val thumbH = context.dp(if (scrubbing) 44f else 36f)
            val thumbW = context.dp(if (scrubbing) 7f else 5f)
            canvas.drawRoundRect(RectF(x - thumbW / 2f, ty - thumbH / 2f, x + thumbW / 2f, ty + thumbH / 2f), thumbW, thumbW, thumb)
            if (scrubbing) {
                val label = "${page + 1}"
                val w = max(context.dp(56f), bubbleText.measureText(label) + context.dp(28f))
                val h = context.dp(40f)
                val bx = x - context.dp(26f) - w
                canvas.drawRoundRect(RectF(bx, ty - h / 2f, bx + w, ty + h / 2f), h / 2f, h / 2f, bubble)
                canvas.drawText(label, bx + w / 2f, ty - (bubbleText.descent() + bubbleText.ascent()) / 2f, bubbleText)
            }
        }
    }
}

object PdfViewer {
    private var dialog: Dialog? = null

    fun show(activity: Activity, title: String, load: ((File?, String?) -> Unit) -> Unit, actions: PdfActions) {
        dialog?.dismiss()
        val context: Context = activity
        val root = FrameLayout(context).apply { setBackgroundColor(0xFF1E1F22.toInt()) }
        val pageLabel = TextView(context)
        val chrome = mutableListOf<View>()
        var chromeShown = true
        var file: File? = null
        fun showChrome(show: Boolean) {
            chromeShown = show
            for (v in chrome) {
                v.animate().cancel()
                if (show) v.visibility = View.VISIBLE
                v.animate().alpha(if (show) 1f else 0f).setDuration(180).withEndAction {
                    v.visibility = if (chromeShown) View.VISIBLE else View.INVISIBLE
                }.start()
            }
        }
        val view = PdfView(
            context,
            onChrome = {
                showChrome(!chromeShown)
            },
            onPage = { _ -> },
        )
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val loading = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
        }
        loading.addView(ProgressBar(context))
        val loadingText = TextView(context).apply {
            text = "Loading PDF..."
            setTextColor(0xB3FFFFFF.toInt())
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(context.dpi(24f), context.dpi(14f), context.dpi(24f), 0)
        }
        loading.addView(loadingText)
        root.addView(loading, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val bar = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xF2111214.toInt(), 0x00111214))
            setPadding(context.dpi(6f), context.dpi(8f), context.dpi(6f), context.dpi(20f))
        }
        fun button(kind: String, description: String, onClick: (Glyph) -> Unit): Glyph {
            val glyph = Glyph(context, kind)
            glyph.contentDescription = description
            glyph.setPadding(0, 0, 0, 0)
            val size = context.dpi(44f)
            glyph.layoutParams = LinearLayout.LayoutParams(size, size)
            val pad = context.dpi(10f)
            val holder = FrameLayout(context)
            holder.layoutParams = LinearLayout.LayoutParams(size, size)
            glyph.layoutParams = FrameLayout.LayoutParams(size - pad * 2, size - pad * 2, Gravity.CENTER)
            holder.addView(glyph)
            holder.background = GradientDrawable().apply {
                cornerRadius = context.dp(22f)
                setColor(Color.TRANSPARENT)
            }
            holder.isClickable = true
            holder.setOnClickListener {
                it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                it.animate().scaleX(0.85f).scaleY(0.85f).setDuration(70).withEndAction {
                    it.animate().scaleX(1f).scaleY(1f).setDuration(140).start()
                }.start()
                onClick(glyph)
            }
            bar.addView(holder)
            return glyph
        }
        button("close", "Close") { dialog?.dismiss() }
        val titles = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = context.dpi(4f) }
        }
        titles.addView(TextView(context).apply {
            text = title
            setTextColor(Color.WHITE)
            textSize = 16f
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.MIDDLE
            paint.isFakeBoldText = true
        })
        val subtitle = TextView(context).apply {
            setTextColor(0xA6FFFFFF.toInt())
            textSize = 12f
            maxLines = 1
        }
        titles.addView(subtitle)
        bar.addView(titles)
        button("night", "Night mode") { glyph ->
            view.night = !view.night
            glyph.active = view.night
        }
        button("save", "Save to Downloads") {
            val current = file ?: return@button
            actions.save(current, title) { message -> Toast.makeText(context, message, Toast.LENGTH_SHORT).show() }
        }
        button("open", "Open with another app") {
            val current = file ?: return@button
            actions.openWith(activity, current, title) { message -> Toast.makeText(context, message, Toast.LENGTH_SHORT).show() }
        }
        root.addView(bar, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        chrome.add(bar)

        pageLabel.apply {
            setTextColor(Color.WHITE)
            textSize = 13f
            paint.isFakeBoldText = true
            gravity = Gravity.CENTER
            setPadding(context.dpi(16f), context.dpi(8f), context.dpi(16f), context.dpi(8f))
            background = GradientDrawable().apply {
                cornerRadius = context.dp(18f)
                setColor(0xE6111214.toInt())
            }
            visibility = View.INVISIBLE
            isClickable = true
            setOnClickListener {
                val count = view.pageCount
                if (count < 2) return@setOnClickListener
                val input = EditText(context).apply {
                    inputType = InputType.TYPE_CLASS_NUMBER
                    hint = "1 – $count"
                    setText((view.currentPage() + 1).toString())
                    selectAll()
                }
                val box = FrameLayout(context).apply {
                    setPadding(context.dpi(22f), context.dpi(8f), context.dpi(22f), 0)
                    addView(input)
                }
                AlertDialog.Builder(context)
                    .setTitle("Go to Page")
                    .setView(box)
                    .setPositiveButton("Go") { _, _ ->
                        input.text.toString().toIntOrNull()?.let { view.jumpTo(it - 1, true) }
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
        }
        root.addView(pageLabel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply {
            bottomMargin = context.dpi(28f)
        })
        chrome.add(pageLabel)

        fun updatePage(index: Int) {
            val count = view.pageCount
            if (count == 0) return
            pageLabel.text = "${index + 1} / $count"
            subtitle.text = "Page ${index + 1} of $count"
        }

        val pageWatcher = object : Runnable {
            var last = -1
            override fun run() {
                val page = view.currentPage()
                if (page != last) {
                    last = page
                    updatePage(page)
                }
                view.postDelayed(this, 120)
            }
        }

        val created = Dialog(activity, android.R.style.Theme_DeviceDefault_NoActionBar_Fullscreen).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(root)
            window?.setBackgroundDrawable(ColorDrawable(0xFF1E1F22.toInt()))
            window?.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
            window?.setWindowAnimations(android.R.style.Animation_Dialog)
            setOnDismissListener {
                view.removeCallbacks(pageWatcher)
                view.release()
                if (dialog === this) dialog = null
            }
        }
        dialog = created
        created.show()
        subtitle.text = "Loading..."

        load { loaded, error ->
            if (dialog !== created) return@load
            if (loaded == null) {
                loading.getChildAt(0).visibility = View.GONE
                loadingText.text = error ?: "This PDF could not be opened."
                return@load
            }
            file = loaded
            view.open(loaded) { problem ->
                if (dialog !== created) return@open
                if (problem != null) {
                    loading.getChildAt(0).visibility = View.GONE
                    loadingText.text = problem
                    return@open
                }
                loading.animate().alpha(0f).setDuration(200).withEndAction { loading.visibility = View.GONE }.start()
                pageLabel.visibility = View.VISIBLE
                pageLabel.alpha = 0f
                pageLabel.animate().alpha(1f).setDuration(200).start()
                updatePage(0)
                view.post(pageWatcher)
            }
        }
    }

    fun dismiss() {
        dialog?.dismiss()
        dialog = null
    }
}

interface PdfActions {
    fun save(file: File, name: String, report: (String) -> Unit)
    fun openWith(activity: Activity, file: File, name: String, report: (String) -> Unit)
}

