import { normalizeName, splitTerms, isEmptyName, recognizeName } from "./names.js";
export { recognizeName, isEmptyName };
import { POLICY } from "./policy.js";
import { RULES, TUNING } from "./rules.js";
// Browser port of bot/prikorm/meal_service.py. No Telegram, network or storage calls.
export const PLANNER_VERSION = "methodology-v2.5.2";
// Disposable projections never migrate plans or recursively build more projections.
const projections = new WeakSet();
const previews = new WeakMap();
const forecastCache = new WeakMap();
function forecastMemo(s) {
  const cache = forecastCache.get(s);
  if (cache && cache.length !== s.diary.length) {
    cache.length = s.diary.length;
    cache.known.clear();
    cache.foods.clear();
  }
  return cache;
}
export const CONSENT_VERSION = "pwa-v2-2026-11-27.1";
export const NOTICE =
  "Методика прикорма разработана с учётом консультации педиатра. Приложение помогает планировать питание здорового ребёнка с учётом его возраста, навыков и индивидуальной переносимости продуктов. При заболеваниях, аллергии или особенностях развития необходимы индивидуальные рекомендации врача.";
export const norm = normalizeName;
export const split = splitTerms;
export const today = (zone = "Europe/Moscow", now = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
};
export function addDays(day, n) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function validDate(s) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s + "T12:00Z")) &&
    new Date(s + "T12:00Z").toISOString().startsWith(s)
  );
}
export function months(born, day) {
  if (!validDate(born) || !validDate(day)) return -1;
  const [y, m, d] = day.split("-").map(Number),
    [by, bm, bd] = born.split("-").map(Number);
  return (y - by) * 12 + m - bm - (d < bd ? 1 : 0);
}
// Each boundary is calculated from the original anchor, including after a short month.
export function addMonths(day, count) {
  const date = new Date(day + "T12:00Z");
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + count);
  const lastDay = new Date(date);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(originalDay, lastDay.getUTCDate()));
  return date.toISOString().slice(0, 10);
}
export function feedingAnchor(s, date) {
  return [s.profile?.feeding_started_on, s.profile?.feeding_start_date].find(validDate) ||
    s.diary.filter(actuallyAte).map(row => row.day).sort()[0] || date;
}
export function feedingMonth(anchor, date) {
  const offset = Math.max(0, months(anchor, date));
  return date >= addMonths(anchor, offset + 1) ? offset + 1 : offset;
}
export function periodEnd(s, period, date = period.start) {
  const anchor = feedingAnchor(s, period.anchor_pending ? date : period.start);
  return addMonths(anchor, feedingMonth(anchor, date) + 1);
}
function migrateCalendar(s) {
  if (s.calendar_months || !validDate(s.profile?.born)) return;
  const anchor = feedingAnchor(s, "");
  if (!anchor) return;
  const occupied = new Set();
  for (const period of [...s.periods].sort((a,b) => a.start.localeCompare(b.start))) {
    if (period.anchor_pending) continue;
    const min = feedingMonth(anchor, period.start);
    const next = addMonths(anchor, min + 1);
    const start = next <= addDays(period.start, 14) ? next : addMonths(anchor, min);
    if (occupied.has(start)) continue;
    occupied.add(start);
    if (period.start !== start) {
      if (s.draft?.type === "replace" && s.draft.start === period.start) s.draft.start = start;
      period.start = start;
    }
  }
  s.calendar_months = true;
}

export function emptyState() {
  return {
    schema: 2,
    profile: null,
    periods: [],
    menus: {},
    diary: [],
    decisions: {},
    draft: null,
    changes: [],
    ui: {},
  };
}
export function libraryIndex(lib) {
  return new Map([...lib.foods, ...lib.recipes].map((i) => [i.id, i]));
}
export function resolve(lib, text) {
  const r = recognizeName(lib, text);
  return r.status === "resolved" || r.matches.length > 1 ? r.matches : [];
}
export function constraintMatch(lib, text) {
  if (isEmptyName(text)) return {status:"empty",foods:[],suggestions:[]};
  const q=norm(text), groupAliases={"молочные продукты":"молочные","молочное":"молочные","крупы":"крупы и злаки","орехи":"орехи и семена","рыба":"рыба и морепродукты","рыбы":"рыба и морепродукты","рыбу":"рыба и морепродукты","яиц":"яйца","орехов":"орехи и семена","молочных продуктов":"молочные","мясо":"мясо и птица","яйца":"яйца"},group=groupAliases[q]||q;
  const category=lib.foods.filter(f=>norm(f.category)===group||allergenGroups(f).some(g=>norm(g)===group||(group==="молочные"&&norm(g)==="молоко")));
  if(category.length)return {status:"resolved",foods:category,suggestions:[]};
  const r=recognizeName(lib,text,{foodsOnly:true});
  return {...r,foods:r.status==="resolved"?r.matches:[]};
}
export function profileNameIssues(lib, profile, state=null) {
 const result=[];
 for(const field of ["excluded_names","unavailable_foods","introduced_names"])
  for(const [index,term] of (profile?.[field]||[]).entries()){
   const r=field==="introduced_names"?recognizeName(lib,term,{foodsOnly:true}):constraintMatch(lib,term);
   if(!["resolved","empty"].includes(r.status))result.push({field,index,term,status:r.status,suggestions:r.suggestions,blocking:field!=="introduced_names"});
  }
 for(const [index,row] of (state?.unknown_reactions||[]).entries())if(!row.resolvedID){
   const r=recognizeName(lib,row.term,{foodsOnly:true});result.push({field:"unknown_reactions",index,term:row.term,status:r.status,suggestions:r.suggestions,blocking:true});
 }
 return result;
}
export function reconcileProfile(lib,s,date=today(s.profile?.zone)) {
 const approvals=new Map();
 for(const p of s.periods)if(!p.month_plan&&!p.ids.length&&(p.anchor_pending||periodEnd(s, p)>date)){
   if(p.accepted)approvals.set(p,new Set(p.initial_ids||[]));p.accepted=false;
 }
 refreshPeriods(lib,s,date);
 for(const [p,agreed] of approvals)if(p.ids.every(id=>agreed.has(id)))p.accepted=true;
 return currentPeriod(lib,s,date);
}
export function upgradeNames(lib,s,date=today(s.profile?.zone)) {
 if(s.profile&&s.name_resolution_version!==1){
   for(const field of ["excluded_names","unavailable_foods","introduced_names"])if(Object.hasOwn(s.profile,field)&&!Array.isArray(s.profile[field])){
     s.original_name_fields ||= {};s.original_name_fields[field]=structuredClone(s.profile[field]??null);
     s.profile[field]=s.profile[field]==null?[]:split(typeof s.profile[field]==="string"?s.profile[field]:JSON.stringify(s.profile[field]));
   }
   upgradePlanning(lib,s,date);
   reconcileProfile(lib,s,date);s.name_resolution_version=1;
 }
 return s;
}
export function ingredients(lib, key) {
  const r = lib.recipes.find((r) => r.id === key);
  return r
    ? r.ingredients.map((i) => i.food_id)
    : lib.foods.some((f) => f.id === key)
      ? [key]
      : [];
}
export function migrate(input) {
  const s = structuredClone(input || emptyState());
  if (s.schema === 2) return s;
  if (s.schema !== 1)
    throw Error(
      "Неизвестная версия данных. Сохраните копию и обратитесь к разработчику.",
    );
  s.schema = 2;
  s.migration = { from: 1, at: new Date().toISOString() };
  if (s.profile) {
    s.profile.app_started_at ||= today(s.profile.zone);
    s.profile.feeding_started_on ||= s.profile.feeding_start_date || null;
    s.profile.start_date_known = Boolean(s.profile.feeding_started_on);
    s.profile.start_date_uncertain_legacy =
      !s.profile.feeding_started_on &&
      s.diary.some((r) => r.status === "offered");
  }
  // V1 "Ввели" did not distinguish offering from eating. Preserve the original evidence as unconfirmed.
  for (const r of s.diary)
    if (r.status === "offered") {
      r.consumption_unknown = true;
      r.legacy_status = "offered";
    }
  for (const p of s.periods) {
    p.legacy_ids = [...p.ids];
    p.ids = p.ids.filter((id) => !/^R\d+$/.test(id));
    p.anchor_pending = !s.profile?.started && !s.profile?.feeding_started_on;
  }
  s.changes.push({ action: "migration_v2", at: new Date().toISOString() });
  return s;
}
export const stage = (f) => f.stage ?? RULES.stages[f.id] ?? 99;
export const allergenGroups = (f) => [
  ...new Set([
    ...(RULES.allergen_groups[f.id] || []),
    ...(f.allergen ? [f.allergen] : []),
  ]),
];
const noReaction = row =>
  !row.symptom_codes?.length && ["-", "нет реакции", ""].includes(norm(row.reaction ?? "-"));
const actuallyAte = row =>
  ["eaten", "offered"].includes(row.status) && !row.consumption_unknown;

export const doctorOutcomes = {
  continue: "Продолжить знакомство с текущего этапа, засчитав предыдущую пробу",
  repeat: "Повторить последний день знакомства",
  restart: "Начать знакомство заново",
  deferred: "Отложить продукт",
  excluded: "Исключить продукт",
};

export function reactionReviewsForRow(s, row) {
  return (s.changes || []).filter(change => change.action === "doctor_review" && change.row_ids?.includes(row.id));
}

function progressFromRows(s, rows, id, required, reviews = s.changes || []) {
  const credited = new Map(), repeated = new Set();
  let restart = null;
  for (const change of reviews) {
    if (change.action !== "doctor_review" || change.food_id !== id) continue;
    if (change.outcome === "continue") change.row_ids.forEach(rowID => credited.set(rowID, change.row_revisions?.[rowID] || 0));
    if (change.outcome === "repeat" && change.last_day) repeated.add(change.last_day);
    if (change.outcome === "restart") restart = change.last_day || change.day;
  }
  const dates = new Map();
  for (const row of rows) {
    if ((restart && row.day <= restart) || repeated.has(row.day)) continue;
    dates.set(row.day, (dates.get(row.day) ?? true) && (noReaction(row) || credited.get(row.id) === (row.reaction_revision || 0)));
  }
  return { ...introductionProgress(dates, required, s.methodology_v25_from), restarted: Boolean(restart) };
}

// Preserve prior explicit decisions. Older entries without a decision must be reviewed.
export function recoverReactionReviews(lib, s) {
  const foods = new Set(lib.foods.map(food => food.id));
  for (const row of s.diary) {
    if (!actuallyAte(row) || noReaction(row)) continue;
    for (const id of row.suspected?.length ? row.suspected : row.ingredients || []) {
      if (foods.has(id) && !Object.hasOwn(s.decisions, id)) s.decisions[id] = "pending";
    }
  }
  return s;
}

export function reviewIntroduction(lib, s, id, outcome, day = today(s.profile?.zone)) {
  if (!Object.hasOwn(doctorOutcomes, outcome) || !lib.foods.some(food => food.id === id) ||
      !["pending", "deferred", "excluded", "returned"].includes(s.decisions[id]) || !validDate(day))
    throw Error("Выберите продукт на проверке и решение врача.");
  const rows = s.diary.filter(row => actuallyAte(row) && row.day <= day && row.ingredients.includes(id));
  const last = rows.map(row => row.day).sort().at(-1) || null;
  // Only reactogenic records attributed to this product can be explicitly credited.
  const relevant = rows.filter(row => !noReaction(row) &&
    (!row.suspected?.length || row.suspected.includes(id)));
  if (s.decisions[id] === "returned" && !relevant.length) throw Error("Нет записи о реакции для этого продукта.");
  const rowIDs = relevant.map(row => row.id);
  const revisions = Object.fromEntries(relevant.map(row => [row.id, row.reaction_revision || 0]));
  s.changes.push({action:"doctor_review", at:new Date().toISOString(), food_id:id,
    outcome, day, last_day:last, row_ids:rowIDs, row_revisions:revisions});
  s.decisions[id] = ["deferred", "excluded"].includes(outcome) ? outcome : "returned";
  refreshPeriods(lib, s, day);
}
const declaredCache = new WeakMap();
function declaredKnown(lib, profile) {
  if (!profile) return new Set();
  let profiles = declaredCache.get(lib);
  if (!profiles) {
    profiles = new WeakMap();
    declaredCache.set(lib, profiles);
  }
  const stamp = JSON.stringify(profile.introduced_names || []),
    old = profiles.get(profile);
  if (old?.stamp === stamp) return old.ids;
  const ids = new Set();
  for (const name of profile.introduced_names || []) {
    const r = recognizeName(lib,name,{foodsOnly:true});
    if (r.status === "resolved") ids.add(r.matches[0].id);
  }
  profiles.set(profile, { stamp, ids });
  return ids;
}
const mainAllergenLabels = new Map([
  ["рыба", "Рыба"], ["ракообразные/моллюски", "Морепродукты"],
  ["соя", "Соя"], ["пшеница/глютен", "Пшеница"], ["яйцо", "Яйца"],
  ["молоко", "Белок коровьего молока"], ["орехи", "Орехи"], ["арахис", "Арахис"],
].map(([key, label]) => [norm(key), label]));
export const mainAllergenGroups = (food) => allergenGroups(food).map(group => mainAllergenLabels.get(norm(group))).filter(Boolean);
export const introductionDays = (food) => mainAllergenGroups(food).length
  ? POLICY.introduction.allergen_days
  : POLICY.introduction.ordinary_days;

function introductionProgress(dates, required, cutoff) {
  let count = 0, legacyRun = 0, previous = null;
  let completed = false;
  for (const [date, tolerated] of [...dates].sort(([a], [b]) => a.localeCompare(b))) {
    if (!tolerated) {
      legacyRun = 0;
      previous = null;
      continue;
    }
    count++;
    if (cutoff && date < cutoff) {
      legacyRun = previous && addDays(previous, 1) === date ? legacyRun + 1 : 1;
      completed ||= legacyRun >= POLICY.introduction.days;
    } else {
      completed ||= count >= required;
    }
    previous = date;
  }
  return { completed, count: completed ? required : Math.min(count, required - 1) };
}

export function introduction(lib, s, id, asOf = today(s.profile?.zone)) {
  const f = lib.foods.find((f) => f.id === id);
  if (!f) return { status: "unknown", count: 0 };
  const rows = s.diary.filter(row => row.day <= asOf && actuallyAte(row) && row.ingredients.includes(id));
  const last = rows.map(row => row.day).sort().at(-1) || null;
  const total = introductionDays(f);
  const progress = progressFromRows(s, rows, id, total);
  const counts = {count:progress.count,total,last,factualDays:new Set(rows.map(row=>row.day)).size};
  if (s.decisions[id] === "excluded") return {status:"excluded",...counts};
  if (s.decisions[id] === "pending") return {status:"review",...counts};
  if (s.decisions[id] === "deferred") return {status:"deferred",...counts};
  if (blocked(lib, s).has(id)) {
    const groups = allergenGroups(f);
    const excluded = Object.entries(s.decisions).some(
      ([other, v]) =>
        v === "excluded" &&
        allergenGroups(
          lib.foods.find((x) => x.id === other) || { id: other },
        ).some((g) => groups.includes(g)),
    );
    const family = (s.profile?.excluded_names || []).some(term=>constraintMatch(lib,term).foods.some(item=>item.id===id));
    return { status: excluded || family ? "excluded" : "review", ...counts };
  }
  const declared = !progress.restarted && declaredKnown(lib, s.profile).has(id);
  if (declared || progress.completed)
    return { status: "introduced", ...counts, count:total, declared };
  const refused = s.diary
    .filter(
      (r) =>
        r.day <= asOf && r.status === "refused" && r.ingredients.includes(id),
    )
    .sort((a,b) => a.day.localeCompare(b.day))
    .at(-1);
  if (refused && addDays(refused.day, TUNING.refusal_retry_days) > asOf)
    return {
      status: "deferred",
      ...counts,
      retry: addDays(refused.day, TUNING.refusal_retry_days),
      last,
    };
  if (rows.length) return { status: "introducing", ...counts };
  return {
    status: s.periods.some((p) => p.ids.includes(id))
      ? "planned"
      : "not_introduced",
    count: 0,
    last,
  };
}
export function known(lib, s, asOf = today(s.profile?.zone)) {
  const cache = forecastMemo(s)?.known;
  if (cache?.has(asOf)) return new Set(cache.get(asOf));
  const set = new Set(declaredKnown(lib, s.profile));
  const evidence = new Map();
  const reviews = (s.changes || []).filter(change=>change.action==="doctor_review");
  for (const row of s.diary) {
    if (row.day > asOf || !actuallyAte(row)) continue;
    for (const id of row.ingredients) {
      if (!evidence.has(id)) evidence.set(id, []);
      evidence.get(id).push(row);
    }
  }
  const index = libraryIndex(lib);
  for (const [id, rows] of evidence) {
    const food = index.get(id);
    if (!food) continue;
    const progress = progressFromRows(s, rows, id, introductionDays(food),reviews);
    if (progress.restarted) set.delete(id);
    if (progress.completed) set.add(id);
  }
  for (const change of reviews)
    if (change.action === "doctor_review" && change.outcome === "restart" && !evidence.has(change.food_id))
      set.delete(change.food_id);
  const b = blocked(lib, s);
  for (const id of b) set.delete(id);
  if (cache) cache.set(asOf, new Set(set));
  return set;
}
const blockedCache = new WeakMap();
export function blocked(lib, s) {
  let states = blockedCache.get(lib);
  if (!states) { states = new WeakMap(); blockedCache.set(lib, states); }
  const stamp = JSON.stringify([s.profile?.excluded_names || [], s.profile?.unavailable_foods || [], s.decisions || {}, s.unknown_reactions||[]]),
    cached = states.get(s);
  if (cached?.stamp === stamp) return new Set(cached.ids);
  const ids = new Set(),
    groups = new Set();
  for (const term of s.profile?.excluded_names || []) {
    const r=constraintMatch(lib,term);
    if(!["resolved","empty"].includes(r.status))ids.add("__unresolved__");
    r.foods.forEach(f=>ids.add(f.id));
  }
  for(const term of s.profile?.unavailable_foods||[]){
    const r=constraintMatch(lib,term);if(!["resolved","empty"].includes(r.status))ids.add("__unresolved__");
  }
  if((s.unknown_reactions||[]).some(row=>!row.resolvedID))ids.add("__unresolved__");
  for (const [id, decision] of Object.entries(s.decisions || {})) {
    if (decision === "returned") {
      continue;
    }
    ids.add(id);
    const f = lib.foods.find((f) => f.id === id);
    if (f) allergenGroups(f).forEach((g) => groups.add(g));
  }
  for (const f of lib.foods)
    if (allergenGroups(f).some((g) => groups.has(g))) ids.add(f.id);
  states.set(s, { stamp, ids: new Set(ids) });
  return ids;
}
export function earlyStartRequired(profile, day) {
  const age = months(profile?.born, day);
  return age >= POLICY.readiness.minimum_months && age < POLICY.readiness.standard_months;
}
export function feedingAccess(profile, day) {
  const age = months(profile?.born, day);
  const { minimum_months, maximum_months, early_requires_doctor } = POLICY.readiness;
  if (!profile?.consent || !profile.active) return "profile";
  if (age < minimum_months) return "preparation";
  if (age > maximum_months) return "outside";
  if (early_requires_doctor && earlyStartRequired(profile, day) &&
      profile.early_doctor_confirmed !== true) return "agreement";
  return profile.ready === true ? "ready" : "readiness";
}

export function confirmEarlyStart(lib, s, answer, date = today(s.profile?.zone)) {
  if (typeof answer !== "boolean" || !s.profile?.consent || !earlyStartRequired(s.profile, date))
    throw Error("Подтверждение доступно для профиля ребёнка 4–5 месяцев.");
  if (s.profile.early_doctor_confirmed !== answer) {
    s.profile.early_doctor_confirmed = answer;
    s.changes.push({ action: "early_start_answer", answer, at: new Date().toISOString() });
  }
  if (s.ui.settingsDraft) s.ui.settingsDraft.early = answer ? "yes" : "no";
  if (answer) return openEarlyPlan(lib, s, date);

  for (const [day, menu] of Object.entries(s.menus))
    if (day >= date) s.menus[day] = menu.filter(m => m.status !== "pending");
  return null;
}

export function openEarlyPlan(lib, s, date) {
  if (!earlyStartRequired(s.profile, date) || !ready(s.profile, date)) return null;
  const period = currentPeriod(lib, s, date);
  const familiar = known(lib, s, date);
  const hasFamiliarMeal = lib.foods.some(food => familiar.has(food.id) && foodOK(lib, s, food.id, date));
  if (period && !period.ids.length) {
    const approved = [...(period.initial_ids || [])];
    if (approved.length) {
      // Restore only the originally selected goals after a blocked legacy projection.
      const end = addDays(periodEnd(s, period, period.anchor_pending ? date : period.start), -1);
      period.ids = approved.filter(id => !familiar.has(id) && foodOK(lib, s, id, end, true));
    } else if (!period.month_plan && (!period.accepted || !hasFamiliarMeal)) {
      period.accepted = false;
      refreshPeriods(lib, s, date);
    }
  }
  if (period && (period.ids.length || hasFamiliarMeal)) {
    period.accepted = true;
    if (!period.initial_ids?.length) period.initial_ids = [...period.ids];
    getMenu(lib, s, date);
  }
  return period;
}

export function ready(profile, day) {
  return feedingAccess(profile, day) === "ready";
}
export function reason(lib, s, day) {
  const p = s.profile;
  const access = feedingAccess(p, day);
  if (access === "profile")
    return "Заполните анкету, чтобы сохранить персональный план.";
  if (access === "preparation")
    return "До 4 полных месяцев прикорм не планируется. Пока можно подготовиться.";
  if (access === "outside") return "Эта библиотека рассчитана на возраст до 24 месяцев.";
  if (p.risk === "yes")
    return "В профиле указаны медицинские ограничения. Универсальный план новых продуктов не формируется; рекомендация о раннем старте их не отменяет.";
  if (blocked(lib, s).has("__unresolved__"))
    return "Уточните продукт: " + profileNameIssues(lib,p,s).filter(i=>i.blocking).map(i=>`«${i.term}»`).join(", ") + ". Его нельзя безопасно учесть автоматически.";
  if (access === "readiness")
    return "Готовность пока не подтверждена. Обсудите начало с педиатром.";
  if (access === "agreement")
    return "В 4–5 месяцев нужно подтвердить согласование раннего начала с педиатром.";

  if (p.risk === "unknown" || p.risk == null)
    return "В анкете не уточнены медицинские ограничения. Укажите ответ в настройках профиля.";

  return "С учётом ограничений безопасных вариантов пока нет. Нужна консультация педиатра; ограничения не отключаются.";
}
export function foodOK(lib, s, key, day, ingredient = false, allowNextStage = false) {
  if (s.periods?.some(p => p.excluded_ids?.includes(key) && day >= p.start && day < periodEnd(s,p))) return false;
  const cache = forecastMemo(s)?.foods;
  if (!cache) return evaluateFood(lib,s,key,day,ingredient,allowNextStage);
  const stamp = `${day}|${key}|${ingredient}|${allowNextStage}`;
  if (!cache.has(stamp)) cache.set(stamp,evaluateFood(lib,s,key,day,ingredient,allowNextStage));
  return cache.get(stamp);
}
function evaluateFood(lib, s, key, day, ingredient, allowNextStage) {
  const f = lib.foods.find((f) => f.id === key),
    p = s.profile;
  if (
    !f ||
    !ready(p, day) ||
    !["active_test", "approved_for_use"].includes(f.status)
  )
    return false;
  const b = blocked(lib, s);
  if (b.has(key) || b.has("__unresolved__")) return false;
  const age = months(p.born, day),
    n = norm(f.name),
    early =
      age < POLICY.readiness.standard_months &&
      age >= POLICY.early_age.minimum_months &&
      f[POLICY.early_age.source_permission_field] === true &&
      f.min_age != null &&
      (age >= f.min_age ||
        (f.min_age === POLICY.early_age.overridable_source_minimum &&
          stage(f) <= POLICY.readiness.standard_months));
  if (age < POLICY.readiness.standard_months && !early) return false;
  const dairy =
    ingredient &&
    n === "коровье молоко" &&
    age >= 6 &&
    f.safety?.includes("в составе блюд возможно раньше");
  if ((f.min_age == null || age < f.min_age) && !early && !dairy) return false;
  if (!ingredient && f.category === "Жиры") return false;
  if (!ingredient && age < 12 && n === "коровье молоко") return false;
  if (age < 12 && /^(фруктовый сок|сок из )/.test(n)) return false;
  if (age < 24 && (/^(грибы|шампиньоны|вешенки|лисички)$/.test(n) || f.high_risk_preserves)) return false;
  if (f.unpasteurized || f.unsafe_preserves) return false;
  if (
    ["соль", "сахар", "соль добавленная", "сахар добавленный"].includes(n) ||
    (n === "мед" && (age < 12 || !ingredient))
  )
    return false;
  // Risk is separate from family preferences. Never assign a universal new-food plan to medical risk.
  const declared = declaredKnown(lib, p).has(key);
  const doctorAllergen =
    !!p.allergen_doctor_confirmed &&
    (p.doctor_allergen_foods || []).includes(key);
  if (
    POLICY.allergens.doctor_required_for.some((flag) => p[flag]) &&
    allergenGroups(f).length &&
    !known(lib, s, day).has(key) &&
    !doctorAllergen &&
    s.decisions[key] !== "returned"
  )
    return false;

  if (
    p.risk !== "no" &&
    !doctorAllergen &&
    !declared &&
    !s.diary.some(
      (r) =>
        ["eaten", "offered"].includes(r.status) &&
        !r.consumption_unknown &&
        r.ingredients.includes(key) &&
        noReaction(r),
    ) &&
    s.decisions[key] !== "returned"
  )
    return false;
  if ((p.unavailable_foods || []).some((v) => constraintMatch(lib,v).foods.some(f=>f.id===key))) return false;
  return introductionWithoutRecursion(s, key, day) !== "deferred";
}
function introductionWithoutRecursion(s, id, day) {
  const r = s.diary
    .filter(
      (r) =>
        r.day <= day && r.status === "refused" && r.ingredients.includes(id),
    )
    .sort((a,b) => a.day.localeCompare(b.day))
    .at(-1);
  return r && addDays(r.day, TUNING.refusal_retry_days) > day
    ? "deferred"
    : "ok";
}
const skills = { puree: 0, soft_lumps: 1, soft_pieces: 2, family: 3 };
export function recipeOK(lib, s, key, day, daily = false) {
  const r = lib.recipes.find((r) => r.id === key);
  if (
    !r ||
    !["active_test", "approved_for_use"].includes(r.status) ||
    months(s.profile?.born, day) < r.min_age ||
    (skills[s.profile?.skills_confirmed ? s.profile.food_skill : "puree"] ?? 0) < (skills[r.texture] ?? 99) ||
    !r.how?.trim() || !r.form?.trim() ||
    !r.ingredients.length
  )
    return false;
  if (!r.ingredients.every((i) => foodOK(lib, s, i.food_id, day, true)))
    return false;
  const k = known(lib, s, day),
    fresh = ingredients(lib, key).filter((id) => !k.has(id));
  if (daily && fresh.length > 1) return false;
  if (
    daily &&
    fresh.some(
      (id) => allergenGroups(lib.foods.find((f) => f.id === id)).length,
    )
  )
    return false; // First allergen exposure stays a separate component.
  return true;
}
export function eligible(lib, s, item, day, daily = false) {
  return item.ingredients
    ? recipeOK(lib, s, item.id, day, daily)
    : planFoodOK(lib, s, item.id, day);
}
export function feedingDays(s, day) {
  const start =
    s.profile?.feeding_started_on ||
    s.profile?.feeding_start_date ||
    s.profile?.calendar_started_on;
  return start
    ? Math.max(
        0,
        Math.floor((Date.parse(day) - Date.parse(start)) / 86400000) + 1,
      )
    : 0;
}
export function feedingExperience(p, day) {
  const start = p.feeding_started_on || p.feeding_start_date;
  return p.started_in_app
    ? Math.max(0, (p.actual_feeding_days || 1) - 1)
    : start
      ? Math.max(
          0,
          Math.floor((Date.parse(day) - Date.parse(start)) / 86400000),
        )
      : p.started
        ? POLICY.meals.unknown_prior_experience_days
        : 0;
}
export function slots(p, day) {
  const age = months(p.born, day);
  if (age < POLICY.readiness.minimum_months || age > POLICY.readiness.maximum_months) return [];
  const experience = feedingExperience(p, day);
  const ceiling = experience < 30 || age < 9 ? 1 :
    age === 9 || experience < 45 || !p.skills_confirmed ? 2 : age <= 12 ? 3 : 4;
  const count = Math.min(ceiling, p.meal_count || ceiling);
  return ["Завтрак", "Обед", "Ужин", "Перекус"].slice(0, count);
}
export function priorityFoodIds(lib, s, day) {
  const age = months(s.profile.born, day),
    k = known(lib, s, day),
    result = [];
  for (const group of POLICY.priority_groups)
    for (const item of group.items) {
      const candidates = item.names
        .map((n) => lib.foods.find((f) => norm(f.name) === norm(n)))
        .filter(Boolean);
      if (item.representative) {
        if (candidates.some((f) => k.has(f.id))) continue;
        const pick = candidates.find(
          (f) => !k.has(f.id) && planFoodOK(lib, s, f.id, day, true),
        );
        if (pick) result.push(pick.id);
      } else result.push(...candidates.map((f) => f.id));
    }
  return result;
}
export function planFoodOK(lib, s, key, day, ingredient = false) {
  // Stage is an ordering hint; actual food permission is checked on each feeding date.
  return foodOK(lib, s, key, day, ingredient);
}
// Assessment is informational. It never writes a feeding or introduces an ingredient.
export function assessPreparedLabel(lib, s, day, mainID, minimumAge, selected) {
  const age = months(s.profile?.born, day);
  const familiar = known(lib, s, day);
  const exclusions = blocked(lib, s);
  const foodByName = new Map(lib.foods.map(food => [food.name, food]));
  const result = { ageMatches: Number.isInteger(minimumAge) && minimumAge >= 4 && age >= minimumAge,
    restricted: [], unfamiliar: [], allergens: [], derivatives: [] };
  for (const entry of POLICY.prepared_label.filter(item => selected.includes(item.name))) {
    const food = foodByName.get(entry.food);
    if (food?.id === mainID) continue;
    if (entry.kind === "restricted") {
      if (age < entry.minimum_age) result.restricted.push(entry.name);
      continue;
    }
    if (food && (exclusions.has(food.id) ||
        (s.profile?.unavailable_foods || []).some(name => constraintMatch(lib, name).foods.some(item => item.id === food.id)))) {
      result.restricted.push(entry.name);
    } else if (entry.kind === "derivative") {
      result.derivatives.push(entry.name);
    } else if (!food || !familiar.has(food.id)) {
      result[entry.kind === "allergen" ? "allergens" : "unfamiliar"].push(entry.name);
    }
  }
  return result;
}

export function rankFoods(lib, s, foods, day) {
  const priority = priorityFoodIds(lib, s, day),
    prior = s.periods.filter((p) => p.start < day).at(-1),
    carry = new Set(prior?.ids || []);
  const lastCategory = s.diary.filter(row => row.day < day && row.status === "eaten")
    .sort((a, b) => b.day.localeCompare(a.day))
    .flatMap(row => (row.newIDs || []).map(id => lib.foods.find(food => food.id === id)?.category))
    .find(Boolean);
  const fallback = (f) =>
    priority.includes(f.id)
      ? priority.indexOf(f.id)
      : priority.length + stage(f) * 10 + (carry.has(f.id) ? -5 : 0) +
        (f.category === lastCategory ? 12 : 0);
  return [...foods].sort((a, b) => fallback(a) - fallback(b));
}
export function verifiedAllergenProtocol(group) {
  const entry = POLICY.allergens.verified_protocols?.[group];
  return entry?.review_status === "approved" &&
    validDate(entry.reviewed_at) &&
    typeof entry.review_version === "string" &&
    entry.review_version.trim() &&
    /^https:\/\//.test(entry.source_url || "")
    ? entry
    : null;
}
export function reviewedRepeatPriority(lib, s, food, day) {
  let priority = 0;
  for (const group of allergenGroups(food)) {
    const protocol = verifiedAllergenProtocol(group);
    if (
      !Number.isInteger(protocol?.return_after_days) ||
      protocol.return_after_days < 1
    )
      continue;
    const last = s.diary
      .filter(
        (r) =>
          r.day < day &&
          r.status === "eaten" &&
          r.ingredients.some((id) =>
            allergenGroups(
              lib.foods.find((f) => f.id === id) || { id },
            ).includes(group),
          ),
      )
      .map((r) => r.day)
      .sort()
      .at(-1);
    const gap = last
      ? Math.floor((Date.parse(day) - Date.parse(last)) / 86400000)
      : protocol.return_after_days;
    priority = Math.max(
      priority,
      gap >= protocol.return_after_days
        ? gap - protocol.return_after_days + 1
        : 0,
    );
  }
  return priority;
}
export function portionGuidance(lib, s, day, meal) {
  const age = months(s.profile.born, day),
    ids = meal.ingredients || [],
    newIds = meal.newIDs || [],
    allergen = newIds.some(
      (id) =>
        allergenGroups(lib.foods.find((f) => f.id === id) || { id }).length,
    ),
    experience = feedingExperience(s.profile, day);
  const band = POLICY.portions.bands.find(
    (b) => age >= b.min && age < b.max_exclusive,
  );
  let mealText =
    age < POLICY.readiness.standard_months
      ? POLICY.portions.early
      : experience === 0 && !allergen
        ? POLICY.portions.start
        : experience < POLICY.meals.ramp_days[0]
          ? POLICY.portions.first_steps
          : band?.text || "Индивидуальный ориентир требует уточнения";
  if (allergen && experience === 0)
    mealText =
      "Стартовый объём нового аллергена не задан. Общие объёмы приёма не являются дозировкой аллергена.";
  const allergenIds = newIds.filter(
    (id) => allergenGroups(lib.foods.find((f) => f.id === id) || { id }).length,
  );
  const newGroups = [
    ...new Set(
      allergenIds.flatMap((id) =>
        allergenGroups(lib.foods.find((f) => f.id === id)),
      ),
    ),
  ];
  const protocol =
    allergenIds.length === 1 && newGroups.length === 1
      ? verifiedAllergenProtocol(newGroups[0])
      : null;
  const verifiedText = protocol?.initial_amount_text
    ? `Указанный аллерген (${newGroups[0]}): ${protocol.initial_amount_text}. ${protocol.observation_text || "Время наблюдения отдельно не задано."} Источник: ${protocol.source_url}`
    : null;
  if (verifiedText && experience === 0)
    mealText =
      "Стартовое количество указано отдельно для конкретного аллергена. Объём приёма не является фактически съеденным количеством.";
  const ordinaryFirst = newIds.some(
    (id) =>
      !allergenGroups(lib.foods.find((f) => f.id === id) || { id }).length &&
      !s.diary.some(
        (r) =>
          r.day < day && r.status === "eaten" && r.ingredients.includes(id),
      ),
  );
  return {
    meal: mealText,
    new_product:
      age >= POLICY.readiness.standard_months && ordinaryFirst && !allergen
        ? POLICY.portions.ordinary_new_start
        : null,
    allergen: allergen ? verifiedText || POLICY.allergens.initial_notice : null,
    scope: POLICY.portions.scope,
    status: POLICY.portions.status,
    source: POLICY.portions.source,
  };
}
export function textureSuggestion(p, day) {
  if (!p.ready) return null;
  const age = months(p.born, day),
    target = POLICY.textures.find((t) => age >= t.min && age <= t.max),
    scores = { puree: 0, soft_lumps: 1, soft_pieces: 2, family: 3 };
  return target && (scores[p.food_skill] ?? 0) < scores[target.skill]
    ? target
    : null;
}
function uniqueCategories(lib, ids) {
  return new Set(
    ids
      .map((id) => lib.foods.find((f) => f.id === id)?.category)
      .filter(Boolean),
  );
}
function componentSnapshot(lib, parts) {
  const ids = [...new Set(parts.flatMap((f) => ingredients(lib, f.id)))];
  return {
    ...structuredClone(parts[0]),
    name: parts.map((p) => p.name).join(" + "),
    components: structuredClone(parts),
    ingredient_ids: ids,
  };
}
// A viewed forecast is disposable. Persist only the goals selected by the family.
export function saveMonth(lib, s, start, ids, now = today(s.profile.zone)) {
  const anchor = feedingAnchor(s, now);
  const index = feedingMonth(anchor, start);
  const existing = s.periods.find(p => p.start === start);
  if (!validDate(start) || start >= addMonths(s.profile.born,24) ||
      (!existing?.anchor_pending && (start !== addMonths(anchor,index) || addMonths(anchor,index+1) <= now)) ||
      !ready(s.profile, start > now ? start : now))
    throw Error("Проверьте даты и готовность к прикорму.");
  const end = addDays([addMonths(anchor,index+1),addMonths(s.profile.born,24)].sort()[0],-1);
  const goals = [...new Set(ids)].filter(id => planFoodOK(lib,s,id,end,true));
  const period = existing || {start, ids:[], accepted:false, revision:0, anchor_pending:false};
  if (!existing) {
    s.periods.push(period);
    s.periods.sort((a,b)=>a.start.localeCompare(b.start));
  }
  if (!existing || (start > now && !period.month_plan)) {
    period.ids = goals;
    period.initial_ids = [...goals];
  }
  period.month_plan = true;
  period.planning_version = PLANNER_VERSION;
  if (start > now) {
    period.month_index = index;
    // Force a projection against real history when this period begins.
    period.projected_from = now;
  }
  return period;
}

function alignSavedMonths(s, anchor) {
  for (const p of s.periods) {
    if (!Number.isInteger(p.month_index)) continue;
    const start = addMonths(anchor,p.month_index);
    if (s.draft?.type === "replace" && s.draft.start === p.start) s.draft.start = start;
    p.start = start;
    p.anchor_pending = false;
  }
}

export function createPeriod(lib, s, start = today(s.profile?.zone)) {
  if (!ready(s.profile, start)) return null;
  const requested = start;
  const existing = s.periods.find(
    (p) => p.start <= requested && periodEnd(s, p) > requested,
  );
  if (existing) {
    ensurePeriod(lib, s, existing, requested);
    return existing;
  }
  const anchor = feedingAnchor(s, start);
  start = addMonths(anchor, feedingMonth(anchor, start));
  const k = known(lib, s, requested),
    end = addDays(periodEnd(s, {start}), -1),
    foods = lib.foods.filter(
      (f) =>
        planFoodOK(lib, s, f.id, end, true) &&
        !(
          norm(f.name) === "коровье молоко" && months(s.profile.born, end) < 12
        ),
    );
  const ids = rankFoods(
    lib,
    s,
    foods.filter((f) => !k.has(f.id)),
    start,
  ).map((f) => f.id);
  if (
    !ids.length &&
    !lib.foods.some((f) => foodOK(lib, s, f.id, start, true) && k.has(f.id))
  )
    return null;
  const period = {
    start,
    ids,
    initial_ids: [...ids],
    accepted: false,
    revision: 0,
    anchor_pending: !s.profile.started && !s.profile.feeding_started_on,
  };
  s.periods.push(period);
  s.periods.sort((a,b)=>a.start.localeCompare(b.start));
  if (!projections.has(s)) {
    projectPeriod(lib, s, period, requested);
    period.initial_ids = [...period.ids];
  }
  return period;
}
// Select monthly goals from actual possible introduction events, not library size.
function projectPeriod(lib, s, period, from) {
  const start = period.anchor_pending ? from : (from > period.start ? from : period.start),
    end = addDays(periodEnd(s, period, period.anchor_pending ? start : period.start), -1);
  if (start > end) return;
  const copy = structuredClone(s),
    target = copy.periods.find((p) => p.start === period.start),
    k = known(lib, copy, start),
    omitted = new Set(period.omitted || []),
    agreed = period.accepted ? new Set([
      ...(period.ids || []), ...(period.initial_ids || []), ...(period.restricted_ids || []),
      ...lib.foods.filter(f => introduction(lib, s, f.id, start).status === "introducing").map(f => f.id),
    ]) : null,
    candidates = rankFoods(lib, copy, lib.foods.filter((f) =>
      (!agreed || agreed.has(f.id)) && !k.has(f.id) && !omitted.has(f.id) && planFoodOK(lib, copy, f.id, end, true) &&
      !(norm(f.name) === "коровье молоко" && months(copy.profile.born, end) < 12)
    ), start).map((f) => f.id);
  target.ids = candidates;
  target.accepted = true;
  target.planning_version = PLANNER_VERSION;
  projections.add(copy);
  const days = Math.floor((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  const forecast = candidates.length ? forecastMenus(lib, copy, start, days) : [],
    ids = [...new Set(forecast.flatMap((r) => r.meals
      .filter((m) => m.status === "pending")
      .flatMap((m) => m.newIDs)).filter((id) => !k.has(id)))];
  period.ids = ids;
  period.deferred_ids = candidates.filter((id) => !ids.includes(id));
  period.planning_version = PLANNER_VERSION;
  period.projected_from = start;
  delete period.planning_mode;
  period.initial_ids ||= [...ids];
}
function ensurePeriod(lib, s, period, from) {
  const planningDay = period.start > from ? period.start : from;
  if (projections.has(s) || period.planning_version === PLANNER_VERSION ||
      !ready(s.profile, planningDay)) return;
  const before = structuredClone(period);
  period.legacy_plans ||= [];
  period.legacy_plans.push({ ids: before.ids, initial_ids: before.initial_ids,
    accepted: before.accepted, revision: before.revision, planning_version: before.planning_version || "legacy" });
  period.accepted = false;
  projectPeriod(lib, s, period, from);
  period.initial_ids = [...new Set([
    ...(before.initial_ids || before.ids).filter((id) => known(lib, s, from).has(id)),
    ...period.ids,
  ])];
  period.accepted = before.accepted && (JSON.stringify(before.ids) === JSON.stringify(period.ids) || !before.ids.length && period.ids.every(id=>(before.initial_ids||[]).includes(id)));
  period.revision = (period.revision || 0) + 1;
  s.changes.push({ action: "migrate_cycle_plan", at: new Date().toISOString(),
    start: period.start, before: before.ids, after: [...period.ids] });
  for (const [date, menu] of Object.entries(s.menus))
    if (date >= from) s.menus[date] = menu.filter((m) => m.status !== "pending");
}
function recoverEarlyAgreement(s) {
  if (s.profile && s.profile.early_doctor_confirmed == null) {
    const recorded = s.changes?.filter(change =>
      change?.action === "early_start_answer" && typeof change.answer === "boolean").at(-1);
    if (recorded) s.profile.early_doctor_confirmed = recorded.answer;
  }
}
// Repair references, never merge two feedings. Unknown foods are stored as text.
function repairFoodLinks(lib,s) {
  let changed = false;
  for (const row of s.diary) {
    if (!row.unplanned || !row.name || !Array.isArray(row.ingredients) || row.consumption_unknown) continue;
    const terms = split(row.name);
    if (terms.length === 1 && row.ingredients.length === 1) continue;
    const foods = terms.map(term=>recognizeName(lib,term));
    const unique = [...new Set(row.ingredients)];
    for (const result of foods) {
      if (result.status !== "resolved" || result.method === "inflection") continue;
      const item = result.matches[0];
      if (item.ingredients || unique.includes(item.id)) continue;
      if (terms.length === 1 && unique.length) continue;
      unique.push(item.id);
      if (terms.length === 1) row.dish_id=item.id;
    }
    if (JSON.stringify(unique) !== JSON.stringify(row.ingredients)) {
      row.ingredients=unique;
      if (!noReaction(row) && !row.suspected?.length) row.suspected=[...unique];
      row.newIDs=unique.filter(id=>!known(lib,s,addDays(row.day,-1)).has(id));
      changed=true;
    }
  }
  for (const issue of s.unknown_reactions || []) {
    if (issue.resolvedID) continue;
    const result=recognizeName(lib,issue.term);
    if (result.status!=="resolved" || result.method==="inflection" || result.matches[0].ingredients) continue;
    const id=result.matches[0].id;
    issue.resolvedID=id;
    if (!["excluded","deferred"].includes(s.decisions[id])) s.decisions[id]="pending";
    changed=true;
  }
  return changed;
}

export function upgradePlanning(lib, s, from = today(s.profile?.zone)) {
  let repaired = repairFoodLinks(lib,s);
  for (const row of s.diary) {
    if (row.source_meal_id || row.source_day ||
        (/^\d{4}-\d{2}-\d{2}:/.test(row.token) && row.token !== row.day + ":" + row.slot)) {
      detachMeal(row);
      repaired = true;
    }
  }
  migrateCalendar(s);
  if (s.profile) alignSavedMonths(s,feedingAnchor(s,from));
  recoverEarlyAgreement(s);
  recoverReactionReviews(lib, s);
  if (repaired) reconcileDiary(lib, s, from);
  if (s.diary.length && !Object.hasOwn(s, "methodology_v25_from"))
    s.methodology_v25_from = from;
  for (const p of s.periods)
    if (p.anchor_pending || periodEnd(s, p) > from) ensurePeriod(lib, s, p, from);
  return s;
}
export function refreshPeriods(lib, s, from = today(s.profile?.zone)) {
  if (!ready(s.profile, from)) return;
  for (const p of s.periods) {
    if (periodEnd(s, p) <= from && !p.anchor_pending) continue;
    // Future months are projected sequentially by advanceForecast. Re-projecting
    // them from today in isolation would ignore all intervening introductions.
    if (p.month_plan && p.start > from) continue;
    const date = p.start > from ? p.start : from,
      end = addDays(periodEnd(s, p), -1),
      k = known(lib, s, date),
      omitted = new Set(p.omitted || []);
    const restricted = blocked(lib, s);
    p.restricted_ids = [
      ...new Set([
        ...(p.restricted_ids || []),
        ...p.ids.filter((id) => restricted.has(id)),
      ]),
    ];
    const ids = p.ids.filter(
      (id) => !k.has(id) && planFoodOK(lib, s, id, end, true),
    );
    for (const id of p.restricted_ids)
      if (
        !ids.includes(id) &&
        !k.has(id) &&
        !omitted.has(id) &&
        planFoodOK(lib, s, id, end, true)
      )
        ids.push(id);
    if (!p.accepted)
      for (const f of rankFoods(
        lib,
        s,
        lib.foods.filter(
          (f) =>
            !k.has(f.id) &&
            !omitted.has(f.id) &&
            planFoodOK(lib, s, f.id, end, true),
        ),
        date,
      ))
        if (!ids.includes(f.id)) ids.push(f.id);
    if (!projections.has(s)) {
      const projected = { ...p, ids };
      projectPeriod(lib, s, projected, date);
      ids.splice(0, ids.length, ...projected.ids);
      p.deferred_ids = projected.deferred_ids;
      p.planning_version = projected.planning_version;
      p.projected_from = projected.projected_from;
    }
    if (JSON.stringify(ids) !== JSON.stringify(p.ids)) {
      s.changes.push({
        at: new Date().toISOString(),
        action: "adapt_plan",
        start: p.start,
        before: p.ids,
        after: ids,
      });
      p.ids = ids;
      p.revision++;
    }
  }
  for (const [date, menu] of Object.entries(s.menus))
    if (date >= from)
      s.menus[date] = menu.filter((m) => m.status !== "pending");
}
export function currentPeriod(lib, s, day = today(s.profile?.zone)) {
  const pending = s.periods.find((p) => p.anchor_pending);
  if (pending) {
    if (ready(s.profile, day)) {
      ensurePeriod(lib, s, pending, day);
      return pending;
    }
    return null;
  }
  return createPeriod(lib, s, day);
}
export const feedingPauseReasons = ["Вакцинация", "Ребёнок плохо себя чувствует", "Пауза в прикорме"];

export function setFeedingPause(lib, s, date, reason, from = today(s.profile?.zone)) {
  if (!s.profile?.consent || !validDate(date) || date < from ||
      (reason && !feedingPauseReasons.includes(reason)))
    throw Error("Выберите допустимую дату и причину паузы.");
  s.feeding_pauses ||= {};
  if (reason) s.feeding_pauses[date] = reason;
  else {
    delete s.feeding_pauses[date];
    for (const period of s.periods) {
      if (!period.anchor_pending && periodEnd(s, period) <= from) continue;
      const approved = new Set(period.initial_ids || []);
      period.ids = [...new Set([...period.ids, ...(period.deferred_ids || []).filter(id => approved.has(id))])];
    }
  }
  refreshPeriods(lib, s, from);
}

export function nextIntroduction(lib, s, p, day) {
  if (s.feeding_pauses?.[day]) return [];
  const k = known(lib, s, day),
    pool = rankFoods(
      lib,
      s,
      p.ids
        .map((id) => lib.foods.find((f) => f.id === id))
        .filter(
          (f) => f && !k.has(f.id) && planFoodOK(lib, s, f.id, day, true),
        ),
      day,
    );
  const vegetableCarrier = lib.foods.some(food => k.has(food.id) &&
    food.category === "Овощи" && foodOK(lib, s, food.id, day));
  const offerable = pool.filter(food => food.category !== "Жиры" || vegetableCarrier);
  const active = offerable
    .filter((f) => introduction(lib, s, f.id, day).status === "introducing")
    .sort(
      (a, b) =>
        (introduction(lib,s,b.id,day).last || "").localeCompare(introduction(lib,s,a.id,day).last || "") ||
        introduction(lib, s, b.id, day).count -
        introduction(lib, s, a.id, day).count,
    );
  if (active.length) return [active[0]];
  const preferred = offerable.find(food => p.replacement_ids?.includes(food.id));
  return preferred ? [preferred] : offerable.slice(0, 1);
}
function introductionSteps(lib, s, day, ids, familiar) {
  return ids.filter(id => !familiar.has(id)).map(id => {
    const food = lib.foods.find(item => item.id === id);
    const progress = introduction(lib, s, id, day);
    return { id, day: progress.count + 1, total: introductionDays(food) };
  });
}
function snapshotItem(lib, item, extra = []) {
  const ids = [...new Set([...ingredients(lib, item.id), ...extra])];
  return { ...structuredClone(item), ingredient_ids: ids };
}
export function getMenu(lib, s, day = today(s.profile?.zone)) {
  const p = currentPeriod(lib, s, day);
  if (!p || !p.accepted) return [];
  // Cached cards are projections. Only a dated diary entry can complete a slot.
  const completed = [];
  for (const row of s.diary) {
    if (row.day !== day || !row.slot || row.slot === "-" || row.consumption_unknown) continue;
    const id = day + ":" + row.slot;
    if (completed.some(m => m.id === id)) continue;
    const saved = s.menus[day]?.find(m => m.id === id && m.entryID === row.id);
    if (saved && saved.status !== "pending") {
      completed.push(saved);
      continue;
    }
    completed.push({
      id, entryID: row.id, slot: row.slot, key: row.dish_id || "",
      name: row.dish || row.name,
      snapshot: row.snapshot || { name: row.name, category: "Дневник" },
      ingredients: row.ingredients, newIDs: row.newIDs || [],
      status: actuallyAte(row) ? "done" : row.status,
    });
  }
  if (!ready(s.profile, day)) return completed;
  const k = known(lib, s, day),
    before = known(lib, s, addDays(day, -1)),
    experience = feedingExperience(s.profile, day),
    daySlots = [...slots(s.profile, day)],
    results = [],
    used = new Set(completed.map((m) => m.key));
  for (const old of completed)
    if (!daySlots.includes(old.slot)) {
      const free = s.diary.some(r => r.id === old.entryID && r.unplanned) ? -1 : daySlots.findIndex(
        (slot) => !completed.some((m) => m.slot === slot),
      );
      if (free >= 0) daySlots[free] = old.slot;
      else daySlots.push(old.slot);
    }

  const exposures = [
    ...new Set(
      s.diary
        .filter((r) => r.day === day && r.status === "eaten")
        .flatMap((r) => r.ingredients)
        .filter((id) => !before.has(id)),
    ),
  ];
  let newFoods = nextIntroduction(lib, s, p, day);
  if (exposures.length) newFoods = newFoods.filter(food => exposures.includes(food.id));
  const recentRefusals = s.diary.filter(row => row.status === "refused" &&
    row.day <= day && addDays(row.day, TUNING.refusal_retry_days) > day);
  if (recentRefusals.some(row => row.ingredients.some(id => {
    const food = lib.foods.find(item => item.id === id);
    if (!food || !mainAllergenGroups(food).length) return false;
    const progress = introduction(lib, s, id, day);
    return progress.status === "deferred" && progress.last;
  }))) newFoods = [];
  const newIds = newFoods.map((f) => f.id);
  const freshAllergen = newFoods.some((f) => allergenGroups(f).length);
  const newSlot =
    daySlots.includes("Обед") &&
    newFoods.some((f) =>
      POLICY.meals.new_food_lunch_categories.includes(f.category),
    )
      ? "Обед"
      : daySlots.find((slot) => slot === POLICY.meals.new_food_default_slot) ||
        daySlots[0];
  const knownFoods = lib.foods.filter(
    (f) => k.has(f.id) && foodOK(lib, s, f.id, day),
  );
  const lastFoodDates = new Map(), lastDishDates = new Map(), lastCategoryDates = new Map();
  const index = libraryIndex(lib);
  const remember = (map, key, date) => {
    if (!map.has(key) || map.get(key) < date) map.set(key,date);
  };
  for (const row of s.diary) {
    if (row.day >= day || row.status !== "eaten") continue;
    remember(lastDishDates,row.dish_id,row.day);
    for (const id of row.ingredients) {
      remember(lastFoodDates,id,row.day);
      remember(lastCategoryDates,index.get(id)?.category,row.day);
    }
  }
  const last = id => lastFoodDates.get(id) || "0000";
  const lastDish = id => lastDishDates.get(id) || "0000";
  const categoryLast = category => lastCategoryDates.get(category) || "0000";
  const yesterday = addDays(day,-1);
  const repeatPriority = new Map();
  const repeat = id => {
    if (!repeatPriority.has(id)) repeatPriority.set(id,reviewedRepeatPriority(lib,s,index.get(id),day));
    return repeatPriority.get(id);
  };
  const recipePool = lib.recipes.filter(
    (r) =>
      r.category !== "Соусы" &&
      recipeOK(lib, s, r.id, day, true) &&
      ingredients(lib, r.id).every((id) => k.has(id) || newIds.includes(id)),
  );
  const weights = POLICY.diversity.weights;
  const oldestRegular = [...POLICY.diversity.regular_groups].sort((a, b) =>
    categoryLast(a).localeCompare(categoryLast(b)),
  );
  const usedCategories = () =>
    uniqueCategories(
      lib,
      results.flatMap((m) => m.ingredients),
    );
  for (const slot of daySlots) {
    const done = completed.find((m) => m.slot === slot);
    if (done) {
      results.push(done);
      continue;
    }
    let item, ids, snapshot;
    const recipeSlot = slot === "Перекус" ? "Полдник" : slot;
    const preferences = POLICY.meals.category_preferences[recipeSlot] || [],
      coverage = usedCategories();
    const matching = recipePool.filter(
      (r) =>
        r.meals.includes(recipeSlot.toLowerCase()) &&
        !used.has(r.id) &&
        ingredients(lib, r.id).every((id) => k.has(id) || slot === newSlot),
    );
    const recipeScore = (r) => {
      const cats = uniqueCategories(lib, ingredients(lib, r.id));
      const balancedGroups = [
        ["Овощи", "Фрукты и ягоды"],
        ["Мясо и птица", "Рыба и морепродукты", "Яйца", "Бобовые и соя"],
        ["Крупы и злаки"],
      ];
      let score = experience >= 30 && months(s.profile.born, day) >= 9
        ? balancedGroups.filter(group => group.some(category => cats.has(category))).length * 2
        : 0;
      for (let n = 0; n < preferences.length; n++)
        if (cats.has(preferences[n]))
          score += weights.slot_base - n * weights.slot_step;
      for (const group of POLICY.diversity.daily_preferred_groups)
        if (
          (
            POLICY.diversity.coverage_slots[
              group.length === 1 ? group[0] : "animal_protein"
            ] || [slot]
          ).includes(slot) &&
          !group.some((c) => coverage.has(c)) &&
          group.some((c) => cats.has(c))
        )
          score += weights.daily_coverage;
      const notCoveredRegular = oldestRegular.filter((c) => !coverage.has(c));
      const oldest = notCoveredRegular[0];
      if (oldest && cats.has(oldest)) score += weights.regular_category;
      if (
        ingredients(lib, r.id).some(
          (id) =>
            k.has(id) &&
            repeat(id) > 0,
        )
      )
        score += weights.regular_category;
      if (
        POLICY.diversity.avoid_consecutive_same_dish &&
        lastDish(r.id) === yesterday
      )
        score -= weights.same_dish_yesterday;
      return score;
    };
    const scores = new Map(matching.map(recipe => [recipe.id,recipeScore(recipe)]));
    const recency = new Map(matching.map(recipe => [recipe.id,ingredients(lib,recipe.id).map(last).sort()[0]]));
    matching.sort((a,b) => scores.get(b.id) - scores.get(a.id) ||
      recency.get(a.id).localeCompare(recency.get(b.id)) ||
      lastDish(a.id).localeCompare(lastDish(b.id)));
    if (matching.length) {
      const best = scores.get(matching[0].id);
      const scoreBest = matching.filter(recipe => scores.get(recipe.id) === best &&
        lastDish(recipe.id) === lastDish(matching[0].id));
      item =
        scoreBest[Math.floor(Date.parse(day) / 86400000) % scoreBest.length];
    }
    if (slot === newSlot && newFoods.length) {
      if (
        freshAllergen ||
        !item ||
        !ingredients(lib, item.id).some((id) => newIds.includes(id))
      ) {
        let parts = [...newFoods];
        if (parts.some((f) => f.category === "Жиры")) {
          const carrier = knownFoods.find(f => f.category === "Овощи" && !allergenGroups(f).length);
          if (!carrier) continue;
          parts.unshift(carrier);
        }
        if (
          !freshAllergen && months(s.profile.born, day) >= POLICY.readiness.standard_months &&
          parts.length === 1
        ) {
          const carrier = knownFoods
            .filter((f) => f.id !== parts[0].id)
            .sort(
              (a, b) =>
                Number(coverage.has(a.category)) -
                  Number(coverage.has(b.category)) ||
                last(a.id).localeCompare(last(b.id)),
            )[0];
          if (carrier) parts.push(carrier);
        }
        item = parts[0];
        snapshot = componentSnapshot(lib, parts);
        ids = snapshot.ingredient_ids;
      }
    }
    if (!item) {
      const parts = [];
      for (const group of POLICY.meals.simple_components[recipeSlot] || []) {
        const choices = knownFoods
          .filter(
            (f) =>
              group.includes(f.category) && !parts.some((p) => p.id === f.id),
          )
          .sort(
            (a, b) =>
              Number(used.has(a.id)) - Number(used.has(b.id)) ||
              last(a.id).localeCompare(last(b.id)),
          );
        if (choices[0]) parts.push(choices[0]);
      }
      if (!parts.length) {
        const choices = [...knownFoods].sort(
          (a, b) =>
            Number(used.has(a.id)) - Number(used.has(b.id)) ||
            last(a.id).localeCompare(last(b.id)),
        );
        if (choices[0]) parts.push(choices[0]);
      }
      if (!parts.length) continue;
      if (months(s.profile.born, day) < POLICY.readiness.standard_months)
        parts.splice(1);
      item = parts[0];
      snapshot = componentSnapshot(lib, parts);
      ids = snapshot.ingredient_ids;
    }
    ids ||= ingredients(lib, item.id);
    snapshot ||= snapshotItem(lib, item);
    // Repeat familiar allergens by recency, never with an invented medical frequency.
    if (
      slot === (daySlots.includes("Обед") ? "Обед" : "Завтрак") &&
      experience >= POLICY.introduction.first_month_days &&
      !freshAllergen
    ) {
      const sides = lib.foods
        .filter(
          (f) =>
            k.has(f.id) &&
            (allergenGroups(f).length ||
              POLICY.diversity.regular_groups.includes(f.category)) &&
            norm(f.name) !== "коровье молоко" &&
            foodOK(lib, s, f.id, day, true) &&
            !ids.includes(f.id),
        )
        .sort(
          (a, b) =>
            repeat(b.id) - repeat(a.id) ||
            Number(Boolean(mainAllergenGroups(b).length)) - Number(Boolean(mainAllergenGroups(a).length)) ||
            Number(
              new Set([...usedCategories(), ...uniqueCategories(lib, ids)]).has(
                a.category,
              ),
            ) -
              Number(
                new Set([
                  ...usedCategories(),
                  ...uniqueCategories(lib, ids),
                ]).has(b.category),
              ) ||
            categoryLast(a.category).localeCompare(categoryLast(b.category)) ||
            last(a.id).localeCompare(last(b.id)),
        );
      if (
        sides[0] &&
        (repeat(sides[0].id) > 0 ||
          categoryLast(sides[0].category) <
            [...uniqueCategories(lib, ids)].map(categoryLast).sort().at(-1))
      ) {
        snapshot = componentSnapshot(lib, [snapshot, sides[0]]);
        ids = [...new Set([...ids, sides[0].id])];
        snapshot.ingredient_ids = ids;
      }
    }
    used.add(item.id);
    results.push({
      id: `${day}:${slot}`,
      slot,
      key: item.id,
      name: snapshot.name,
      snapshot,
      ingredients: ids,
      newIDs: ids.filter((id) => !k.has(id)),
      status: "pending",
      policy_version: POLICY.version,
      introduction_steps: introductionSteps(lib, s, day, ids, k),
    });
  }
  s.menus[day] = applyMealOverrides(lib,s,day,results);
  return s.menus[day];
}
export function emergency(text) {
  const critical = /задых|не дыш|не может дыш|затруднен.*дых|затруднён.*дых|отек.*(язык|горл)|отёк.*(язык|горл)|потер.*созна|обморок|синеет|удуш|анафилак|свист.*дых|осипл|резк.*слаб|резк.*вял/i;
  const repeatedVomitingWithDeterioration = /рвот/i.test(text) &&
    /многократн|повторн|несколько раз/i.test(text) && /ухудш/i.test(text);
  return critical.test(text) || repeatedVomitingWithDeterioration;
}
export function detachMeal(row) {
  delete row.source_day;
  delete row.source_meal_id;
  row.token = crypto.randomUUID();
}

export function reconcileDiary(lib, s, now = today(s.profile.zone)) {
  const dates = [...new Set(s.diary.filter(actuallyAte).map(r => r.day))].sort();
  const p = s.profile;
  p.actual_feeding_days = dates.length;
  p.calendar_started_on = dates[0] || null;
  if (dates.length && !p.started && !p.feeding_started_on && !p.start_date_uncertain_legacy) {
    p.started = p.started_in_app = p.start_date_known = true;
    p.feeding_started_on = dates[0];
    for (const period of s.periods) {
      if (!period.anchor_pending) continue;
      period.start = dates[0];
      period.anchor_pending = false;
    }
  }
  if (p.started_in_app && p.feeding_started_on !== dates[0]) {
    const anchor = dates[0] || now;
    const previous = p.feeding_started_on;
    for (const period of s.periods) {
      period.start = addMonths(anchor, feedingMonth(previous, period.start));
      period.anchor_pending = !dates.length;
    }
    p.feeding_started_on = dates[0] || null;
    p.started = p.start_date_known = p.started_in_app = Boolean(dates.length);
  }
  alignSavedMonths(s,feedingAnchor(s,now));
  s.menus = {};
  refreshPeriods(lib, s, now);
}

export function deleteEntry(lib, s, id, now = today(s.profile.zone)) {
  const index = s.diary.findIndex(r => r.id === id);
  if (index < 0) throw Error("Запись не найдена");
  recoverReactionReviews(lib, s);
  const [row] = s.diary.splice(index, 1);
  const change = {action:"delete", id, at:new Date().toISOString()};
  if (!noReaction(row)) {
    const {day, ingredients, suspected, reaction, symptom_codes, reaction_revision} = row;
    change.history = {day, ingredients, suspected, reaction, symptom_codes, reaction_revision};
  }
  s.changes.push(change);
  reconcileDiary(lib, s, now);
}

export function record(
  lib,
  s,
  {
    day,
    mealID,
    name,
    form = "-",
    quantity = "-",
    reaction = "-",
    symptomCodes = [],
    comment = "",
    ids,
    skip = false,
    refused = false,
    token,
    suspected,
    photo = null,
    unplanned = false,
  },
  now = today(s.profile?.zone),
) {
  if (!s.profile?.consent || !validDate(day) || day > now)
    throw Error("Нужны согласие и дата не позже сегодняшней.");
  const meal = mealID ? s.menus[day]?.find((m) => m.id === mealID) : null;
  if (mealID && !meal) throw Error("Приём пищи не найден");
  const key = mealID || token;
  if (!key) throw Error("Не задан ключ записи");
  if (s.diary.some((r) => r.token === key)) return false;
  if (meal && meal.status !== "pending") throw Error("Этот приём уже отмечен");
  const actual = ids ?? meal?.ingredients ?? [];
  if (
    meal &&
    !unplanned &&
    !skip &&
    !refused &&
    actual.some((id) => !foodOK(lib, s, id, day, true))
  )
    throw Error("Ограничения изменились: обновите меню.");
  const row = {
    id: crypto.randomUUID(),
    token: key,
    day,
    name: name || meal?.name || "-",
    form: form.trim() || "-",
    quantity: quantity?.trim() || "-",
    reaction: reaction.trim() ? reaction : "-",
    ...(symptomCodes.length ? {symptom_codes: [...symptomCodes]} : {}),
    comment,
    ingredients: actual,
    newIDs: actual.filter(id=>!known(lib,s,day).has(id)),
    status: refused ? "refused" : skip ? "skipped" : "eaten",
    slot: meal?.slot || "-",
    dish_id: unplanned ? (resolve(lib,name).length===1 ? resolve(lib,name)[0].id : null) : meal?.key || null,
    snapshot: unplanned ? null : meal?.snapshot || null,
    unplanned,
    planned_name: unplanned ? meal?.name || null : null,
    createdAt: new Date().toISOString(),
    photo,
  };
  if (!s.diary.length && !Object.hasOwn(s, "methodology_v25_from"))
    s.methodology_v25_from = null;
  s.diary.push(row);
  if (meal) {
    meal.entryID = row.id;
    meal.status = skip ? "skipped" : refused ? "refused" : "done";
    if(unplanned){meal.name=row.name;meal.ingredients=[...actual];meal.newIDs=[...row.newIDs];meal.key=row.dish_id||"";meal.snapshot={name:row.name,category:"Фактически съели",ingredient_ids:[...actual]};}
  }
  if (row.status === "eaten") {
    const p = s.profile;
    const firstIntake = !p.started || !p.calendar_started_on;
    p.calendar_started_on ||= day;
    if (!p.feeding_started_on && !p.started && !p.start_date_uncertain_legacy) {
      p.feeding_started_on = day;
      p.started_in_app = true;
      p.start_date_known = true;
    }
    p.started = true;
    p.actual_feeding_days = new Set(
      s.diary
        .filter((r) => r.status === "eaten" && !r.consumption_unknown)
        .map((r) => r.day),
    ).size;
    for (const period of s.periods)
      if (period.anchor_pending) {
        period.start = day;
        period.anchor_pending = false;
      }
    if (firstIntake) alignSavedMonths(s,feedingAnchor(s,day));
    if (!noReaction(row)) {
      row.suspected = suspected?.length ? suspected : actual;
      for (const id of row.suspected)
        if (!["excluded","deferred"].includes(s.decisions[id])) s.decisions[id] = "pending";
      s.changes.push({
        at: row.createdAt,
        action: "reaction",
        ids: row.suspected,
        text: row.reaction,
      });
    }
  }
  refreshPeriods(lib, s, now);
  return true;
}
export function decide(s, ids, status) {
  if (!["returned", "excluded", "pending"].includes(status))
    throw Error("Неверное решение");
  for (const id of ids) s.decisions[id] = status;
  s.changes.push({ at: new Date().toISOString(), action: status, ids });
}
export function replacementCandidates(lib, s, old, day) {
  const k = known(lib, s, day),
    age = months(s.profile.born, day);
  return lib.foods
    .filter(
      (f) =>
        f.id !== old.id &&
        f.category === old.category &&
        foodOK(lib, s, f.id, day, true, true),
    )
    .sort(
      (a, b) =>
        Number(k.has(a.id)) - Number(k.has(b.id)) ||
        Number(stage(a) > age) - Number(stage(b) > age),
    );
}
export function replaceDish(lib, s, day, mealID, key) {
  const meal = s.menus[day]?.find((m) => m.id === mealID),
    item = libraryIndex(lib).get(key);
  if (
    !meal ||
    meal.status !== "pending" ||
    day < today(s.profile.zone) ||
    !item ||
    !eligible(lib, s, item, day, true)
  )
    throw Error("Нет безопасной замены");
  const k = known(lib, s, day),
    ids = ingredients(lib, key),
    unknown = ids.filter((id) => !k.has(id));
  if (
    unknown.some((id) => !meal.newIDs.includes(id)) ||
    meal.newIDs.some((id) => !ids.includes(id))
  )
    throw Error("Замена должна сохранять текущее знакомство");
  s.meal_overrides ||= {};s.meal_overrides[mealID]={day,key,mode:"same"};
  Object.assign(meal, {
    key,
    name: item.name,
    snapshot: snapshotItem(lib, item),
    ingredients: ids,
  });
  s.changes.push({
    action: "replace_dish",
    at: new Date().toISOString(),
    day,
    mealID,
    key,
  });
}
export function validateBackup(data, lib) {
  if (
    !data ||
    data.app !== "holy-mommy-pwa" ||
    data.version !== 1 ||
    !data.state ||
    JSON.stringify(data).length > 40000000
  )
    throw Error("Неверный формат резервной копии");
  const s = data.state,
    index = libraryIndex(lib);
  if (s.methodology_v25_from != null && !validDate(s.methodology_v25_from))
    throw Error("Некорректная дата перехода на обновлённую методику");
  if (s.feeding_pauses != null &&
      (typeof s.feeding_pauses !== "object" || Array.isArray(s.feeding_pauses) ||
       Object.entries(s.feeding_pauses).some(([date, reason]) =>
         !validDate(date) || !feedingPauseReasons.includes(reason))))
    throw Error("Некорректная отметка в календаре");
  if (
    ![1, 2].includes(s.schema) ||
    !Array.isArray(s.diary) ||
    !Array.isArray(s.periods) ||
    !s.menus ||
    !s.decisions ||
    !Array.isArray(s.changes) ||
    !s.ui
  )
    throw Error("Неполные данные");
  if(s.unknown_reactions!=null&&(!Array.isArray(s.unknown_reactions)||s.unknown_reactions.some(r=>!r||typeof r.term!=="string"||r.resolvedID&&(!index.has(r.resolvedID)||!["pending","returned","excluded","deferred"].includes(s.decisions[r.resolvedID])))))throw Error("Некорректные сведения о неуточнённой реакции");
  if(s.meal_overrides!=null&&(typeof s.meal_overrides!=="object"||Array.isArray(s.meal_overrides)||Object.values(s.meal_overrides).some(o=>!o||!validDate(o.day)||!index.has(o.key)||!["same","new","familiar"].includes(o.mode))))throw Error("Некорректные замены меню");
  if (s.profile) {
    const p = s.profile;
    if (p.texture_approach != null && !["puree", "pieces", "mixed"].includes(p.texture_approach))
      throw Error("Некорректный подход к текстурам");
    for (const key of [
      "consent",
      "active",
      "ready",
      "early_doctor_confirmed",
      "notifications_requested",
      "severe_eczema",
      "known_food_allergy",
      "allergen_doctor_confirmed",
    ])
      if (p[key] != null && typeof p[key] !== "boolean")
        throw Error("Некорректный флаг профиля");
    if (
      p.doctor_allergen_foods != null &&
      (!Array.isArray(p.doctor_allergen_foods) ||
        p.doctor_allergen_foods.some(
          (id) => !lib.foods.some((f) => f.id === id),
        ))
    )
      throw Error("Некорректные согласования аллергенов");
    if (p.doctor_plan_note != null && typeof p.doctor_plan_note !== "string")
      throw Error("Некорректная запись врача");
    for (const key of [
      "introduced_names",
      "excluded_names",
      "unavailable_foods",
    ])
      if (
        p[key] != null &&
        (!Array.isArray(p[key]) ||
          p[key].some((v) => typeof v !== "string" || v.length > 5000))
      )
        throw Error("Некорректные названия в профиле");
    if (
      p.doctor_foods != null &&
      (!Array.isArray(p.doctor_foods) ||
        p.doctor_foods.some((id) => !lib.foods.some((f) => f.id === id)))
    )
      throw Error("Некорректный список врача");
    if (
      p.meal_count != null &&
      (!Number.isInteger(p.meal_count) || p.meal_count < 1 || p.meal_count > 5)
    )
      throw Error("Некорректное число приёмов");
    if (p.time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time))
      throw Error("Некорректное время");
  }
  if (s.diary.length && !s.profile)
    throw Error("Дневник без согласованного профиля");
  if (
    s.profile &&
    (!Array.isArray(s.profile.introduced_names) ||
      !Array.isArray(s.profile.excluded_names) ||
      !["no", "yes", "unknown"].includes(s.profile.risk) ||
      !["puree", "soft_lumps", "soft_pieces", "family"].includes(
        s.profile.food_skill,
      ) ||
      typeof s.profile.ready !== "boolean")
  )
    throw Error("Некорректный профиль");
  if (
    s.profile &&
    (!s.profile.consent ||
      !validDate(s.profile.born) ||
      typeof s.profile.name !== "string" ||
      !s.profile.consent_version ||
      !s.profile.consent_at)
  )
    throw Error("Нет корректного согласия или профиля");
  if (
    s.diary.length > 50000 ||
    s.periods.length > 300 ||
    s.changes.some(change => change?.action === "doctor_review" &&
      (!Object.hasOwn(doctorOutcomes,change.outcome) || !index.has(change.food_id) ||
       !validDate(change.day) || (change.last_day != null && !validDate(change.last_day)) ||
       !Array.isArray(change.row_ids) || change.row_ids.some(id=>typeof id!=="string"))) ||
    s.diary.some(
      (r) =>
        (r.photo != null &&
          (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.photo) ||
            r.photo.length > 3000000)) ||
        [r.dish, r.preparation].some(value => value != null && typeof value !== "string") ||
        !validDate(r.day) ||
        !["offered", "eaten", "skipped", "refused"].includes(r.status) ||
        !Array.isArray(r.ingredients) ||
        r.ingredients.some((id) => !lib.foods.some((f) => f.id === id)) ||
        typeof r.createdAt !== "string" ||
        typeof r.slot !== "string" ||
        (r.comment != null && typeof r.comment !== "string") ||
        (r.symptom_codes != null && (!Array.isArray(r.symptom_codes) ||
          r.symptom_codes.some(symptom => typeof symptom !== "string"))) ||
        (r.newIDs != null &&
          (!Array.isArray(r.newIDs) ||
            r.newIDs.some((id) => !r.ingredients.includes(id)))) ||
        ["name", "form", "quantity", "reaction", "token"].some(
          (k) => typeof r[k] !== "string",
        ),
    )
  )
    throw Error("Некорректный дневник");
  if (
    new Set(s.diary.map((r) => r.token)).size !== s.diary.length ||
    s.periods.some(
      (p) =>
        !validDate(p.start) ||
        !Number.isInteger(p.revision) ||
        p.revision < 0 ||
        (p.month_index != null && (!Number.isInteger(p.month_index) || p.month_index < 1 || p.month_index > 24)) ||
        [p.initial_ids,p.replacement_ids,p.excluded_ids].some(list => list != null &&
          (!Array.isArray(list) || list.some(id => !index.has(id)))) ||
        (p.omitted != null &&
          (!Array.isArray(p.omitted) ||
            p.omitted.some((id) => !index.has(id)))) ||
        !Array.isArray(p.ids) ||
        new Set(p.ids).size !== p.ids.length ||
        p.ids.some((id) => !index.has(id)),
    )
  )
    throw Error("Некорректный план");
  if (
    Object.entries(s.decisions).some(
      ([id, v]) =>
        !lib.foods.some((f) => f.id === id) ||
        !["pending", "returned", "excluded", "deferred"].includes(v),
    )
  )
    throw Error("Некорректные ограничения");
  try {
    if (s.profile) today(s.profile.zone);
  } catch {
    throw Error("Некорректный часовой пояс");
  }
  // Derived menu snapshots are never trusted from imported files. Rebuild pending menus,
  // reconstruct completed status from diary tokens so imports cannot bypass constraints.
  s.menus = {};
  s.ui = {};
  if (s.draft) {
    const d = s.draft;
    if (!["entry", "replace", "onboarding"].includes(d.type))
      throw Error("Некорректный черновик");
    if (
      d.type === "entry" &&
      (["form", "quantity", "reaction", "symptoms"].some(
        (k) => d[k] != null && typeof d[k] !== "string",
      ) ||
        !validDate(d.day) ||
        typeof d.name !== "string" ||
        typeof d.token !== "string" ||
        (d.ids && !d.ids.every((id) => index.has(id))))
    )
      throw Error("Некорректный черновик записи");
    if (
      d.type === "replace" &&
      (!validDate(d.start) ||
        (!s.periods.some(p => p.start === d.start) && !Array.isArray(d.goals)) ||
        [d.goals,d.exclusions,d.menuFoods].some(list => list != null && (!Array.isArray(list) ||
          list.some(id => !index.has(id)))) ||
        d.proposals?.some(
          (pair) =>
            !Array.isArray(pair) ||
            pair.length !== 2 ||
            pair.some((id) => !index.has(id)),
        ))
    )
      throw Error("Некорректные замены");
    if (
      d.type === "onboarding" &&
      (!Array.isArray(d.answers?.introduced_names) ||
        !Array.isArray(d.answers?.excluded_names) ||
        typeof d.answers?.name !== "string" ||
        !d.answers?.consent ||
        !d.answers.consent_version ||
        !Number.isInteger(d.step) ||
        d.step < 0 ||
        d.step > 20)
    )
      throw Error("Некорректное согласие в черновике");
  }
  return migrate(s);
}
export function backup(s) {
  const portable=structuredClone(s);delete portable._revision;
  return {
    app: "holy-mommy-pwa",
    version: 1,
    exportedAt: new Date().toISOString(),
    state: portable,
  };
}

export function reminders(
  s,
  menu,
  date = today(s.profile?.zone),
  clock = new Date(),
) {
  if (!s.profile?.notifications_requested) return [];
  const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: s.profile.zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(clock),
    result = [];
  if (
    time >= (s.profile.time || "09:00") &&
    time < (s.profile.evening_time || "19:00") &&
    menu.length
  )
    result.push({
      kind: "morning",
      text: "Доброе утро! Изучите меню прикорма на сегодня",
      route: "today",
    });
  if (
    time >= (s.profile.evening_time || "19:00") &&
    menu.some((m) => m.status === "pending")
  )
    result.push({
      kind: "evening",
      text: "Не забудьте заполнить дневник прикорма за сегодня",
      route: "today",
    });
  const p = s.periods.find(
    (p) => !p.anchor_pending && p.start <= date && periodEnd(s, p) > date,
  );
  if (p && periodEnd(s,p)<addMonths(s.profile.born,24) && date >= addDays(periodEnd(s, p), -7) && !s.periods.some(next=>next.start===periodEnd(s,p) && next.accepted))
    result.push({
      kind: "next_month",
      text: "Пора согласовать меню прикорма на следующий месяц",
      route: "plan/" + periodEnd(s, p),
    });
  return result;
}
// Shopping forecast uses a disposable copy. Assumed future success is never written to the real diary.
export function forecastMenus(
  lib,
  s,
  start = today(s.profile?.zone),
  days = 30,
) {
  const copy = structuredClone(s),
    result = [];
  projections.add(copy);
  for (let n = 0; n < days; n++) {
    const date = addDays(start, n);
    result.push(projectDay(lib, copy, date));
  }
  return result;
}

function projectDay(lib, copy, date) {
  const menu = getMenu(lib, copy, date);
  const result = { day: date, meals: structuredClone(menu), provisional: true };
  for (const meal of menu) {
    if (meal.status !== "pending") continue;
    if (!copy.menus[date]?.some(item => item.id === meal.id))
      copy.menus[date] = [...(copy.menus[date] || []), structuredClone(meal)];
    record(lib, copy, { day: date, mealID: meal.id }, date);
  }
  return result;
}

// A forecast session advances once through the calendar and retains only viewed rows.
export function monthlyForecast(s, now) {
  const state = structuredClone(s);
  state.changes = state.changes.filter(change => change.action !== "adapt_plan");
  projections.add(state);
  forecastCache.set(state, {length:state.diary.length,known:new Map(),foods:new Map()});
  return { state, next: now, rows: new Map() };
}
export function advanceForecast(lib, session, end, size = 5) {
  const {state} = session;
  const limit = Math.min(size, Math.max(0, Math.round((Date.parse(end)-Date.parse(session.next))/86400000)));
  for (let i = 0; i < limit; i++) {
    const date = session.next;
    const period = currentPeriod(lib, state, date);
    if (period) {
      if (period.start === date && period.month_plan) {
        const started = lib.foods.filter(f => introduction(lib,state,f.id,date).status === "introducing");
        period.ids = [...new Set([...period.ids, ...period.initial_ids, ...started.map(f=>f.id)])]
          .filter(id => !period.omitted?.includes(id));
      }
      period.accepted = true;
    }
    session.rows.set(date, projectDay(lib, state, date));
    session.next = addDays(date, 1);
  }
}

// A future screen uses the same sequential forecast as monthly goals/shopping.
// It never writes assumed feedings, dates or pending snapshots to the user state.
export function previewMenu(lib, s, date, from = today(s.profile?.zone)) {
  if (date <= from) return getMenu(lib, s, date);
  const count = Math.floor((Date.parse(date) - Date.parse(from)) / 86400000) + 1;
  if (count > 60) return [];
  const signature = JSON.stringify([from, s.profile, s.diary, s.decisions, s.periods, s.menus, s.meal_overrides, s.feeding_pauses]);
  let cached = previews.get(s);
  if (!cached || cached.signature !== signature || cached.rows.length < count) {
    cached = { signature, rows: forecastMenus(lib, s, from, count <= 30 ? 30 : 60) };
    previews.set(s, cached);
  }
  return structuredClone(cached.rows[count - 1]?.meals || []);
}

// Unmarked past meals are derived for display. Only actual diary rows count as exposure.
export function hasUnmarkedMeals(lib, s, date, now = today(s.profile?.zone)) {
  if (date >= now || s.feeding_pauses?.[date]) return false;
  const period = s.periods.find(p => p.accepted && !p.anchor_pending &&
    p.start <= date && date < periodEnd(s, p));
  if (!period && !s.menus[date]?.length) return false;

  const rows = s.diary.filter(row => row.day === date);
  const documentedSlots = new Set(rows.filter(row => row.slot && row.slot !== "-").map(row => row.slot));
  const manualMeals = new Set(rows.filter(row => !row.slot || row.slot === "-")
    .map(row => JSON.stringify([row.status, [...row.ingredients].sort(), row.name]))).size;
  let menu = s.menus[date] || [];
  if (period && !menu.some(meal => meal.status === "pending")) {
    // A refresh may have dropped the pending slots while preserving completed ones.
    const copy = structuredClone(s);
    projections.add(copy);
    const historical = copy.periods.find(p => p.start === period.start);
    historical.ids = [...new Set([...(period.initial_ids || []), ...period.ids])]
      .filter(id => !period.omitted?.includes(id));
    menu = getMenu(lib, copy, date);
  }
  return menu.filter(meal => meal.status === "pending" && !documentedSlots.has(meal.slot)).length > manualMeals;
}

function currentAllergenCourses(lib, s, date) {
  return lib.foods.filter(food => {
    if (!mainAllergenGroups(food).length) return false;
    const progress = introduction(lib, s, food.id, date);
    return (progress.status === "introducing" && progress.count > 0) ||
      (progress.status === "deferred" && Boolean(progress.last));
  }).map(food => food.id);
}

function canOfferChange(lib,s,date,meal,item,mode,otherMeals,allergenCourses) {
 if(!item||item.id===meal.key&&mode==='same'||!eligible(lib,s,item,date,true))return false;
 const ids=ingredients(lib,item.id),k=known(lib,s,date),fresh=ids.filter(id=>!k.has(id));
 if(fresh.length && !slots(s.profile,date).slice(0,2).includes(meal.slot))return false;
 if(fresh.length && allergenCourses.some(id=>!fresh.includes(id)))return false;
 if(mode==='same' && (fresh.some(id=>!meal.newIDs.includes(id))||meal.newIDs.some(id=>!ids.includes(id))))return false;
 if(mode==='familiar'&&fresh.length)return false;
 if(mode==='new'&&(!lib.foods.some(f=>f.id===item.id)||fresh.length!==1||meal.newIDs.includes(item.id)))return false;
 const prior=known(lib,s,addDays(date,-1)),exposed=[...new Set(s.diary.filter(r=>r.day===date&&r.status==='eaten').flatMap(r=>r.ingredients).filter(id=>!prior.has(id)))];
 if(fresh.some(id=>!exposed.includes(id))&&exposed.length)return false;
 const allNew=[...new Set([...fresh,...otherMeals.filter(m=>m.id!==meal.id&&m.status==='pending').flatMap(m=>m.newIDs)])];
 if (allNew.length > 1 || (allNew.length && s.feeding_pauses?.[date])) return false;
 return true;
}
export function mealChangeOptions(lib,s,date,mealID) {
 const menu=getMenu(lib,s,date),meal=menu.find(m=>m.id===mealID);
 if(!meal||meal.status!=='pending')return {same:[],new:[],familiar:[]};
 const all=[...lib.recipes,...lib.foods],out={},allergenCourses=currentAllergenCourses(lib,s,date);
 for(const mode of ['same','new','familiar']){const items=all.filter(item=>canOfferChange(lib,s,date,meal,item,mode,menu,allergenCourses));out[mode]=mode==='new'?rankFoods(lib,s,items,date):items;}
 return out;
}
function applyMealOverrides(lib,s,date,menu) {
 if (!menu.some(meal => meal.status === "pending" && s.meal_overrides?.[meal.id]?.day === date)) return menu;
 const k=known(lib,s,date),allergenCourses=currentAllergenCourses(lib,s,date);
 return menu.map(m=>{
  const o=s.meal_overrides?.[m.id];if(!o||o.day!==date||m.status!=='pending')return m;
  const item=libraryIndex(lib).get(o.key),ids=item?ingredients(lib,item.id):[];
  if(!item||ids.some(id=>!foodOK(lib,s,id,date,true))||!eligible(lib,s,item,date,true))return m;
  const fresh=ids.filter(id=>!k.has(id)),prior=known(lib,s,addDays(date,-1)),exposed=s.diary.filter(r=>r.day===date&&r.status==='eaten').flatMap(r=>r.ingredients).filter(id=>!prior.has(id));
  if(fresh.some(id=>!exposed.includes(id))&&exposed.length)return m;
  if(o.mode==='familiar'&&fresh.length)return m;
  if(fresh.length && allergenCourses.some(id=>!fresh.includes(id)))return m;
  if(fresh.length && !slots(s.profile,date).slice(0,2).includes(m.slot))return m;
  const others=menu.filter(x=>x.id!==m.id&&x.status==='pending').flatMap(x=>x.newIDs),combined=[...new Set([...fresh,...others])];
  if (combined.length > 1 || (combined.length && s.feeding_pauses?.[date])) return m;
  return {...m,key:item.id,name:item.name,snapshot:snapshotItem(lib,item),ingredients:ids,newIDs:fresh,introduction_steps:introductionSteps(lib,s,date,ids,k),change_mode:o.mode};
 });
}
export function changeMeal(lib,s,date,mealID,mode,key,now=today(s.profile?.zone)) {
 if(date<now||!['same','new','familiar'].includes(mode))throw Error('Этот приём уже прошёл. Историю можно уточнить в дневнике.');
 const options=mealChangeOptions(lib,s,date,mealID),item=options[mode].find(i=>i.id===key);
 if(!item)throw Error('Вариант больше не подходит. Обновите список с учётом ограничений.');
 const meal=s.menus[date].find(m=>m.id===mealID),before=structuredClone(meal);
 s.meal_overrides ||= {};s.meal_overrides[mealID]={day:date,key,mode};
 if(mode==='new'){
  const p=currentPeriod(lib,s,date);if(p&&!p.ids.includes(key))p.ids.push(key);
 }
 s.changes.push({action:'meal_change',day:date,mealID,mode,before,after:key,at:new Date().toISOString()});
 refreshPeriods(lib,s,date);
 const p=currentPeriod(lib,s,date),k=known(lib,s,date);
 if(p)p.initial_ids=[...new Set([...(p.initial_ids||[]).filter(id=>k.has(id)),...p.ids])];
 getMenu(lib,s,date);
 return true;
}

export function skipDay(lib,s,date,now=today(s.profile?.zone)) {
 const pending=getMenu(lib,s,date).filter(m=>m.status==="pending");
 for(const m of pending){s.menus[date] ||= [];if(!s.menus[date].some(old=>old.id===m.id))s.menus[date].push(m);record(lib,s,{day:date,mealID:m.id,skip:true},now);}
 return pending.length;
}
export function reactionGuidance(symptom,text="") {
 const urgent=emergency(symptom+" "+text)||["Отёк","Затруднённое дыхание"].includes(symptom);
 return {urgent,text:urgent ? "Немедленно вызовите скорую помощь по местному номеру (в России — 112 или 103). Не ждите сохранения записи. Прекратите кормление." : symptom && symptom!=="Нет реакции" ? "Прекратите предлагать подозреваемый продукт и свяжитесь с педиатром. Если появляются затруднённое дыхание, отёк языка или горла, резкая слабость — немедленно вызывайте скорую помощь (в России — 112 или 103)." : ""};
}
