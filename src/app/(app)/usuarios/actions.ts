// src/app/(app)/usuarios/actions.ts
"use server";

import { randomBytes } from "node:crypto";
import type { UpdateRequest } from "firebase-admin/auth";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { requireActionAuth } from "@/lib/server-auth";

interface SyncUserParams {
  /** ID token del usuario que invoca (debe ser Superadministrador). */
  idToken: string;
  id?: string;
  email: string;
  name: string;
  password?: string;
}

/**
 * Creates or updates a Firebase Auth user and returns their UID.
 * On create: a new user is created in Firebase Auth.
 * On update: email/displayName are updated; password only if provided.
 *
 * SEGURIDAD: usa el Admin SDK (privilegios totales). Exige que el invocador
 * sea Superadministrador — sin esto sería un vector de account-takeover.
 */
export async function syncFirebaseAuthUser(params: SyncUserParams): Promise<string> {
  const { idToken, id, email, name, password } = params;
  await requireActionAuth(idToken, { minRole: "superadmin" });

  const auth = getAdminAuth();

  if (id) {
    const updateData: UpdateRequest = { email, displayName: name };
    if (password && password.length >= 6) {
      updateData.password = password;
    }
    await auth.updateUser(id, updateData);
    return id;
  } else {
    const generatedPassword = randomBytes(12).toString("base64url");
    const user = await auth.createUser({
      email,
      displayName: name,
      password: password && password.length >= 6 ? password : generatedPassword,
    });
    return user.uid;
  }
}

/**
 * Sincroniza el estado de archivo con Firebase Auth: deshabilita la cuenta
 * y revoca sus refresh tokens cuando archived === true.
 */
export async function setUserArchivedAuthAction(params: {
  idToken: string;
  userId: string;
  archived: boolean;
}): Promise<{ success: boolean }> {
  await requireActionAuth(params.idToken, { minRole: "superadmin" });
  const auth = getAdminAuth();

  try {
    await auth.updateUser(params.userId, { disabled: params.archived });
    if (params.archived) {
      await auth.revokeRefreshTokens(params.userId);
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    // Cuentas legacy cuyo doc ID en Firestore no corresponde a un UID en Auth
    if (code !== "auth/user-not-found") {
      throw err;
    }
  }

  return { success: true };
}
