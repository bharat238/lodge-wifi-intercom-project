import {
  Timestamp,
  type DocumentData,
  type FirestoreDataConverter,
  type QueryDocumentSnapshot,
  type SnapshotOptions,
} from 'firebase/firestore';
import type {
  CallDirection,
  CallDoc,
  CallStatus,
  GuestClaimDoc,
  GuestRequestDoc,
  GuestRequestStatus,
  GuestRequestType,
  IceCandidateDoc,
  LodgeConfigDoc,
  NetworkDoc,
  SessionDescriptionPayload,
  StaffDoc,
  StaffRole,
  StayDoc,
} from './types';

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asTimestamp(value: unknown): Timestamp {
  if (value instanceof Timestamp) {
    return value;
  }
  return Timestamp.fromMillis(0);
}

function asOptionalTimestamp(value: unknown): Timestamp | undefined {
  return value instanceof Timestamp ? value : undefined;
}

function asStaffRole(value: unknown): StaffRole {
  if (value === 'manager' || value === 'admin' || value === 'receptionist') {
    return value;
  }
  return 'receptionist';
}

function asRequestType(value: unknown): GuestRequestType {
  if (
    value === 'water_bottle' ||
    value === 'towels' ||
    value === 'cleaning' ||
    value === 'other'
  ) {
    return value;
  }
  return 'other';
}

function asRequestStatus(value: unknown): GuestRequestStatus {
  return value === 'done' ? 'done' : 'open';
}

function asCallDirection(value: unknown): CallDirection {
  return value === 'reception_to_guest' ? 'reception_to_guest' : 'guest_to_reception';
}

function asCallStatus(value: unknown): CallStatus {
  if (
    value === 'ringing' ||
    value === 'answered' ||
    value === 'ended' ||
    value === 'declined' ||
    value === 'missed'
  ) {
    return value;
  }
  return 'ended';
}

function asSessionDescription(value: unknown): SessionDescriptionPayload {
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>;
    return {
      type: asString(rec.type),
      sdp: asString(rec.sdp),
    };
  }
  return { type: '', sdp: '' };
}

function asOptionalSessionDescription(
  value: unknown,
): SessionDescriptionPayload | undefined {
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>;
    const type = asString(rec.type);
    const sdp = asString(rec.sdp);
    if (type && sdp) {
      return { type, sdp };
    }
  }
  return undefined;
}

export const lodgeConfigConverter: FirestoreDataConverter<LodgeConfigDoc> = {
  toFirestore(model: LodgeConfigDoc): DocumentData {
    return {
      hotelName: model.hotelName,
    };
  },
  fromFirestore(
    snapshot: QueryDocumentSnapshot,
    options: SnapshotOptions,
  ): LodgeConfigDoc {
    const data = snapshot.data(options);
    return {
      hotelName: asString(data.hotelName),
    };
  },
};

export const staffConverter: FirestoreDataConverter<StaffDoc> = {
  toFirestore(model: StaffDoc): DocumentData {
    return {
      displayName: model.displayName,
      role: model.role,
      active: model.active,
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): StaffDoc {
    const data = snapshot.data(options);
    return {
      uid: snapshot.id,
      displayName: asString(data.displayName),
      role: asStaffRole(data.role),
      active: asBoolean(data.active, false),
    };
  },
};

export const networkConverter: FirestoreDataConverter<NetworkDoc> = {
  toFirestore(model: NetworkDoc): DocumentData {
    return {
      label: model.label,
      ssid: model.ssid,
      password: model.password,
      active: model.active,
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): NetworkDoc {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      label: asString(data.label),
      ssid: asString(data.ssid),
      password: asString(data.password),
      active: asBoolean(data.active, true),
    };
  },
};

export const stayConverter: FirestoreDataConverter<StayDoc> = {
  toFirestore(model: StayDoc): DocumentData {
    const data: DocumentData = {
      guestName: model.guestName,
      guestPhone: model.guestPhone,
      roomNumber: model.roomNumber,
      checkInAt: model.checkInAt,
      checkOutAt: model.checkOutAt,
      createdBy: model.createdBy,
      createdAt: model.createdAt,
    };
    if (model.status === 'cancelled') {
      data.status = 'cancelled';
    }
    return data;
  },
  fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): StayDoc {
    const data = snapshot.data(options);
    const status = data.status === 'cancelled' ? 'cancelled' : undefined;
    return {
      code: snapshot.id,
      guestName: asString(data.guestName),
      guestPhone: asString(data.guestPhone),
      roomNumber: asString(data.roomNumber),
      checkInAt: asTimestamp(data.checkInAt),
      checkOutAt: asTimestamp(data.checkOutAt),
      createdBy: asString(data.createdBy),
      createdAt: asTimestamp(data.createdAt),
      status,
    };
  },
};

export const guestClaimConverter: FirestoreDataConverter<GuestClaimDoc> = {
  toFirestore(model: GuestClaimDoc): DocumentData {
    return {
      stayId: model.stayId,
      phone: model.phone,
      claimedAt: model.claimedAt,
    };
  },
  fromFirestore(
    snapshot: QueryDocumentSnapshot,
    options: SnapshotOptions,
  ): GuestClaimDoc {
    const data = snapshot.data(options);
    return {
      uid: snapshot.id,
      stayId: asString(data.stayId),
      phone: asString(data.phone),
      claimedAt: asTimestamp(data.claimedAt),
    };
  },
};

export const guestRequestConverter: FirestoreDataConverter<GuestRequestDoc> = {
  toFirestore(model: GuestRequestDoc): DocumentData {
    const data: DocumentData = {
      stayId: model.stayId,
      roomNumber: model.roomNumber,
      type: model.type,
      status: model.status,
      createdAt: model.createdAt,
    };
    if (typeof model.note === 'string' && model.note.trim().length > 0) {
      data.note = model.note.trim().slice(0, 100);
    }
    if (model.doneAt) {
      data.doneAt = model.doneAt;
    }
    return data;
  },
  fromFirestore(
    snapshot: QueryDocumentSnapshot,
    options: SnapshotOptions,
  ): GuestRequestDoc {
    const data = snapshot.data(options);
    const note = typeof data.note === 'string' && data.note.length > 0 ? data.note : undefined;
    return {
      id: snapshot.id,
      stayId: asString(data.stayId),
      roomNumber: asString(data.roomNumber),
      type: asRequestType(data.type),
      note,
      status: asRequestStatus(data.status),
      createdAt: asTimestamp(data.createdAt),
      doneAt: asOptionalTimestamp(data.doneAt),
    };
  },
};

export const callConverter: FirestoreDataConverter<CallDoc> = {
  toFirestore(model: CallDoc): DocumentData {
    const data: DocumentData = {
      stayId: model.stayId,
      roomNumber: model.roomNumber,
      hotelName: model.hotelName,
      direction: model.direction,
      status: model.status,
      createdAt: model.createdAt,
      offer: {
        type: model.offer.type,
        sdp: model.offer.sdp,
      },
    };
    if (model.answer) {
      data.answer = {
        type: model.answer.type,
        sdp: model.answer.sdp,
      };
    }
    if (model.endedAt) {
      data.endedAt = model.endedAt;
    }
    if (model.lineBusy === true) {
      data.lineBusy = true;
    }
    if (model.queuedAt) {
      data.queuedAt = model.queuedAt;
    }
    return data;
  },
  fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): CallDoc {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      stayId: asString(data.stayId),
      roomNumber: asString(data.roomNumber),
      hotelName: asString(data.hotelName),
      direction: asCallDirection(data.direction),
      status: asCallStatus(data.status),
      createdAt: asTimestamp(data.createdAt),
      offer: asSessionDescription(data.offer),
      answer: asOptionalSessionDescription(data.answer),
      endedAt: asOptionalTimestamp(data.endedAt),
      lineBusy: data.lineBusy === true ? true : undefined,
      queuedAt: asOptionalTimestamp(data.queuedAt),
    };
  },
};

export const iceCandidateConverter: FirestoreDataConverter<IceCandidateDoc> = {
  toFirestore(model: IceCandidateDoc): DocumentData {
    return {
      candidate: model.candidate,
      sdpMid: model.sdpMid,
      sdpMLineIndex: model.sdpMLineIndex,
    };
  },
  fromFirestore(
    snapshot: QueryDocumentSnapshot,
    options: SnapshotOptions,
  ): IceCandidateDoc {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      candidate: asString(data.candidate),
      sdpMid: asString(data.sdpMid),
      sdpMLineIndex: typeof data.sdpMLineIndex === 'number' ? data.sdpMLineIndex : 0,
    };
  },
};
