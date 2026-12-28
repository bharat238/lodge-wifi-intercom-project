package com.magvig.lodgelink.ui.viewmodel

import com.google.firebase.FirebaseNetworkException
import com.google.firebase.firestore.FirebaseFirestoreException
import com.magvig.lodgelink.data.GuestClaim
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.net.UnknownHostException

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ActivationClaimPolicyTest {

    @Test
    fun decideAction_noExistingClaim_returnsClaim() {
        assertEquals(
            GuestClaimAction.CLAIM,
            decideGuestClaimAction(null, "STAY123456", "919876543210"),
        )
    }

    @Test
    fun decideAction_sameStayAndPhone_returnsSkipClaim() {
        val existing = GuestClaim(stayId = "STAY123456", phone = "919876543210")
        assertEquals(
            GuestClaimAction.SKIP_CLAIM,
            decideGuestClaimAction(existing, "STAY123456", "919876543210"),
        )
    }

    @Test
    fun decideAction_differentStay_returnsResetAndReclaim() {
        val existing = GuestClaim(stayId = "OLDSTAY123", phone = "919876543210")
        assertEquals(
            GuestClaimAction.RESET_AND_RECLAIM,
            decideGuestClaimAction(existing, "NEWSTAY456", "919876543210"),
        )
    }

    @Test
    fun decideAction_differentPhone_returnsResetAndReclaim() {
        val existing = GuestClaim(stayId = "STAY123456", phone = "911111111111")
        assertEquals(
            GuestClaimAction.RESET_AND_RECLAIM,
            decideGuestClaimAction(existing, "STAY123456", "919876543210"),
        )
    }

    @Test
    fun prepareGuestClaim_noExistingDoc_claimsWithCurrentUid() = runBlocking {
        val events = mutableListOf<String>()
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYNEW123",
            targetPhone = "919876543210",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.success(null)
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.success("uid-new")
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertEquals(ClaimPrepResult.Ready("uid-old"), result)
        assertEquals(
            listOf("fetch:uid-old", "claim:uid-old:STAYNEW123:919876543210"),
            events,
        )
    }

    @Test
    fun prepareGuestClaim_sameStayAndPhone_skipsClaim() = runBlocking {
        val events = mutableListOf<String>()
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYSAME12",
            targetPhone = "919876543210",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.success(GuestClaim(stayId = "STAYSAME12", phone = "919876543210"))
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.success("uid-new")
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertEquals(ClaimPrepResult.Ready("uid-old"), result)
        assertEquals(listOf("fetch:uid-old"), events)
    }

    @Test
    fun prepareGuestClaim_differentStay_resetsSignsOutReSignsInAndClaimsWithNewUid() = runBlocking {
        val events = mutableListOf<String>()
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYNEW123",
            targetPhone = "919876543210",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.success(GuestClaim(stayId = "STAYOLD123", phone = "919876543210"))
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.success("uid-new")
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertEquals(ClaimPrepResult.Ready("uid-new"), result)
        assertEquals(
            listOf(
                "fetch:uid-old",
                "reset",
                "signOut",
                "signIn",
                "claim:uid-new:STAYNEW123:919876543210",
            ),
            events,
        )
    }

    @Test
    fun prepareGuestClaim_differentPhone_resetsSignsOutReSignsInAndClaimsWithNewUid() = runBlocking {
        val events = mutableListOf<String>()
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYSAME12",
            targetPhone = "919999999999",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.success(GuestClaim(stayId = "STAYSAME12", phone = "911111111111"))
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.success("uid-new")
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertEquals(ClaimPrepResult.Ready("uid-new"), result)
        assertEquals(
            listOf(
                "fetch:uid-old",
                "reset",
                "signOut",
                "signIn",
                "claim:uid-new:STAYSAME12:919999999999",
            ),
            events,
        )
    }

    @Test
    fun prepareGuestClaim_networkFailureOnServerRead_abortsAndClassifiesOffline() = runBlocking {
        val events = mutableListOf<String>()
        val offlineError = FirebaseFirestoreException(
            "Client is offline",
            FirebaseFirestoreException.Code.UNAVAILABLE,
        )
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYNEW123",
            targetPhone = "919876543210",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.failure(offlineError)
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.success("uid-new")
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertTrue(result is ClaimPrepResult.Failed)
        assertEquals(listOf("fetch:uid-old"), events)
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(isOnline = true, error = (result as ClaimPrepResult.Failed).error),
        )
    }

    @Test
    fun prepareGuestClaim_signInFailureAfterReset_returnsAuthFailedWithoutClaim() = runBlocking {
        val events = mutableListOf<String>()
        val netErr = FirebaseNetworkException("No network")
        val result = prepareGuestClaim(
            currentUid = "uid-old",
            targetStayId = "STAYNEW123",
            targetPhone = "919876543210",
            fetchGuestClaimFromServer = { uid ->
                events.add("fetch:$uid")
                Result.success(GuestClaim(stayId = "STAYOLD123", phone = "919876543210"))
            },
            resetBeforeSignOut = { events.add("reset") },
            signOut = { events.add("signOut") },
            signInAnonymously = {
                events.add("signIn")
                Result.failure(netErr)
            },
            claimStay = { uid, stayId, phone ->
                events.add("claim:$uid:$stayId:$phone")
                Result.success(Unit)
            },
        )

        assertTrue(result is ClaimPrepResult.AuthFailed)
        assertEquals(listOf("fetch:uid-old", "reset", "signOut", "signIn"), events)
        assertTrue(isNetworkFailure((result as ClaimPrepResult.AuthFailed).error))
    }

    @Test
    fun classifyActivationError_networkErrorsReturnOfflineEvenWhenOnlineFlagTrue() {
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(isOnline = false, error = null),
        )
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(isOnline = true, error = FirebaseNetworkException("net")),
        )
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(
                isOnline = true,
                error = FirebaseFirestoreException("unavailable", FirebaseFirestoreException.Code.UNAVAILABLE),
            ),
        )
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(
                isOnline = true,
                error = FirebaseFirestoreException("timeout", FirebaseFirestoreException.Code.DEADLINE_EXCEEDED),
            ),
        )
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(isOnline = true, error = UnknownHostException("dns")),
        )
        assertEquals(
            ActivateError.OFFLINE,
            classifyActivationError(isOnline = true, error = RuntimeException("wrapped", IOException("io"))),
        )
    }

    @Test
    fun classifyActivationError_permissionDeniedReturnsDenied_otherReturnsGeneric() {
        assertEquals(
            ActivateError.DENIED,
            classifyActivationError(
                isOnline = true,
                error = FirebaseFirestoreException("denied", FirebaseFirestoreException.Code.PERMISSION_DENIED),
            ),
        )
        assertEquals(
            ActivateError.GENERIC,
            classifyActivationError(isOnline = true, error = IllegalStateException("other")),
        )
    }
}
