import "server-only";
import { cookies } from "next/headers";
import { firebase } from "./firebase";
import { appConfig, firebaseAuthEndpoint } from "./app-config";
import { AppError } from "./contracts";

const SESSION = "heydeni_session";
const expiresIn = 1000 * 60 * 60 * 8;

export async function authRequest(
  method: "signUp" | "signInWithPassword" | "sendOobCode",
  body: object,
) {
  const config = appConfig();
  if (config.mode === "cloud") firebase();
  const response = await fetch(
    firebaseAuthEndpoint(config, method),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) {
    throw new AppError(
      400,
      method === "signUp"
        ? "No se ha podido crear la cuenta. Comprueba los datos o inicia sesión."
        : "No se ha podido acceder. Comprueba tu email y contraseña.",
    );
  }
  return (await response.json()) as { idToken: string; localId: string };
}

export async function startSession(idToken: string) {
  const { auth } = firebase();
  const token = await auth.createSessionCookie(idToken, { expiresIn });
  (await cookies()).set(SESSION, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: appConfig().mode === "cloud",
    path: "/",
    maxAge: expiresIn / 1000,
  });
}

export async function currentUser(): Promise<{
  uid: string;
  email: string;
} | null> {
  const value = (await cookies()).get(SESSION)?.value;
  if (!value) return null;
  const { auth } = firebase();
  try {
    const decoded = await auth.verifySessionCookie(value, true);
    return { uid: decoded.uid, email: decoded.email ?? "" };
  } catch {
    return null;
  }
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new AppError(401, "Inicia sesión para continuar.");
  return user;
}

export async function endSession() {
  const user = await currentUser();
  if (user) await firebase().auth.revokeRefreshTokens(user.uid);
  (await cookies()).delete(SESSION);
}
