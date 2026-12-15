import { UserProfile, StudentLevel } from "@/types/auth";
import { getAllUserProfiles, registerUserProfile, logActivity } from "./db";
import { auth, db, isFirebaseConfigured } from "./firebase";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, setDoc, onSnapshot } from "firebase/firestore";

const CURRENT_USER_KEY = "syllabus_platform_current_user_v1";
const ADMIN_SESSION_KEY = "syllabus_platform_admin_session_v1";

export function getStoredSession(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CURRENT_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function saveStoredSession(user: UserProfile | null) {
  if (typeof window === "undefined") return;
  try {
    if (user) {
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(CURRENT_USER_KEY);
    }
  } catch (e: any) {
    if (e?.name === "QuotaExceededError" || e?.code === 22) {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith("firestore_") || key.startsWith("syllabus_offline_queue_"))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach(k => localStorage.removeItem(k));
        if (user) localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
      } catch (retryErr) {}
    }
    console.error("Error saving user session:", e);
  }
}

// ----------------------------------------------------
// TEACHER ADMIN FIREBASE AUTHENTICATION & 2FA
// ----------------------------------------------------
export function getAdminSession(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const session: UserProfile = JSON.parse(raw);

    // CRITICAL: Purge any legacy session that does not have 2FA issued timestamps
    if (!session.sessionIssuedAt || !session.sessionExpiresAt) {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      return null;
    }

    // Auto-expire admin session after 30 minutes of inactivity
    if (Date.now() > session.sessionExpiresAt) {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      return null;
    }

    if (session.role === "teacher" && (session.fullName === "Teacher Admin" || !session.fullName)) {
      session.fullName = "Josef Marie";
      try {
        localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      } catch (e) {}
    }

    return session;
  } catch (e) {
    return null;
  }
}

/**
 * Real-time listener for centralized session revocation.
 * If the instructor changes their password or clicks 'Log Out All Devices',
 * any device holding a session issued BEFORE that timestamp will be immediately kicked out.
 */
export function subscribeToAdminSessionRevocation(onRevoked: () => void): () => void {
  if (typeof window === "undefined" || !isFirebaseConfigured || !db) {
    return () => {};
  }

  try {
    const unsub = onSnapshot(doc(db, "system", "admin_auth"), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        const minValid = typeof data?.minValidSessionTimestamp === "number" ? data.minValidSessionTimestamp : 0;
        const currentAdmin = getAdminSession();
        if (currentAdmin && currentAdmin.sessionIssuedAt && currentAdmin.sessionIssuedAt < minValid) {
          console.warn("[AUTH] Admin session revoked by central security authority.");
          localStorage.removeItem(ADMIN_SESSION_KEY);
          onRevoked();
        }
      }
    }, (err) => {
      console.warn("Error listening to admin session revocation:", err);
    });
    return unsub;
  } catch (e) {
    return () => {};
  }
}

/**
 * Centrally revokes all existing admin sessions across all devices (phones, tablets, student PCs, PWAs).
 */
export async function revokeAllAdminSessions(reason: string = "Instructor requested all devices log out"): Promise<void> {
  const now = Date.now();
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "system", "admin_auth"), {
        minValidSessionTimestamp: now,
        revokedAt: new Date().toISOString(),
        reason,
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore revokeAllAdminSessions error:", e);
    }
  }

  if (typeof window !== "undefined") {
    localStorage.removeItem(ADMIN_SESSION_KEY);
    window.location.href = "/admin/login";
  }
}

const LAST_FORCED_REFRESH_KEY = "syllabus_last_forced_refresh_ts_v1";

/**
 * Purges old browser chunks (Cache Storage, Service Workers, sessionStorage,
 * and cached localStorage data while preserving active login sessions) and reloads.
 */
export async function purgeClientCachesAndReload(newTimestamp: number): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(LAST_FORCED_REFRESH_KEY, String(newTimestamp));
  } catch {}

  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((r) => r.unregister()));
    }
  } catch {}

  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.allSettled(keys.map((k) => caches.delete(k)));
    }
  } catch {}

  try {
    sessionStorage.clear();
  } catch {}

  try {
    const preservedKeys = new Set([
      CURRENT_USER_KEY,
      ADMIN_SESSION_KEY,
      "syllabus_admin_session_v1",
      "syllabus_auth_session_v1",
      LAST_FORCED_REFRESH_KEY,
      "syllabus_admin_sidebar_collapsed",
      "syllabus_admin_presence_sound",
    ]);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (preservedKeys.has(key)) continue;
      if (key.startsWith("firebase:authUser")) continue;
      if (
        key.startsWith("syllabus_") ||
        key.startsWith("deleted_") ||
        key.startsWith("firestore_")
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}

  window.location.reload();
}

/**
 * Triggers a global forced cache & chunk refresh for all connected and returning accounts.
 */
export async function triggerGlobalClientRefresh(
  reason: string = "Instructor triggered global cache & content refresh"
): Promise<number> {
  const now = Date.now();
  if (isFirebaseConfigured && db) {
    await setDoc(
      doc(db, "system", "client_sync"),
      {
        forceRefreshTimestamp: now,
        triggeredAt: new Date().toISOString(),
        reason,
      },
      { merge: true }
    );
  }
  return now;
}

/**
 * Subscribes to global forced-refresh signals on `system/client_sync` (1 doc read).
 * Automatically purges stale chunks/caches and reloads if a newer refresh was triggered.
 */
export function subscribeToGlobalClientRefresh(
  onRefreshing?: () => void
): () => void {
  if (typeof window === "undefined" || !isFirebaseConfigured || !db) {
    return () => {};
  }

  const pageOpenedAt = Date.now();

  try {
    const unsub = onSnapshot(
      doc(db, "system", "client_sync"),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const serverTs =
          typeof data?.forceRefreshTimestamp === "number"
            ? data.forceRefreshTimestamp
            : 0;
        if (!serverTs) return;

        let localTs = 0;
        try {
          localTs = Number(localStorage.getItem(LAST_FORCED_REFRESH_KEY) || "0");
        } catch {}

        // First-ever visit with this feature: record timestamp unless it was just triggered while tab is open
        if (!localTs) {
          if (serverTs > pageOpenedAt) {
            if (onRefreshing) onRefreshing();
            setTimeout(() => {
              purgeClientCachesAndReload(serverTs);
            }, 600);
          } else {
            try {
              localStorage.setItem(LAST_FORCED_REFRESH_KEY, String(serverTs));
            } catch {}
          }
          return;
        }

        if (serverTs > localTs) {
          if (onRefreshing) onRefreshing();
          setTimeout(() => {
            purgeClientCachesAndReload(serverTs);
          }, 600);
        }
      },
      (err) => {
        console.warn("Error listening to global client refresh:", err);
      }
    );
    return unsub;
  } catch (e) {
    console.warn("Failed to attach global client refresh listener:", e);
    return () => {};
  }
}

export function saveAdminSession(admin: UserProfile | null) {
  if (typeof window === "undefined") return;
  try {
    if (admin) {
      if (!admin.sessionExpiresAt) {
        admin.sessionIssuedAt = Date.now();
        admin.sessionExpiresAt = Date.now() + 30 * 60 * 1000; // 30 minutes
      }
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(admin));
    } else {
      localStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch (e: any) {
    if (e?.name === "QuotaExceededError" || e?.code === 22) {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith("firestore_") || key.startsWith("syllabus_offline_queue_"))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach(k => localStorage.removeItem(k));
        if (admin) localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(admin));
      } catch (retryErr) {}
    }
    console.error("Error saving admin session:", e);
  }
}

export async function loginAdmin(
  email: string,
  password: string
): Promise<{ success: boolean; admin?: UserProfile; message?: string; needsEmailVerification?: boolean }> {
  const cleanEmail = email.trim().toLowerCase();

  // Only the named owner mailbox can hold the platform administrator role.
  if (cleanEmail !== "mugishaimekevin@gmail.com") {
    return { success: false, message: "This email is not authorized for the SkillTrack administrator account." };
  }
  if (!auth) {
    return { success: false, message: "Firebase Authentication is not configured. Check the public Firebase app configuration in Render." };
  }
  if (password.length < 6) {
    return { success: false, message: "Password must contain at least 6 characters." };
  }

  let user: import("firebase/auth").User;
  try {
    // Attempt one-time creation first. Firebase's email-already-in-use response
    // safely distinguishes an existing account even when email enumeration protection is enabled.
    try {
      const created = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      user = created.user;
      const { updateProfile, sendEmailVerification } = await import("firebase/auth");
      await updateProfile(user, { displayName: "Mugisha Aime Kevin" });
      await sendEmailVerification(user);
      await signOut(auth);
      return {
        success: false,
        needsEmailVerification: true,
        message: "Your administrator account has been created. Open the verification email sent to mugishaimekevin@gmail.com, verify the address, then return here and sign in with the same password.",
      };
    } catch (createError: any) {
      if (createError?.code !== "auth/email-already-in-use") {
        if (createError?.code === "auth/weak-password") {
          return { success: false, message: "Choose a stronger password with at least 6 characters." };
        }
        if (createError?.code === "auth/invalid-email") {
          return { success: false, message: "The administrator email address is invalid." };
        }
        throw createError;
      }
    }

    // Existing Firebase account: verify the password before granting admin access.
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
    user = credential.user;

    if (!user.emailVerified) {
      const { sendEmailVerification } = await import("firebase/auth");
      await sendEmailVerification(user);
      await signOut(auth);
      return {
        success: false,
        needsEmailVerification: true,
        message: "Please verify your email first. We have sent a verification link to mugishaimekevin@gmail.com. After verifying, return and sign in again.",
      };
    }

    const now = Date.now();
    const adminProfile: UserProfile = {
      uid: user.uid,
      fullName: "Mugisha Aime Kevin",
      email: cleanEmail,
      username: "mugishaimekevin",
      tradeId: "all",
      level: "Level 5",
      role: "teacher",
      status: "approved",
      createdAt: new Date().toISOString(),
      sessionIssuedAt: now,
      sessionExpiresAt: now + 8 * 60 * 60 * 1000,
    };

    saveAdminSession(adminProfile);
    saveStoredSession(null);
    await logActivity({
      userId: adminProfile.uid,
      userName: adminProfile.fullName,
      userEmail: adminProfile.email,
      userLevel: adminProfile.level,
      action: "ADMIN_LOGIN",
      details: "SkillTrack administrator signed in with verified email and password.",
    });
    return { success: true, admin: adminProfile };
  } catch (error: any) {
    console.warn("SkillTrack administrator authentication failed:", error?.code || error?.message);
    if (error?.code === "auth/invalid-credential" || error?.code === "auth/wrong-password" || error?.code === "auth/user-not-found") {
      return { success: false, message: "Incorrect administrator email or password." };
    }
    if (error?.code === "auth/too-many-requests") {
      return { success: false, message: "Firebase temporarily blocked sign-in attempts. Please wait and try again." };
    }
    if (error?.code === "auth/network-request-failed") {
      return { success: false, message: "Network error. Check your connection and try again." };
    }
    return { success: false, message: "Could not complete administrator setup. Check Firebase Authentication settings and authorized domains, then try again." };
  }
}
export async function logoutAdmin() {
  if (auth) {
    try {
      await signOut(auth);
    } catch (e) {}
  }
  saveAdminSession(null);
}

export async function logoutStudent(user?: UserProfile | null, isAutoTimeout: boolean = false) {
  const current = user || getStoredSession();
  if (current) {
    try {
      const { updateStudentPresence } = await import("./presence");
      await updateStudentPresence(current.uid, current.fullName, "offline");

      await logActivity({
        userId: current.uid,
        userName: current.fullName,
        userEmail: current.email || `${current.username} (No Email)`,
        userLevel: current.level,
        action: isAutoTimeout ? "AUTO_TIMEOUT_LOGOUT" : "STUDENT_LOGOUT",
        details: isAutoTimeout
          ? "Student session automatically logged out after 5 minutes of inactivity."
          : "Student logged out of their session.",
      });
    } catch (e) {
      console.warn("Logout presence / audit update error:", e);
    }
  }

  saveStoredSession(null);
}

// ----------------------------------------------------
// STUDENT AUTHENTICATION
// ----------------------------------------------------
export async function loginUser(
  identifier: string,
  password: string
): Promise<{ success: boolean; user?: UserProfile; message?: string }> {
  const users = await getAllUserProfiles();
  const trimmed = identifier.trim().toLowerCase();

  const found = users.find(
    (u) =>
      u.email.toLowerCase() === trimmed || u.username.toLowerCase() === trimmed
  );

  if (!found) {
    return { success: false, message: "No account found matching that Email or Username." };
  }

  if (found.passwordHash && found.passwordHash !== password) {
    return { success: false, message: "Incorrect password. Please try again." };
  }

  if (found.status === "pending_approval") {
    return {
      success: false,
      message: "Your registration is pending approval by your teacher. Please check back soon.",
    };
  }

  if (found.status === "rejected") {
    return {
      success: false,
      message: found.suspensionReason || "Account Suspended: Exceeded 10 side-window / focus violations. Re-approval by your instructor is required.",
    };
  }

  saveStoredSession(found);

  await logActivity({
    userId: found.uid,
    userName: found.fullName,
    userEmail: found.email,
    userLevel: found.level,
    action: "STUDENT_LOGIN",
    details: `Student logged in under ${found.level}`,
  });

  return { success: true, user: found };
}

export async function registerStudent(data: {
  fullName: string;
  email?: string;
  username: string;
  tradeId: string;
  level: StudentLevel;
  password: string;
}): Promise<{ success: boolean; user?: UserProfile; message?: string }> {
  const users = await getAllUserProfiles();

  const cleanEmail = (data.email || "").trim();

  if (cleanEmail) {
    const emailExists = users.some(
      (u) => u.email && u.email.toLowerCase() === cleanEmail.toLowerCase()
    );
    if (emailExists) {
      return { success: false, message: "An account with this email already exists." };
    }
  }

  const usernameExists = users.some(
    (u) => u.username.toLowerCase() === data.username.trim().toLowerCase()
  );
  if (usernameExists) {
    return { success: false, message: "Username is already taken. Please choose another." };
  }

  const newProfile: UserProfile = {
    uid: `user-${Date.now()}`,
    fullName: data.fullName,
    email: cleanEmail,
    username: data.username.trim(),
    tradeId: data.tradeId,
    level: data.level,
    role: "student",
    status: "pending_approval",
    passwordHash: data.password,
    createdAt: new Date().toISOString(),
  };

  await registerUserProfile(newProfile);

  await logActivity({
    userId: newProfile.uid,
    userName: newProfile.fullName,
    userEmail: newProfile.email || `${newProfile.username} (No Email)`,
    userLevel: newProfile.level,
    action: "STUDENT_REGISTER",
    details: `Registered account requested level ${newProfile.level} (Pending Approval)`,
  });

  return { success: true, user: newProfile };
}

export async function updateUserEmail(
  uid: string,
  newEmail: string
): Promise<{ success: boolean; message?: string }> {
  const clean = newEmail.trim();
  if (!clean || !clean.includes("@")) {
    return { success: false, message: "Please provide a valid email address." };
  }

  const users = await getAllUserProfiles();
  const existing = users.find(u => u.email && u.email.toLowerCase() === clean.toLowerCase() && u.uid !== uid);
  if (existing) {
    return { success: false, message: "This email address is already associated with another account." };
  }

  const user = users.find(u => u.uid === uid);
  if (user) {
    user.email = clean;
    await registerUserProfile(user);

    // Update current session if logged in
    const current = getStoredSession();
    if (current && current.uid === uid) {
      current.email = clean;
      saveStoredSession(current);
    }
    return { success: true };
  }

  return { success: false, message: "User profile not found." };
}

// ----------------------------------------------------
// USERNAME AVAILABILITY & VALIDATION
// ----------------------------------------------------
export async function checkUsernameAvailability(
  username: string
): Promise<{ available: boolean; message?: string }> {
  const trimmed = username.trim().toLowerCase();
  if (!trimmed) {
    return { available: false, message: "Username cannot be empty." };
  }
  if (trimmed.length < 3) {
    return { available: false, message: "Username must be at least 3 characters." };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return { available: false, message: "Only letters, numbers, dashes, underscores, and dots allowed." };
  }

  const users = await getAllUserProfiles();
  const exists = users.some(u => u.username && u.username.toLowerCase() === trimmed);
  if (exists) {
    return { available: false, message: "Username is already taken." };
  }

  return { available: true, message: "Username is available!" };
}

// ----------------------------------------------------
// PASSWORD RECOVERY & RESET CODE FLOW
// ----------------------------------------------------
const MASTER_TEACHER_RESET_PASSCODE = "998877"; // Emergency offline bypass for classroom teachers

export async function requestPasswordReset(
  identifier: string
): Promise<{ success: boolean; message: string; recoveryCode?: string }> {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) {
    return { success: false, message: "Please enter your username or email." };
  }

  const users = await getAllUserProfiles();
  const found = users.find(
    u => u.email.toLowerCase() === trimmed || u.username.toLowerCase() === trimmed
  );

  if (!found) {
    return { success: false, message: "No account found matching that username or email." };
  }

  // Generate 6-digit recovery code
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 30 * 60 * 1000; // 30 minutes

  found.recoveryCode = code;
  found.recoveryCodeExpiresAt = expiresAt;
  found.resetRequested = true;
  found.resetRequestedAt = new Date().toISOString();

  await registerUserProfile(found);

  await logActivity({
    userId: found.uid,
    userName: found.fullName,
    userEmail: found.email || `${found.username} (No Email)`,
    userLevel: found.level,
    action: "PASSWORD_RESET_REQUESTED",
    details: `Password recovery code generated for ${found.username} (valid 30 mins)`,
  });

  return { 
    success: true, 
    message: "Password recovery code generated. Share this with your instructor or enter it below.",
    recoveryCode: code
  };
}

export async function resetPasswordWithRecoveryCode(
  identifier: string,
  recoveryCode: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  const trimmedId = identifier.trim().toLowerCase();
  const trimmedCode = recoveryCode.trim();

  if (!trimmedId || !trimmedCode || !newPassword) {
    return { success: false, message: "Please fill in all fields." };
  }

  if (newPassword.length < 6) {
    return { success: false, message: "New password must be at least 6 characters long." };
  }

  const users = await getAllUserProfiles();
  const found = users.find(
    u => u.email.toLowerCase() === trimmedId || u.username.toLowerCase() === trimmedId
  );

  if (!found) {
    return { success: false, message: "Account not found." };
  }

  // Allow either active 6-digit recovery code or the master teacher emergency bypass
  const isMasterBypass = trimmedCode === MASTER_TEACHER_RESET_PASSCODE;
  const isCodeValid = found.recoveryCode && 
    found.recoveryCode === trimmedCode && 
    (!found.recoveryCodeExpiresAt || Date.now() <= found.recoveryCodeExpiresAt);

  if (!isMasterBypass && !isCodeValid) {
    return { success: false, message: "Invalid or expired recovery code. Please request a new one." };
  }

  // Update password & clear recovery flags
  found.passwordHash = newPassword;
  found.recoveryCode = undefined;
  found.recoveryCodeExpiresAt = undefined;
  found.resetRequested = false;
  found.resetRequestedAt = undefined;

  await registerUserProfile(found);

  await logActivity({
    userId: found.uid,
    userName: found.fullName,
    userEmail: found.email || `${found.username} (No Email)`,
    userLevel: found.level,
    action: "PASSWORD_RESET_COMPLETED",
    details: `Password successfully updated via recovery code verification (${isMasterBypass ? 'Teacher Override' : 'Student Code'}).`,
  });

  return { success: true, message: "Password reset successful! You can now log in." };
}

// ----------------------------------------------------
// REMEMBERED STUDENT CREDENTIALS / ONE-TAP SWITCHER
// ----------------------------------------------------
const REMEMBERED_STUDENT_KEY = "syllabus_platform_remembered_student_v1";

export interface RememberedStudent {
  username: string;
  fullName: string;
  level: StudentLevel;
  avatarLetter: string;
  lastLogin: number;
}

export function getRememberedStudent(): RememberedStudent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(REMEMBERED_STUDENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function saveRememberedStudent(student: RememberedStudent | null): void {
  if (typeof window === "undefined") return;
  try {
    if (student) {
      localStorage.setItem(REMEMBERED_STUDENT_KEY, JSON.stringify(student));
    } else {
      localStorage.removeItem(REMEMBERED_STUDENT_KEY);
    }
  } catch (e) {}
}
