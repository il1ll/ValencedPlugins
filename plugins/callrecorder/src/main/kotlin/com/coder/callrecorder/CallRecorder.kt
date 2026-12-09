@file:JvmName("CallRecorder")

package com.coder.callrecorder

import android.app.Activity
import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import app.valenced.plugins.plugin
import app.valenced.xposed.api.HostScope
import app.valenced.xposed.api.callJSMethod
import app.valenced.xposed.api.registerNativeAsyncMethod
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val RATE = 48000
private const val BITRATE = 96000
private const val GAP = RATE / 5
private const val TRACK_THREAD = "org.webrtc.audio.WebRtcAudioTrack\$AudioTrackThread"
private const val RECORD_THREAD = "org.webrtc.audio.WebRtcAudioRecord\$AudioRecordThread"
private const val JS_TAP = "com.coder.callrecorder.onTap"
private const val MIX_FILE = "audio.m4a"
private const val META_FILE = "meta.json"
private const val SESSION_FILE = "session.json"
private const val REMOTE_PCM = "remote.pcm"
private const val MIC_PCM = "mic.pcm"
private const val EXPORT_DIR = "Discord Recordings"
private const val AUDIO_MANAGER = "org.webrtc.audio.WebRtcAudioManager"
private const val TAG = "CallRecorder"

private fun trace(message: String, error: Throwable? = null) {
    if (error != null) Log.e(TAG, message, error) else Log.i(TAG, message)
}

private class Resampler {
    private var pos = 0.0
    private var last = 0f

    fun process(input: FloatArray, inRate: Int): ShortArray {
        if (input.isEmpty()) return ShortArray(0)
        if (inRate == RATE) {
            last = input.last()
            return ShortArray(input.size) { toShort(input[it]) }
        }
        val step = inRate.toDouble() / RATE
        val out = ShortArray(((input.size - pos) / step).toInt() + 2)
        var count = 0
        var p = pos
        val n = input.size
        while (p < n - 1 && count < out.size) {
            val i = floor(p).toInt()
            val frac = (p - i).toFloat()
            val a = if (i < 0) last else input[i]
            val b = input[i + 1]
            out[count++] = toShort(a + (b - a) * frac)
            p += step
        }
        pos = p - n
        last = input[n - 1]
        return out.copyOf(count)
    }

    private fun toShort(value: Float): Short = (value * 32767f).roundToInt().coerceIn(-32768, 32767).toShort()
}

private class Stream(val file: File) {
    private val out = BufferedOutputStream(FileOutputStream(file, true), 1 shl 16)
    private val resampler = Resampler()
    private val bytes = ByteArray(8192)
    var written = 0L
        private set

    fun pad(count: Long) {
        var left = count
        bytes.fill(0)
        while (left > 0) {
            val n = min(left, (bytes.size / 2).toLong()).toInt()
            out.write(bytes, 0, n * 2)
            left -= n
        }
        written += count
    }

    fun write(samples: ShortArray) {
        var offset = 0
        while (offset < samples.size) {
            val n = min(samples.size - offset, bytes.size / 2)
            for (i in 0 until n) {
                val s = samples[offset + i].toInt()
                bytes[i * 2] = (s and 0xFF).toByte()
                bytes[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
            }
            out.write(bytes, 0, n * 2)
            offset += n
        }
        written += samples.size
    }

    fun place(samples: ShortArray, end: Long) {
        val begin = end - samples.size
        if (begin - written > GAP) pad(begin - written)
        write(samples)
    }

    fun resample(input: FloatArray, rate: Int) = resampler.process(input, rate)

    fun close() {
        runCatching { out.flush() }
        runCatching { out.close() }
    }
}

private class Session(
    val dir: File,
    val info: JSONObject,
    val separate: Boolean,
) {
    val started = SystemClock.elapsedRealtime()
    private val writer = Executors.newSingleThreadExecutor { Thread(it, "CallRecorderWriter") }
    private val remote = Stream(File(dir, REMOTE_PCM))
    private val mic = Stream(File(dir, MIC_PCM))
    private val users = HashMap<String, Stream>()
    private val micRate = Resampler()
    @Volatile
    var speakers: Set<String> = emptySet()
    @Volatile
    var muted = false
    @Volatile
    var chunks = 0L

    private fun end(now: Long) = (now - started) * RATE / 1000

    fun pushRemote(data: FloatArray, rate: Int) {
        val now = SystemClock.elapsedRealtime()
        val active = if (separate) speakers else emptySet()
        if (chunks++ == 0L) trace("Capturing call audio")
        writer.execute {
            val samples = remote.resample(data, rate)
            val at = end(now)
            remote.place(samples, at)
            for (id in active) {
                val stream = users.getOrPut(id) { Stream(File(dir, "user_$id.pcm")) }
                stream.place(samples, at)
            }
        }
    }

    fun pushMic(data: FloatArray, rate: Int) {
        val now = SystemClock.elapsedRealtime()
        if (muted) java.util.Arrays.fill(data, 0f)
        if (chunks++ == 0L) trace("Capturing call audio")
        writer.execute {
            mic.place(micRate.process(data, rate), end(now))
        }
    }

    fun close(): Long {
        val total = end(SystemClock.elapsedRealtime())
        writer.execute {
            remote.close()
            mic.close()
            for (stream in users.values) stream.close()
        }
        writer.shutdown()
        writer.awaitTermination(30, TimeUnit.SECONDS)
        return total
    }
}

private class PcmReader(file: File, private val total: Long) : AutoCloseable {
    private val input = if (file.exists()) BufferedInputStream(FileInputStream(file), 1 shl 16) else null
    private val bytes = ByteArray(8192)
    private var produced = 0L

    fun read(target: ShortArray, max: Int): Int {
        val want = min(max.toLong(), total - produced).toInt()
        if (want <= 0) return 0
        var filled = 0
        while (filled < want && input != null) {
            val n = input.read(bytes, 0, min(bytes.size, (want - filled) * 2) and 1.inv())
            if (n <= 0) break
            for (i in 0 until n / 2) {
                target[filled + i] = ((bytes[i * 2].toInt() and 0xFF) or (bytes[i * 2 + 1].toInt() shl 8)).toShort()
            }
            filled += n / 2
        }
        for (i in filled until want) target[i] = 0
        produced += want
        return want
    }

    override fun close() {
        runCatching { input?.close() }
    }
}

private fun encode(out: File, read: (ShortArray, Int) -> Int): Boolean {
    val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, BITRATE)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
    }
    val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    var muxer: MediaMuxer? = null
    try {
        codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
        muxer = MediaMuxer(out.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        val info = MediaCodec.BufferInfo()
        val chunk = ShortArray(4096)
        var track = -1
        var inputDone = false
        var samples = 0L
        while (true) {
            if (!inputDone) {
                val index = codec.dequeueInputBuffer(10_000)
                if (index >= 0) {
                    val buffer = codec.getInputBuffer(index)!!
                    buffer.clear()
                    buffer.order(ByteOrder.nativeOrder())
                    val n = read(chunk, min(chunk.size, buffer.capacity() / 2))
                    val time = samples * 1_000_000L / RATE
                    if (n <= 0) {
                        codec.queueInputBuffer(index, 0, 0, time, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        buffer.asShortBuffer().put(chunk, 0, n)
                        codec.queueInputBuffer(index, 0, n * 2, time, 0)
                        samples += n
                    }
                }
            }
            val index = codec.dequeueOutputBuffer(info, 10_000)
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                track = muxer.addTrack(codec.outputFormat)
                muxer.start()
            } else if (index >= 0) {
                val buffer = codec.getOutputBuffer(index)!!
                if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
                if (info.size > 0 && track >= 0) {
                    buffer.position(info.offset)
                    buffer.limit(info.offset + info.size)
                    muxer.writeSampleData(track, buffer, info)
                }
                codec.releaseOutputBuffer(index, false)
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
            }
        }
        return track >= 0
    } finally {
        runCatching { codec.stop() }
        runCatching { codec.release() }
        runCatching { muxer?.stop() }
        runCatching { muxer?.release() }
    }
}

private fun encodeFile(pcm: File, out: File, total: Long): Boolean =
    PcmReader(pcm, total).use { reader -> encode(out) { target, max -> reader.read(target, max) } }

private fun encodeMix(remote: File, mic: File, out: File, total: Long): Boolean {
    val a = PcmReader(remote, total)
    val b = PcmReader(mic, total)
    val other = ShortArray(4096)
    return try {
        encode(out) { target, max ->
            val n = a.read(target, max)
            b.read(other, n)
            for (i in 0 until n) target[i] = (target[i] + other[i]).coerceIn(-32768, 32767).toShort()
            n
        }
    } finally {
        a.close()
        b.close()
    }
}

private object Store {
    lateinit var root: File

    fun init(context: Context) {
        root = File(context.filesDir, "com.coder.callrecorder/recordings").apply { mkdirs() }
    }

    fun dir(id: String): File? {
        if (!id.matches(Regex("[0-9]+"))) return null
        val dir = File(root, id)
        return if (dir.isDirectory) dir else null
    }

    fun file(id: String, name: String): File? {
        if (!name.matches(Regex("[A-Za-z0-9_]+\\.m4a"))) return null
        val file = File(dir(id) ?: return null, name)
        return if (file.isFile) file else null
    }

    fun size(dir: File): Long = dir.walkBottomUp().filter { it.isFile }.sumOf { it.length() }

    fun list(): JSONArray {
        val items = root.listFiles()?.filter { File(it, META_FILE).isFile }?.sortedByDescending { it.name }.orEmpty()
        val out = JSONArray()
        for (dir in items) {
            runCatching {
                val meta = JSONObject(File(dir, META_FILE).readText())
                meta.put("size", size(dir))
                out.put(meta)
            }
        }
        return out
    }

    fun finalize(dir: File, total: Long): JSONObject? {
        val sessionFile = File(dir, SESSION_FILE)
        val info = runCatching { JSONObject(sessionFile.readText()) }.getOrDefault(JSONObject())
        val remote = File(dir, REMOTE_PCM)
        val mic = File(dir, MIC_PCM)
        val length = max(total, max(remote.length(), mic.length()) / 2)
        if (length <= 0) {
            dir.deleteRecursively()
            return null
        }
        val names = info.optJSONObject("names") ?: JSONObject()
        val selfId = info.optString("selfId")
        val tracks = JSONArray()
        if (!encodeMix(remote, mic, File(dir, MIX_FILE), length)) {
            dir.deleteRecursively()
            return null
        }
        if (info.optBoolean("separate")) {
            val pcms = dir.listFiles()?.filter { it.name.startsWith("user_") && it.name.endsWith(".pcm") }?.sortedBy { it.name }.orEmpty()
            if (selfId.isNotEmpty() && mic.length() > 0) {
                val name = "track_$selfId.m4a"
                if (encodeFile(mic, File(dir, name), length)) {
                    tracks.put(JSONObject().put("userId", selfId).put("name", names.optString(selfId, "You")).put("file", name).put("self", true))
                }
            }
            for (pcm in pcms) {
                val id = pcm.name.removePrefix("user_").removeSuffix(".pcm")
                if (!id.matches(Regex("[0-9]+")) || id == selfId) continue
                val name = "track_$id.m4a"
                if (encodeFile(pcm, File(dir, name), length)) {
                    tracks.put(JSONObject().put("userId", id).put("name", names.optString(id, id)).put("file", name).put("self", false))
                }
            }
        }
        dir.listFiles()?.filter { it.name.endsWith(".pcm") }?.forEach { it.delete() }
        val meta = JSONObject()
            .put("id", dir.name)
            .put("startedAt", info.optLong("startedAt", dir.name.toLongOrNull() ?: 0L))
            .put("title", info.optString("title", "Call"))
            .put("subtitle", info.optString("subtitle", ""))
            .put("duration", length * 1000 / RATE)
            .put("file", MIX_FILE)
            .put("tracks", tracks)
        for (key in listOf("kind", "channelId", "guildId", "userId", "icon")) {
            val value = info.optString(key, "")
            if (value.isNotEmpty()) meta.put(key, value)
        }
        File(dir, META_FILE).writeText(meta.toString())
        sessionFile.delete()
        meta.put("size", size(dir))
        return meta
    }

    fun recover() {
        root.listFiles()?.filter { it.isDirectory && !File(it, META_FILE).exists() }?.forEach { dir ->
            if (Recorder.session?.dir == dir) return@forEach
            runCatching { finalize(dir, 0) }.onFailure { dir.deleteRecursively() }
        }
    }
}

private object Recorder {
    @Volatile
    var session: Session? = null
    @Volatile
    var busy = false
    private val unhooks = mutableListOf<XC_MethodHook.Unhook>()
    @Volatile
    var forced = false
    private val trackDepth = ThreadLocal<IntArray>()
    private val recordDepth = ThreadLocal<IntArray>()

    private fun depth(local: ThreadLocal<IntArray>): IntArray = local.get() ?: IntArray(1).also { local.set(it) }

    private fun floats(buffer: ByteBuffer, start: Int, bytes: Int, encoding: Int): FloatArray? {
        val view = buffer.duplicate().order(ByteOrder.nativeOrder())
        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
            val n = bytes / 4
            return FloatArray(n) { view.getFloat(start + it * 4) }
        }
        if (encoding != AudioFormat.ENCODING_PCM_16BIT && encoding != AudioFormat.ENCODING_DEFAULT) return null
        val n = bytes / 2
        return FloatArray(n) { view.getShort(start + it * 2) / 32768f }
    }

    private fun mono(data: FloatArray, channels: Int): FloatArray {
        if (channels <= 1) return data
        val frames = data.size / channels
        return FloatArray(frames) { frame ->
            var sum = 0f
            for (c in 0 until channels) sum += data[frame * channels + c]
            sum / channels
        }
    }

    private fun extract(args: Array<Any?>, encoding: Int, count: Int?): FloatArray? {
        val first = args.getOrNull(0)
        return when (first) {
            is ByteBuffer -> {
                val size = count ?: (args.getOrNull(1) as? Int) ?: return null
                if (size <= 0) return null
                floats(first, if (count != null) 0 else first.position(), size, encoding)
            }
            is ByteArray -> {
                val offset = args.getOrNull(1) as? Int ?: return null
                val size = count ?: (args.getOrNull(2) as? Int) ?: return null
                if (size <= 0) return null
                floats(ByteBuffer.wrap(first), offset, size, encoding)
            }
            is ShortArray -> {
                val offset = args.getOrNull(1) as? Int ?: return null
                val size = count ?: (args.getOrNull(2) as? Int) ?: return null
                if (size <= 0) return null
                FloatArray(size) { first[offset + it] / 32768f }
            }
            is FloatArray -> {
                val offset = args.getOrNull(1) as? Int ?: return null
                val size = count ?: (args.getOrNull(2) as? Int) ?: return null
                if (size <= 0) return null
                first.copyOfRange(offset, offset + size)
            }
            else -> null
        }
    }

    fun install(loader: ClassLoader) {
        if (unhooks.isNotEmpty()) return
        runCatching {
            val manager = loader.loadClass(AUDIO_MANAGER)
            for (name in listOf("isLowLatencyOutputSupported", "isLowLatencyInputSupported")) {
                unhooks += XposedBridge.hookAllMethods(manager, name, object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        if (!forced) trace("Using Java audio path")
                        forced = true
                        param.result = false
                    }
                })
            }
        }.onFailure { trace("Audio layer hook failed", it) }
        runCatching {
        unhooks += XposedBridge.hookAllMethods(
            AudioTrack::class.java,
            "write",
            object : XC_MethodHook() {
                override fun beforeHookedMethod(param: MethodHookParam) {
                    if (Thread.currentThread().javaClass.name != TRACK_THREAD) return
                    val level = depth(trackDepth)
                    if (level[0]++ > 0) return
                    val current = session ?: return
                    runCatching {
                        val track = param.thisObject as AudioTrack
                        val data = extract(param.args, track.audioFormat, null) ?: return
                        current.pushRemote(mono(data, track.channelCount), track.sampleRate)
                    }
                }

                override fun afterHookedMethod(param: MethodHookParam) {
                    if (Thread.currentThread().javaClass.name != TRACK_THREAD) return
                    val level = depth(trackDepth)
                    if (level[0] > 0) level[0]--
                }
            },
        )
        unhooks += XposedBridge.hookAllMethods(
            AudioRecord::class.java,
            "read",
            object : XC_MethodHook() {
                override fun beforeHookedMethod(param: MethodHookParam) {
                    if (Thread.currentThread().javaClass.name != RECORD_THREAD) return
                    depth(recordDepth)[0]++
                }

                override fun afterHookedMethod(param: MethodHookParam) {
                    if (Thread.currentThread().javaClass.name != RECORD_THREAD) return
                    val level = depth(recordDepth)
                    if (level[0] > 0) level[0]--
                    if (level[0] > 0) return
                    val current = session ?: return
                    runCatching {
                        val read = param.result as? Int ?: return
                        if (read <= 0) return
                        val record = param.thisObject as AudioRecord
                        val encoding = record.audioFormat
                        val data = extract(param.args, encoding, read) ?: return
                        current.pushMic(mono(data, record.channelCount), record.sampleRate)
                    }
                }
            },
        )
        trace("Audio hooks installed: ${unhooks.size}")
        }.onFailure { trace("Audio hooks failed", it) }
    }

    fun uninstall() {
        for (unhook in unhooks) runCatching { unhook.unhook() }
        unhooks.clear()
    }

    fun start(info: JSONObject): Boolean {
        if (session != null || busy) return false
        val now = System.currentTimeMillis()
        val dir = File(Store.root, now.toString()).apply { mkdirs() }
        info.put("startedAt", now)
        File(dir, SESSION_FILE).writeText(info.toString())
        session = Session(dir, info, info.optBoolean("separate"))
        Bubble.refresh()
        return true
    }

    fun updateNames(names: JSONObject) {
        val current = session ?: return
        val stored = current.info.optJSONObject("names") ?: JSONObject().also { current.info.put("names", it) }
        for (key in names.keys()) stored.put(key, names.optString(key))
        runCatching { File(current.dir, SESSION_FILE).writeText(current.info.toString()) }
    }

    fun stop(): JSONObject? {
        val current = session ?: return null
        session = null
        busy = true
        Bubble.refresh()
        try {
            val chunks = current.chunks
            val total = current.close()
            File(current.dir, SESSION_FILE).writeText(current.info.toString())
            val meta = Store.finalize(current.dir, total) ?: return JSONObject().put("error", "empty")
            if (chunks == 0L) meta.put("silent", true)
            return meta
        } catch (error: Throwable) {
            return JSONObject().put("error", error.message ?: error.javaClass.simpleName)
        } finally {
            busy = false
            Bubble.refresh()
        }
    }
}

private object Player {
    private var player: MediaPlayer? = null
    private var key: String? = null
    private var ended = false

    fun play(id: String, name: String): Boolean {
        val file = Store.file(id, name) ?: return false
        val wanted = "$id/$name"
        val current = player
        if (current != null && key == wanted) {
            if (ended) {
                current.seekTo(0)
                ended = false
            }
            current.start()
            return true
        }
        release()
        val next = MediaPlayer()
        next.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        next.setDataSource(file.path)
        next.prepare()
        next.setOnCompletionListener { ended = true }
        next.start()
        player = next
        key = wanted
        ended = false
        return true
    }

    fun pause() {
        runCatching { player?.takeIf { it.isPlaying }?.pause() }
    }

    fun seek(ms: Int) {
        val current = player ?: return
        current.seekTo(ms.coerceIn(0, current.duration))
        ended = false
    }

    fun release(match: String? = null) {
        if (match != null && key?.startsWith("$match/") != true) return
        runCatching { player?.release() }
        player = null
        key = null
        ended = false
    }

    fun state(): JSONObject {
        val current = player ?: return JSONObject().put("key", JSONObject.NULL)
        return runCatching {
            JSONObject()
                .put("key", key)
                .put("position", if (ended) current.duration else current.currentPosition)
                .put("duration", current.duration)
                .put("playing", current.isPlaying)
        }.getOrDefault(JSONObject().put("key", JSONObject.NULL))
    }
}

private fun exportFile(context: Context, id: String, name: String, label: String): String {
    val file = Store.file(id, name) ?: throw IllegalArgumentException("Missing recording")
    val stamp = SimpleDateFormat("yyyy-MM-dd HH-mm-ss", Locale.US).format(Date(id.toLongOrNull() ?: 0L))
    val clean = label.replace(Regex("[\\\\/:*?\"<>|]"), "").trim().take(60)
    val display = if (clean.isEmpty()) "Discord Call $stamp.m4a" else "Discord Call $stamp - $clean.m4a"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Audio.Media.DISPLAY_NAME, display)
            put(MediaStore.Audio.Media.MIME_TYPE, "audio/mp4")
            put(MediaStore.Audio.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MUSIC}/$EXPORT_DIR")
            put(MediaStore.Audio.Media.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("Insert failed")
        try {
            resolver.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            values.clear()
            values.put(MediaStore.Audio.Media.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
        } catch (error: Throwable) {
            resolver.delete(uri, null, null)
            throw error
        }
    } else {
        @Suppress("DEPRECATION")
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), EXPORT_DIR).apply { mkdirs() }
        file.copyTo(File(dir, display), true)
    }
    return "${Environment.DIRECTORY_MUSIC}/$EXPORT_DIR"
}

private class BubbleView(context: Context, private val onTap: () -> Unit) : View(context) {
    private val density = resources.displayMetrics.density
    private val size = 50 * density
    private val margin = 12 * density
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val idleColor = 0xFF2B2D31.toInt()
    private val redColor = 0xFFDA373C.toInt()
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.5f * density
        color = 0x33FFFFFF
    }
    private val icon = Paint(Paint.ANTI_ALIAS_FLAG)
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        textSize = 15 * density
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val rect = RectF()
    private var downX = 0f
    private var downY = 0f
    private var startX = 0f
    private var startY = 0f
    private var dragging = false
    var recording = false
    var busy = false
    var label = "0:00"
    var right = true
    var fraction = 0.3f

    init {
        elevation = 8 * density
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, view.height / 2f)
            }
        }
        contentDescription = "Record call"
    }

    private fun shape(value: String) = value.replace(Regex("[0-9]"), "0")

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val h = size.toInt()
        val w = if (recording) (size * 0.82f + text.measureText(shape(label)) + 16 * density).toInt() else h
        setMeasuredDimension(w, h)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        invalidateOutline()
        place(false)
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        rect.set(0f, 0f, w, h)
        fill.color = if (recording) redColor else idleColor
        canvas.drawRoundRect(rect, h / 2, h / 2, fill)
        rect.inset(stroke.strokeWidth / 2, stroke.strokeWidth / 2)
        canvas.drawRoundRect(rect, h / 2, h / 2, stroke)
        if (recording) {
            val cx = h / 2 + 2 * density
            val half = 7 * density
            icon.color = 0xFFFFFFFF.toInt()
            rect.set(cx - half, h / 2 - half, cx + half, h / 2 + half)
            canvas.drawRoundRect(rect, 3 * density, 3 * density, icon)
            val baseline = h / 2 - (text.descent() + text.ascent()) / 2
            canvas.drawText(label, cx + half + 9 * density, baseline, text)
        } else {
            icon.color = 0xFFFFFFFF.toInt()
            canvas.drawCircle(w / 2, h / 2, 13 * density, icon)
            icon.color = redColor
            canvas.drawCircle(w / 2, h / 2, 9 * density, icon)
        }
    }

    private fun bounds(): FloatArray {
        val parent = parent as? View ?: return floatArrayOf(0f, 0f, 0f, 0f)
        val insets = parent.rootWindowInsets
        val top = (insets?.systemWindowInsetTop ?: 0) + margin
        val bottom = parent.height - height - (insets?.systemWindowInsetBottom ?: 0) - margin - 56 * density
        return floatArrayOf(margin, parent.width - width - margin, top, max(top, bottom))
    }

    fun place(animate: Boolean) {
        val b = bounds()
        val x = if (right) b[1] else b[0]
        val y = b[2] + (b[3] - b[2]) * fraction
        if (animate) animate().translationX(x).translationY(y).setDuration(180).start()
        else {
            translationX = x
            translationY = y
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                animate().cancel()
                downX = event.rawX
                downY = event.rawY
                startX = translationX
                startY = translationY
                dragging = false
                scaleX = 0.94f
                scaleY = 0.94f
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = event.rawX - downX
                val dy = event.rawY - downY
                if (!dragging && (abs(dx) > slop || abs(dy) > slop)) dragging = true
                if (dragging) {
                    val b = bounds()
                    translationX = (startX + dx).coerceIn(b[0], max(b[0], b[1]))
                    translationY = (startY + dy).coerceIn(b[2], b[3])
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                scaleX = 1f
                scaleY = 1f
                if (dragging) {
                    val parent = parent as? View
                    val b = bounds()
                    right = parent != null && translationX + width / 2f > parent.width / 2f
                    fraction = if (b[3] > b[2]) ((translationY - b[2]) / (b[3] - b[2])).coerceIn(0f, 1f) else 0f
                    Bubble.savePosition(right, fraction)
                    place(true)
                } else if (event.actionMasked == MotionEvent.ACTION_UP) {
                    performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                    performClick()
                }
                dragging = false
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        if (!busy) onTap()
        return true
    }
}

private object Bubble {
    private val main = Handler(Looper.getMainLooper())
    private var app: Application? = null
    private var view: BubbleView? = null
    private var activity: Activity? = null
    private var layout: View.OnLayoutChangeListener? = null
    var inCall = false
    var known = false
    private var nativeCall = false
    private var shown: Boolean? = null
    var onTap: () -> Unit = {}

    private val watcher = object : Runnable {
        override fun run() {
            val manager = app?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            val active = runCatching { manager.mode == AudioManager.MODE_IN_COMMUNICATION }.getOrDefault(false)
            if (active != nativeCall) {
                nativeCall = active
                trace("Call audio mode: $active")
                update()
            }
            main.postDelayed(this, 1000)
        }
    }

    private val ticker = object : Runnable {
        override fun run() {
            update()
            if (Recorder.session != null) main.postDelayed(this, 500)
        }
    }

    private val callbacks = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityResumed(activity: Activity) = attach(activity)
        override fun onActivityDestroyed(activity: Activity) {
            if (Bubble.activity === activity) detach()
        }
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
        override fun onActivityStarted(activity: Activity) {}
        override fun onActivityStopped(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    }

    private fun prefs() = app?.getSharedPreferences("com.coder.callrecorder", Context.MODE_PRIVATE)

    fun savePosition(right: Boolean, fraction: Float) {
        prefs()?.edit()?.putBoolean("right", right)?.putFloat("fraction", fraction)?.apply()
    }

    fun install(application: Application) {
        if (app != null) return
        app = application
        application.registerActivityLifecycleCallbacks(callbacks)
        main.post(watcher)
        resumedActivity()?.let { attach(it) }
        trace("Bubble installed")
    }

    private fun resumedActivity(): Activity? = runCatching {
        val thread = Class.forName("android.app.ActivityThread")
        val current = thread.getMethod("currentActivityThread").invoke(null)
        val field = thread.getDeclaredField("mActivities").apply { isAccessible = true }
        val records = (field.get(current) as Map<*, *>).values
        records.firstNotNullOfOrNull { record ->
            if (record == null) return@firstNotNullOfOrNull null
            val type = record.javaClass
            val paused = runCatching { type.getDeclaredField("paused").apply { isAccessible = true }.getBoolean(record) }.getOrDefault(true)
            if (paused) null else type.getDeclaredField("activity").apply { isAccessible = true }.get(record) as? Activity
        }
    }.getOrNull()

    fun uninstall() {
        main.post {
            app?.unregisterActivityLifecycleCallbacks(callbacks)
            app = null
            detach()
            main.removeCallbacks(ticker)
            main.removeCallbacks(watcher)
            nativeCall = false
            known = false
        }
    }

    fun attach(target: Activity) {
        main.post {
            if (activity === target && view?.parent != null) {
                update()
                return@post
            }
            detach()
            activity = target
            val decor = target.window?.decorView as? ViewGroup ?: run {
                trace("No window on ${target.javaClass.simpleName}")
                return@post
            }
            val bubble = BubbleView(target) { onTap() }
            prefs()?.let {
                bubble.right = it.getBoolean("right", true)
                bubble.fraction = it.getFloat("fraction", 0.3f)
            }
            decor.addView(bubble, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT))
            val listener = View.OnLayoutChangeListener { _, l, t, r, b, ol, ot, orr, ob ->
                if (r - l != orr - ol || b - t != ob - ot) bubble.place(false)
            }
            decor.addOnLayoutChangeListener(listener)
            layout = listener
            view = bubble
            trace("Bubble attached to ${target.javaClass.simpleName}")
            update()
        }
    }

    fun detach() {
        view?.let { bubble ->
            val parent = bubble.parent as? ViewGroup
            layout?.let { parent?.removeOnLayoutChangeListener(it) }
            parent?.removeView(bubble)
        }
        layout = null
        view = null
        activity = null
    }

    private fun format(ms: Long): String {
        val total = ms / 1000
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s) else String.format(Locale.US, "%d:%02d", m, s)
    }

    private fun update() {
        val bubble = view ?: return
        val session = Recorder.session
        val recording = session != null
        val label = if (session != null) format(SystemClock.elapsedRealtime() - session.started) else "0:00"
        val visible = (if (known) inCall else nativeCall) || recording || Recorder.busy
        if (visible != shown) {
            shown = visible
            trace("Button ${if (visible) "shown" else "hidden"}")
        }
        bubble.visibility = if (visible) View.VISIBLE else View.GONE
        val resize = bubble.recording != recording || bubble.label.length != label.length
        bubble.recording = recording
        bubble.busy = Recorder.busy
        bubble.alpha = if (Recorder.busy) 0.6f else 1f
        bubble.label = label
        bubble.contentDescription = if (recording) "Stop recording" else "Record call"
        if (resize) bubble.requestLayout()
        bubble.invalidate()
    }

    fun refresh() {
        main.post {
            main.removeCallbacks(ticker)
            update()
            if (Recorder.session != null) main.postDelayed(ticker, 500)
        }
    }
}

private var scope: CoroutineScope? = null

private fun currentApplication(): Application? =
    try {
        Class.forName("android.app.ActivityThread").getMethod("currentApplication").invoke(null) as? Application
    } catch (_: Throwable) {
        null
    }

private fun HostScope.setup(context: Context?) {
    if (scope != null) return
    val app = (context?.applicationContext as? Application) ?: currentApplication() ?: return
    val launcher = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    scope = launcher
    Bubble.onTap = {
        launcher.launch {
            runCatching { callJSMethod(JS_TAP) }.onFailure { trace("Tap failed", it) }
        }
    }
    runCatching { Bubble.install(app) }.onFailure { trace("Bubble failed", it) }
    runCatching { Store.init(app) }.onFailure { trace("Store failed", it) }
    runCatching { Recorder.install(classLoader) }.onFailure { trace("Hooks failed", it) }
    launcher.launch(Dispatchers.IO) {
        runCatching { Store.recover() }.onFailure { trace("Recover failed", it) }
    }
}

private fun arg(args: List<Any?>, index: Int) = args.getOrNull(index) as? String ?: ""

@Suppress("UNUSED")
val callRecorder = plugin {
    start {
        trace("Plugin started")
        runCatching { setup(null) }.onFailure { trace("Setup failed", it) }
        withAppContext { context -> runCatching { setup(context) }.onFailure { trace("Setup failed", it) } }
        withAppActivity { activity ->
            runCatching {
                setup(activity)
                Bubble.attach(activity)
            }.onFailure { trace("Attach failed", it) }
        }

        registerNativeAsyncMethod("com.coder.callrecorder.setInCall") { args ->
            setup(null)
            val value = args.getOrNull(0) as? Boolean ?: false
            if (value != Bubble.inCall) trace("Discord call: $value")
            Bubble.inCall = value
            if (value) Bubble.known = true
            Bubble.refresh()
            true
        }
        registerNativeAsyncMethod("com.coder.callrecorder.ready") {
            setup(null)
            Recorder.forced || Thread.getAllStackTraces().keys.any { it.javaClass.name == TRACK_THREAD || it.javaClass.name == RECORD_THREAD }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.setMuted") { args ->
            Recorder.session?.muted = args.getOrNull(0) as? Boolean ?: false
            true
        }
        registerNativeAsyncMethod("com.coder.callrecorder.setNames") { args ->
            runCatching { Recorder.updateNames(JSONObject(arg(args, 0))) }
            true
        }
        registerNativeAsyncMethod("com.coder.callrecorder.state") {
            JSONObject()
                .put("recording", Recorder.session != null)
                .put("busy", Recorder.busy)
                .put("elapsed", Recorder.session?.let { SystemClock.elapsedRealtime() - it.started } ?: 0)
                .toString()
        }
        registerNativeAsyncMethod("com.coder.callrecorder.start") { args ->
            setup(null)
            withContext(Dispatchers.IO) {
                val info = runCatching { JSONObject(arg(args, 0)) }.getOrDefault(JSONObject())
                Recorder.start(info)
            }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.stop") {
            withContext(Dispatchers.IO) { Recorder.stop()?.toString() ?: "" }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.list") {
            setup(null)
            withContext(Dispatchers.IO) { Store.list().toString() }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.remove") { args ->
            val id = arg(args, 0)
            withContext(Dispatchers.Main) { Player.release(id) }
            withContext(Dispatchers.IO) {
                val dir = Store.dir(id) ?: return@withContext 0.0
                if (Recorder.session?.dir == dir) return@withContext 0.0
                val size = Store.size(dir)
                dir.deleteRecursively()
                size.toDouble()
            }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.export") { args ->
            val app = currentApplication() ?: throw IllegalStateException("No context")
            withContext(Dispatchers.IO) { exportFile(app, arg(args, 0), arg(args, 1), arg(args, 2)) }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.play") { args ->
            withContext(Dispatchers.Main) { Player.play(arg(args, 0), arg(args, 1)) }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.pause") {
            withContext(Dispatchers.Main) { Player.pause() }
            true
        }
        registerNativeAsyncMethod("com.coder.callrecorder.seek") { args ->
            val ms = (args.getOrNull(0) as? Number)?.toInt() ?: 0
            withContext(Dispatchers.Main) { Player.seek(ms) }
            true
        }
        registerNativeAsyncMethod("com.coder.callrecorder.player") {
            withContext(Dispatchers.Main) { Player.state().toString() }
        }
        registerNativeAsyncMethod("com.coder.callrecorder.release") {
            withContext(Dispatchers.Main) { Player.release() }
            true
        }
    }

    stop {
        if (Recorder.session != null) Thread { runCatching { Recorder.stop() } }.start()
        Recorder.uninstall()
        Bubble.uninstall()
        Handler(Looper.getMainLooper()).post { Player.release() }
        scope?.cancel()
        scope = null
    }
}
