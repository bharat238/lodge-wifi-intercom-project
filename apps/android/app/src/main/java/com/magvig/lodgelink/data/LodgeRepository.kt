package com.magvig.lodgelink.data

import android.util.Log
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.Source
import com.magvig.lodgelink.core.CallDirection
import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.CallStatus
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.GuestRequest
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.RequestType
import com.magvig.lodgelink.core.SdpData
import com.magvig.lodgelink.core.Stay
import com.magvig.lodgelink.core.WifiNetwork
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import java.io.IOException

class StayNotFoundException : IllegalStateException("Stay not found")

internal fun shouldEmitStayNotFound(exists: Boolean, isFromCache: Boolean): Boolean {
    return !exists && !isFromCache
}

internal fun resolveMissingStayFailure(isFromCache: Boolean): Exception {
    return if (isFromCache) {
        IOException("Stay unavailable offline")
    } else {
        StayNotFoundException()
    }
}

sealed class StayObserveEvent {
    data class Loaded(val stay: Stay) : StayObserveEvent()
    data object PermissionDenied : StayObserveEvent()
    data object NotFound : StayObserveEvent()
    data class Error(val message: String) : StayObserveEvent()
}

data class GuestClaim(
    val stayId: String,
    val phone: String,
)

interface LodgeRepository {
    suspend fun ensureAnonymousSignIn(): Result<String>
    suspend fun fetchGuestClaimFromServer(uid: String): Result<GuestClaim?>
    fun signOut()
    suspend fun claimStay(uid: String, stayId: String, normalisedPhone: String): Result<Unit>
    suspend fun fetchStayOnce(stayId: String, fromServer: Boolean = false): Result<Stay>
    suspend fun fetchHotelName(): Result<String>
    fun observeStay(stayId: String): Flow<StayObserveEvent>
    suspend fun fetchActiveNetworks(): Result<List<WifiNetwork>>
    suspend fun createRequest(
        stayId: String,
        roomNumber: String,
        type: RequestType,
        note: String?,
    ): Result<Unit>
    fun observeRequests(stayId: String): Flow<List<GuestRequest>>
    suspend fun createOutgoingCall(
        stayId: String,
        roomNumber: String,
        hotelName: String,
        offer: SdpData,
    ): Result<String>
    fun observeCall(callId: String): Flow<CallDoc?>
    fun observeIncomingCalls(stayId: String): Flow<List<CallDoc>>
    suspend fun answerCall(callId: String, answer: SdpData): Result<Unit>
    suspend fun updateCallStatus(callId: String, status: CallStatus, setEndedAt: Boolean): Result<Unit>
    suspend fun addIceCandidate(
        callId: String,
        isCaller: Boolean,
        candidate: IceCandidateData,
    ): Result<Unit>
    fun observeIceCandidates(callId: String, fromCaller: Boolean): Flow<IceCandidateData>
}

class FirebaseLodgeRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val firestore: FirebaseFirestore = FirebaseFirestore.getInstance(),
) : LodgeRepository {

    companion object {
        private const val TAG = "LodgeRepo"
        private const val COL_LODGE = "lodge"
        private const val DOC_CONFIG = "config"
        private const val COL_STAYS = "stays"
        private const val COL_GUESTS = "guests"
        private const val COL_NETWORKS = "networks"
        private const val COL_REQUESTS = "requests"
        private const val COL_CALLS = "calls"
        private const val SUB_CALLER_CANDIDATES = "callerCandidates"
        private const val SUB_CALLEE_CANDIDATES = "calleeCandidates"
    }

    override suspend fun ensureAnonymousSignIn(): Result<String> {
        return try {
            val current = auth.currentUser
            if (current != null && current.uid.isNotBlank()) {
                return Result.success(current.uid)
            }
            val result = auth.signInAnonymously().await()
            val uid = result.user?.uid
            if (uid.isNullOrBlank()) {
                Result.failure(IllegalStateException("Anonymous sign-in returned no uid"))
            } else {
                Result.success(uid)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Anonymous sign-in failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun fetchGuestClaimFromServer(uid: String): Result<GuestClaim?> {
        return try {
            val snap = firestore.collection(COL_GUESTS).document(uid).get(Source.SERVER).await()
            if (!snap.exists()) {
                Result.success(null)
            } else {
                Result.success(
                    GuestClaim(
                        stayId = snap.getString("stayId").orEmpty(),
                        phone = snap.getString("phone").orEmpty(),
                    ),
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Fetch guest claim failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override fun signOut() {
        auth.signOut()
    }

    override suspend fun claimStay(
        uid: String,
        stayId: String,
        normalisedPhone: String,
    ): Result<Unit> {
        return try {
            val payload = mapOf(
                "stayId" to stayId,
                "phone" to normalisedPhone,
                "claimedAt" to FieldValue.serverTimestamp(),
            )
            firestore.collection(COL_GUESTS).document(uid).set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Stay claim rejected: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun fetchStayOnce(stayId: String, fromServer: Boolean): Result<Stay> {
        return try {
            val docRef = firestore.collection(COL_STAYS).document(stayId)
            val snap = if (fromServer) {
                docRef.get(Source.SERVER).await()
            } else {
                docRef.get().await()
            }
            if (!snap.exists()) {
                return Result.failure(resolveMissingStayFailure(snap.metadata.isFromCache))
            }
            val stay = snap.toStay()
                ?: return Result.failure(resolveMissingStayFailure(snap.metadata.isFromCache))
            Result.success(stay)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Fetch stay failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun fetchHotelName(): Result<String> {
        return try {
            val snap = firestore.collection(COL_LODGE).document(DOC_CONFIG).get().await()
            val name = snap.getString("hotelName").orEmpty()
            Result.success(name)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Fetch lodge config failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override fun observeStay(stayId: String): Flow<StayObserveEvent> = callbackFlow {
        val registration: ListenerRegistration = firestore
            .collection(COL_STAYS)
            .document(stayId)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    if (error.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) {
                        trySend(StayObserveEvent.PermissionDenied)
                    } else {
                        Log.w(TAG, "Stay listener error: ${error.code}")
                        trySend(StayObserveEvent.Error(error.message ?: "Stay sync error"))
                    }
                    return@addSnapshotListener
                }
                if (snapshot == null) {
                    return@addSnapshotListener
                }
                if (!snapshot.exists()) {
                    if (shouldEmitStayNotFound(exists = false, isFromCache = snapshot.metadata.isFromCache)) {
                        trySend(StayObserveEvent.NotFound)
                    }
                    return@addSnapshotListener
                }
                val stay = snapshot.toStay()
                if (stay != null) {
                    trySend(StayObserveEvent.Loaded(stay))
                } else {
                    trySend(StayObserveEvent.Error("Stay document missing required timestamps"))
                }
            }
        awaitClose { registration.remove() }
    }

    override suspend fun fetchActiveNetworks(): Result<List<WifiNetwork>> {
        return try {
            val query = firestore.collection(COL_NETWORKS)
                .whereEqualTo("active", true)
                .limit(Contract.NETWORKS_QUERY_LIMIT)
                .get()
                .await()
            val list = query.documents.mapNotNull { doc ->
                val ssid = doc.getString("ssid").orEmpty()
                if (ssid.isBlank()) return@mapNotNull null
                WifiNetwork(
                    id = doc.id,
                    label = doc.getString("label").orEmpty().ifBlank { ssid },
                    ssid = ssid,
                    password = doc.getString("password").orEmpty(),
                    active = doc.getBoolean("active") ?: true,
                )
            }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Fetch networks failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun createRequest(
        stayId: String,
        roomNumber: String,
        type: RequestType,
        note: String?,
    ): Result<Unit> {
        return try {
            val trimmedNote = note?.trim()?.take(Contract.MAX_REQUEST_NOTE_LENGTH)
            val payload = buildMap<String, Any> {
                put("stayId", stayId)
                put("roomNumber", roomNumber)
                put("type", type.wireValue)
                if (!trimmedNote.isNullOrEmpty()) {
                    put("note", trimmedNote)
                }
                put("status", "open")
                put("createdAt", FieldValue.serverTimestamp())
            }
            firestore.collection(COL_REQUESTS).add(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val code = (e as? FirebaseFirestoreException)?.code
            Log.w(TAG, "Create request failed: ${e.javaClass.simpleName}, code=$code")
            Result.failure(e)
        }
    }

    override fun observeRequests(stayId: String): Flow<List<GuestRequest>> = callbackFlow {
        val registration = firestore.collection(COL_REQUESTS)
            .whereEqualTo("stayId", stayId)
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(Contract.REQUESTS_QUERY_LIMIT)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    Log.w(TAG, "Requests listener error: ${error.code}")
                    return@addSnapshotListener
                }
                val items = snapshot?.documents?.mapNotNull { doc ->
                    val created = doc.getTimestamp("createdAt", DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    val doneAt = doc.getTimestamp("doneAt", DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    GuestRequest(
                        id = doc.id,
                        stayId = doc.getString("stayId").orEmpty(),
                        roomNumber = doc.getString("roomNumber").orEmpty(),
                        type = RequestType.fromWire(doc.getString("type")),
                        note = doc.getString("note"),
                        status = doc.getString("status") ?: "open",
                        createdAtMs = created?.toDate()?.time ?: 0L,
                        doneAtMs = doneAt?.toDate()?.time,
                    )
                }.orEmpty()
                trySend(items)
            }
        awaitClose { registration.remove() }
    }

    override suspend fun createOutgoingCall(
        stayId: String,
        roomNumber: String,
        hotelName: String,
        offer: SdpData,
    ): Result<String> {
        return try {
            val payload = mapOf(
                "stayId" to stayId,
                "roomNumber" to roomNumber,
                "hotelName" to hotelName,
                "direction" to CallDirection.GUEST_TO_RECEPTION.wireValue,
                "status" to CallStatus.RINGING.wireValue,
                "createdAt" to FieldValue.serverTimestamp(),
                "offer" to mapOf(
                    "type" to offer.type,
                    "sdp" to offer.sdp,
                ),
            )
            val docRef = firestore.collection(COL_CALLS).add(payload).await()
            Result.success(docRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Create call failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override fun observeCall(callId: String): Flow<CallDoc?> = callbackFlow {
        val registration = firestore.collection(COL_CALLS).document(callId)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    Log.w(TAG, "Call listener error: ${error.code}")
                    return@addSnapshotListener
                }
                if (snapshot == null || !snapshot.exists()) {
                    trySend(null)
                    return@addSnapshotListener
                }
                trySend(snapshot.toCallDoc())
            }
        awaitClose { registration.remove() }
    }

    override fun observeIncomingCalls(stayId: String): Flow<List<CallDoc>> = callbackFlow {
        val registration = firestore.collection(COL_CALLS)
            .whereEqualTo("stayId", stayId)
            .whereEqualTo("status", CallStatus.RINGING.wireValue)
            .whereEqualTo("direction", CallDirection.RECEPTION_TO_GUEST.wireValue)
            .limit(5)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    Log.w(TAG, "Incoming calls listener error: ${error.code}")
                    return@addSnapshotListener
                }
                val calls = snapshot?.documents?.mapNotNull { it.toCallDoc() }.orEmpty()
                trySend(calls)
            }
        awaitClose { registration.remove() }
    }

    override suspend fun answerCall(callId: String, answer: SdpData): Result<Unit> {
        return try {
            val payload = mapOf(
                "answer" to mapOf(
                    "type" to answer.type,
                    "sdp" to answer.sdp,
                ),
                "status" to CallStatus.ANSWERED.wireValue,
            )
            firestore.collection(COL_CALLS).document(callId).update(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Answer call failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun updateCallStatus(
        callId: String,
        status: CallStatus,
        setEndedAt: Boolean,
    ): Result<Unit> {
        return try {
            val updates = buildMap<String, Any> {
                put("status", status.wireValue)
                if (setEndedAt) {
                    put("endedAt", FieldValue.serverTimestamp())
                }
            }
            firestore.collection(COL_CALLS).document(callId).update(updates).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Update call status failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override suspend fun addIceCandidate(
        callId: String,
        isCaller: Boolean,
        candidate: IceCandidateData,
    ): Result<Unit> {
        return try {
            val sub = if (isCaller) SUB_CALLER_CANDIDATES else SUB_CALLEE_CANDIDATES
            val payload = mapOf(
                "candidate" to candidate.candidate,
                "sdpMid" to candidate.sdpMid,
                "sdpMLineIndex" to candidate.sdpMLineIndex,
            )
            firestore.collection(COL_CALLS).document(callId)
                .collection(sub)
                .add(payload)
                .await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Add ICE candidate failed: ${e.javaClass.simpleName}")
            Result.failure(e)
        }
    }

    override fun observeIceCandidates(callId: String, fromCaller: Boolean): Flow<IceCandidateData> =
        callbackFlow {
            val sub = if (fromCaller) SUB_CALLER_CANDIDATES else SUB_CALLEE_CANDIDATES
            val seenIds = mutableSetOf<String>()
            val registration = firestore.collection(COL_CALLS).document(callId)
                .collection(sub)
                .addSnapshotListener { snapshot, error ->
                    if (error != null) {
                        Log.w(TAG, "ICE candidate listener error: ${error.code}")
                        return@addSnapshotListener
                    }
                    snapshot?.documentChanges?.forEach { change ->
                        val doc = change.document
                        if (seenIds.add(doc.id)) {
                            val cand = doc.getString("candidate").orEmpty()
                            val mid = doc.getString("sdpMid").orEmpty()
                            val idx = (doc.getLong("sdpMLineIndex") ?: 0L).toInt()
                            if (cand.isNotBlank()) {
                                trySend(IceCandidateData(cand, mid, idx))
                            }
                        }
                    }
                }
            awaitClose { registration.remove() }
        }

    private fun DocumentSnapshot.toStay(): Stay? {
        if (!exists()) return null
        val checkIn = getTimestamp("checkInAt") ?: return null
        val checkOut = getTimestamp("checkOutAt") ?: return null
        return Stay(
            id = id,
            guestName = getString("guestName").orEmpty(),
            guestPhone = getString("guestPhone").orEmpty(),
            roomNumber = getString("roomNumber").orEmpty(),
            checkInAtMs = checkIn.toDate().time,
            checkOutAtMs = checkOut.toDate().time,
            status = getString("status"),
        )
    }

    private fun DocumentSnapshot.toCallDoc(): CallDoc? {
        val direction = CallDirection.fromWire(getString("direction")) ?: return null
        val status = CallStatus.fromWire(getString("status")) ?: CallStatus.RINGING
        val created = getTimestamp("createdAt", DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
        return CallDoc(
            id = id,
            stayId = getString("stayId").orEmpty(),
            roomNumber = getString("roomNumber").orEmpty(),
            hotelName = getString("hotelName").orEmpty(),
            direction = direction,
            status = status,
            createdAtMs = created?.toDate()?.time ?: 0L,
            offer = getSdpMap("offer"),
            answer = getSdpMap("answer"),
            lineBusy = getBoolean("lineBusy") == true,
        )
    }

    private fun DocumentSnapshot.getSdpMap(field: String): SdpData? {
        val raw = get(field) as? Map<*, *> ?: return null
        val type = raw["type"] as? String ?: return null
        val sdp = raw["sdp"] as? String ?: return null
        return SdpData(type = type, sdp = sdp)
    }
}
