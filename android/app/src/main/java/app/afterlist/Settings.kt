package app.afterlist

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun SettingsScreen(vm: AppViewModel) {
    val ctx = LocalContext.current
    var confirmWipe by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        ScreenTitle("Settings")
        SectionLabel("On-device model", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconBadge(Ic.Phone, if (vm.deviceReady) DeviceGreen else pal.ink2)
                    Spacer(Modifier.width(14.dp))
                    Text(vm.modelState, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                }
                if (vm.canDownload) DarkPill("Download on-device model", Modifier.fillMaxWidth(), Ic.Export) { vm.download() }
            }
        }
        SectionLabel("Where your data went", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                LedgerRow(Ic.Phone, DeviceGreen, "Read on this phone", plural(vm.photos.count { it.status == "done" && it.source != Source.IN_CLOUD }, "photo"))
                LedgerRow(Ic.Cloud, CloudBlue, "Sent to cloud", bytes(vm.sent.sumOf { it.bytes }))
                if (vm.sent.isEmpty()) Text("No photo has left this phone", fontSize = 13.sp, color = pal.ink2)
                vm.sent.forEach { Text("${it.what} · ${bytes(it.bytes)}", fontSize = 13.sp, color = pal.ink2) }
            }
        }
        SectionLabel("Your list", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            NavRow(Ic.Export, "Export list") { exportList(ctx, vm) }
            HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = pal.rule)
            NavRow(Ic.Share, "Share list to another device") { shareList(ctx, vm) }
        }
        Soft(Modifier.fillMaxWidth()) {
            NavRow(Ic.Trash, "Delete everything from this phone", MaterialTheme.colorScheme.error) { confirmWipe = true }
        }
    }
    if (confirmWipe) AlertDialog(
        onDismissRequest = { confirmWipe = false },
        containerColor = pal.card,
        title = { Text("Delete every photo, item and price from this phone?") },
        confirmButton = { TextButton(onClick = { vm.wipe(); confirmWipe = false }) { Text("Delete everything", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmWipe = false }) { Text("Cancel") } },
    )
}

@Composable
private fun IconBadge(icon: ImageVector, tint: Color) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(tint.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
    }
}

/** Green and blue here mean only where something ran: on this phone, or in the cloud. */
@Composable
private fun LedgerRow(icon: ImageVector, tint: Color, label: String, value: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconBadge(icon, tint)
        Spacer(Modifier.width(14.dp))
        Text(label, fontSize = 15.sp, modifier = Modifier.weight(1f))
        Text(value, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun NavRow(icon: ImageVector, label: String, color: Color = pal.ink, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = color, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(14.dp))
        Text(label, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = color, modifier = Modifier.weight(1f))
        Icon(Ic.Chevron, null, tint = pal.ink2, modifier = Modifier.size(18.dp))
    }
}
