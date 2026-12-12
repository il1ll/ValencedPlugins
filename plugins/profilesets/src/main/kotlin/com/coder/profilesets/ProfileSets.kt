@file:JvmName("ProfileSets")

package com.coder.profilesets

import android.app.Activity
import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeAsyncMethod
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.lang.ref.WeakReference
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

private const val FOLDER = "com.coder.profilesets"
private const val SAVE_FOLDER = "Profile Sets"
private const val INDEX = "index.json"
private const val SETS = "sets/"
private const val PICK_REQUEST_CODE = 0x5053
private const val BUFFER_SIZE = 64 * 1024
private const val MAX_FILE_BYTES = 64L * 1024 * 1024
private const val MAX_TOTAL_BYTES = 512L * 1024 * 1024

private val idPattern = Regex("^[A-Za-z0-9_-]{1,64}$")

private class SetsError(message: String) : Exception(message)

private fun readLimited(input: InputStream, limit: Long): ByteArray {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(BUFFER_SIZE)
    var total = 0L
    while (true) {
        val read = input.read(buffer)
        if (read == -1) break
        total += read
        if (total > limit) throw SetsError("This file is too large.")
        output.write(buffer, 0, read)
    }
    return output.toByteArray()
}

private fun currentApplication(): Application? = runCatching {
    Class.forName("android.app.ActivityThread").getMethod("currentApplication").invoke(null) as? Application
}.getOrNull()

private fun resumedActivity(): Activity? = runCatching {
    val thread = Class.forName("android.app.ActivityThread").getMethod("currentActivityThread").invoke(null)
    val records = thread.javaClass.getDeclaredField("mActivities").apply { isAccessible = true }.get(thread) as Map<*, *>
    records.values.firstNotNullOfOrNull { record ->
        val type = record!!.javaClass
        val paused = type.getDeclaredField("paused").apply { isAccessible = true }.getBoolean(record)
        if (paused) null else type.getDeclaredField("activity").apply { isAccessible = true }.get(record) as? Activity
    }
}.getOrNull()

private fun context(): Context = currentApplication() ?: throw SetsError("Discord is not ready yet.")

private fun folder(): File = File(context().filesDir, FOLDER).also { it.mkdirs() }

private fun displayName(context: Context, uri: Uri): String = runCatching {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    }
}.getOrNull() ?: uri.lastPathSegment.orEmpty()

private fun exportZip(index: String): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw SetsError("Saving needs Android 10 or newer.")
    val context = context()
    val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date())
    val name = "profile-sets_$stamp.zip"
    val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, "application/zip")
        put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$SAVE_FOLDER")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        ?: throw SetsError("Could not create the backup file.")
    try {
        val output = resolver.openOutputStream(uri) ?: throw SetsError("Could not create the backup file.")
        ZipOutputStream(output.buffered(BUFFER_SIZE)).use { zip ->
            zip.putNextEntry(ZipEntry(INDEX))
            zip.write(index.toByteArray(Charsets.UTF_8))
            zip.closeEntry()
            folder().listFiles().orEmpty()
                .filter { it.isFile && it.name.endsWith(".json") && idPattern.matches(it.name.removeSuffix(".json")) }
                .sortedBy { it.name }
                .forEach { file ->
                    zip.putNextEntry(ZipEntry("$SETS${file.name}"))
                    file.inputStream().use { it.copyTo(zip, BUFFER_SIZE) }
                    zip.closeEntry()
                }
        }
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (error: Throwable) {
        resolver.delete(uri, null, null)
        throw error
    }
    return "${Environment.DIRECTORY_DOWNLOADS}/$SAVE_FOLDER/$name"
}

private fun readZip(uri: Uri): Map<String, Any?> {
    val context = context()
    var index: String? = null
    val files = LinkedHashMap<String, String>()
    var total = 0L
    try {
        val input = context.contentResolver.openInputStream(uri) ?: throw SetsError("Could not open this file.")
        ZipInputStream(input.buffered(BUFFER_SIZE)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.isDirectory) continue
                val name = entry.name.replace('\\', '/')
                if (name == INDEX) {
                    index = String(readLimited(zip, MAX_FILE_BYTES), Charsets.UTF_8)
                    continue
                }
                if (!name.startsWith(SETS) || !name.endsWith(".json")) continue
                val id = name.removePrefix(SETS).removeSuffix(".json")
                if (!idPattern.matches(id)) continue
                val bytes = readLimited(zip, MAX_FILE_BYTES)
                total += bytes.size
                if (total > MAX_TOTAL_BYTES) throw SetsError("This backup is too large.")
                files[id] = String(bytes, Charsets.UTF_8)
            }
        }
    } catch (error: Throwable) {
        if (error is SetsError) throw error
        throw SetsError("This is not a valid Profile Sets backup.")
    }
    return mapOf(
        "name" to displayName(context, uri),
        "index" to (index ?: throw SetsError("This ZIP is not a Profile Sets backup.")),
        "files" to files,
    )
}

private fun readText(uri: Uri): Map<String, Any?> {
    val context = context()
    val input = context.contentResolver.openInputStream(uri) ?: throw SetsError("Could not open this file.")
    val text = input.use { String(readLimited(it, MAX_TOTAL_BYTES), Charsets.UTF_8) }
    return mapOf("name" to displayName(context, uri), "text" to text)
}

@Suppress("UNUSED")
val profileSets = plugin {
    val pickerLock = Any()
    var pending: CancellableContinuation<Uri?>? = null
    var resultHook: XC_MethodHook.Unhook? = null
    var currentActivity: WeakReference<Activity>? = null

    fun activity(): Activity = currentActivity?.get()?.takeIf { !it.isFinishing }
        ?: resumedActivity()?.also { currentActivity = WeakReference(it) }
        ?: throw SetsError("Discord is not ready yet.")

    suspend fun pick(types: Array<String>): Uri? {
        val host = activity()
        return suspendCancellableCoroutine { continuation ->
            synchronized(pickerLock) {
                pending?.takeIf { it.isActive }?.resumeWith(Result.success(null))
                pending = continuation
            }
            continuation.invokeOnCancellation {
                synchronized(pickerLock) { if (pending === continuation) pending = null }
            }
            host.runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_MIME_TYPES, types)
                    }
                    host.startActivityForResult(intent, PICK_REQUEST_CODE)
                } catch (error: Throwable) {
                    synchronized(pickerLock) { if (pending === continuation) pending = null }
                    if (continuation.isActive) continuation.resumeWith(Result.failure(SetsError("Could not open the file picker.")))
                }
            }
        }
    }

    start {
        withAppActivity { currentActivity = WeakReference(it) }

        val onActivityResult = Activity::class.java.getDeclaredMethod(
            "onActivityResult",
            Int::class.javaPrimitiveType,
            Int::class.javaPrimitiveType,
            Intent::class.java,
        ).apply { isAccessible = true }
        resultHook = XposedBridge.hookMethod(onActivityResult, object : XC_MethodHook() {
            override fun beforeHookedMethod(param: MethodHookParam) {
                if (param.args.getOrNull(0) != PICK_REQUEST_CODE) return
                val continuation = synchronized(pickerLock) { pending.also { pending = null } } ?: return
                val data = param.args.getOrNull(2) as? Intent
                val uri = if (param.args.getOrNull(1) == Activity.RESULT_OK) data?.data else null
                if (continuation.isActive) continuation.resumeWith(Result.success(uri))
            }
        })

        registerNativeAsyncMethod("com.coder.profilesets.exportZip") { args ->
            val index = args.getOrNull(0) as? String ?: throw SetsError("Invalid request.")
            exportZip(index)
        }

        registerNativeAsyncMethod("com.coder.profilesets.importZip") {
            val uri = pick(arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream"))
                ?: return@registerNativeAsyncMethod null
            readZip(uri)
        }

        registerNativeAsyncMethod("com.coder.profilesets.pickJson") {
            val uri = pick(arrayOf("application/json", "text/plain", "application/octet-stream"))
                ?: return@registerNativeAsyncMethod null
            readText(uri)
        }
    }

    stop {
        resultHook?.unhook()
        resultHook = null
        synchronized(pickerLock) { pending.also { pending = null } }?.cancel()
    }
}
