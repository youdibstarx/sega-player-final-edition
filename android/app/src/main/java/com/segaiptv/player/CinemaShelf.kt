package com.segaiptv.player

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

@Composable
internal fun CinemaShelf(modifier: Modifier, entries: List<Channel>, series: Boolean,
    loading: Boolean, accent: Color, onPlay: (Channel) -> Unit) {
    val titles = rememberCatalogueWork<List<VodTitle>>(emptyList(), entries, series) { buildVodTitles(entries, series) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    val title = remember(titles, selected) { titles.firstOrNull { it.id == selected } ?: titles.firstOrNull() }
    if (title == null) {
        Text(tr(if (loading) R.string.loading_library else R.string.no_vod), color = Color.White)
        return
    }
    val first = title.entries.first()
    var info by remember(title) { mutableStateOf<TitleDetails?>(null) }
    var failed by remember(title) { mutableStateOf(false) }
    var retry by remember(title) { mutableIntStateOf(0) }
    var episodesOpen by rememberSaveable(title.id) { mutableStateOf(false) }
    LaunchedEffect(title, retry) {
        failed = false
        delay(200)
        try { info = ProgrammeData.details(first, force = retry > 0) }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) { failed = true }
    }
    Column(modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f).fillMaxHeight().background(v3Panel)) {
                PosterArtwork(title, Modifier.fillMaxSize())
                info?.backdrop?.takeIf { it.isNotBlank() }?.let {
                    AsyncImage(model = it, contentDescription = null, modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                }
            }
            Column(Modifier.weight(1f).fillMaxHeight()) {
                Text(title.title, color = accent, fontSize = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                LazyColumn(Modifier.weight(1f)) {
                    item { Text(info?.synopsis.orEmpty().ifBlank { cleanSynopsis(first.description) }
                        .ifBlank { tr(R.string.no_synopsis) }, color = Color.White, fontSize = 13.sp) }
                }
                val playableEpisodes = if (first.seriesId.isNotBlank() && first.mediaType == "series")
                    info?.episodes.orEmpty() else title.entries
                if (series && playableEpisodes.isNotEmpty()) {
                    val episode = playableEpisodes.first()
                    TvAction("▶ " + episode.name) { onPlay(episode) }
                }
                TvAction(if (series) tr(R.string.episodes) else tr(R.string.play_movie)) {
                    if (series) episodesOpen = true else onPlay(first)
                }
            }
        }
        LazyRow(Modifier.fillMaxWidth().weight(.65f), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(titles, key = { it.id }) { item ->
                Column(Modifier.width(100.dp).fillMaxHeight().onFocusChanged { if (it.isFocused) selected = item.id }
                    .border(2.dp, if (item.id == title.id) accent else Color.Transparent)
                    .clickable { selected = item.id }.padding(4.dp)) {
                    PosterArtwork(item, Modifier.fillMaxWidth().weight(1f))
                    Text(item.title, color = Color.White, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
    if (episodesOpen) {
        val remote = first.mediaType == "series" && first.seriesId.isNotBlank()
        val episodes = if (remote) info?.episodes.orEmpty() else title.entries
        val seasons = remember(episodes) { episodes.groupBy { episodeLabel(it).season } }
        var chosen by remember(title, seasons) { mutableStateOf(seasons.keys.firstOrNull()) }
        AlertDialog(onDismissRequest = { episodesOpen = false }, title = { Text(title.title) }, text = {
            Column {
                if (remote && info == null && !failed) LinearProgressIndicator()
                if (remote && failed) TvAction(tr(R.string.retry)) { retry++ }
                if (episodes.isEmpty() && info != null) Text(tr(R.string.no_episodes))
                LazyRow { items(seasons.keys.toList()) { n ->
                    TvAction(n?.let { tr(R.string.season, it) } ?: tr(R.string.episodes), selected = n == chosen) { chosen = n }
                } }
                LazyColumn(Modifier.heightIn(max = 220.dp)) {
                    items(seasons[chosen].orEmpty()) { ep -> TvAction("▶ " + ep.name) { onPlay(ep) } }
                }
            }
        }, confirmButton = { TextButton(onClick = { episodesOpen = false }) { Text(tr(R.string.close)) } })
    }
}
