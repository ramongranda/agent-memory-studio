package io.github.ramongranda.amk

import android.net.Uri
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val scheme = if (isSystemInDarkTheme()) darkColorScheme(primary = Color(0xff96bdff))
                else lightColorScheme(primary = Color(0xff155dda), background = Color(0xfff6f7fa))
            MaterialTheme(colorScheme = scheme) { Reader() }
        }
    }
}

class Session : ViewModel() {
    var pairing by mutableStateOf(Background.local ?: Background.remote)
    var connection by mutableStateOf("")
    var report by mutableStateOf<Report?>(null)
    var example by mutableStateOf(true)
    var section by mutableIntStateOf(0)
    var query by mutableStateOf("")
    fun navigate(i: Int) { section = i; query = "" }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Reader(state: Session = viewModel()) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val messages = remember { SnackbarHostState() }
    val alerts = remember { Background.store(context) }
    var showAlerts by remember { mutableStateOf(false) }
    if (showAlerts) AlertSettings(alerts,state.pairing) { showAlerts = false }
    var busy by remember { mutableStateOf(false) }
    fun load(uri: Uri?, pair: Boolean = false, qr: String? = null) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                if (pair) {
                    val session = withContext(Dispatchers.IO) {
                        if (qr != null) Pairing.redeem(qr)
                        else requireNotNull(context.contentResolver.openInputStream(requireNotNull(uri))).use { Pairing.read(it) }
                    }
                    Background.stop(context)
                    state.pairing = session
                    state.connection = "Conectando…"
                    return@launch
                }
                val parsed = withContext(Dispatchers.IO) {
                    val stream = if (uri == null) context.assets.open("example.json")
                        else requireNotNull(context.contentResolver.openInputStream(uri))
                    stream.use(::readReport)
                }
                Background.stop(context)
                state.pairing = null
                state.connection = ""
                state.report = parsed
                state.example = uri == null
                state.navigate(0)
            } catch (e: Exception) {
                messages.showSnackbar(if (qr != null) "No se pudo vincular. Comprueba la red y genera otro QR." else if (pair) "Archivo de conexión no válido." else "No se pudo leer el informe. Elige un JSON móvil de AMK.")
            } finally { busy = false }
        }
    }
    val pairPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) load(uri, true)
    }
    var choosing by remember { mutableStateOf(false) }
    val scanner = rememberLauncherForActivityResult(com.journeyapps.barcodescanner.ScanContract()) { result ->
        result.contents?.let { load(null, true, it) }
    }
    if (choosing) AlertDialog(
        onDismissRequest = { choosing = false },
        title = { Text("Vincular con Studio") },
        text = {
            Column {
                Text("Escanea solo el código de tu propio panel.")
                Button(onClick = {
                    choosing = false
                    scanner.launch(com.journeyapps.barcodescanner.ScanOptions()
                        .setDesiredBarcodeFormats("QR_CODE").setBeepEnabled(false)
                        .setBarcodeImageEnabled(false).setOrientationLocked(false)
                        .setPrompt("Escanea el QR de Studio"))
                }) { Text("Escanear QR") }
                TextButton(onClick = {
                    choosing = false
                    pairPicker.launch(arrayOf("application/json","text/plain"))
                }) { Text("Usar archivo") }
            }
        },
        confirmButton = { TextButton(onClick = { choosing = false }) { Text("Cancelar") } }
    )
    val session = state.pairing
    LaunchedEffect(session) {
        if (session == null) return@LaunchedEffect
        (context as ComponentActivity).lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var initial = true
            while (state.pairing === session) {
                if (System.currentTimeMillis() / 1000 >= session.expires) {
                    state.connection = "Conexión caducada"
                    Background.stop(context)
                    state.pairing = null
                    break
                }
                try {
                    val fresh = withContext(Dispatchers.IO) { session.fetch() }
                    ensureActive()
                    if (state.pairing !== session) break
                    state.report = fresh
                    if (!session.reviewEnabled && Background.local !== session) {
                        alerts.receive(fresh.alerts, initial)
                        initial = false
                    }
                    state.example = false
                    state.connection = "En directo"
                } catch (e: Exception) {
                    ensureActive()
                    state.connection = "Sin conexión · Reintentando"
                }
                delay(5000)
            }
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) load(uri)
    }
    LaunchedEffect(Unit) { if (state.report == null && state.pairing == null) load(null) }
    val report = state.report
    val pending = report?.review
    if (pending != null && session?.reviewEnabled == true && state.connection == "En directo") {
        var choice by remember(pending) { mutableStateOf<Boolean?>(null) }
        var sending by remember(pending) { mutableStateOf(false) }
        var answered by remember(pending) { mutableStateOf(false) }
        if (!answered) AlertDialog(
            onDismissRequest = { if (!sending) state.pairing = null },
            title = { Text(if (choice == null) "Solicitud de Studio" else if (choice == true) "¿Confirmas la aprobación?" else "¿Confirmas el rechazo?") },
            text = { Text(pending.subject) },
            confirmButton = {
                TextButton(enabled = !sending, onClick = {
                    val value = choice
                    if (value == null) choice = true else {
                        sending = true
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { session.decide(pending, value) }
                                answered = true
                                if (state.pairing === session) {
                                    state.pairing = null
                                    state.connection = if (value) "Aprobada" else "Rechazada"
                                }
                            } catch (e: Exception) {
                                messages.showSnackbar("Respuesta sin confirmar. Comprueba el equipo de origen.")
                            } finally { sending = false }
                        }
                    }
                }) { Text(if (choice == null) "Aprobar" else "Confirmar") }
            },
            dismissButton = {
                TextButton(enabled = !sending, onClick = { choice = if (choice == null) false else null }) {
                    Text(if (choice == null) "Rechazar" else "Volver")
                }
            })
    }
    val page = report?.sections?.get(state.section)
    BackHandler(enabled = state.section != 0 && !drawer.isOpen) { state.navigate(0) }
    ModalNavigationDrawer(drawerState = drawer, drawerContent = {
        ModalDrawerSheet {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                item { Text("Agent Memory Kit", Modifier.padding(16.dp), style = MaterialTheme.typography.titleLarge) }
                report?.sections?.forEachIndexed { index, s ->
                    item {
                        NavigationDrawerItem(label = { Text(s.title) }, selected = state.section == index,
                            onClick = { state.navigate(index); scope.launch { drawer.close() } })
                    }
                }
                item { TextButton(onClick = { showAlerts = true; scope.launch { drawer.close() } }) { Text("Notificaciones") } }
                item { TextButton(onClick = { load(null); scope.launch { drawer.close() } }) { Text("Ver ejemplo") } }
            }
        }
    }) {
        Scaffold(snackbarHost = { SnackbarHost(messages) }, topBar = {
            TopAppBar(title = { Text("AMK") }, navigationIcon = {
                IconButton(onClick = { scope.launch { drawer.open() } }) {
                    Icon(Icons.Default.Menu, contentDescription = "Secciones")
                }
            }, actions = {
                TextButton(enabled = !busy, onClick = {
                    if (state.pairing == null) choosing = true
                    else { Background.stop(context); state.pairing = null; state.connection = "Desconectado" }
                }) { Text(if (state.pairing == null) "Conectar" else "Desconectar") }
                TextButton(enabled = !busy, onClick = { picker.launch(arrayOf("application/json","text/plain")) }) {
                    Icon(Icons.Default.Add, contentDescription = null)
                    Text("Importar")
                }
            })
        }) { padding ->
            if (page != null) key(state.section) {
                val entries = page.rows.filter {
                    it.label.contains(state.query, true) || it.detail.contains(state.query, true)
                }
                Box(Modifier.fillMaxSize().padding(padding), contentAlignment = androidx.compose.ui.Alignment.TopCenter) {
                    LazyColumn(Modifier.widthIn(max = 760.dp).fillMaxWidth(), contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        item {
                            val label = (if (state.example) "Ejemplo · " else "") + state.connection.ifEmpty { if (state.example) "Sin conexión" else "Informe importado" }
                            Text(label + " · " + DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM)
                                .format(Date(report.at * 1000)), style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.primary)
                            Text(page.title, style = MaterialTheme.typography.headlineLarge)
                            Text(page.source, style = MaterialTheme.typography.bodyLarge)
                        }
                        if (page.rows.size > 5) item {
                            OutlinedTextField(state.query, { state.query = it }, Modifier.fillMaxWidth(),
                                singleLine = true, label = { Text("Buscar") })
                        }
                        if (entries.isEmpty()) item { Text(if (state.query.isBlank()) "Sin medición" else "Sin coincidencias") }
                        items(entries) { row ->
                            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(row.label, style = MaterialTheme.typography.titleMedium)
                                    Text(row.detail, style = MaterialTheme.typography.bodyLarge)
                                    row.percent?.let { LinearProgressIndicator(progress = { it / 100f }, modifier = Modifier.fillMaxWidth()) }
                                }
                            }
                        }
                        if (state.section == 0) item {
                            Text("Solo lectura · Conectar abre un enlace temporal de Studio. Importar abre un informe guardado.")
                        }
                    }
                }
            }
        }
    }
}
