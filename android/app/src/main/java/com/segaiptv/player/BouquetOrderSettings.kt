package com.segaiptv.player

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray

@Composable
internal fun BouquetOrderSettings(playlists: List<Playlist>, modifier: Modifier = Modifier) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = remember(context) {
        context.getSharedPreferences("bouquet_order_v1", android.content.Context.MODE_PRIVATE)
    }
    var open by remember { mutableStateOf(false) }
    var kind by remember { mutableStateOf("live") }
    var loading by remember { mutableStateOf(false) }
    var categories by remember { mutableStateOf<List<ProviderCategory>>(emptyList()) }
    var order by remember { mutableStateOf<List<String>>(emptyList()) }
    var error by remember { mutableStateOf(false) }

    fun loadCategories(selectedKind: String) {
        kind = selectedKind
        loading = true
        error = false
        scope.launch {
            val loaded = mutableListOf<ProviderCategory>()
            for (playlist in playlists.filter { XtreamSource.from(it.url) != null }.take(30)) {
                try {
                    loaded += CategoryCatalogue.categories(playlist, selectedKind)
                } catch (ex: Exception) {
                    if (ex is CancellationException) throw ex
                    error = true
                }
            }
            categories = loaded.distinctBy { it.key }
            val stored = runCatching {
                val json = JSONArray(prefs.getString("order_$selectedKind", "[]"))
                List(json.length()) { json.getString(it) }
            }.getOrDefault(emptyList())
            val keys = categories.map { it.key }
            val positions = stored.withIndex().associate { it.value to it.index }
            order = keys.sortedBy { positions[it] ?: Int.MAX_VALUE }
            loading = false
        }
    }

    TvAction("ترتيب الباقات", modifier) {
        open = true
        loadCategories(kind)
    }

    if (open) AlertDialog(
        onDismissRequest = { open = false },
        title = { Text("ترتيب الباقات") },
        text = {
            Column {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf("live" to "المباشر", "vod" to "الأفلام", "series" to "المسلسلات").forEach { (id, label) ->
                        TextButton(onClick = { if (kind != id) loadCategories(id) }) { Text(label) }
                    }
                }
                if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (error) Text("تعذر تحميل بعض الباقات. يمكنك حفظ ترتيب الباقات المحمّلة.")
                LazyColumn(Modifier.fillMaxWidth().heightIn(max = 300.dp)) {
                    items(order, key = { it }) { key ->
                        val index = order.indexOf(key)
                        val category = categories.firstOrNull { it.key == key }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(category?.name.orEmpty(), Modifier.weight(1f))
                            TextButton(enabled = index > 0, onClick = {
                                order = order.toMutableList().also {
                                    val item = it.removeAt(index)
                                    it.add(index - 1, item)
                                }
                            }) { Text("↑") }
                            TextButton(enabled = index < order.lastIndex, onClick = {
                                order = order.toMutableList().also {
                                    val item = it.removeAt(index)
                                    it.add(index + 1, item)
                                }
                            }) { Text("↓") }
                        }
                    }
                    if (!loading && order.isEmpty()) item { Text("ما كايناش باقات متاحة فهاد القسم.") }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                prefs.edit().putString("order_$kind", JSONArray(order).toString()).apply()
                open = false
            }) { Text(tr(R.string.order_save)) }
        },
        dismissButton = { TextButton(onClick = { open = false }) { Text(tr(R.string.close)) } }
    )
}
