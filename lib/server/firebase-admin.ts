import "server-only";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

let cached: ReturnType<typeof getFirestore> | null | undefined;

export function getLegacyFirebaseAdminDb() {
  if (cached !== undefined) return cached;
  try {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) {
      cached = null;
      return cached;
    }
    const serviceAccount = JSON.parse(raw);
    const app = getApps().find(item => item.name === "study-engine-legacy-read") || initializeApp({
      credential: cert({
        projectId: serviceAccount.project_id || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        clientEmail: serviceAccount.client_email,
        privateKey: String(serviceAccount.private_key || "").replace(/\\n/g, "\n")
      }),
      projectId: serviceAccount.project_id || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
    }, "study-engine-legacy-read");
    cached = getFirestore(app);
    return cached;
  } catch (error) {
    console.error("[legacy-firestore] Admin read unavailable:", error instanceof Error ? error.message : error);
    cached = null;
    return cached;
  }
}
