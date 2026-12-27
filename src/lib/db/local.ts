/**
 * Локальная демо-база: минимальная совместимая с supabase-js реализация
 * поверх JSON-файла (.data/local-db.json). Включается автоматически,
 * если не заданы переменные Supabase. Только для разработки и демо.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";

type Row = Record<string, any>;
type Tables = Record<string, Row[]>;

interface DbError {
  message: string;
  code?: string;
}

interface Result<T = any> {
  data: T;
  error: DbError | null;
  count?: number | null;
}

const FILE = path.join(process.cwd(), ".data", "local-db.json");

const DEFAULTS: Record<string, () => Row> = {
  users: () => ({ auth_version:0, referral_code:crypto.randomUUID(),last_name: null, username: null, photo_url: null, language_code: null, is_guest: false, referred_by: null, skip_credits: 0, bot_blocked: false, meta: {}, last_seen_at: now() }),
  admin_users: () => ({}),
  auth_identities: () => ({}),
  referral_rewards:()=>({}),
  push_subscriptions:()=>({enabled:true}),
  web_support_requests:()=>({status:"open"}),
  email_codes:()=>({}),
  payment_orders:()=>({}),
  payment_receipts:()=>({}),
  web_payment_orders:()=>({}),
  web_payment_receipts:()=>({}),
  stories: () => ({ slug: null, description: null, cover_style: "noir", status: "draft", sort_order: 0, meta: {} }),
  days: () => ({ unlock_at: null, estimated_minutes: null, status: "draft", meta: {} }),
  scenes: () => ({ speaker: null, text: null, meta: {}, next_scene_id: null, tag: null }),
  choices: () => ({ goto_tag: null, goto_scene_id: null, set_flags: {}, condition: null, sort_index: 0 }),
  snapshots: () => ({ published_at: now() }),
  progresses: () => ({checkpoint_revision:0, scene_id: null, flags: {}, history: [], state: {}, snapshot_version: null, completed: false, completed_at: null, notified_at: null, notify_attempt_at: now() }),
  choice_events: () => ({}),
  product_events: () => ({}),
  ending_shares: () => ({}),
  purchases: () => ({ story_id: null, day_number: null, stars: 0, source: "stars", telegram_charge_id: null }),
  app_settings: () => ({ value: {}, updated_at: now() }),
  error_events: () => ({ detail: {}, count: 1, first_at: now(), last_at: now() }),
};

const UNIQUE: Record<string, string[][]> = {
  users: [["telegram_id"]],
  admin_users: [["user_id"]],
  auth_identities:[["provider","subject"],["user_id","provider"]],
  stories: [["slug"]],
  days: [["story_id", "day_number"]],
  snapshots: [["day_id", "version"]],
  progresses: [["user_id", "story_id", "day_id"]],
  choice_events: [["user_id", "scene_id"]],
  product_events: [["event_key"]],
  purchases: [["telegram_charge_id"]],
  app_settings: [["key"]],
  error_events: [["fingerprint"]],
};

/** Каскадное удаление: таблица → [дочерняя таблица, внешний ключ] */
const CASCADE: Record<string, Array<[string, string]>> = {
  users: [["admin_users", "user_id"],["auth_identities","user_id"], ["progresses", "user_id"], ["choice_events", "user_id"], ["purchases", "user_id"], ["product_events", "user_id"], ["ending_shares", "user_id"]],
  stories: [["days", "story_id"], ["progresses", "story_id"], ["choice_events", "story_id"], ["purchases", "story_id"]],
  days: [["scenes", "day_id"], ["snapshots", "day_id"], ["progresses", "day_id"], ["choice_events", "day_id"]],
  scenes: [["choices", "scene_id"]],
};

const EMBED_FK: Record<string, string> = { users: "user_id", stories: "story_id", days: "day_id", scenes: "scene_id", choices: "choice_id" };

function now() {
  return new Date().toISOString();
}

const g = globalThis as unknown as { __localDb?: Tables; __localDbTimer?: NodeJS.Timeout; __localDbMtime?: number };

function fileMtime(): number {
  try {
    return fs.statSync(FILE).mtimeMs;
  } catch {
    return 0;
  }
}

function load(): Tables {
  // Файл мог изменить другой процесс (npm run seed) — перечитываем
  if (g.__localDb && !g.__localDbTimer && fileMtime() > (g.__localDbMtime || 0)) g.__localDb = undefined;
  if (g.__localDb) return g.__localDb;
  g.__localDbMtime = fileMtime();
  let tables: Tables = {};
  try {
    tables = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    tables = {};
  }
  for (const t of Object.keys(DEFAULTS)) tables[t] ||= [];
  g.__localDb = tables;
  return tables;
}

function persist() {
  if (g.__localDbTimer) clearTimeout(g.__localDbTimer);
  g.__localDbTimer = setTimeout(() => {
    g.__localDbTimer = undefined;
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(g.__localDb));
      g.__localDbMtime = fileMtime();
    } catch (e) {
      console.error("local db persist failed", e);
    }
  }, 50);
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

type Filter = (r: Row) => boolean;

function cmp(a: any, b: any): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return a < b ? -1 : 1;
}

class Query implements PromiseLike<Result> {
  private filters: Filter[] = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitN: number | null = null;
  private mode: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row[] = [];
  private patch: Row = {};
  private returning = false;
  private columns = "*";
  private countMode = false;
  private headOnly = false;
  private singleMode: "none" | "single" | "maybe" = "none";
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};

  constructor(private table: string) {}

  select(columns = "*", opts?: { count?: string; head?: boolean }) {
    if (this.mode === "select") this.columns = columns;
    else this.returning = true;
    if (opts?.count) this.countMode = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.mode = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  upsert(rows: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.mode = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.upsertOpts = opts;
    return this;
  }
  update(patch: Row) {
    this.mode = "update";
    this.patch = patch;
    return this;
  }
  delete() {
    this.mode = "delete";
    return this;
  }
  eq(col: string, v: any) {
    this.filters.push(r => r[col] === v || (r[col] != null && v != null && String(r[col]) === String(v)));
    return this;
  }
  neq(col: string, v: any) {
    this.filters.push(r => r[col] !== v);
    return this;
  }
  in(col: string, vs: any[]) {
    this.filters.push(r => vs.includes(r[col]));
    return this;
  }
  ilike(col: string, pattern: string) {
    const re = new RegExp("^" + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "$", "is");
    this.filters.push(r => r[col] != null && re.test(String(r[col])));
    return this;
  }
  is(col: string, v: any) {
    this.filters.push(r => (v === null ? r[col] === null || r[col] === undefined : r[col] === v));
    return this;
  }
  gt(col: string, v: any) {
    this.filters.push(r => r[col] != null && r[col] > v);
    return this;
  }
  gte(col: string, v: any) {
    this.filters.push(r => r[col] != null && r[col] >= v);
    return this;
  }
  lt(col: string, v: any) {
    this.filters.push(r => r[col] != null && r[col] < v);
    return this;
  }
  lte(col: string, v: any) {
    this.filters.push(r => r[col] != null && r[col] <= v);
    return this;
  }
  not(col: string, op: string, v: any) {
    if (op === "is" && v === null) this.filters.push(r => r[col] !== null && r[col] !== undefined);
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orders.push({ col, asc: opts.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  single() {
    this.singleMode = "single";
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }

  then<A = Result, B = never>(onOk?: ((v: Result) => A | PromiseLike<A>) | null, onErr?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onOk, onErr);
  }

  private match(rows: Row[]) {
    return rows.filter(r => this.filters.every(f => f(r)));
  }

  private conflict(rows: Row[], row: Row, keys?: string[][]): Row | undefined {
    const sets = keys || UNIQUE[this.table] || [];
    for (const cols of sets) {
      if (cols.some(c => row[c] === null || row[c] === undefined)) continue;
      const hit = rows.find(r => cols.every(c => String(r[c]) === String(row[c])));
      if (hit) return hit;
    }
    if (row.id) return rows.find(r => r.id === row.id);
    return undefined;
  }

  private shape(rows: Row[]): Row[] {
    const db = load();
    const embeds = [...this.columns.matchAll(/(\w+)\(([^)]*)\)/g)];
    return rows.map(r => {
      const out = clone(r);
      for (const [, rel, cols] of embeds) {
        const fk = EMBED_FK[rel];
        const target = fk ? (db[rel] || []).find(x => x.id === r[fk]) : undefined;
        if (!target) {
          out[rel] = null;
          continue;
        }
        const pick = cols.split(",").map(s => s.trim()).filter(Boolean);
        out[rel] = pick.length === 0 || pick.includes("*") ? clone(target) : Object.fromEntries(pick.map(c => [c, target[c]]));
      }
      return out;
    });
  }

  private finish(rows: Row[], count?: number): Result {
    let data: any = this.shape(rows);
    if (this.singleMode !== "none") {
      if (data.length !== 1) {
        if (this.singleMode === "maybe" && data.length === 0) return { data: null, error: null };
        return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" } };
      }
      data = data[0];
    }
    if (this.headOnly) data = null;
    return { data, error: null, count: this.countMode ? count ?? rows.length : null };
  }

  private run(): Result {
    const db = load();
    const rows = db[this.table];
    if (!rows) return { data: null, error: { message: `relation "${this.table}" does not exist` } };

    if (this.mode === "select") {
      let res = this.match(rows);
      const total = res.length;
      if (this.orders.length) {
        res = [...res].sort((a, b) => {
          for (const o of this.orders) {
            const c = cmp(a[o.col], b[o.col]);
            if (c !== 0) return o.asc ? c : -c;
          }
          return 0;
        });
      }
      if (this.limitN !== null) res = res.slice(0, this.limitN);
      return this.finish(res, total);
    }

    if (this.mode === "insert" || this.mode === "upsert") {
      const out: Row[] = [];
      const keys = this.upsertOpts.onConflict ? [this.upsertOpts.onConflict.split(",").map(s => s.trim())] : undefined;
      for (const input of this.payload) {
        const existing = this.conflict(rows, input, this.mode === "upsert" ? keys : undefined);
        if (existing) {
          if (this.mode === "insert") {
            return { data: null, error: { message: `duplicate key value violates unique constraint on ${this.table}`, code: "23505" } };
          }
          if (this.upsertOpts.ignoreDuplicates) continue;
          Object.assign(existing, clone(input), { updated_at: now() });
          out.push(existing);
          continue;
        }
        const row: Row = { id: crypto.randomUUID(), ...DEFAULTS[this.table]?.(), created_at: now(), updated_at: now(), ...clone(input) };
        rows.push(row);
        out.push(row);
      }
      persist();
      return this.returning ? this.finish(out) : { data: null, error: null };
    }

    if (this.mode === "update") {
      const hit = this.match(rows);
      for (const r of hit) {
        for (const cols of UNIQUE[this.table] || []) {
          if (!cols.some(c => c in this.patch)) continue;
          const candidate = { ...r, ...this.patch };
          const dup = rows.find(o => o !== r && cols.every(c => candidate[c] != null && String(o[c]) === String(candidate[c])));
          if (dup) return { data: null, error: { message: "duplicate key", code: "23505" } };
        }
        Object.assign(r, clone(this.patch), { updated_at: now() });
      }
      persist();
      return this.returning ? this.finish(hit) : { data: null, error: null };
    }

    // delete
    const hit = this.match(rows);
    const removeCascade = (table: string, victims: Row[]) => {
      const ids = new Set(victims.map(v => v.id));
      db[table] = db[table].filter(r => !ids.has(r.id));
      for (const [child, fk] of CASCADE[table] || []) {
        removeCascade(child, db[child].filter(r => ids.has(r[fk])));
      }
      if (table === "scenes") {
        for (const c of db.choices) if (ids.has(c.goto_scene_id)) c.goto_scene_id = null;
      }
    };
    removeCascade(this.table, hit);
    persist();
    return this.returning ? this.finish(hit) : { data: null, error: null };
  }
}

function rpc(name: string, args: Record<string, any>): Promise<Result> {
  const db = load();
  if (name === "get_product_analytics") {
    const kinds = [...new Set(db.product_events.map(e=>e.kind))];
    const opens = db.product_events.filter(e=>e.kind==="open");
    const first = new Map<string,Row>();
    for (const e of [...opens].sort((a,b)=>a.created_at.localeCompare(b.created_at))) if (!first.has(e.user_id)) first.set(e.user_id,e);
    const stages = kinds.map(kind=>{const rows=db.product_events.filter(e=>e.kind===kind);return {kind,readers:new Set(rows.map(e=>e.user_id)).size,events:rows.length}});
    const sourceNames=[...new Set([...first.values()].map(e=>e.source))];
    const sources=sourceNames.map(source=>{const rows=[...first.values()].filter(e=>e.source===source);return {source,readers:rows.length,buyers:rows.filter(e=>db.purchases.some(p=>p.user_id===e.user_id&&p.source==="stars")).length}});
    const retention:Record<string,number>={};
    const today=Date.parse(now().slice(0,10));
    for(const n of [1,3,7]){const rows=[...first.values()].filter(e=>{const age=(today-Date.parse(e.created_at.slice(0,10)))/86400000;return age>n&&age<=30});retention["n"+n]=rows.length;retention["d"+n]=rows.filter(e=>opens.some(o=>o.user_id===e.user_id&&Date.parse(o.created_at.slice(0,10))===Date.parse(e.created_at.slice(0,10))+n*86400000)).length;}
    return Promise.resolve({data:{stages,sources,retention,storyRevenue:db.stories.map(s=>{const rows=db.purchases.filter(p=>p.story_id===s.id&&p.source==="stars");return {title:s.title,purchases:rows.length,stars:rows.reduce((v,p)=>v+p.stars,0)}}),paymentReview:0},error:null});
  }
  if (name === "get_choice_stats") {
    const counts = new Map<string, number>();
    for (const e of db.choice_events) if (e.scene_id === args.p_scene_id) counts.set(e.choice_id, (counts.get(e.choice_id) || 0) + 1);
    return Promise.resolve({ data: [...counts].map(([choice_id, count]) => ({ choice_id, count })), error: null });
  }
  if(name==="reserve_support_request"){const id=crypto.randomUUID();db.web_support_requests.push({id,user_id:args.p_user_id,kind:args.p_kind,message:args.p_message,status:"open",created_at:now()});persist();return Promise.resolve({data:id,error:null});}
  if(name==="record_story_ending"){const u=db.users.find(x=>x.id===args.p_user);if(!u)return Promise.resolve({data:false,error:null});const endings={...u.meta?.endings};endings[args.p_story]=[...new Set([...(endings[args.p_story]||[]),args.p_ending])];u.meta={...u.meta,endings};persist();return Promise.resolve({data:true,error:null});}
  if(name==="set_notification_pref"){
    const u=db.users.find(x=>x.id===args.p_user_id&&(!x.is_guest||args.p_key==="web_push_enabled"));
    if(!u||!["notifications_enabled","web_push_enabled","email_notifications_enabled"].includes(args.p_key)||typeof args.p_value!=="boolean"||!Number.isInteger(args.p_offset)||Math.abs(args.p_offset)>840)return Promise.resolve({data:false,error:null});
    u.meta={...u.meta,[args.p_key]:args.p_value,notification_offset:args.p_offset};
    if(args.p_value)for(const p of db.progresses)if(p.user_id===u.id&&p.completed&&!p.notified_at)p.notify_attempt_at=now();
    persist();return Promise.resolve({data:true,error:null});
  }
  if(name==="register_web_push"){
    const u=db.users.find(x=>x.id===args.p_user_id);
    const sub=db.push_subscriptions.find(x=>x.endpoint===args.p_endpoint);
    if(!u||typeof args.p_endpoint!=="string"||args.p_endpoint.length>2048||!/^[A-Za-z0-9_-]{87}$/.test(args.p_p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(args.p_auth)||!Number.isInteger(args.p_offset)||Math.abs(args.p_offset)>840)return Promise.resolve({data:false,error:null});
    if(sub&&sub.user_id!==u.id&&(sub.p256dh!==args.p_p256dh||sub.auth!==args.p_auth))return Promise.resolve({data:false,error:null});
    if(db.push_subscriptions.filter(x=>x.user_id===u.id&&x.enabled).length>=10&&!(sub&&sub.user_id===u.id&&sub.enabled))return Promise.resolve({data:false,error:null});
    const fields={user_id:u.id,endpoint:args.p_endpoint,p256dh:args.p_p256dh,auth:args.p_auth,enabled:true};
    if(sub)Object.assign(sub,fields);else db.push_subscriptions.push({id:crypto.randomUUID(),created_at:now(),...fields});
    return rpc("set_notification_pref",{p_user_id:u.id,p_key:"web_push_enabled",p_value:true,p_offset:args.p_offset});
  }
  if(name==="grant_verified_referral"){const u=db.users.find(x=>x.id===args.p_user_id&&!x.is_guest);const ref=db.users.find(x=>x.id===u?.referred_by&&!x.is_guest&&x.id!==u?.id);if(!u||!ref||db.referral_rewards.some(x=>x.referred_user_id===u.id)||args.p_amount<=0)return Promise.resolve({data:false,error:null});db.referral_rewards.push({referred_user_id:u.id,referrer_id:ref.id});ref.skip_credits+=args.p_amount;persist();return Promise.resolve({data:true,error:null});}
  if (name === "claim_chapter_notice") {
    const row=db.progresses.find(p=>p.id===args.p_progress_id&&p.completed&&!p.notified_at&&(!p.notify_attempt_at||Date.parse(p.notify_attempt_at)<=Date.now()));
    if(!row)return Promise.resolve({data:false,error:null});
    row.notify_attempt_at=new Date(Date.now()+300000).toISOString();persist();return Promise.resolve({data:true,error:null});
  }
  if (name === "reset_reader_progress") {
    const user=db.users.find(u=>u.id===args.p_user_id);if(!user)return Promise.resolve({data:false,error:null});
    const days=db.days.filter(d=>d.story_id===args.p_story_id&&d.status==="published");
    const progress=db.progresses.filter(p=>p.user_id===user.id&&p.story_id===args.p_story_id);
    if(args.p_day_id){const latest=Math.max(0,...progress.map(p=>days.find(d=>d.id===p.day_id)?.day_number||0));if(!days.some(d=>d.id===args.p_day_id&&d.day_number===latest))return Promise.resolve({data:false,error:null});}
    for(const d of days){if(d.day_number<=1)continue;
      const prev=progress.find(p=>p.completed&&days.some(x=>x.id===p.day_id&&x.day_number===d.day_number-1));
      const opened=progress.some(p=>p.day_id===d.id)||(prev?.completed_at&&Date.parse(prev.completed_at)+Number(d.meta?.wait_hours??args.p_wait_hours)*3600000<=Date.now()&&(!d.unlock_at||Date.parse(d.unlock_at)<=Date.now()));
      if(opened&&!db.purchases.some(p=>p.user_id===user.id&&p.story_id===d.story_id&&(p.product==="season_pass"||p.day_number===d.day_number)))db.purchases.push({id:crypto.randomUUID(),user_id:user.id,story_id:d.story_id,product:"skip_day",day_number:d.day_number,stars:0,source:"gift",telegram_charge_id:null,created_at:now()});
    }
    db.progresses=db.progresses.filter(p=>!(p.user_id===user.id&&p.story_id===args.p_story_id&&(!args.p_day_id||p.day_id===args.p_day_id)));persist();return Promise.resolve({data:true,error:null});
  }
  if (name === "redeem_credit_atomic") {
    const u = db.users.find(x => x.id === args.p_user_id);
    const day = db.days.find(x => x.story_id === args.p_story_id && x.day_number === args.p_day_number && x.status === "published");
    const already = db.purchases.some(x => x.user_id === args.p_user_id && x.story_id === args.p_story_id && (x.product === "season_pass" || x.day_number === args.p_day_number));
    if (!u || !day || already || !u.skip_credits || db.progresses.some(x => x.user_id === u.id && x.day_id === day.id)) return Promise.resolve({ data: false, error: null });
    u.skip_credits -= 1;
    db.purchases.push({id: crypto.randomUUID(), user_id: u.id, story_id: args.p_story_id, product: "skip_day", day_number: args.p_day_number, stars: 0, source: "credit", telegram_charge_id: null, created_at: now()});
    persist();
    return Promise.resolve({ data: true, error: null });
  }
  if (name === "consume_skip_credit") {
    const u = db.users.find(x => x.id === args.p_user_id);
    if (u && u.skip_credits > 0) {
      u.skip_credits -= 1;
      persist();
      return Promise.resolve({ data: true, error: null });
    }
    return Promise.resolve({ data: false, error: null });
  }
  if (name === "grant_skip_credit") {
    const u = db.users.find(x => x.id === args.p_user_id);
    if (u) u.skip_credits = (u.skip_credits || 0) + (args.p_amount || 0);
    persist();
    return Promise.resolve({ data: null, error: null });
  }
  return Promise.resolve({ data: null, error: { message: `function ${name} not found` } });
}

export function createLocalClient() {
  return {
    from: (table: string) => new Query(table),
    rpc,
  };
}
