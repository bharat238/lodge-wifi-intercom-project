package com.magvig.lodgelink

import android.app.Application
import com.magvig.lodgelink.di.AppContainer
import com.magvig.lodgelink.service.NotificationHelper

class LodgeLinkApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        NotificationHelper.createChannels(this)
        container = AppContainer(this)
        container.connectivityMonitor.start()
        container.wifiConnector.registerPostConnectionReceiver()
    }

    override fun onTerminate() {
        container.connectivityMonitor.stop()
        container.wifiConnector.unregisterPostConnectionReceiver()
        super.onTerminate()
    }
}
