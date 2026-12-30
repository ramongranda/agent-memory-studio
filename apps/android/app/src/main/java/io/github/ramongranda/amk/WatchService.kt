package io.github.ramongranda.amk

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.IBinder
import androidx.compose.runtime.*
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

// No pairing capability is put into an Intent or persistent storage.
object Background {
    var local by mutableStateOf<Pairing?>(null)
    var remote by mutableStateOf<Pairing?>(null)
    var message by mutableStateOf("")
    private var device: String? = null
    private var generation = 0
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val updates = Mutex()
    private var shared: AlertStore? = null
    fun store(context: Context): AlertStore = shared ?: AlertStore(context.applicationContext).also { shared=it }

    fun stop(context: Context) {
        generation++
        local = null
        context.stopService(Intent(context,WatchService::class.java))
        val session = remote
        val token = device
        remote = null
        device = null
        message = ""
        if (session != null && token != null) scope.launch {
            updates.withLock {
                runCatching { withContext(Dispatchers.IO) { session.subscribe(token,0,0,0) } }
                    .onFailure { message = "Baja sin confirmar. Detén el emparejamiento en Studio." }
            }
        }
    }

    fun watch(context: Context, session: Pairing) {
        if (!context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
            message="Activa las notificaciones en los ajustes del sistema."
            return
        }
        if (session.reviewEnabled) return
        stop(context)
        local=session
        runCatching { context.startForegroundService(Intent(context,WatchService::class.java)) }
            .onFailure { local=null; message="No se pudo iniciar el servicio local." }
    }

    fun connect(context: Context, session: Pairing) {
        if (!context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
            message="Activa las notificaciones en los ajustes del sistema."
            return
        }
        if (!session.pushAvailable) return
        stop(context)
        val current = generation
        message = "Registrando dispositivo…"
        runCatching {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { result ->
                if (current != generation) return@addOnCompleteListener
                if (!result.isSuccessful) { message = "Firebase no está disponible."; return@addOnCompleteListener }
                remote=session
                device=result.result
                refresh(context)
            }
        }.onFailure { message="Esta compilación no tiene configuración de Firebase." }
    }

    fun refresh(context: Context) {
        val store = store(context)
        if (store.mode==0) { stop(context); return }
        val session = remote ?: return
        val token = device ?: return
        val current=generation
        val mode=store.mode
        val start=store.from
        val end=store.until
        scope.launch {
            updates.withLock {
                if (current != generation) return@withLock
                val ok = runCatching { withContext(Dispatchers.IO) { session.subscribe(token,mode,start,end) } }.isSuccess
                if (current==generation) message=if (ok) "Avisos de Google activos durante esta conexión."
                    else "Registro sin confirmar. Comprueba Studio o detén el emparejamiento."
            }
        }
    }
}

class WatchService: Service() {
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
    private var loop: Job?=null
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager=getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("watch","Conexión local",NotificationManager.IMPORTANCE_LOW))
        val action=PendingIntent.getService(this,0,Intent(this,WatchService::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)
        startForeground(2,Notification.Builder(this,"watch").setSmallIcon(R.drawable.layers)
            .setContentTitle("Agent Memory Studio").setContentText("Avisos locales en segundo plano")
            .addAction(Notification.Action.Builder(null,"Detener",action).build()).setOngoing(true).build())
        loop?.cancel()
        val session=Background.local
        if(intent?.action=="stop" || session==null || session.reviewEnabled){
            Background.local=null
            stopSelf()
            return START_NOT_STICKY
        }
        loop=scope.launch {
            var first=true
            while (Background.local===session && System.currentTimeMillis()/1000 < session.expires) {
                val report=runCatching { withContext(Dispatchers.IO) { session.fetch() } }.getOrNull()
                ensureActive()
                if (report != null && Background.local===session && System.currentTimeMillis()/1000 < session.expires) {
                    Background.store(applicationContext).receive(report.alerts,first)
                    first=false
                }
                delay(5000)
            }
            if(Background.local===session) Background.local=null
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }
    override fun onTimeout(startId: Int, fgsType: Int) {
        Background.local=null
        stopSelf()
    }
    override fun onDestroy() { scope.cancel(); super.onDestroy() }
}
