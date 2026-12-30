package io.github.ramongranda.amk

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalTime
import java.text.DateFormat
import java.util.Date

class AlertStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("studio-alerts", Context.MODE_PRIVATE)
    private val manager = context.getSystemService(NotificationManager::class.java)
    var mode by mutableIntStateOf(prefs.getInt("mode", 0))
    var from by mutableIntStateOf(prefs.getInt("from", 22))
    var until by mutableIntStateOf(prefs.getInt("until", 7))
    var history by mutableStateOf(runCatching {
        parseAlerts(JSONArray(prefs.getString("history","[]") ?: "[]"))
    }.getOrDefault(emptyList()))
    private var previous = emptySet<String>()

    fun save() {
        prefs.edit().putInt("mode",mode).putInt("from",from).putInt("until",until).apply()
        Background.refresh(context)
    }

    fun clear() {
        history = emptyList()
        prefs.edit().remove("history").apply()
        manager.cancel(1)
    }

    fun receive(rows: List<StudioAlert>, initial: Boolean) {
        val known = history.map { it.id }.toSet()
        val fresh = rows.filter { it.id !in previous && it.id !in known }
        previous = rows.map { it.id }.toSet()
        if (fresh.isEmpty()) return
        history = (fresh + history).sortedByDescending { it.updated }.take(100)
        val stored = JSONArray()
        history.forEach { stored.put(JSONObject().put("agent",it.agent).put("kind",it.kind)
            .put("status",it.status).put("updated",it.updated)) }
        prefs.edit().putString("history",stored.toString()).apply()
        if (initial || !manager.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val alert = fresh.firstOrNull { shouldNotify(mode,from,until,LocalTime.now().hour,it.status=="failed") } ?: return
        manager.createNotificationChannel(NotificationChannel("activity","Actividad",NotificationManager.IMPORTANCE_DEFAULT))
        val notification = Notification.Builder(context,"activity").setSmallIcon(R.drawable.layers)
            .setContentTitle("Agent Memory Studio").setContentText(alert.label)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build()
        runCatching { manager.notify(1,notification) }
    }
}

@Composable
private fun Hour(label: String, value: Int, update: (Int) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Text("$label $value:00", Modifier.weight(1f))
        TextButton(onClick = { update((value+23)%24) }) { Text("−1 h") }
        TextButton(onClick = { update((value+1)%24) }) { Text("+1 h") }
    }
}

@Composable
fun AlertSettings(store: AlertStore, session: Pairing?, close: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var denied by remember { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        denied = !allowed
        if (!allowed) { store.mode=0; store.save() }
    }
    AlertDialog(onDismissRequest=close, title={ Text("Notificaciones") }, text={
        LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)) {
            item { Text("Elige la prioridad y, si quieres, activa el segundo plano durante la conexión.") }
            items(3) { i ->
                TextButton(onClick={
                    store.mode=i
                    store.save()
                    denied=false
                    if (i>0 && Build.VERSION.SDK_INT>=33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }) { Text((if (store.mode==i) "✓ " else "")+listOf("Desactivados","Solo fallos","Todos los avisos")[i]) }
            }
            if (session != null && !session.reviewEnabled && store.mode>0) item {
                Text("Segundo plano hasta que caduque la conexión")
                if (Background.local != null || Background.remote != null) {
                    TextButton(onClick={Background.stop(context)}) {Text("Detener avisos en segundo plano")}
                } else {
                    TextButton(onClick={Background.watch(context,session)}) {Text("Mantener conexión local")}
                    if (session.pushAvailable) Text("Google y el equipo emparejado recibirán el identificador de entrega.")
                    if (session.pushAvailable) TextButton(onClick={Background.connect(context,session)}) {Text("Permitir envío genérico por Google")}
                }
            }
            if (Background.message.isNotEmpty()) item { Text(Background.message) }
            if (denied) item { Text("Permiso denegado. Revisa los ajustes del sistema.") }
            item { Text("Silencio local. Horas iguales desactivan el silencio.") }
            item { Hour("Desde",store.from) { store.from=it; store.save() } }
            item { Hour("Hasta",store.until) { store.until=it; store.save() } }
            item { Text("Historial · ${store.history.size}", style=MaterialTheme.typography.titleMedium) }
            item { TextButton(onClick=store::clear) { Text("Borrar historial") } }
            items(store.history, key={ it.id }) {
                Text("${it.label} · ${it.agent}\n${DateFormat.getDateTimeInstance().format(Date(it.updated*1000))}")
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Cerrar")}})
}
