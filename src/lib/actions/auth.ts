"use server";

import { writeEvent, normalizedSource } from "@/lib/game/product-events";
import {
  signInWithInitData,
  signInWithToken,
  signInGuest,
  cookieSessionToken,
  loginAdminWithPassword,
  logoutAdmin,
  type SignInResult,
} from "@/lib/auth/session";

/**
 * Вход игрока. Приоритет: Telegram initData → сохранённый токен → новый гость.
 */
export async function signIn(input: { initData?: string | null; token?: string | null; source?: string; ref?:string|null }): Promise<SignInResult | null> {
  try {
    const result = input.initData ? await signInWithInitData(input.initData)
      : (input.token ? await signInWithToken(input.token) : null) || ((await cookieSessionToken()) ? await signInWithToken((await cookieSessionToken())!) : null) || await signInGuest(input.ref);
    if (result) await writeEvent(result.user.id,"open",new Date().toISOString().slice(0,10),null,null,normalizedSource(input.source)).catch(()=>undefined);
    return result;
  } catch (e) {
    console.error("signIn failed", e);
    return null;
  }
}

export async function adminLogin(password: string): Promise<{ ok: boolean }> {
  // Небольшая задержка против перебора
  await new Promise(r => setTimeout(r, 400));
  return { ok: await loginAdminWithPassword(password) };
}

export async function adminLogout(): Promise<void> {
  await logoutAdmin();
}
