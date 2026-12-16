// src/app/(app)/usuarios/actions.ts
"use server";

import { randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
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

type StandingPatch = { role: string } | { isArchived: boolean };
type PreviousStanding = { role: string | null } | { isArchived: boolean };
type GuardedWrite = { blocked: string } | { blocked: null; previous: PreviousStanding };

/**
 * La misma guarda que la pantalla (AUTH-22), con lo que dice el servidor: nadie se archiva ni se quita el rol de
 * Superadministrador a sí mismo y siempre queda un Superadministrador activo. Lee rol y archivado de todos los usuarios
 * (son pocos), y la comprobación y la escritura de `role` o `isArchived` van en UNA transacción del Admin SDK: dos
 * Superadministradores que se quitan el rol o se archivan a la vez se serializan (la transacción se repite con los datos
 * nuevos) y el segundo ya no pasa. El efecto en Auth NO va dentro: un callback que se repite ya lo habría aplicado aunque
 * el reintento termine bloqueado (los dos quedaban deshabilitados en Auth). Lo aplica quien llama, solo tras el commit,
 * y con `previous` deshace la escritura si Auth falla. El cliente ya no escribe `role` ni `isArchived`.
 */
async function guardedUserWrite(
  actorId: string,
  targetId: string,
  change: StandingChange | null,
  patch: StandingPatch,
): Promise<GuardedWrite> {
  const db = getAdminDb();
  const ref = db.collection("users").doc(targetId);
  return db.runTransaction(async (tx): Promise<GuardedWrite> => {
    const snap = await tx.get(db.collection("users").select("role", "isArchived"));
    const users: { id: string; role?: unknown; isArchived: boolean }[] = snap.docs.map((d) => ({
      id: d.id,
      role: d.get("role"),
      isArchived: d.get("isArchived") === true,
    }));
    const target = users.find((u) => u.id === targetId) ?? { id: targetId, isArchived: false };
    if (change) {
      const blocked = guardUserChange({ actorId, target, users, change });
      if (blocked) return { blocked };
    }
    const previous: PreviousStanding =
      "role" in patch ? { role: typeof target.role === "string" ? target.role : null } : { isArchived: target.isArchived === true };
    tx.set(ref, patch, { merge: true });
    return { blocked: null, previous };
  });
}

const restoreStanding = (targetId: string, previous: PreviousStanding) =>
  getAdminDb()
    .collection("users")
    .doc(targetId)
    .set("role" in previous ? { role: previous.role ?? FieldValue.delete() } : previous, { merge: true });

const LEGACY_WITHOUT_AUTH =
  "Este registro es heredado y no tiene cuenta de acceso. Pídele al administrador de sistemas que lo migre antes de editarlo.";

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
    // Lo que Auth rechazaría se revisa antes de escribir el rol; lo que cambie entre medias lo deshace `previous`.
    try {
      await auth.getUser(id);
    } catch (err) {
      if (errorCode(err) === "auth/user-not-found") return { ok: false, error: LEGACY_WITHOUT_AUTH };
      throw err;
    }
    try {
      if ((await auth.getUserByEmail(email)).uid !== id) return duplicated;
    } catch (err) {
      if (errorCode(err) !== "auth/user-not-found") throw err;
    }
    const written = await guardedUserWrite(actor.uid, id, { kind: "role", role }, { role });
    if (written.blocked !== null) return { ok: false, error: written.blocked };
    try {
      await auth.updateUser(id, { email, displayName: name });
    } catch (err) {
      await restoreStanding(id, written.previous);
      const code = errorCode(err);
      if (code === "auth/user-not-found") return { ok: false, error: LEGACY_WITHOUT_AUTH };
      if (code === "auth/email-already-exists") return duplicated;
      throw err;
    }
    return { ok: true, uid: id };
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
 * Sincroniza el estado de archivo con Firebase Auth: escribe `isArchived` en `users/{id}` en la misma transacción que la
 * guarda de último Superadministrador y de autoarchivo y, tras el commit, deshabilita la cuenta y revoca sus refresh
 * tokens cuando archived === true. Si la guarda no pasa, no toca Auth ni Firestore y devuelve el motivo; si Auth falla,
 * deshace la escritura.
 */
export async function setUserArchivedAuthAction(params: {
  idToken: string;
  userId: string;
  archived: boolean;
}): Promise<ArchiveAuthResult> {
  const actor = await requireActionAuth(params.idToken, { minRole: "superadmin" });
  const auth = getAdminAuth();

  const written = await guardedUserWrite(
    actor.uid,
    params.userId,
    params.archived ? { kind: "archive" } : null,
    { isArchived: params.archived },
  );
  if (written.blocked !== null) return { success: false, error: written.blocked };
  try {
    await auth.updateUser(params.userId, { disabled: params.archived });
    if (params.archived) await auth.revokeRefreshTokens(params.userId);
  } catch (err: unknown) {
    // Cuentas legacy cuyo doc ID en Firestore no corresponde a un UID en Auth: basta con el doc.
    if (errorCode(err) !== "auth/user-not-found") {
      await restoreStanding(params.userId, written.previous);
      return { success: false, error: "No se pudo actualizar la cuenta de acceso; no se guardó ningún cambio. Vuelve a intentarlo." };
    }
  }
  return { success: true };
}
