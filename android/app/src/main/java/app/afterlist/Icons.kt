package app.afterlist

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** Line icons on a 24-unit grid, drawn here so the app needs no icon library. Tinted by Icon(). */
object Ic {
    private fun line(name: String, vararg paths: String) = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        paths.forEach { addPath(addPathNodes(it), fill = null, stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) }
    }.build()

    val Home by lazy { line("home", "M3.5 10.5L12 3.5l8.5 7V19.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z") }
    val Photos by lazy { line("photos", "M8 3.5h11.5a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z", "M3.5 7.5V19.5a1 1 0 0 0 1 1H16", "M7.5 14l3.5-3.5 3 3 2-2 4 4") }
    val Person by lazy { line("person", "M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8z", "M4.5 20.5a7.5 7.5 0 0 1 15 0") }
    val Settings by lazy { line("settings", "M4 6.5h9", "M17 6.5h3", "M15 4.5v4", "M4 12h3", "M11 12h9", "M9 10v4", "M4 17.5h11", "M19 17.5h1", "M17 15.5v4") }
    val Back by lazy { line("back", "M19 12H5", "M11 6l-6 6 6 6") }
    val Chevron by lazy { line("chevron", "M9.5 6l6 6-6 6") }
    val Plus by lazy { line("plus", "M12 5v14", "M5 12h14") }
    val Camera by lazy { line("camera", "M4 8.5a2 2 0 0 1 2-2h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M12 16.5a3.2 3.2 0 1 0 0-6.4a3.2 3.2 0 1 0 0 6.4z") }
    val Pen by lazy { line("pen", "M4 20h4L19 9l-4-4L4 16z", "M13.5 6.5l4 4") }
    val List by lazy { line("list", "M9 6.5h11", "M9 12h11", "M9 17.5h11", "M4.5 6.5h0.01", "M4.5 12h0.01", "M4.5 17.5h0.01") }
    val Export by lazy { line("export", "M12 4v11", "M7.5 10.5L12 15l4.5-4.5", "M5 19.5h14") }
    val Share by lazy { line("share", "M12 15V4", "M8 7.5L12 4l4 3.5", "M5.5 12.5v6a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-6") }
    val Trash by lazy { line("trash", "M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3") }
    val Phone by lazy { line("phone", "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M11 17.5h2") }
    val Cloud by lazy { line("cloud", "M7 18.5a4 4 0 0 1-0.6-7.95A6 6 0 0 1 17.6 9a4.75 4.75 0 0 1-0.6 9.5z") }
    val Check by lazy { line("check", "M5 12.5l4.5 4.5L19 7.5") }
    val Search by lazy { line("search", "M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 1 0 0 13z", "M15.5 15.5L20 20") }
    val Mic by lazy { line("mic", "M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3z", "M5.5 11a6.5 6.5 0 0 0 13 0", "M12 17.5v3") }
    val Speaker by lazy { line("speaker", "M4 9.5h3.5L12 5.5v13l-4.5-4H4z", "M15.5 9a4 4 0 0 1 0 6", "M18 6.5a7.5 7.5 0 0 1 0 11") }
    val Info by lazy { line("info", "M12 20.5a8.5 8.5 0 1 0 0-17a8.5 8.5 0 1 0 0 17z", "M12 11v5.5", "M12 7.75h0.01") }
    val Tag by lazy { line("tag", "M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z", "M8 8h0.01") }
}
