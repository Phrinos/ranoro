// src/app/(app)/usuarios/actions.ts
"use server";

import { randomBytes } from "node:crypto";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { FIXED_ROLES, type FixedRole } from "@/lib/roles";
import { requireActionAuth } from "@/lib/server-auth";
import { guardUserChange, type StandingChange } from "./lib/user-rules";

interface SyncUserParams {
  /** ID token del usuario que invoca (debe ser Superadministrador). */
  idToken: string;
  id?: string;
  email: string;
  name: string;
  role: string;
}

export type SyncUserResult = { ok: true; uid: string } | { ok: false; error: string };

const errorCode = (err: unknown): string | undefined => (err as { code?: string } | null)?.code;

/**
 * La misma guarda que la pantalla (AUTH-22), con lo que dice el servidor: nadie se archiva ni se quita el rol de
 * Superadministrador a sí mismo y siempre queda un Superadministrador activo. Lee rol y archivado de todos los usuarios
 * (son pocos). No cierra la carrera de dos Superadministradores que se quitan el rol a la vez: el rol lo escribe el
 * cliente y las reglas no pueden contar.
 */
async function guardOnServer(actorId: string, targetId: string, change: StandingChange): Promise<string | null> {
  const snap = await getAdminDb().collection("users").select("role", "isArchived").get();
  const users = snap.docs.map((d) => ({ id: d.id, role: d.get("role"), isArchived: d.get("isArchived") === true }));
  const target = users.find((u) => u.id === targetId) ?? { id: targetId };
  return guardUserChange({ actorId, target, users, change });
}

/**
 * Crea o actualiza la cuenta de Firebase Auth y devuelve su UID. El acceso es con Google: al crear la contraseña es
 * aleatoria y nunca se muestra; al editar la contraseña no se toca. Los errores esperados vuelven como resultado
 * (Next oculta el mensaje de una excepción en producción).
 *
 * SEGURIDAD: usa el Admin SDK (privilegios totales). Exige que el invocador
 * sea Superadministrador — sin esto sería un vector de account-takeover.
 */
export async function syncFirebaseAuthUser(params: SyncUserParams): Promise<SyncUserResult> {
  const { idToken, id, name, role } = params;
  const email = params.email.trim();
  const actor = await requireActionAuth(idToken, { minRole: "superadmin" });

  if (!FIXED_ROLES.includes(role as FixedRole)) {
    return { ok: false, error: "El rol debe ser Superadministrador, Asesor o Técnico." };
  }

  const auth = getAdminAuth();
  const duplicated: SyncUserResult = { ok: false, error: "Ya hay un usuario con ese correo." };

  if (id) {
    const blocked = await guardOnServer(actor.uid, id, { kind: "role", role });
    if (blocked) return { ok: false, error: blocked };
    try {
      await auth.updateUser(id, { email, displayName: name });
      return { ok: true, uid: id };
    } catch (err) {
      const code = errorCode(err);
      if (code === "auth/user-not-found") {
        return {
          ok: false,
          error: "Este registro es heredado y no tiene cuenta de acceso. Pídele al administrador de sistemas que lo migre antes de editarlo.",
        };
      }
      if (code === "auth/email-already-exists") return duplicated;
      throw err;
    }
  }

  try {
    const user = await auth.createUser({
      email,
      displayName: name,
      password: randomBytes(12).toString("base64url"),
    });
    return { ok: true, uid: user.uid };
  } catch (err) {
    if (errorCode(err) !== "auth/email-already-exists") throw err;
    // La cuenta de Auth existe (alguien entró con Google antes del alta, o quedó huérfana de un alta a medias): se reusa
    // solo si no tiene usuario del taller. Pudo crearla cualquiera con contraseña si el registro por correo está
    // abierto, así que se le pone una contraseña aleatoria y se cierran sus sesiones; si un archivado la dejó
    // deshabilitada, se rehabilita (el alta es la orden expresa del Superadministrador).
    const existing = await auth.getUserByEmail(email);
    const profile = await getAdminDb().collection("users").doc(existing.uid).get();
    if (profile.exists) return duplicated;
    const hasPassword = existing.providerData.some((provider) => provider.providerId === "password");
    await auth.updateUser(existing.uid, {
      displayName: name,
      disabled: false,
      ...(hasPassword ? { password: randomBytes(12).toString("base64url") } : {}),
    });
    await auth.revokeRefreshTokens(existing.uid);
    return { ok: true, uid: existing.uid };
  }
}

export type ArchiveAuthResult = { success: true } | { success: false; error: string };

/**
 * Sincroniza el estado de archivo con Firebase Auth: deshabilita la cuenta y revoca sus refresh tokens cuando
 * archived === true. Antes aplica la guarda de último Superadministrador y de autoarchivo; si no pasa, no toca Auth y
 * devuelve el motivo (la pantalla tampoco escribe el archivado en Firestore).
 */
export async function setUserArchivedAuthAction(params: {
  idToken: string;
  userId: string;
  archived: boolean;
}): Promise<ArchiveAuthResult> {
  const actor = await requireActionAuth(params.idToken, { minRole: "superadmin" });
  if (params.archived) {
    const blocked = await guardOnServer(actor.uid, params.userId, { kind: "archive" });
    if (blocked) return { success: false, error: blocked };
  }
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
