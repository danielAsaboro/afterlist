package app.afterlist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The household and policy the list is for. No account: it lives in this phone's saved state only. */
@Composable
fun ProfileScreen(vm: AppViewModel) {
    val pr = vm.policyResult()
    var limitText by remember { mutableStateOf(vm.limit.toLong().toString()) }
    Column(Modifier.fillMaxSize().statusBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        ScreenTitle("Profile")
        PolicyCard(vm)
        SectionLabel("Household", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Field(vm.household, { vm.household = it; vm.save() }, "Household name")
                Field(vm.insurer, { vm.insurer = it; vm.save() }, "Insurer")
                Field(vm.policyNumber, { vm.policyNumber = it; vm.save() }, "Policy number")
            }
        }
        SectionLabel("Policy", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Field(limitText, { limitText = it.filter(Char::isDigit); vm.limit = limitText.toDoubleOrNull() ?: 0.0; vm.save() }, "Contents limit (USD)", number = true)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("California total loss", fontSize = 16.sp, modifier = Modifier.weight(1f))
                    Switch(vm.californiaTotalLoss, { vm.californiaTotalLoss = it; vm.save() },
                        colors = SwitchDefaults.colors(checkedTrackColor = pal.ink, checkedThumbColor = pal.card, uncheckedTrackColor = pal.soft, uncheckedBorderColor = pal.rule, uncheckedThumbColor = pal.ink2))
                }
                if (vm.californiaTotalLoss) Row {
                    Text("Paid without a list", color = pal.ink2, modifier = Modifier.weight(1f))
                    Text(usd(pr.advance), fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 4.dp)) {
            Icon(Ic.Phone, null, tint = pal.ink2, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text("Kept on this phone only", fontSize = 13.sp, color = pal.ink2)
        }
    }
}

/** The policy as a card: number, limit, household and insurer. */
@Composable
private fun PolicyCard(vm: AppViewModel) {
    val shape = RoundedCornerShape(28.dp)
    val initials = vm.household.split(" ").filter { it.isNotBlank() && it[0].isLetter() }.take(2).joinToString("") { it.take(1).uppercase() }
    Box(Modifier.fillMaxWidth().height(196.dp).shadow(if (pal.dark) 0.dp else 14.dp, shape, spotColor = Color(0xFFE2541F).copy(alpha = 0.35f)).clip(shape).warmGradient()) {
        Column(Modifier.align(Alignment.TopStart).padding(20.dp)) {
            Text("Policy", color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp)
            Text(vm.policyNumber.ifBlank { "—" }, color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(Modifier.align(Alignment.TopEnd).padding(20.dp), horizontalAlignment = Alignment.End) {
            Text("Limit", color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp)
            Text(usd(vm.limit), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        }
        Row(Modifier.align(Alignment.BottomStart).padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(52.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.25f)).border(1.5.dp, Color.White.copy(alpha = 0.6f), CircleShape), contentAlignment = Alignment.Center) {
                if (initials.isNotEmpty()) Text(initials, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                else Icon(Ic.Person, null, tint = Color.White, modifier = Modifier.size(24.dp))
            }
            Spacer(Modifier.width(14.dp))
            Column {
                Text(vm.household.ifBlank { "Your household" }, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (vm.insurer.isNotBlank()) Text(vm.insurer, color = Color.White.copy(alpha = 0.85f), fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
