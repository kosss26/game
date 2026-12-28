"use server";

import { historyExtends } from "@/lib/game/history-prefix";
import { writeEvent, normalizedSource } from "@/lib/game/product-events";
import { lastConfirmedRead } from "@/lib/game/journal";
import { newestStory } from "@/lib/game/newest";
import { db } from "@/lib/supabase/server";
import { resolveUser, isUserAdmin,sessionChannel } from "@/lib/auth/session";
import { config } from "@/lib/config";
import { invitationLink } from "@/lib/invitation-links";
import { isGlobalFree } from "@/lib/settings";
import { computeAccess, canPlay, hasSeasonPass, type DayAccess } from "@/lib/game/access";
import { createPaymentOrder, isUuid } from "@/lib/game/purchases";
import { webPaymentMode,currentWebBasePrices,createRobokassaOrder } from "@/lib/game/robokassa";
import { seasonQuote, type InvoiceProduct, type SeasonPricing } from "@/lib/game/season-price";
import type { WebPricing } from "@/lib/game/pricing";

/** Тариф из настроек студии для рублёвой оплаты; без записи в app_settings — прежний расчёт. */
function rubLadder(currency:string,pricing:WebPricing|undefined,slug:string|null|undefined):SeasonPricing|undefined{
  if(currency!=="RUB"||!pricing?.custom)return undefined;
  const storyPrice=slug?pricing.stories[slug]:undefined;
  return {pass5:pricing.pass5,pass7:pricing.pass7,...(storyPrice?{storyPrice}:{})};
}
import { getArchiveQuote } from "@/lib/game/archive-price";
import { createStarsInvoiceLink } from "@/lib/telegram/bot";
import type {
  Character,
  Day,
  Flags,
  HistoryEntry,
  Progress,
  ProgressState,
  Purchase,
  SnapshotData,
  Story,
  StoryMeta,
  User,
} from "@/lib/types/database";

// ---------------------------------------------------------------------------
// Типы ответа
// ---------------------------------------------------------------------------

export interface CatalogItem {
  id: string;
  title: string;
  description: string | null;
  cover_style: string | null;
  meta: StoryMeta;
  totalDays: number;
  completedDays: number;
  /** Номер дня, который стоит открыть */
  nextDay: number | null;
  status: "new" | "in_progress" | "waiting" | "finished" | "coming";
  unlocksAt: string | null;
  /** Когда игрок последний раз играл в эту историю (ISO) */
  lastPlayedAt: string | null;
  endingsTotal: number;
  endingsFound: number;
  /** Самая свежая история, которую игрок ещё не начинал */
  isNew: boolean;
  /** История бесплатна для всех */
  isFree: boolean;
  /** Оценка длительности одной главы, мин */
  minutesPerDay: number | null;
}

export interface HomeView {
  items: CatalogItem[];
  shareLink: string;
  isGuest: boolean;
}

export interface ProfileStory {
  id: string;
  title: string;
  cover_style: string | null;
  status: CatalogItem["status"];
  completedDays: number;
  totalDays: number;
  endings: Array<{ id: string; title: string; description: string | null; unlocked: boolean; secret: boolean }>;
}

export interface ProfileView {
  name: string | null;
  photo: string | null;
  isGuest: boolean;
  stats: { started: number; finished: number; chapters: number; endings: number; endingsTotal: number };
  stories: ProfileStory[];
  credits: number;
  shareLink: string;
  invited: number;
  referralBonus: number;
  freeAccess: boolean;
  notificationsEnabled?: boolean;
}

export interface StoryView {
  story: Pick<Story, "id" | "title" | "description" | "cover_style"> & { meta: StoryMeta };
  days: DayAccess[];
  upcomingDays: number;
  credits: number;
  hasPass: boolean;
  prices: { skipDay: number; seasonPass: number };
  paymentsEnabled: boolean;
  currency?:"RUB"|"XTR";
  webPaymentAvailable?:boolean;
  seasonQuote?: { count: number; separate: number; price: number };
  archiveQuote?: Awaited<ReturnType<typeof getArchiveQuote>>;
  /** Бесплатный режим: все главы открыты */
  freeAccess: boolean;
  /** Сама история бесплатна для всех */
  storyFree: boolean;
  notificationsEnabled?: boolean;
  endingsUnlocked: string[];
  shareLink: string;
  isGuest: boolean;
}

export type DayPayload =
  | {
      ok: true;
      story: { id: string; title: string; meta: StoryMeta };
      day: { id: string; number: number; title: string; background: string | null; recap: string | null; teaser: string | null };
      snapshot: SnapshotData;
      version: number;
      characters: Record<string, Character>;
      progress: ProgressSlice | null;
      inheritedFlags: Flags;
      lastPlayedAt?: string | null;
      nextDay: { number: number; title: string } | null;
      totalDays: number;
      isLastDay: boolean;
    }
  | { ok: false; reason: "not_found" | "locked" | "unauthorized" | "not_published"; access?: DayAccess };

export type ProgressSlice = Pick<Progress, "id" | "scene_id" | "flags" | "history" | "state" | "completed" | "snapshot_version">;

// ---------------------------------------------------------------------------
// Вспомогательные
// ---------------------------------------------------------------------------

const MAX_HISTORY = 2000;
const MAX_FLAGS = 300;

function storyMeta(s: Pick<Story, "meta">): StoryMeta {
  return (s.meta || {}) as StoryMeta;
}

/** Бесплатный доступ: включён для всех (FREE_ACCESS) или выдан игроку в студии */
async function hasFreeAccess(user: User | null): Promise<boolean> {
  return !!user?.meta?.free_access || (await isGlobalFree());
}

async function loadAccessContext(user: User | null, storyId: string) {
  const supabase = await db();
  const [{ data: storyRow,error: storyError }, { data: days,error: daysError }, progressRes, purchaseRes] = await Promise.all([
    supabase.from("stories").select("meta").eq("id", storyId).maybeSingle(),
    supabase.from("days").select("*").eq("story_id", storyId).order("day_number", { ascending: true }),
    user
      ? supabase.from("progresses").select("day_id, completed, completed_at, flags, updated_at").eq("user_id", user.id).eq("story_id", storyId)
      : Promise.resolve({ data: [] as Array<Pick<Progress, "day_id" | "completed" | "completed_at" | "flags" | "updated_at">>,error:null }),
    user
      ? supabase.from("purchases").select("product, day_number,source").eq("user_id", user.id).eq("story_id", storyId)
      : Promise.resolve({ data: [] as Purchase[],error:null }),
  ]);
  if(storyError||daysError||progressRes.error||purchaseRes.error)throw new Error("Access unavailable");
  let allDays = (days || []) as Day[];
  // Для стендов/QA: принудительное время ожидания между днями
  const forced = process.env.FORCE_WAIT_HOURS;
  if (forced !== undefined && forced !== "") {
    allDays = allDays.map(d => ({ ...d, meta: { ...(d.meta || {}), wait_hours: parseFloat(forced) } }));
  }
  const progresses = (progressRes.data || []) as Array<Pick<Progress, "day_id" | "completed" | "completed_at" | "flags" | "updated_at">>;
  const purchases = ((purchaseRes.data || []) as Purchase[]).filter(p=>p.source!=="robokassa_test"||process.env.POLNOCH_STAGING==="true");
  const isAdmin = await isUserAdmin(user);
  const storyFree = !!((storyRow?.meta || {}) as StoryMeta).free;
  const free = storyFree || (await hasFreeAccess(user));
  const access = computeAccess({
    days: allDays,
    progresses,
    purchases,
    now: Date.now(),
    isAdmin,
    freeAccess: free,
    defaultWaitHours: config.defaultWaitHours,
  });
  return { allDays, progresses, purchases, access, isAdmin, storyFree, free };
}

function summarize(access: DayAccess[], upcoming: number): Pick<CatalogItem, "completedDays" | "nextDay" | "status" | "unlocksAt"> {
  const completedDays = access.filter(a => a.status === "completed").length;
  const inProgress = access.find(a => a.status === "in_progress");
  const available = access.find(a => a.status === "available");
  const waiting = access.find(a => a.status === "waiting" || a.status === "not_released");
  if (access.length === 0) return { completedDays: 0, nextDay: null, status: "coming", unlocksAt: null };
  if (inProgress) return { completedDays, nextDay: inProgress.dayNumber, status: "in_progress", unlocksAt: null };
  if (available) return { completedDays, nextDay: available.dayNumber, status: completedDays ? "in_progress" : "new", unlocksAt: null };
  if (waiting) return { completedDays, nextDay: waiting.dayNumber, status: "waiting", unlocksAt: waiting.unlocksAt };
  if (completedDays === access.length) {
    return { completedDays, nextDay: null, status: upcoming > 0 ? "waiting" : "finished", unlocksAt: null };
  }
  return { completedDays, nextDay: null, status: "in_progress", unlocksAt: null };
}

// ---------------------------------------------------------------------------
// Каталог
// ---------------------------------------------------------------------------

async function buildCatalog(user: User | null): Promise<CatalogItem[]> {
  const supabase = await db();
  const { data: stories } = await supabase
    .from("stories")
    .select("*")
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  const list = (stories || []) as Story[];
  const items: CatalogItem[] = [];
  if (!list.length) return items;
  const ids = list.map(s => s.id);
  const [dayRows, progressRows, purchaseRows, admin, free] = await Promise.all([
    supabase.from("days").select("id,story_id,day_number,title,status,unlock_at,estimated_minutes,meta").in("story_id",ids).order("day_number",{ascending:true}),
    user ? supabase.from("progresses").select("story_id,day_id,completed,completed_at,flags,updated_at").eq("user_id",user.id).in("story_id",ids) : Promise.resolve({data:[],error:null}),
    user ? supabase.from("purchases").select("story_id,product,day_number,source").eq("user_id",user.id).in("story_id",ids) : Promise.resolve({data:[],error:null}),
    isUserAdmin(user), hasFreeAccess(user),
  ]);
  if (dayRows.error || progressRows.error || purchaseRows.error) throw new Error("Catalogue unavailable");
  for (const s of list) {
    const forced = process.env.FORCE_WAIT_HOURS;
    const allDays = ((dayRows.data || []) as Day[]).filter(d => d.story_id === s.id).map(d => forced ? {...d,meta:{...d.meta,wait_hours:parseFloat(forced)}} : d);
    const progresses = ((progressRows.data || []) as Progress[]).filter(p => p.story_id === s.id);
    const purchases = ((purchaseRows.data || []) as Purchase[]).filter(p => p.story_id === s.id && (p.source!=="robokassa_test"||process.env.POLNOCH_STAGING==="true"));
    const ctx = {allDays, progresses, access:computeAccess({days:allDays,progresses,purchases,now:Date.now(),isAdmin:admin,freeAccess:free || !!storyMeta(s).free,defaultWaitHours:config.defaultWaitHours})};
    const upcoming = ctx.allDays.filter(d => d.status !== "published").length;
    const meta = storyMeta(s);
    const last = ctx.progresses.reduce<string | null>((m, p) => (p.updated_at && (!m || p.updated_at > m) ? p.updated_at : m), null);
    const published = ctx.allDays.filter(d => d.status === "published");
    const mins = published.map(d => d.estimated_minutes || 0).filter(Boolean);
    items.push({
      id: s.id,
      title: s.title,
      description: s.description,
      cover_style: s.cover_style,
      meta,
      totalDays: ctx.access.length + upcoming,
      ...summarize(ctx.access, upcoming),
      lastPlayedAt: last,
      endingsTotal: Object.keys(meta.endings || {}).length,
      endingsFound: ((user?.meta?.endings?.[s.id] || []) as string[]).length,
      isNew: false,
      isFree: !!meta.free,
      minutesPerDay: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
    });
  }
  // «Новая» — самая свежая по дате создания история, которую игрок ещё не начинал.
  // Истории, залитые одной пачкой (разница меньше 10 минут), различаем по порядку
  // в каталоге: иначе «новинкой» становится та, что случайно вставилась последней.
  const newest = newestStory(list);
  const it = newest && items.find(i => i.id === newest.id);
  if (it && it.status === "new") it.isNew = true;
  return items;
}

export async function getCatalog(token: string | null): Promise<CatalogItem[]> {
  return buildCatalog(await resolveUser(token));
}

export async function getHome(token: string | null, source?: string): Promise<HomeView> {
  const user = await resolveUser(token);
  if (user) await writeEvent(user.id, "open", new Date().toISOString().slice(0,10), null, null, normalizedSource(source)).catch(() => undefined);
  return {
    items: await buildCatalog(user),
    shareLink: invitationLink(user && !user.is_guest ? Number(user.telegram_id) : undefined,user&&!user.is_guest?user.referral_code:undefined),
    isGuest: !user || !!user.is_guest,
  };
}

// ---------------------------------------------------------------------------
// Профиль
// ---------------------------------------------------------------------------

export async function getProfile(token: string | null): Promise<ProfileView> {
  const user = await resolveUser(token);
  const supabase = await db();
  const items = await buildCatalog(user);
  const { data: stories } = await supabase.from("stories").select("id, meta").eq("status", "published");
  const metaById = new Map(((stories || []) as Array<Pick<Story, "id" | "meta">>).map(s => [s.id, (s.meta || {}) as StoryMeta]));
  let invited = 0;
  if (user && !user.is_guest) {
    const { data } = await supabase.from("users").select("id").eq("referred_by", user.id).limit(1000);
    invited = (data || []).length;
  }
  const profileStories: ProfileStory[] = items.map(it => {
    const got = new Set((user?.meta?.endings?.[it.id] || []) as string[]);
    const endings = Object.entries(metaById.get(it.id)?.endings || it.meta.endings || {}).map(([id, e]) => ({
      id,
      title: e.title,
      description: got.has(id) ? e.description || null : null,
      unlocked: got.has(id),
      secret: !!e.secret,
    }));
    return { id: it.id, title: it.title, cover_style: it.cover_style, status: it.status, completedDays: it.completedDays, totalDays: it.totalDays, endings };
  });
  return {
    name: user && !user.is_guest ? user.first_name : null,
    photo: user && !user.is_guest ? user.photo_url : null,
    isGuest: !user || !!user.is_guest,
    stats: {
      started: items.filter(i => i.completedDays > 0 || i.status === "in_progress").length,
      finished: items.filter(i => i.status === "finished").length,
      chapters: items.reduce((a, i) => a + i.completedDays, 0),
      endings: items.reduce((a, i) => a + i.endingsFound, 0),
      endingsTotal: items.reduce((a, i) => a + i.endingsTotal, 0),
    },
    stories: profileStories,
    credits: user?.skip_credits ?? 0,
    shareLink: invitationLink(user && !user.is_guest ? Number(user.telegram_id) : undefined,user&&!user.is_guest?user.referral_code:undefined),
    invited,
    referralBonus: config.referralBonus,
    freeAccess: await hasFreeAccess(user),
    notificationsEnabled: user?.meta?.notifications_enabled === true,
  };
}

// ---------------------------------------------------------------------------
// Страница истории
// ---------------------------------------------------------------------------

export async function getStoryView(token: string | null, storyId: string): Promise<StoryView | null> {
  if (!isUuid(storyId)) return null;
  const user = await resolveUser(token);
  const supabase = await db();
  const { data: story } = await supabase.from("stories").select("*").eq("id", storyId).maybeSingle();
  if (!story) return null;
  const ctx = await loadAccessContext(user, storyId);
  if (story.status !== "published" && !ctx.isAdmin) return null;

  if (user) {
    await writeEvent(user.id, "story_view", storyId, storyId).catch(() => undefined);
    const wait = ctx.access.find(d => d.status === "waiting");
    if (wait) await writeEvent(user.id, "waiting", wait.dayId, storyId, wait.dayId).catch(() => undefined);
  }
  const channel=await sessionChannel(token);
  const currency=channel==="telegram"?"XTR":"RUB";
  const webMode=channel==="web"?await webPaymentMode():null;
  const webPrices=await currentWebBasePrices();
  const skipPrice=currency==="XTR"?config.prices.skipDay:webPrices.skip;
  const cap=currency==="XTR"?config.prices.seasonPass:webPrices.cap;
  const identity=webMode&&user&&!user.is_guest?await supabase.from("auth_identities").select("subject").eq("provider","email").eq("user_id",user.id).maybeSingle():null;
  const endings = (user?.meta?.endings?.[storyId] || []) as string[];
  const paymentsEnabled = !ctx.free && !!user && !user.is_guest && (currency==="XTR" ? config.paymentsEnabled&&Number(user.telegram_id)>0 : !!webMode&&!!identity?.data?.subject);
  const archive = paymentsEnabled && ctx.access.some(d=>d.status==="completed") ? await getArchiveQuote(user!.id,currency).catch(()=>undefined) : undefined;

  return {
    story: { id: story.id, title: story.title, description: story.description, cover_style: story.cover_style, meta: storyMeta(story) },
    days: ctx.access,
    upcomingDays: ctx.allDays.filter(d => d.status !== "published").length,
    credits: user?.skip_credits ?? 0,
    hasPass: hasSeasonPass(ctx.purchases),
    prices: { skipDay: skipPrice, seasonPass: seasonQuote(ctx.access,skipPrice,cap,currency,rubLadder(currency,webPrices.pricing,(story as {slug?:string|null}).slug)).price },
    seasonQuote: seasonQuote(ctx.access,skipPrice,cap,currency,rubLadder(currency,webPrices.pricing,(story as {slug?:string|null}).slug)),
    archiveQuote:archive,
    currency,webPaymentAvailable:!!webMode&&!ctx.free,
    paymentsEnabled,
    freeAccess: ctx.free,
    storyFree: ctx.storyFree,
    notificationsEnabled: user?.meta?.notifications_enabled === true,
    endingsUnlocked: endings,
    shareLink: invitationLink(user && !user.is_guest ? Number(user.telegram_id) : undefined,user&&!user.is_guest?user.referral_code:undefined),
    isGuest: !!user?.is_guest,
  };
}

// ---------------------------------------------------------------------------
// День
// ---------------------------------------------------------------------------

export async function loadDay(token: string | null, storyId: string, dayNumber: number): Promise<DayPayload> {
  if (!isUuid(storyId) || !Number.isInteger(dayNumber) || dayNumber < 1) return { ok: false, reason: "not_found" };
  const user = await resolveUser(token);
  if (!user) return { ok: false, reason: "unauthorized" };

  const supabase = await db();
  const { data: story } = await supabase.from("stories").select("*").eq("id", storyId).maybeSingle();
  if (!story) return { ok: false, reason: "not_found" };

  const ctx = await loadAccessContext(user, storyId);
  if (story.status !== "published" && !ctx.isAdmin) return { ok: false, reason: "not_found" };
  const day = ctx.allDays.find(d => d.day_number === dayNumber);
  if (!day) return { ok: false, reason: "not_found" };
  const access = ctx.access.find(a => a.dayNumber === dayNumber);
  if (!access) return { ok: false, reason: "not_published" };
  if (!canPlay(access)) return { ok: false, reason: "locked", access };

  const { data: snap } = await supabase
    .from("snapshots")
    .select("version, snapshot_json")
    .eq("day_id", day.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!snap) return { ok: false, reason: "not_published" };

  // Флаги предыдущих дней (по порядку) — переходят в текущий день
  const byDay = new Map(ctx.progresses.map(p => [p.day_id, p]));
  let inheritedFlags: Flags = {};
  for (const d of ctx.allDays) {
    if (d.day_number >= dayNumber) break;
    const p = byDay.get(d.id);
    if (p?.completed) inheritedFlags = { ...inheritedFlags, ...((p.flags as Flags) || {}) };
  }

  let { data: progress } = await supabase
    .from("progresses")
    .select("id, scene_id, flags, history, state, completed, snapshot_version")
    .eq("user_id", user.id)
    .eq("story_id", storyId)
    .eq("day_id", day.id)
    .maybeSingle();

  if (!progress) {
    // Создаём запись — это «билет» на день: сохранять прогресс можно только по ней
    await supabase.from("progresses").upsert(
      { user_id: user.id, story_id: storyId, day_id: day.id, flags: {}, history: [], state: {}, completed: false, snapshot_version: snap.version },
      { onConflict: "user_id,story_id,day_id", ignoreDuplicates: true }
    );
    const { data: created } = await supabase.from("progresses")
      .select("id, scene_id, flags, history, state, completed, snapshot_version")
      .eq("user_id", user.id).eq("story_id", storyId).eq("day_id", day.id).maybeSingle();
    progress = created;
  }

  if (progress?.id) {
    await writeEvent(user.id,"story_view",storyId,storyId).catch(()=>undefined);
    if (!progress.completed) await writeEvent(user.id, "chapter_start", progress.id, storyId, day.id).catch(() => undefined);
  }

  // Игрок посреди дня, а автор опубликовал новую версию — доигрываем ту, что начали
  let activeSnap = snap as { version: number; snapshot_json: unknown };
  if (progress && !progress.completed && progress.snapshot_version && progress.snapshot_version !== snap.version) {
    const { data: old } = await supabase
      .from("snapshots")
      .select("version, snapshot_json")
      .eq("day_id", day.id)
      .eq("version", progress.snapshot_version)
      .maybeSingle();
    if (old) activeSnap = old;
  }

  const published = ctx.access;
  const idx = published.findIndex(a => a.dayNumber === dayNumber);
  const next = published[idx + 1] || null;
  const upcoming = ctx.allDays.filter(d => d.status !== "published" && d.day_number > dayNumber).sort((a, b) => a.day_number - b.day_number)[0];
  const meta = storyMeta(story);
  const snapshot = activeSnap.snapshot_json as SnapshotData;

  return {
    ok: true,
    story: { id: story.id, title: story.title, meta },
    day: {
      id: day.id,
      number: day.day_number,
      title: snapshot.day?.title || day.title,
      background: snapshot.day?.meta?.background_style || story.cover_style || null,
      recap: snapshot.day?.meta?.recap_text || null,
      teaser: snapshot.day?.meta?.teaser || null,
    },
    snapshot,
    version: activeSnap.version,
    characters: { ...(meta.characters || {}), ...(snapshot.day?.meta?.characters || {}) },
    progress: (progress as ProgressSlice | null) ?? null,
    inheritedFlags,
    lastPlayedAt: lastConfirmedRead(ctx.progresses.filter(p=>p.completed&&ctx.allDays.some(d=>d.id===p.day_id&&d.day_number<=dayNumber)).map(p=>p.completed_at),progress?.history||[]),
    nextDay: next ? { number: next.dayNumber, title: next.title } : upcoming ? { number: upcoming.day_number, title: upcoming.title } : null,
    totalDays: published.length + ctx.allDays.filter(d => d.status !== "published").length,
    isLastDay: !next && !upcoming,
  };
}

function sanitizeFlags(flags: unknown): Flags {
  const out: Flags = {};
  if (!flags || typeof flags !== "object") return out;
  for (const [k, v] of Object.entries(flags as Record<string, unknown>).slice(0, MAX_FLAGS)) {
    if (k.length > 64) continue;
    if (typeof v === "boolean" || typeof v === "number") out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 200);
  }
  return out;
}

function sanitizeHistory(history: unknown): HistoryEntry[] {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY).flatMap((h): HistoryEntry[] => {
    if (!h || typeof h !== "object") return [];
    const e = h as Record<string, unknown>;
    const kind = e.kind === "system" || e.kind === "reply" ? e.kind : "message";
    const speaker = e.speaker === "me" || e.speaker === "system" ? e.speaker : "npc";
    return [
      {
        id: String(e.id || "").slice(0, 80),
        kind,
        speaker,
        character: typeof e.character === "string" ? e.character.slice(0, 40) : null,
        text: String(e.text || "").slice(0, 2000),
        at: typeof e.at === "number" ? e.at : Date.now(),
        ...(e.hidden === true ? { hidden: true } : {}),
        ...(typeof e.thread === "string" && e.thread ? { thread: e.thread.slice(0, 40) } : {}),
        ...(e.past === true ? { past: true } : {}),
      },
    ];
  });
}

export interface SaveInput {
  progressId?: string;
  storyId: string;
  dayId: string;
  sceneId: string | null;
  flags: Flags;
  history: HistoryEntry[];
  state?: ProgressState;
  version?: number;
}

/** Сохранение прогресса. Работает только по «билету», созданному loadDay. */
export async function saveProgress(token: string | null, input: SaveInput): Promise<{ ok: boolean; conflict?:boolean }> {
  if (!isUuid(input.storyId) || !isUuid(input.dayId)) return { ok: false };
  const user = await resolveUser(token);
  if (!user) return { ok: false };
  const supabase = await db();
  const {data:run,error:runError}=await supabase.from("progresses").select("id,history,completed,checkpoint_revision,snapshot_version").eq("user_id",user.id).eq("story_id",input.storyId).eq("day_id",input.dayId).maybeSingle();
  if(runError)return {ok:false};
  const sanitized=sanitizeHistory(input.history);
  if(!run||run.completed||(input.progressId&&input.progressId!==run.id)||!historyExtends(run.history||[],sanitized)||(run.snapshot_version&&input.version&&run.snapshot_version!==input.version))return {ok:false,conflict:true};
  const state: ProgressState = {};
  if (input.state?.pause_until && Number.isFinite(input.state.pause_until)) {
    // пауза не может быть дольше суток
    state.pause_until = Math.min(input.state.pause_until, Date.now() + 86_400_000);
    if (input.state.pause_label) state.pause_label = String(input.state.pause_label).slice(0, 120);
  }
  const query = supabase
    .from("progresses")
    .update({
      scene_id: input.sceneId ? String(input.sceneId).slice(0, 80) : null,
      flags: sanitizeFlags(input.flags),
      history: sanitized,
      checkpoint_revision: (run.checkpoint_revision||0)+1,
      state,
      snapshot_version: Number.isInteger(input.version) ? input.version : null,
    })
    .eq("user_id", user.id)
    .eq("story_id", input.storyId)
    .eq("day_id", input.dayId)
    .eq("completed", false)
    .eq("checkpoint_revision",run.checkpoint_revision||0)
    .select("id");
  const { data, error } = await (input.progressId ? query.eq("id", input.progressId) : query);
  if (error || !Array.isArray(data) || !data.length) return { ok: false };
  return { ok: await persistChoices(user.id,input) };
}

async function persistChoices(userId: string, input: SaveInput): Promise<boolean> {
  const rows = sanitizeHistory(input.history).flatMap(h => {
    const m = h.id.match(/^reply:([^:]+):(.+)$/);
    return m ? [{user_id:userId, story_id:input.storyId, day_id:input.dayId, scene_id:m[1], choice_id:m[2]}] : [];
  });
  if (!rows.length) return true;
  const supabase = await db();
  const {data: run,error: runError}=await supabase.from("progresses").select("id,snapshot_version").eq("user_id",userId).eq("story_id",input.storyId).eq("day_id",input.dayId).maybeSingle();
  if (runError || !run || (input.progressId && input.progressId!==run.id)) return false;
  const {data: snap,error:snapError}=await supabase.from("snapshots").select("snapshot_json").eq("day_id",input.dayId).eq("version",run.snapshot_version||input.version||1).maybeSingle();
  if(snapError || !snap) return false;
  const allowed=new Set((snap.snapshot_json as SnapshotData).choices.map(c=>c.scene_id+":"+c.id));
  const unique = [...new Map(rows.filter(r=>allowed.has(r.scene_id+":"+r.choice_id)).map(row => [row.scene_id, row])).values()];
  if(!unique.length)return true;
  const {error} = await supabase.from("choice_events").upsert(unique, {onConflict:"user_id,scene_id",ignoreDuplicates:true});
  if (error) return false;
  try {await writeEvent(userId, "first_choice", input.progressId || input.dayId, input.storyId, input.dayId);} catch {return false;}
  return true;
}

export async function completeDay(
  token: string | null,
  input: SaveInput & { ending?: string | null }
): Promise<{ ok: boolean; conflict?:boolean }> {
  if (!isUuid(input.storyId) || !isUuid(input.dayId)) return { ok: false };
  const user = await resolveUser(token);
  if (!user) return { ok: false };
  const supabase = await db();
  const {data:run,error:runError}=await supabase.from("progresses").select("id,history,flags,completed,checkpoint_revision,snapshot_version").eq("user_id",user.id).eq("story_id",input.storyId).eq("day_id",input.dayId).maybeSingle();
  if(runError)return {ok:false};
  const sanitized=sanitizeHistory(input.history);
  if(!run||(input.progressId&&input.progressId!==run.id)||!historyExtends(run.history||[],sanitized)||(run.snapshot_version&&input.version&&run.snapshot_version!==input.version))return {ok:false,conflict:true};
  if(run.completed&&(!historyExtends(sanitized,run.history||[])||(input.ending||null)!==(run.flags?.__ending||null)))return {ok:false,conflict:true};
  const flags = sanitizeFlags(input.flags);
  if (input.ending) flags.__ending = String(input.ending).slice(0, 64);

  const query = supabase
    .from("progresses")
    .update({
      scene_id: null,
      flags,
      history: sanitized,checkpoint_revision:(run.checkpoint_revision||0)+1,
      state: {},
      completed: true,
      completed_at: new Date().toISOString(),
      notified_at: null,
      notify_attempt_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .eq("story_id", input.storyId)
    .eq("day_id", input.dayId)
    .eq("completed", false)
    .eq("checkpoint_revision",run.checkpoint_revision||0)
    .select("id");
  const { data, error } = await (input.progressId ? query.eq("id", input.progressId) : query);

  if (error) return { ok: false };
  if ((!Array.isArray(data)||!data.length)&&!run.completed)return {ok:false};
  if(!await persistChoices(user.id,input))return {ok:false};
  try {await writeEvent(user.id, "chapter_finish", input.progressId || input.dayId, input.storyId, input.dayId);} catch {return {ok:false};}
  if (input.ending) {
    try {await writeEvent(user.id, "story_finish", input.progressId || input.dayId, input.storyId, input.dayId);} catch {return {ok:false};}
    const { error: endingError } = await supabase.rpc("record_story_ending",{p_user:user.id,p_story:input.storyId,p_ending:String(input.ending).slice(0,64)});
    if (endingError) return { ok: false };
  }
  return { ok: true };
}

/** Сколько игроков выбрали каждый вариант */
export async function getChoiceStats(sceneIds: string[]): Promise<Record<string, Record<string, number>>> {
  const supabase = await db();
  const out: Record<string, Record<string, number>> = {};
  for (const sceneId of sceneIds.slice(0, 30)) {
    const { data } = await supabase.rpc("get_choice_stats", { p_scene_id: String(sceneId).slice(0, 80) });
    out[sceneId] = Object.fromEntries(((data || []) as Array<{ choice_id: string; count: number }>).map(r => [r.choice_id, Number(r.count)]));
  }
  return out;
}

/** Начать историю заново (концовки и покупки сохраняются) */
export async function restartStory(token: string | null, storyId: string): Promise<{ ok: boolean }> {
  if (!isUuid(storyId)) return { ok: false };
  const user = await resolveUser(token);
  if (!user) return { ok: false };
  const supabase = await db();
  const { data,error } = await supabase.rpc("reset_reader_progress",{p_user_id:user.id,p_story_id:storyId,p_day_id:null,p_wait_hours:config.defaultWaitHours});
  return { ok: !error && data===true };
}

/** Перечитать день: сбросить прогресс только этого дня (флаги следующих дней не трогаем) */
export async function replayDay(token: string | null, storyId: string, dayId: string): Promise<{ ok: boolean }> {
  if (!isUuid(storyId) || !isUuid(dayId)) return { ok: false };
  const user = await resolveUser(token);
  if (!user) return { ok: false };
  const supabase = await db();
  const {data,error}=await supabase.rpc("reset_reader_progress",{p_user_id:user.id,p_story_id:storyId,p_day_id:dayId,p_wait_hours:config.defaultWaitHours});
  return {ok:!error&&data===true};
}

// ---------------------------------------------------------------------------
// Пропуск ожидания
// ---------------------------------------------------------------------------

export async function redeemSkipCredit(token: string | null, storyId: string, dayNumber: number): Promise<{ ok: boolean; error?: string }> {
  if (!isUuid(storyId) || !Number.isInteger(dayNumber)) return { ok: false };
  const user = await resolveUser(token);
  if (!user) return { ok: false, error: "Нужно войти" };
  const ctx = await loadAccessContext(user, storyId);
  const access = ctx.access.find(a => a.dayNumber === dayNumber);
  if (!access || access.status !== "waiting") return { ok: false, error: "Глава уже доступна" };
  const supabase = await db();
  const { data: consumed, error } = await supabase.rpc("redeem_credit_atomic", { p_user_id: user.id, p_story_id: storyId, p_day_number: dayNumber, p_wait_hours: access.waitHours });
  if (error || !consumed) return { ok: false, error: "Пропуск не списан. Обновите страницу и проверьте доступ." };
  return { ok: true };
}

export async function createInvoice(
  token: string | null,
  input: { product: InvoiceProduct; storyId: string; dayNumber?: number; expectedPrice?: number; expectedStories?: string[] }
): Promise<{ ok: true; link: string } | { ok: false; error: string }> {
  if (!isUuid(input.storyId)) return { ok: false, error: "Некорректная история" };
  const user = await resolveUser(token);
  if (!user || user.is_guest || Number(user.telegram_id)<=0) return { ok: false, error: "Покупки доступны в Telegram" };
  if (!config.paymentsEnabled || await sessionChannel(token)!=="telegram") return { ok: false, error: "Оплата Stars доступна только в Telegram" };
  if (!["skip_day","season_pass","archive_pass"].includes(input.product)) return { ok: false, error: "Неизвестный продукт" };
  const freeCtx = await loadAccessContext(user, input.storyId);
  if (freeCtx.free) return { ok: false, error: "Эта история для вас бесплатна" };
  const supabase = await db();
  const { data: story } = await supabase.from("stories").select("title,status").eq("id", input.storyId).maybeSingle();
  if (!story || story.status !== "published") return { ok: false, error: "История не найдена" };

  try {
    if (input.product === "skip_day") {
      if (!Number.isInteger(input.dayNumber) || (input.dayNumber as number) < 1) return { ok: false, error: "Некорректная глава" };
      if (!freeCtx.access.some(d => d.dayNumber === input.dayNumber && d.status === "waiting" && d.skippable)) return { ok: false, error: "Глава не требует покупки" };
      if(input.expectedPrice!==undefined&&input.expectedPrice!==config.prices.skipDay)return {ok:false,error:"Цена изменилась. Обновите страницу."};
      const payload = await createPaymentOrder({ product: "skip_day", storyId: input.storyId, dayNumber: input.dayNumber!, userId: user.id }, config.prices.skipDay);
      const link = await createStarsInvoiceLink({
        title: `Глава ${input.dayNumber} — сейчас`,
        description: `Открыть главу ${input.dayNumber} истории «${story.title}» без ожидания`,
        payload,
        stars: config.prices.skipDay,
      });
      await writeEvent(user.id, "invoice", payload, input.storyId).catch(() => undefined);
      return { ok: true, link };
    }
    if(input.product==="archive_pass"){
      const quote=await getArchiveQuote(user.id,"XTR");
      if(!freeCtx.access.some(d=>d.status==="completed")||!quote.price||!quote.stories.some(s=>s.id===input.storyId)) return {ok:false,error:"Предложение изменилось. Обновите страницу."};
      const ids=quote.stories.map(s=>s.id);
      if((input.expectedPrice!==undefined&&input.expectedPrice!==quote.price)||(input.expectedStories&&JSON.stringify(input.expectedStories)!==JSON.stringify(ids)))return {ok:false,error:"Предложение изменилось. Обновите страницу."};
      const payload=await createPaymentOrder({product:"season_pass",storyId:ids[0],dayNumber:null,userId:user.id,archiveStoryIds:ids},quote.price);
      const link=await createStarsInvoiceLink({title:"Архив историй без ожидания",description:"Все оставшиеся главы: "+quote.stories.map(s=>s.title).join(", "),payload,stars:quote.price});
      await writeEvent(user.id,"invoice",payload,input.storyId,null,"archive_pass").catch(()=>undefined);
      return {ok:true,link};
    }
    const quote = seasonQuote(freeCtx.access, config.prices.skipDay, config.prices.seasonPass);
    if (!quote.price) return { ok: false, error: "Пропуск на всю историю сейчас не нужен" };
    if(input.expectedPrice!==undefined&&input.expectedPrice!==quote.price)return {ok:false,error:"Цена изменилась. Обновите страницу."};
    const payload = await createPaymentOrder({ product: "season_pass", storyId: input.storyId, dayNumber: null, userId: user.id }, quote.price);
    const link = await createStarsInvoiceLink({
      title: "Сезонный пропуск",
      description: `Главы истории «${story.title}» без ожидания после прохождения предыдущей`,
      payload,
      stars: quote.price,
    });
    await writeEvent(user.id, "invoice", payload, input.storyId).catch(() => undefined);
    return { ok: true, link };
  } catch (e) {
    console.error("createInvoice failed", e);
    return { ok: false, error: "Не удалось создать платёж. Попробуйте позже." };
  }
}

/** Explicit reader choice, never sends marketing notifications automatically. */
export async function setChapterNotifications(token: string | null, enabled: boolean, timezoneOffset: number): Promise<{ok:boolean}> {
  const user = await resolveUser(token);
  if (!user || user.is_guest || Number(user.telegram_id)<=0 || typeof enabled !== "boolean" || !Number.isInteger(timezoneOffset) || Math.abs(timezoneOffset)>840) return {ok:false};
  const client = await db();
  const {data,error} = await client.rpc("set_notification_pref",{p_user_id:user.id,p_key:"notifications_enabled",p_value:enabled,p_offset:timezoneOffset});
  return {ok:!error&&data===true};
}

export async function createWebInvoice(token:string|null,input:{product:InvoiceProduct;storyId:string;dayNumber?:number;expectedPrice?:number;expectedStories?:string[]}):Promise<{ok:true;url:string}|{ok:false;error:string}>{
 const user=await resolveUser(token);
 if(!user||user.is_guest||await sessionChannel(token)!=="web"||!(await webPaymentMode()))return {ok:false,error:"Веб-оплата недоступна. Войдите в аккаунт через браузер."};
 if(!isUuid(input.storyId)||!["skip_day","season_pass","archive_pass"].includes(input.product))return {ok:false,error:"Некорректный продукт."};
 const client=await db();
 const [identity,story]=await Promise.all([client.from("auth_identities").select("subject").eq("user_id",user.id).eq("provider","email").maybeSingle(),client.from("stories").select("title,status,slug").eq("id",input.storyId).maybeSingle()]);
 if(!identity.data?.subject)return {ok:false,error:"Сначала привяжите почту."};
 if(story.data?.status!=="published")return {ok:false,error:"История недоступна."};
 try{
  const ctx=await loadAccessContext(user,input.storyId);
  if(ctx.free)return {ok:false,error:"Эта история уже открыта."};
  const base=await currentWebBasePrices();
  let amount=0;
  if(input.product==="skip_day"&&Number.isInteger(input.dayNumber)&&ctx.access.some(d=>d.dayNumber===input.dayNumber&&d.status==="waiting"&&d.skippable))amount=base.skip;
  if(input.product==="archive_pass"){
   const quote=await getArchiveQuote(user.id,"RUB");if(!ctx.access.some(d=>d.status==="completed")||!quote.price||!quote.stories.some(s=>s.id===input.storyId))return {ok:false,error:"Предложение изменилось. Обновите страницу."};
   const ids=quote.stories.map(s=>s.id);
   if((input.expectedPrice!==undefined&&input.expectedPrice!==quote.price)||(input.expectedStories&&JSON.stringify(input.expectedStories)!==JSON.stringify(ids)))return {ok:false,error:"Предложение изменилось. Обновите страницу."};
   const order=await createRobokassaOrder({userId:user.id,storyId:ids[0],product:"season_pass",dayNumber:null,archiveStoryIds:ids},quote.price,identity.data.subject,"Архив без ожидания: "+quote.stories.map(s=>s.title).join(", "));
   await writeEvent(user.id,"invoice","robo:"+order.id,input.storyId,null,"archive_pass").catch(()=>undefined);return {ok:true,url:order.url};
  }
  if(input.product==="season_pass")amount=seasonQuote(ctx.access,base.skip,base.cap,"RUB",rubLadder("RUB",base.pricing,(story.data as {slug?:string|null}).slug)).price;
  if(!amount)return {ok:false,error:"Этот доступ уже открыт или не требуется."};
  if(input.expectedPrice!==undefined&&input.expectedPrice!==amount)return {ok:false,error:"Цена изменилась. Обновите страницу."};
  const order=await createRobokassaOrder({userId:user.id,storyId:input.storyId,product:input.product,dayNumber:input.product==="skip_day"?input.dayNumber!:null},amount,identity.data.subject,input.product==="skip_day"?`Глава ${input.dayNumber} — ${story.data.title}`:`История без ожидания — ${story.data.title}`);
  await writeEvent(user.id,"invoice","robo:"+order.id,input.storyId).catch(()=>undefined);
  return {ok:true,url:order.url};
 }catch{return {ok:false,error:"Не удалось создать счёт. Попробуйте позже."};}
}
export async function getWebOrderStatus(token:string|null,id:number){
 const user=await resolveUser(token);if(!user||!Number.isSafeInteger(id)||id<=0)return null;
 const client=await db();const {data,error}=await client.from("web_payment_orders").select("status,story_id,amount_kopecks,mode,archive_story_ids").eq("id",id).eq("user_id",user.id).maybeSingle();
 return error?null:data;
}
