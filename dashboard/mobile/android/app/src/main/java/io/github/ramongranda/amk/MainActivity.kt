package io.github.ramongranda.amk

import android.net.Uri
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
    var busy by remember { mutableStateOf(false) }
    fun load(uri: Uri?) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                val parsed = withContext(Dispatchers.IO) {
                    val stream = if (uri == null) context.assets.open("example.json")
                        else requireNotNull(context.contentResolver.openInputStream(uri))
                    stream.use(::readReport)
                }
                state.report = parsed
                state.example = uri == null
                state.navigate(0)
            } catch (e: Exception) {
                messages.showSnackbar("No se pudo leer el informe. Elige un JSON móvil de AMK.")
            } finally { busy = false }
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) load(uri)
    }
    LaunchedEffect(Unit) { if (state.report == null) load(null) }
    val report = state.report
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
                TextButton(enabled = !busy, onClick = { picker.launch(arrayOf("application/json","text/plain")) }) {
                    Icon(Icons.Default.Add, contentDescription = null)
                    Text("Importar")
                }
            })
        }) { padding ->
            if (page != null) key(state.section, report) {
                val entries = page.rows.filter {
                    it.label.contains(state.query, true) || it.detail.contains(state.query, true)
                }
                Box(Modifier.fillMaxSize().padding(padding), contentAlignment = androidx.compose.ui.Alignment.TopCenter) {
                    LazyColumn(Modifier.widthIn(max = 760.dp).fillMaxWidth(), contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        item {
                            val label = if (state.example) "Ejemplo" else "Informe importado"
                            Text(label + " · " + DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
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
                            Text("Solo lectura · Para usar tus datos, descarga Para móvil en el panel y abre el archivo JSON con Importar.")
                        }
                    }
                }
            }
        }
    }
}
