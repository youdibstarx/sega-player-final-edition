package com.segaiptv.player

import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.UUID

// Protect the UI from very large playlists while reading the source as a stream.
private const val MAX_CHANNELS_PER_PLAYLIST = 150000

data class Playlist(val id: Int, val name: String, val url: String)
data class Channel(val name: String, val url: String, val category: String, val logo: String, val playlist: String,
    val mediaType: String = "", val seriesTitle: String = "",
    val season: Int? = null, val episode: Int? = null, val description: String = "",
    val sourceUrl: String = "", val seriesId: String = "",
    val streamId: String = "", val epgId: String = "", val epgUrl: String = "")
data class AppConfig(
    val active: Boolean = false,
    val appName: String = "SEGA IPTV Player",
    val accent: String = "#E5474C",
    val background: String = "",
    val logo: String = "",
    val themeId: String = "device",
    val expires: String = "",
    val playlists: List<Playlist> = emptyList()
)

class DeviceIdentity(internal val context: Context) {
    private val prefs = context.getSharedPreferences("segaiptv_identity", Context.MODE_PRIVATE)
    // Keep existing installations intact. A clean install on the same Android profile
    // reconstructs the credentials for this package and signing certificate.
    private val identitySeed: String by lazy {
        val androidId = android.provider.Settings.Secure.getString(
            context.contentResolver, android.provider.Settings.Secure.ANDROID_ID
        )?.lowercase(java.util.Locale.ROOT)
        val usableId = androidId?.takeIf {
            it.matches(Regex("[0-9a-f]{1,16}")) && it.any { digit -> digit != '0' } &&
                it != "9774d56d682e549c"
        }
        usableId ?: prefs.getString("fallback_seed", null) ?: UUID.randomUUID().toString().also {
            prefs.edit().putString("fallback_seed", it).apply()
        }
    }

    private fun identityBytes(label: String): ByteArray =
        MessageDigest.getInstance("SHA-256").digest(
            "faster8k-player-v2-identity-v1:${context.packageName}:$label:$identitySeed".toByteArray(Charsets.UTF_8)
        )

    val id: String by lazy {
        prefs.getString("device_id", null) ?: UUID.nameUUIDFromBytes(identityBytes("id")).toString()
    }

    val key: String by lazy {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        prefs.getString("device_key", null) ?: identityBytes("key").take(6).joinToString("") {
            alphabet[it.toInt() and 31].toString()
        }
    }
    // This is a synthetic MAC-shaped *app identifier*; Android blocks normal apps from
    // accessing actual hardware MAC addresses on modern Android.
    val virtualMac: String by lazy {
        val bytes = MessageDigest.getInstance("SHA-256").digest(id.toByteArray())
        bytes[0] = ((bytes[0].toInt() and 0xFC) or 0x02).toByte()
        bytes.take(6).joinToString(":") { "%02X".format(it.toInt() and 0xFF) }
    }
    val localUri: String?
        get() = prefs.getString("local_uri", null)

    fun activePlaylistId(): Int? = prefs.getInt("active_playlist_id", -1).takeIf { it >= 0 }

    fun saveActivePlaylistId(id: Int?) {
        prefs.edit().putInt("active_playlist_id", id ?: -1).apply()
    }

    fun hiddenPlaylistIds(): Set<Int> = runCatching {
        val arr = JSONArray(prefs.getString("hidden_playlist_ids", "[]"))
        (0 until arr.length()).map { arr.getInt(it) }.toSet()
    }.getOrDefault(emptySet())

    fun saveHiddenPlaylistIds(ids: Set<Int>) {
        prefs.edit().putString("hidden_playlist_ids", JSONArray(ids.toList()).toString()).apply()
    }

    fun readFavorites(): Set<String> = runCatching {
        val arr = JSONArray(prefs.getString("favorites", "[]"))
        (0 until arr.length()).map { arr.getString(it) }.toSet()
    }.getOrDefault(emptySet())

    fun saveFavorites(favorites: Set<String>) {
        prefs.edit().putString("favorites", JSONArray(favorites.toList()).toString()).apply()
    }
}

object Api {
    suspend fun registerAndFetch(identity: DeviceIdentity): AppConfig = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("device_id", identity.id)
            put("mac_alias", identity.virtualMac)
            put("device_key", identity.key)
            val androidId = android.provider.Settings.Secure.getString(
                identity.context.contentResolver, android.provider.Settings.Secure.ANDROID_ID)
            if (!androidId.isNullOrBlank()) put("trial_token",
                MessageDigest.getInstance("SHA-256").digest(("sega-trial-v1:" + androidId).toByteArray())
                    .joinToString("") { "%02x".format(it.toInt() and 255) })
        }
        val (selected, response) = BackendEndpoints.failover(BackendEndpoints.resolve(identity.context)) { base ->
            fun signedRequest(path: String, method: String, body: String? = null, key: String? = null): JSONObject {
                val proof = if (BuildConfig.DEVICE_PROOF) DeviceProof.headers(identity.id, method, path, body) else emptyMap()
                return BackendTransport.request(base, path, method, body, key, proof)
            }
            if (BuildConfig.DEVICE_PROOF) {
                // The existing 0.5.15 APK failed before registration when a deployed panel
                // had not yet added /api/v1/time. Clock bootstrap is optional: do not
                // disable proof or block device registration on a missing clock endpoint.
                val unixSeconds = try {
                    val serverTime = BackendTransport.request(base, "/api/v1/time", "GET")
                    serverTime.getLong("unix_seconds")
                } catch (ex: Exception) {
                    if (ex is kotlinx.coroutines.CancellationException) throw ex
                    System.currentTimeMillis() / 1000
                }
                DeviceProof.synchronize(unixSeconds)
            }
            signedRequest("/api/v1/register", "POST", payload.toString())
            signedRequest("/api/v1/config?device_id=${identity.id}", "GET", key = identity.key)
        }
        BackendAddress.select(selected)
        val rawPlaylists = response.optJSONArray("playlists") ?: JSONArray()
        val lists = (0 until rawPlaylists.length()).map { n ->
            val p = rawPlaylists.getJSONObject(n)
            Playlist(p.getInt("id"), p.getString("name"), p.getString("url"))
        }
        AppConfig(
            active = response.optBoolean("active"),
            appName = response.optString("app_name", "SEGA IPTV Player"),
            accent = response.optString("accent_color", "#E5474C"),
            background = response.optString("background_url", ""),
            logo = response.optString("logo_url", ""),
            themeId = response.optString("theme_id", "device"),
            expires = response.optString("expires_at", "").takeUnless { it == "null" } ?: "",
            playlists = lists
        )
    }

    suspend fun downloadPlaylist(playlist: Playlist): PlaylistLoad = withContext(Dispatchers.IO) {
        var m3uFailed = false
        val m3u = try { PlaylistSource.load(playlist.url) { source -> downloadSource(source, playlist.name) } }
            catch (ex: Exception) {
                if (ex is kotlinx.coroutines.CancellationException) throw ex
                m3uFailed = true
                emptyList()
            }
        XtreamCatalogue.load(playlist, m3u, m3uFailed)
    }

    suspend fun downloadPlaylistProgressive(playlist: Playlist,
        onPartial: suspend (List<Channel>) -> Unit): PlaylistLoad = kotlinx.coroutines.coroutineScope {
        val batches = kotlinx.coroutines.channels.Channel<List<Channel>>(kotlinx.coroutines.channels.Channel.CONFLATED)
        val consumer = launch { for (batch in batches) onPartial(batch) }
        try {
            val result = withContext(Dispatchers.IO) {
                val job = kotlin.coroutines.coroutineContext[kotlinx.coroutines.Job]
                val connection = NetworkClient.open(URL(PlaylistSource.normalize(playlist.url)))
                connection.connectTimeout = 14000; connection.readTimeout = 18000
                connection.setRequestProperty("Accept", "audio/x-mpegurl, text/plain, */*")
                try {
                    check(connection.responseCode in 200..299) { "Playlist unavailable" }
                    connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                        val lines = reader.lineSequence().iterator()
                        var first = ""
                        while (first.isBlank() && lines.hasNext()) { job?.ensureActive(); first = lines.next().trim().trimStart('﻿') }
                        require(first.startsWith("#EXTM3U", true) || first.startsWith("#EXTINF", true)) { "Invalid M3U" }
                        M3uParser.parseLines(sequenceOf(first) + lines.asSequence(), playlist.name, connection.url.toString(),
                            onPartial = { batches.trySend(it) }, check = { job?.ensureActive() }, sourceUrl = playlist.url)
                    }
                } finally { connection.disconnect() }
            }
            batches.close(); consumer.join()
            PlaylistLoad(result)
        } catch (ex: Exception) {
            if (ex is kotlinx.coroutines.CancellationException) throw ex
            // Deliver the last parsed prefix before reporting a truncated/failed response.
            // Cancelling the consumer here discarded already downloaded channels.
            batches.close(); consumer.join()
            throw ex
        } finally { batches.cancel(); consumer.cancel() }
    }

    private fun downloadSource(source: String, listName: String): List<Channel> {
        val connection = NetworkClient.open(URL(source))
        connection.connectTimeout = 14000
        connection.readTimeout = 18000
        connection.setRequestProperty("Accept", "audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*")
        connection.instanceFollowRedirects = true
        try {
            if (connection.responseCode !in 200..299) throw IllegalStateException("M3U HTTP ${connection.responseCode}")
            return connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                M3uParser.parseLines(reader.lineSequence(), listName, connection.url.toString())
            }
        } finally { connection.disconnect() }
    }

    suspend fun readLocalPlaylist(context: Context, uri: Uri): List<Channel> = withContext(Dispatchers.IO) {
        val stream = context.contentResolver.openInputStream(uri)
            ?: throw IllegalArgumentException("Unable to read the selected file")
        stream.bufferedReader(Charsets.UTF_8).use { reader ->
            M3uParser.parseLines(reader.lineSequence(), "ملف محلي", "")
        }
    }


}

object M3uParser {
    private val attribute = Regex("""([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]+))""")

    // Commas in quoted group names or artwork URLs are not the EXTINF title separator.
    private fun titleSeparator(line: String): Int {
        var quote: Char? = null
        line.forEachIndexed { index, char ->
            when {
                quote != null && char == quote -> quote = null
                quote == null && (char == '\"' || char == '\'') -> quote = char
                quote == null && char == ',' -> return index
            }
        }
        return -1
    }

    fun parse(text: String, listName: String, baseUrl: String): List<Channel> =
        parseLines(text.lineSequence(), listName, baseUrl)

    fun parseLines(lines: Sequence<String>, listName: String, baseUrl: String,
        onPartial: (List<Channel>) -> Unit = {}, check: () -> Unit = {}, sourceUrl: String = baseUrl): List<Channel> {
        var published = 0
        var lastPublish = System.nanoTime()
        var characters = 0L
        val channels = mutableListOf<Channel>()
        var title = ""
        var group = "غير مصنف"
        var logo = ""
        var directiveGroup = ""
        var details = emptyMap<String, String>()
        var epgUrl = ""
        try {
            for (line in lines) {
                check()
                characters += line.length
                require(characters <= 128L * 1024 * 1024) { "Playlist too large" }
                val trimmed = line.trim().trimStart('\uFEFF').replace('“', '"').replace('”', '"').replace("&quot;", "\"")
                when {
                    trimmed.startsWith("#EXTM3U", ignoreCase = true) -> {
                        val attrs = attribute.findAll(trimmed).associate {
                            it.groupValues[1].lowercase(java.util.Locale.ROOT) to
                                it.groupValues[2].ifEmpty { it.groupValues[3] }.ifEmpty { it.groupValues[4] }
                        }
                        val value = (attrs["x-tvg-url"] ?: attrs["url-tvg"] ?: attrs["tvg-url"]).orEmpty()
                        epgUrl = value.split(',').map { it.trim() }.firstNotNullOfOrNull { candidate ->
                            runCatching { URI(baseUrl).resolve(PlaylistSource.normalize(candidate)).toString() }.getOrNull()
                                ?.takeIf { candidate.isNotBlank() && (it.startsWith("https://") || it.startsWith("http://")) }
                        }.orEmpty()
                    }
                    trimmed.startsWith("#EXTINF", ignoreCase = true) -> {
                        val separator = titleSeparator(trimmed)
                        val attrs = attribute.findAll(trimmed).associate { it.groupValues[1].lowercase(java.util.Locale.ROOT) to (it.groupValues[2].ifEmpty { it.groupValues[3] }.ifEmpty { it.groupValues[4] }) }
                        details = attrs
                        val trailingAttribute = attribute.findAll(trimmed).firstOrNull { it.range.first > separator && separator >= 0 && it.groupValues[1].lowercase(java.util.Locale.ROOT) in setOf("group-title", "group", "tvg-logo", "logo", "poster", "cover", "tvg-name") }?.range?.first
                        title = (if (separator < 0) attrs["tvg-name"].orEmpty() else trimmed.substring(separator + 1, trailingAttribute ?: trimmed.length)).trim()
                            .ifBlank { attrs["tvg-name"].orEmpty().ifBlank { "قناة" } }
                        group = attrs["group-title"].orEmpty().ifBlank { attrs["group"].orEmpty() }.ifBlank { directiveGroup }.ifBlank { "غير مصنف" }
                        logo = listOf("poster", "cover", "tvg-logo", "logo", "stream-icon")
                            .firstNotNullOfOrNull { attrs[it]?.takeIf { value -> value.isNotBlank() } }.orEmpty()
                        logo = runCatching { URI(baseUrl).resolve(logo.replace("&amp;", "&")).toString() }
                            .getOrDefault(logo).takeIf { logo.isNotBlank() && (it.startsWith("https://") || it.startsWith("http://")) }.orEmpty()
                    }
                    trimmed.startsWith("#EXTGRP:", ignoreCase = true) -> {
                        directiveGroup = trimmed.substringAfter(':').trim()
                        group = directiveGroup.ifBlank { "غير مصنف" }
                    }
                    trimmed.isNotBlank() && !trimmed.startsWith('#') -> {
                        val resolved = runCatching {
                            if (baseUrl.isNotBlank()) URI(baseUrl).resolve(trimmed).toString() else trimmed
                        }.getOrDefault(trimmed)
                        if (resolved.startsWith("http://", true) || resolved.startsWith("https://", true)) {
                            kotlin.check(channels.size < MAX_CHANNELS_PER_PLAYLIST) { "Playlist too large" }
                            channels += Channel(title.ifBlank { "قناة ${channels.size + 1}" }, resolved, group, logo, listName,
                                mediaType = details["media-type"] ?: details["tvg-type"] ?: details["type"].orEmpty(),
                                seriesTitle = details["series-title"] ?: details["show-title"].orEmpty(),
                                season = (details["season"] ?: details["season-number"])?.toIntOrNull(),
                                episode = (details["episode"] ?: details["episode-number"])?.toIntOrNull(),
                                description = details["plot"] ?: details["description"].orEmpty(),
                                sourceUrl = sourceUrl, seriesId = details["series-id"].orEmpty(),
                                streamId = details["stream-id"].orEmpty(),
                                epgId = details["tvg-id"].orEmpty(), epgUrl = epgUrl)
                        }
                        title = ""; group = "غير مصنف"; logo = ""; details = emptyMap()
                    }
                }
                val now = System.nanoTime()
                if (channels.size > published && (published == 0 && channels.size >= 30 ||
                        channels.size - published >= 1000 && now - lastPublish >= 1_000_000_000L)) {
                    onPartial(channels.toList()); published = channels.size; lastPublish = now
                }
            }
        } catch (ex: Exception) {
            if (ex is kotlinx.coroutines.CancellationException) throw ex
            // Include rows parsed since the last throttled update before surfacing a failure.
            if (channels.isNotEmpty()) onPartial(channels.toList())
            throw ex
        }
        return channels
    }
}





