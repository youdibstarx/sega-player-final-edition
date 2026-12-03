package com.segaiptv.player

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Shared container for groups of TV settings controls. */
@Composable
internal fun SettingsGroup(title: String, content: @Composable RowScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().background(appTheme.surface, RoundedCornerShape(12.dp))
        .padding(horizontal = 6.dp, vertical = 3.dp)) {
        Text(title, color = appTheme.accent, fontSize = 13.sp)
        Spacer(Modifier.height(2.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            content = content)
    }
}
