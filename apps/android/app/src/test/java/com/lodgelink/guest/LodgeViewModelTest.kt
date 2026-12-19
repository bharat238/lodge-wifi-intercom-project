package com.lodgelink.guest

import android.app.Application
import com.lodgelink.guest.data.MockCallOutcome
import com.lodgelink.guest.data.MockLodgeData
import com.lodgelink.guest.data.MockLodgeEnvironment
import com.lodgelink.guest.data.StaySessionStorage
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationUiState
import com.lodgelink.guest.model.AppScreen
import com.lodgelink.guest.model.CallError
import com.lodgelink.guest.model.CallUiState
import com.lodgelink.guest.model.HomeUiState
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.LodgeViewModel
import com.lodgelink.guest.ui.components.StayDateTimeFormatter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class LodgeViewModelTest {

    private val testDispatcher = StandardTestDispatcher()
    private lateinit var storage: InMemoryStayStorage
    private lateinit var mockEnv: MockLodgeEnvironment
    private var fakeNowMillis = 1_700_000_000_000L

    private class InMemoryStayStorage : StaySessionStorage {
        private var session: StaySession? = null
        private var ended: Boolean = false
        private val usedHashes = mutableSetOf<String>()

        override fun saveSession(session: StaySession) {
            this.session = session
            this.ended = false
        }

        override fun loadSession(): StaySession? = session
        override fun clearSession() { session = null }

        override fun markStayEnded() {
            session = null
            ended = true
        }

        override fun isStayEnded(): Boolean = ended

        override fun clearStayEnded() {
            ended = false
        }

        override fun markCodeUsed(codeHash: String) { usedHashes.add(codeHash) }
        override fun isCodeUsed(codeHash: String): Boolean = usedHashes.contains(codeHash)
        override fun clearAllForDev() {
            session = null
            ended = false
            usedHashes.clear()
        }
    }

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        storage = InMemoryStayStorage()
        mockEnv = MockLodgeEnvironment(storage) { fakeNowMillis }
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun createViewModel(): LodgeViewModel {
        return LodgeViewModel(
            application = Application(),
            storage = storage,
            activationGateway = mockEnv,
            callGateway = mockEnv,
            mockEnvironment = mockEnv,
            clockMillis = { fakeNowMillis },
            enableBackgroundWatcher = false
        )
    }

    @Test
    fun `activation with DEMO2345 persists stay with SSID and guestToken and opens Home`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("demo 2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        assertEquals(AppScreen.Home, vm.screen.value)
        val homeState = vm.homeUiState.value as HomeUiState.Ready
        assertEquals("Room 101", homeState.session.roomLabel)
        assertEquals("7KQ4M9TX", homeState.session.wifiToken)
        assertEquals(MockLodgeData.MOCK_WIFI_SSID, homeState.session.wifiSsid)
        assertTrue(homeState.session.guestToken.isNotBlank())
        assertNotNull(storage.loadSession())
    }

    @Test
    fun `all mock error codes map to exact error messages`() = runTest(testDispatcher) {
        val vm = createViewModel()

        val cases = listOf(
            MockLodgeData.CODE_EXPIRED to ActivationError.ExpiredCode,
            MockLodgeData.CODE_USED to ActivationError.UsedCode,
            MockLodgeData.CODE_LIMIT to ActivationError.RateLimited,
            MockLodgeData.CODE_OFFLINE to ActivationError.Offline,
            MockLodgeData.CODE_ERROR to ActivationError.Generic,
            "UNKNOWN1" to ActivationError.InvalidCode
        )

        for ((code, expected) in cases) {
            vm.onCodeChanged(code)
            vm.submitActivationCode()
            advanceTimeBy(600L)
            advanceUntilIdle()
            val errorState = vm.activationUiState.value as ActivationUiState.Error
            assertEquals(expected, errorState.error)
        }
    }

    @Test
    fun `F16 checkout wipe deletes session, resets UI state, and allows new stay activation`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()
        assertEquals(AppScreen.Home, vm.screen.value)

        // Start a call and accept it
        vm.devJumpToInCall(reconnecting = false)
        assertEquals(AppScreen.InCall, vm.screen.value)

        // Checkout (e.g. booking:revoked) triggers StayEnded and wipes session + ends call
        vm.devTriggerCheckOut()
        advanceUntilIdle()
        assertEquals(AppScreen.StayEnded, vm.screen.value)
        assertNull(storage.loadSession())
        assertTrue(storage.isStayEnded())
        assertEquals(CallUiState.Idle, vm.callUiState.value)
        assertEquals(HomeUiState.NoActiveStay, vm.homeUiState.value)

        // Old used code is rejected after tapping Activate new stay
        val demoHash = StayCodeFormatter.sha256Hex("DEMO2345")
        assertTrue(storage.isCodeUsed(demoHash))
        vm.activateNewStayFromEnded()
        assertEquals(AppScreen.Activation, vm.screen.value)
        assertFalse(storage.isStayEnded())

        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()
        assertEquals(
            ActivationError.UsedCode,
            (vm.activationUiState.value as ActivationUiState.Error).error
        )

        // New valid code activates again
        vm.onCodeChanged("NEWSTAY1")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()
        assertEquals(AppScreen.Home, vm.screen.value)
        assertNotNull(storage.loadSession())
    }

    @Test
    fun `unauthorised signal triggers immediate F16 wipe`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        vm.devTriggerUnauthorised()
        advanceUntilIdle()

        assertEquals(AppScreen.StayEnded, vm.screen.value)
        assertNull(storage.loadSession())
        assertTrue(storage.isStayEnded())
        assertEquals(HomeUiState.NoActiveStay, vm.homeUiState.value)
    }

    @Test
    fun `checkout expiry on resume ends stay and deletes stored session`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        val validTill = (vm.homeUiState.value as HomeUiState.Ready).session.validTillMillis
        fakeNowMillis = validTill + 10_000L
        vm.onAppResumed()
        advanceUntilIdle()

        assertEquals(AppScreen.StayEnded, vm.screen.value)
        assertNull(storage.loadSession())
    }

    @Test
    fun `call flow transitions through Ringing, Connecting, Connected, Minimize, Restore, Mute, Speaker, and End call`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        mockEnv.setNextCallOutcome(MockCallOutcome.ACCEPT)
        vm.startReceptionCall(hasAudioPermission = true)
        assertEquals(AppScreen.Calling, vm.screen.value)
        // The server is the only authority: stay on Connecting until the gateway emits ringing.
        assertEquals(CallUiState.Connecting, vm.callUiState.value)

        advanceTimeBy(1L)
        assertEquals(CallUiState.Ringing, vm.callUiState.value)

        advanceTimeBy(MockLodgeData.CALL_RINGING_MS)
        assertEquals(CallUiState.Connecting, vm.callUiState.value)

        advanceTimeBy(MockLodgeData.CALL_CONNECTING_MS)
        assertEquals(AppScreen.InCall, vm.screen.value)
        assertTrue(vm.callUiState.value is CallUiState.Connected)

        // Minimize into Floating Call Bar on Home, then restore
        vm.minimizeCall()
        assertEquals(AppScreen.Home, vm.screen.value)
        assertTrue(vm.isCallMinimized.value)

        vm.restoreMinimizedCall()
        assertEquals(AppScreen.InCall, vm.screen.value)
        assertFalse(vm.isCallMinimized.value)

        vm.toggleMute()
        vm.toggleSpeaker()
        val connected = vm.callUiState.value as CallUiState.Connected
        assertTrue(connected.isMuted)
        assertTrue(connected.isSpeakerOn)

        vm.endActiveCall()
        advanceUntilIdle()
        assertEquals(AppScreen.Home, vm.screen.value)
        val home = vm.homeUiState.value as HomeUiState.Ready
        assertTrue(home.callEndedNotice)
    }

    @Test
    fun `requestCallbackFromCallError sets callback banner and returns Home`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        vm.devTriggerCallError(CallError.Busy)
        assertEquals(AppScreen.Calling, vm.screen.value)

        vm.requestCallbackFromCallError()
        advanceTimeBy(500L)
        advanceUntilIdle()

        assertEquals(AppScreen.Home, vm.screen.value)
        assertEquals(CallUiState.Idle, vm.callUiState.value)
        assertTrue(vm.callbackRequested.value)
    }

    @Test
    fun `water bottle quick request progresses from Idle to Sending to Requested to Confirmed`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        vm.submitQuickRequest(QuickRequestType.WATER_BOTTLE)
        advanceTimeBy(100L)
        assertEquals(QuickRequestStatus.Sending, vm.quickRequests.value[QuickRequestType.WATER_BOTTLE])

        advanceTimeBy(MockLodgeData.QUICK_REQUEST_SEND_MS)
        assertTrue(vm.quickRequests.value[QuickRequestType.WATER_BOTTLE] is QuickRequestStatus.Requested)

        advanceTimeBy(MockLodgeData.QUICK_REQUEST_CONFIRM_MS)
        advanceUntilIdle()
        assertTrue(vm.quickRequests.value[QuickRequestType.WATER_BOTTLE] is QuickRequestStatus.Confirmed)
    }

    @Test
    fun `themeMode updates cleanly and countdown helpers format accurately`() {
        val vm = createViewModel()
        assertEquals(ThemeMode.SYSTEM, vm.themeMode.value)
        vm.setThemeMode(ThemeMode.DARK)
        assertEquals(ThemeMode.DARK, vm.themeMode.value)

        assertEquals("0m left", StayDateTimeFormatter.formatRemainingTime(0L))
        assertEquals("< 1m left", StayDateTimeFormatter.formatRemainingTime(30_000L))
        assertEquals("45m left", StayDateTimeFormatter.formatRemainingTime(45L * 60_000L))
        assertEquals("2h 15m left", StayDateTimeFormatter.formatRemainingTime((2L * 60L + 15L) * 60_000L))
        assertEquals("1d 3h left", StayDateTimeFormatter.formatRemainingTime(27L * 3_600_000L))

        val progress = StayDateTimeFormatter.computeStayProgress(
            checkInMillis = 1_000L,
            validTillMillis = 5_000L,
            nowMillis = 3_000L
        )
        assertEquals(0.5f, progress, 0.001f)
    }

    @Test
    fun `call without audio permission surfaces MicrophoneOff error`() = runTest(testDispatcher) {
        val vm = createViewModel()
        vm.onCodeChanged("DEMO2345")
        vm.submitActivationCode()
        advanceTimeBy(600L)
        advanceUntilIdle()

        vm.startReceptionCall(hasAudioPermission = false)
        assertEquals(AppScreen.Home, vm.screen.value)
        assertEquals(CallError.MicrophoneOff, vm.homeCallError.value)
    }
}
