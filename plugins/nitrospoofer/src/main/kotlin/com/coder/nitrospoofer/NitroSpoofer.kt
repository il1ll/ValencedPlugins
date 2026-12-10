@file:JvmName("NitroSpoofer")

package com.coder.nitrospoofer

import android.app.Application
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeAsyncMethod
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min

private const val RATE = 48000
private const val MAX_VOICES = 4
private const val MAX_BYTES = 2L * 1024 * 1024
private const val MAX_SECONDS = 30
private const val TIMEOUT_MS = 15_000
private const val CACHE_ENTRIES = 24
private const val SOUND_HOST = "https://cdn.discordapp.com/soundboard-sounds/"

private val soundIdPattern = Regex("^[0-9]{1,24}$")

private class SoundError(message: String) : Exception(message)

private class Voice(val samples: FloatArray, val gain: Float) {
    var position = 0.0
}

private object Mixer {
    private val voices = ArrayList<Voice>()

    fun add(samples: FloatArray, gain: Float) = synchronized(voices) {
        if (voices.size >= MAX_VOICES) voices.removeAt(0)
        voices.add(Voice(samples, gain))
    }

    fun clear() = synchronized(voices) { voices.clear() }

    fun active() = synchronized(voices) { voices.isNotEmpty() }

    fun render(frames: Int, rate: Int): FloatArray? = synchronized(voices) {
        if (voices.isEmpty() || frames <= 0 || rate <= 0) return null
        val out = FloatArray(frames)
        val step = RATE.toDouble() / rate
        val iterator = voices.iterator()
        while (iterator.hasNext()) {
            val voice = iterator.next()
            val data = voice.samples
            var position = voice.position
            for (i in 0 until frames) {
                val index = position.toInt()
                if (index >= data.size - 1) {
                    position = data.size.toDouble()
                    break
                }
                val fraction = (position - index).toFloat()
                out[i] += (data[index] + (data[index + 1] - data[index]) * fraction) * voice.gain
                position += step
            }
            voice.position = position
            if (position >= data.size - 1) iterator.remove()
        }
        out
    }
}

private object Sounds {
    var cacheDir: File? = null
    private val decoded = object : LinkedHashMap<String, FloatArray>(CACHE_ENTRIES, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, FloatArray>?) = size > CACHE_ENTRIES
    }

    fun load(id: String): FloatArray {
        if (!soundIdPattern.matches(id)) throw SoundError("Invalid sound.")
        synchronized(decoded) { decoded[id] }?.let { return it }
        val dir = (cacheDir ?: throw SoundError("Not ready yet.")).also { it.mkdirs() }
        val file = File(dir, id)
        if (!file.isFile || file.length() == 0L) download(id, file)
        val samples = runCatching { decode(file) }.getOrElse {
            file.delete()
            throw SoundError("Could not play this sound.")
        }
        synchronized(decoded) { decoded[id] = samples }
        return samples
    }

    private fun download(id: String, file: File) {
        val connection = URL(SOUND_HOST + id).openConnection() as HttpURLConnection
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        connection.instanceFollowRedirects = false
        try {
            if (connection.responseCode !in 200..299) throw SoundError("Could not download this sound (${connection.responseCode}).")
            val temp = File(file.parentFile, "$id.part")
            connection.inputStream.use { input ->
                temp.outputStream().use { output ->
                    val buffer = ByteArray(32 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        total += read
                        if (total > MAX_BYTES) throw SoundError("This sound is too large.")
                        output.write(buffer, 0, read)
                    }
                }
            }
            if (!temp.renameTo(file)) throw SoundError("Could not save this sound.")
        } finally {
            connection.disconnect()
        }
    }

    private fun decode(file: File): FloatArray {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(file.path)
            val track = (0 until extractor.trackCount).firstOrNull {
                extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
            } ?: throw SoundError("No audio found.")
            extractor.selectTrack(track)
            val format = extractor.getTrackFormat(track)
            val codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
            var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            var encoding = AudioFormat.ENCODING_PCM_16BIT
            val mono = FloatArrayBuilder()
            try {
                codec.configure(format, null, null, 0)
                codec.start()
                val info = MediaCodec.BufferInfo()
                var inputDone = false
                var outputDone = false
                while (!outputDone) {
                    if (!inputDone) {
                        val inIndex = codec.dequeueInputBuffer(10_000)
                        if (inIndex >= 0) {
                            val buffer = codec.getInputBuffer(inIndex)!!
                            val size = extractor.readSampleData(buffer, 0)
                            if (size < 0) {
                                codec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                inputDone = true
                            } else {
                                codec.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                    val outIndex = codec.dequeueOutputBuffer(info, 10_000)
                    when {
                        outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                            val out = codec.outputFormat
                            rate = out.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                            channels = out.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                            if (out.containsKey(MediaFormat.KEY_PCM_ENCODING)) encoding = out.getInteger(MediaFormat.KEY_PCM_ENCODING)
                        }
                        outIndex >= 0 -> {
                            val buffer = codec.getOutputBuffer(outIndex)!!.order(ByteOrder.nativeOrder())
                            buffer.position(info.offset)
                            buffer.limit(info.offset + info.size)
                            mono.appendMono(buffer, channels, encoding)
                            codec.releaseOutputBuffer(outIndex, false)
                            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                            if (mono.size > rate * MAX_SECONDS) outputDone = true
                        }
                    }
                }
            } finally {
                runCatching { codec.stop() }
                codec.release()
            }
            return resample(mono.toArray(), rate)
        } finally {
            extractor.release()
        }
    }

    private fun resample(data: FloatArray, rate: Int): FloatArray {
        if (rate == RATE || data.isEmpty()) return data
        val length = max(1, (data.size.toLong() * RATE / rate).toInt())
        val step = rate.toDouble() / RATE
        return FloatArray(length) { i ->
            val position = i * step
            val index = position.toInt()
            if (index >= data.size - 1) data[data.size - 1]
            else data[index] + (data[index + 1] - data[index]) * (position - index).toFloat()
        }
    }
}

private class FloatArrayBuilder {
    private var data = FloatArray(RATE)
    var size = 0
        private set

    private fun ensure(extra: Int) {
        if (size + extra <= data.size) return
        data = data.copyOf(max(data.size * 2, size + extra))
    }

    fun appendMono(buffer: ByteBuffer, channels: Int, encoding: Int) {
        val count = max(1, channels)
        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
            val frames = buffer.remaining() / 4 / count
            ensure(frames)
            for (f in 0 until frames) {
                var sum = 0f
                for (c in 0 until count) sum += buffer.float
                data[size++] = sum / count
            }
        } else {
            val frames = buffer.remaining() / 2 / count
            ensure(frames)
            for (f in 0 until frames) {
                var sum = 0f
                for (c in 0 until count) sum += buffer.short / 32768f
                data[size++] = sum / count
            }
        }
    }

    fun toArray(): FloatArray = data.copyOf(size)
}

private fun clamp(value: Float) = min(1f, max(-1f, value))

@Volatile
private var silenceMic = false

private val readDepth = ThreadLocal.withInitial { IntArray(1) }

private fun blend(existing: Float, mix: FloatArray?, frame: Int): Float {
    val base = if (silenceMic) 0f else existing
    return clamp(base + (mix?.get(frame) ?: 0f))
}

private fun mixInto(args: Array<Any?>, read: Int, record: AudioRecord) {
    val channels = max(1, record.channelCount)
    val encoding = record.audioFormat
    val float = encoding == AudioFormat.ENCODING_PCM_FLOAT
    if (!float && encoding != AudioFormat.ENCODING_PCM_16BIT && encoding != AudioFormat.ENCODING_DEFAULT) return
    when (val target = args.getOrNull(0)) {
        is ByteBuffer -> {
            val view = target.duplicate().order(ByteOrder.nativeOrder())
            val width = if (float) 4 else 2
            val frames = read / width / channels
            val mix = Mixer.render(frames, record.sampleRate)
            if (mix == null && !silenceMic) return
            for (f in 0 until frames) for (c in 0 until channels) {
                val at = (f * channels + c) * width
                if (float) view.putFloat(at, blend(view.getFloat(at), mix, f))
                else view.putShort(at, (blend(view.getShort(at) / 32768f, mix, f) * 32767f).toInt().toShort())
            }
        }
        is ByteArray -> {
            val offset = args.getOrNull(1) as? Int ?: return
            val view = ByteBuffer.wrap(target).order(ByteOrder.nativeOrder())
            val frames = read / 2 / channels
            val mix = Mixer.render(frames, record.sampleRate)
            if (mix == null && !silenceMic) return
            for (f in 0 until frames) for (c in 0 until channels) {
                val at = offset + (f * channels + c) * 2
                view.putShort(at, (blend(view.getShort(at) / 32768f, mix, f) * 32767f).toInt().toShort())
            }
        }
        is ShortArray -> {
            val offset = args.getOrNull(1) as? Int ?: return
            val frames = read / channels
            val mix = Mixer.render(frames, record.sampleRate)
            if (mix == null && !silenceMic) return
            for (f in 0 until frames) for (c in 0 until channels) {
                val at = offset + f * channels + c
                target[at] = (blend(target[at] / 32768f, mix, f) * 32767f).toInt().toShort()
            }
        }
        is FloatArray -> {
            val offset = args.getOrNull(1) as? Int ?: return
            val frames = read / channels
            val mix = Mixer.render(frames, record.sampleRate)
            if (mix == null && !silenceMic) return
            for (f in 0 until frames) for (c in 0 until channels) {
                val at = offset + f * channels + c
                target[at] = blend(target[at], mix, f)
            }
        }
    }
}

private object LocalPlayer {
    private val tracks = ArrayList<AudioTrack>()
    private val handler = Handler(Looper.getMainLooper())

    fun play(samples: FloatArray, gain: Float) {
        if (samples.isEmpty()) return
        val pcm = ShortArray(samples.size) { (clamp(samples[it] * gain) * 32767f).toInt().toShort() }
        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(pcm.size * 2)
            .build()
        try {
            track.write(pcm, 0, pcm.size)
            track.play()
        } catch (error: Throwable) {
            track.release()
            throw error
        }
        synchronized(tracks) {
            while (tracks.size >= MAX_VOICES) release(tracks.removeAt(0))
            tracks.add(track)
        }
        handler.postDelayed({
            synchronized(tracks) { tracks.remove(track) }
            release(track)
        }, samples.size * 1000L / RATE + 300)
    }

    private fun release(track: AudioTrack) {
        runCatching { track.stop() }
        runCatching { track.release() }
    }

    fun clear() {
        val all = synchronized(tracks) { tracks.toList().also { tracks.clear() } }
        for (track in all) release(track)
    }
}

private fun currentApplication(): Application? = runCatching {
    Class.forName("android.app.ActivityThread").getMethod("currentApplication").invoke(null) as? Application
}.getOrNull()

@Suppress("UNUSED")
val nitroSpoofer = plugin {
    val unhooks = ArrayList<XC_MethodHook.Unhook>()

    start {
        Sounds.cacheDir = File(storageDir, "sounds")
        currentApplication()?.let { app -> Sounds.cacheDir = File(app.cacheDir, "com.coder.nitrospoofer") }

        unhooks += XposedBridge.hookAllMethods(AudioRecord::class.java, "read", object : XC_MethodHook() {
            override fun beforeHookedMethod(param: MethodHookParam) {
                readDepth.get()[0]++
            }

            override fun afterHookedMethod(param: MethodHookParam) {
                val depth = readDepth.get()
                if (depth[0] > 0) depth[0]--
                if (depth[0] > 0) return
                if (!Mixer.active() && !silenceMic) return
                if (!Thread.currentThread().javaClass.name.startsWith("org.webrtc")) return
                val read = param.result as? Int ?: return
                if (read <= 0) return
                val record = param.thisObject as? AudioRecord ?: return
                runCatching { mixInto(param.args, read, record) }
            }
        })

        registerNativeAsyncMethod("com.coder.nitrospoofer.play") { args ->
            val id = args.getOrNull(0) as? String ?: throw SoundError("Invalid sound.")
            val volume = ((args.getOrNull(1) as? Number)?.toFloat() ?: 1f).coerceIn(0f, 4f)
            val local = args.getOrNull(2) == true
            val samples = Sounds.load(id)
            Mixer.add(samples, volume)
            if (local) runCatching { LocalPlayer.play(samples, volume) }
            samples.size * 1000 / RATE
        }

        registerNativeAsyncMethod("com.coder.nitrospoofer.stop") {
            Mixer.clear()
            LocalPlayer.clear()
            null
        }

        registerNativeAsyncMethod("com.coder.nitrospoofer.silence") { args ->
            silenceMic = args.getOrNull(0) == true
            null
        }
    }

    stop {
        silenceMic = false
        LocalPlayer.clear()
        for (unhook in unhooks) runCatching { unhook.unhook() }
        unhooks.clear()
        Mixer.clear()
    }
}
