package app.afterlist

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

fun bytes(n: Int) = if (n < 1024) "$n bytes" else "%.1f KB".format(n / 1024.0)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { AfterlistTheme { App() } }
    }
}

enum class Tab(val label: String) {
    Home("Home"), Photos("Photos"), Profile("Profile"), Settings("Settings");
    val icon: ImageVector get() = when (this) { Home -> Ic.Home; Photos -> Ic.Photos; Profile -> Ic.Person; Settings -> Ic.Settings }
}

/** Screens pushed over a tab; back returns to the tab. */
sealed interface Page {
    data class Items(val room: String?) : Page
    data class PhotoView(val id: String) : Page
}

fun exportList(ctx: Context, vm: AppViewModel) {
    val uri = FileProvider.getUriForFile(ctx, "app.afterlist.files", vm.exportFile())
    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Export list"))
}

fun shareList(ctx: Context, vm: AppViewModel) {
    val uri = FileProvider.getUriForFile(ctx, "app.afterlist.files", vm.sharedFile())
    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share list"))
}

@Composable
fun App(vm: AppViewModel = viewModel()) {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    val stack = remember { mutableStateListOf<Page>() }
    var adding by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(50)) { uris -> if (uris.isNotEmpty()) vm.add(uris) }
    val addPhotos = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) }
    val open: (Page) -> Unit = { stack.add(it) }
    val back: () -> Unit = { if (stack.isNotEmpty()) stack.removeAt(stack.lastIndex) else tab = Tab.Home }
    BackHandler(stack.isNotEmpty() || tab != Tab.Home, back)

    val page = stack.lastOrNull()
    // Light status bar icons over the warm header on Home, dark ones elsewhere.
    val view = LocalView.current
    val lightBars = !pal.dark && !(page == null && tab == Tab.Home)
    SideEffect { (view.context as? Activity)?.window?.let { WindowCompat.getInsetsController(it, view).isAppearanceLightStatusBars = lightBars } }

    Column(Modifier.fillMaxSize()) {
        // Pushed screens have no bottom bar, so they keep clear of the gesture bar themselves.
        Box(Modifier.weight(1f).then(if (page != null) Modifier.navigationBarsPadding() else Modifier)) {
            AnimatedContent(page ?: tab, transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(150)) }, label = "screen") { s ->
                when (s) {
                    Tab.Home -> HomeScreen(vm, addPhotos, { adding = true }, open) { tab = it }
                    Tab.Photos -> PhotosScreen(vm, addPhotos, open)
                    Tab.Profile -> ProfileScreen(vm)
                    Tab.Settings -> SettingsScreen(vm)
                    is Page.Items -> ItemsScreen(vm, s.room, back) { adding = true }
                    is Page.PhotoView -> PhotoScreen(vm, s.id, back, open)
                }
            }
        }
        if (page == null) BottomBar(tab) { tab = it }
    }
    if (adding) AddLineSheet(vm) { adding = false }
    if (vm.askingCloud.isNotEmpty()) CloudScanDialog(vm.askingCloud.size, vm::answerCloud)
}

/** Asked per batch, only on a phone with no on-device model. Nothing is sent unless the owner taps Scan. */
@Composable
fun CloudScanDialog(n: Int, answer: (Boolean) -> Unit) {
    AlertDialog(
        onDismissRequest = { answer(false) },
        containerColor = pal.card,
        title = { Text(if (n == 1) "Scan this photo in the cloud?" else "Scan these photos in the cloud?") },
        text = { Text("This device can’t read photos by itself. If you continue, a smaller copy of ${if (n == 1) "this photo" else "each of these $n photos"} is sent to Google (Firebase AI Logic, Gemini) to list the items, then the copies are discarded by the app. It’s optional: you can skip this and type or speak items instead.") },
        confirmButton = { TextButton(onClick = { answer(true) }) { Text("Scan ${plural(n, "photo")} in the cloud", fontWeight = FontWeight.SemiBold, color = pal.ink) } },
        dismissButton = { TextButton(onClick = { answer(false) }) { Text("Not now", color = pal.ink2) } },
    )
}

@Composable
fun BottomBar(tab: Tab, onTab: (Tab) -> Unit) {
    val shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    val p = pal
    Row(
        Modifier.fillMaxWidth().shadow(if (p.dark) 0.dp else 20.dp, shape, ambientColor = Color.Black.copy(alpha = 0.10f), spotColor = Color.Black.copy(alpha = 0.12f))
            .clip(shape).background(p.card).navigationBarsPadding().padding(horizontal = 8.dp).padding(top = 10.dp, bottom = 6.dp),
    ) {
        Tab.entries.forEach { t ->
            val sel = t == tab
            val c = if (sel) p.ink else p.ink2.copy(alpha = 0.6f)
            Column(Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).clickable { onTab(t) }.padding(vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(t.icon, null, tint = c, modifier = Modifier.size(24.dp))
                Spacer(Modifier.height(4.dp))
                Text(t.label, fontSize = 12.sp, fontWeight = if (sel) FontWeight.SemiBold else FontWeight.Medium, color = c)
            }
        }
    }
}

/**
 * Add an item from memory in two steps: the words become fields to check and correct, then the item is added.
 * Read by the on-device model if there is one, else by fixed rules on this phone. Only on "Tidy with cloud AI",
 * after the owner has seen them, do the words go to the cloud.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddLineSheet(vm: AppViewModel, onClose: () -> Unit) {
    var line by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }
    var read by remember { mutableStateOf<Ai.Line?>(null) }
    var readFor by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var room by remember { mutableStateOf("other") }
    var count by remember { mutableStateOf("1") }
    var price by remember { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun show(r: Ai.Line) { read = r; readFor = line.trim(); name = r.name; room = r.room; count = r.count.toString(); price = r.usd?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "" }
    val r = read?.takeIf { readFor == line.trim() }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = pal.card, shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            SheetTitle("What you owned", onClose)
            Field(line, { line = it }, placeholder = "Mum’s Yamaha piano, lounge")
            if (r != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    r.source?.let { SourceTag(it) } ?: Tag("As typed · no AI")
                    Text("Check and correct, then add.", fontSize = 13.sp, color = pal.ink2)
                }
                Field(name, { name = it }, label = "Name")
                Box {
                    SoftPill("Room: ${cap(room)}", Modifier.fillMaxWidth(), Ic.Chevron, iconTurn = 90f) { menu = true }
                    DropdownMenu(menu, { menu = false }) { ROOMS.forEach { rm -> DropdownMenuItem({ Text(cap(rm)) }, { room = rm; menu = false }) } }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Field(count, { count = it.filter(Char::isDigit).take(2) }, label = "How many", modifier = Modifier.weight(1f), number = true)
                    Field(price, { price = it.filter { c -> c.isDigit() || c == '.' } }, label = "Price each", modifier = Modifier.weight(1f), number = true, prefix = "$")
                }
                if (r.source == null && Ai.cloudConfigured) {
                    Text("No on-device AI here. To let cloud AI tidy it, only your words are sent: “${line.trim()}”", fontSize = 13.sp, color = pal.ink2)
                    SoftPill("Tidy with cloud AI", Modifier.fillMaxWidth(), enabled = !working) {
                        val l = line.trim(); error = null; working = true
                        scope.launch { runCatching { vm.tidyLine(l) }.onSuccess { t -> show(if (t.usd == null && r.usd != null) t.copy(usd = r.usd) else t) }.onFailure { error = it.message }; working = false }
                    }
                }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
            DarkPill(if (working) "Reading…" else "Add to list", Modifier.fillMaxWidth(), Ic.Plus, enabled = line.isNotBlank() && !working) {
                val l = line.trim(); error = null
                if (r == null) {
                    working = true
                    scope.launch { runCatching { vm.readLine(l) }.onSuccess { show(it) }.onFailure { error = it.message }; working = false }
                } else {
                    vm.addLine(l, r.copy(name = name.trim().ifBlank { r.name }, room = room, count = (count.toIntOrNull() ?: 1).coerceIn(1, 50), usd = price.toDoubleOrNull()?.takeIf { it > 0 }))
                    onClose()
                }
            }
        }
    }
}
