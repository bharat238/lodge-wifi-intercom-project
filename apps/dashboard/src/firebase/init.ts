import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { runtimeConfig } from './config';

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  projectId: string;
}

let cachedServices: FirebaseServices | null = null;

export function getFirebaseServices(): FirebaseServices | null {
  if (!runtimeConfig.firebase) {
    return null;
  }

  if (cachedServices) {
    return cachedServices;
  }

  const app = initializeApp(runtimeConfig.firebase);
  const auth = getAuth(app);
  const db = getFirestore(app);

  cachedServices = {
    app,
    auth,
    db,
    projectId: runtimeConfig.firebase.projectId,
  };

  return cachedServices;
}
