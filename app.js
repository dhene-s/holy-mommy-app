import { POLICY } from "./policy.js";
import {
  additionalAllergens, jarChecklist, piecesReadiness, preparedOption, safeTexture, servingChoices, textureSteps,
} from "./card-guide.js";
import { showPDF, localPhoto } from "./pdf.js";
import * as E from "./engine.js";
import { openStore, load, save, clear } from "./store.js";
const $ = (s) => document.querySelector(s),
  app = $("#app");
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const button = (label, action, cls = "") =>
  `<button class="${cls}" data-action="${esc(action)}">${label}</button>`;
const home = () => "";
const cap = (v) =>
  esc(String(v || "-").replace(/^./u, (c) => c.toLocaleUpperCase("ru")));
const statusText = (v) =>
  ({
    introduced: "Продукт введён",
    introducing: v.count ? `Знакомство: день ${v.count} из ${v.total}` : "Знакомство предстоит продолжить",
    planned: "Запланирован",
    review: "Знакомство приостановлено. Ожидается консультация врача.",
    excluded: "Исключён",
    deferred: "Отложен",
    not_introduced: "Не введён",
  })[v.status] || "Неизвестный продукт";
const symptomChoices = ["Покраснение кожи","Сыпь","Крапивница","Зуд","Отёк","Рвота","Изменение стула","Затруднённое дыхание","Другая реакция"];
const note = () => "";
const field = (label, name, value = "", type = "text", extra = "") =>
  `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
const select = (label, name, options, value, id = name) =>
  `<label for="${id}">${label}</label><select id="${id}" name="${name}">${options.map(([v, t]) => `<option value="${v}" ${v === String(value) ? "selected" : ""}>${t}</option>`).join("")}</select>`;
const dateText = (d) => d?.split("-").reverse().join(".") || "-";
let db,
  s,
  lib,
  idx,
  working = false,
  installPrompt = null,
  temporary = null,
  search = "",
  category = "",
  kind = "food",
  page = 0;
let onboarding = null,
  step = 0,
  noticeSeen = false;
const announce = (t) => {
  $("#status").textContent = t;
  setTimeout(() => ($("#status").textContent = ""), 6000);
};
let savedSignature="", pendingSaves=0, conflicted=false;
let todayRenderedOn;
let forecastSession, forecastCard, simulation, monthView;
async function persist() {
  if(!pendingSaves&&JSON.stringify(s)===savedSignature)return;
  pendingSaves++;
  try {const written=await save(db,s);savedSignature=JSON.stringify(written);} finally {pendingSaves--;}
}
function todayNeedsRefresh() {
  return app.dataset.screen === "today" && todayRenderedOn && todayRenderedOn !== day();
}
async function syncOnFocus() {
  if (!db || !s || working || pendingSaves || conflicted) return;
  try {
    const latest = await load(db);
    if ((latest._revision || 0) !== (s._revision || 0)) {
      s = latest;
      savedSignature = JSON.stringify(s);
      onboarding = s.draft?.type === "onboarding" ? s.draft.answers : null;
      step = s.draft?.step || 0;
      await render();
    } else if (todayNeedsRefresh()) await render();
  } catch (error) {
    errorMessage(error);
  }
}
window.addEventListener("focus", syncOnFocus);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncOnFocus();
});
setInterval(() => {
  if (document.visibilityState === "visible" && todayNeedsRefresh()) syncOnFocus();
}, 60_000);
function go(route) {
  if (location.hash === "#" + route) render();
  else location.hash = route;
}
function active() {
  return Boolean(s.profile?.consent && s.profile.active);
}
function day() {
  return E.today(s.profile?.zone);
}
function cards(items) {
  return items
    .map(
      (i) =>
        `<button class="item" data-action="card:${i.id}"><span>${cap(i.name)}<small>${esc(i.category)} · ${i.ingredients ? "от " + i.min_age + " мес. и условия ингредиентов" : E.stage(i) === 4 ? "базовый продукт; обычно около 6 мес." : "этап от " + E.stage(i) + " мес."}</small></span><span aria-hidden="true">›</span></button>`,
    )
    .join("");
}
const categoryIllustrations = new Map([
  ["Овощи", "broccoli"], ["Фрукты и ягоды", "pear"], ["Крупы и злаки", "grain"],
  ["Рыба и морепродукты", "fish"], ["Яйца", "egg"], ["Мясо и птица", "poultry"],
]);
const productIllustrations = new Map([
  ["кабачок", "zucchini"], ["цукини", "zucchini"], ["брокколи", "broccoli"],
  ["груша", "pear"], ["яблоко", "apple"], ["морковь", "carrot"],
  ["тыква", "pumpkin"], ["цветная капуста", "cauliflower"], ["банан", "banana"],
  ["виноград", "grapes"], ["индейка", "poultry"], ["курица", "poultry"],
]);

function storyIcon(symbol, className) {
  return `<svg class="story-only ${className}" aria-hidden="true" focusable="false"><use href="./story-icons.svg#${symbol}"></use></svg>`;
}

function foodIllustration(item, className) {
  const symbol = productIllustrations.get(item?.name?.toLowerCase()) ||
    categoryIllustrations.get(item?.category) || "basket";
  return storyIcon(symbol, className);
}

function title(kicker, text) {
  return `<p class="eyebrow">${kicker}</p><h1>${text}</h1>`;
}
function errorMessage(error) {
  const messages={AbortError:"Загрузка заняла слишком много времени. Проверьте соединение и попробуйте снова.",InvalidStateError:"Это окно устарело после обновления. Откройте приложение снова — данные сохранены.",QuotaExceededError:"На устройстве не хватает места для сохранения. Сохраните резервную копию и освободите место.",TypeError:"Не получилось выполнить действие. Повторите попытку; сохранённые данные не удалены."};
  announce(messages[error.name]||error.message||"Не получилось выполнить действие. Попробуйте снова.");
  if(error.code === "STATE_CONFLICT") {
    conflicted=true;
    const box=document.createElement("div");box.className="notice";box.innerHTML=`<p>${esc(error.message)}</p>${button("Сохранить копию моего ввода", "export")}${button("Обновить данные", "reloadState")}`;box.id="state-conflict";if(!$("#state-conflict"))app.prepend(box);
  }
  console.error(error);
}
async function loadLibrary() {
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try {const response=await fetch("./library.json",{signal:controller.signal});if(!response.ok)throw Error("Не удалось загрузить библиотеку");return await response.json();}finally{clearTimeout(timer)}
}
async function start() {
  try {
    [db, lib] = await Promise.all([
      openStore(),
      loadLibrary(),
    ]);
    s = await load(db);
    savedSignature=JSON.stringify(s);
    E.upgradeNames(lib, s, day());
    E.upgradePlanning(lib, s, day());
    try { await persist(); } catch(error) { if(error.code!=="STATE_CONFLICT") throw error; s=await load(db);savedSignature=JSON.stringify(s); }
    idx = E.libraryIndex(lib);
    onboarding = s.draft?.type === "onboarding" ? s.draft.answers : null;
    step = s.draft?.step || 0;
    await render();
    app.dataset.booting="false";
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("./sw.js", { scope: "./" })
        .then((reg) => {
          if (reg.waiting)
            announce(
              "Обновление готово. Закройте все окна приложения и откройте снова.",
            );
          reg.addEventListener("updatefound", () =>
            reg.installing?.addEventListener("statechange", () => {
              if (reg.waiting && navigator.serviceWorker.controller)
                announce(
                  "Доступна новая версия. Закройте все окна приложения после сохранения.",
                );
            }),
          );
        })
        .catch(() =>
          announce(
            "Офлайн-кэш недоступен. Проверьте HTTPS и настройки браузера.",
          ),
        );
  } catch (error) {
    app.dataset.booting="false";
    app.innerHTML =
      "<h1>Не удалось открыть приложение</h1><p>Для первого запуска нужен интернет. Проверьте соединение и разрешение на локальное хранение. Данные не удалены.</p><button id=retry-start>Попробовать снова</button>";
    $("#retry-start").addEventListener("click",()=>location.reload());
    errorMessage(error);
  }
}
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
});
document.addEventListener(
  "click",
  (event) => {
    if (working && event.target.closest("a")) {
      event.preventDefault();
      announce("Сохраняем изменения…");
    }
  },
  true,
);
const nameFields=new Set(["introduced","introduced_names","excluded","unavailable","reaction_foods","doctor_allergens","old","targets","name"]);
app.addEventListener("input",event=>{
 const el=event.target;if(!lib||!nameFields.has(el.name)||el.type!=="text"||(el.name==="name"&&el.form?.id!=="entry"))return;
 let list=document.querySelector("#food-suggestions");if(!list){list=document.createElement("datalist");list.id="food-suggestions";document.body.append(list)}
 const pieces=String(el.value).split(","),tail=pieces.pop().trim(),prefix=pieces.length?pieces.join(",")+", ":"",r=E.recognizeName(lib,tail);
 list.innerHTML=[...new Map([...r.matches,...r.suggestions].map(i=>[i.id,i])).values()].slice(0,12).map(i=>`<option value="${esc(prefix+i.name)}"></option>`).join("");el.setAttribute("list",list.id);
});
window.addEventListener("hashchange", () => render().catch(errorMessage));
async function render() {
  if (!s) return;
  let [route, arg] = location.hash.slice(1).split("/");
  route ||= "today";
  if (!["plan", "forecast-meal"].includes(route)) simulation = null;
  app.dataset.screen = route;
  document
    .querySelectorAll("nav a")
    .forEach((a) =>
      a.setAttribute("aria-current", a.hash === "#" + route ? "page" : "false"),
    );
  if (route === "onboarding") {
    renderQuestion();
    return;
  }
  if (route === "skip") {renderSkipChoice(arg);return;}
  if (route === "library") {
    renderLibrary();
    return;
  }
  if (route === "card") {
    renderCard(arg);
    return;
  }
  if (route === "preparation") {
    renderPreparation();
    return;
  }
  if (route === "reactions") {
    renderReactions();
    return;
  }
  if (route === "settings") {
    renderSettings();
    return;
  }
  if (!active()) {
    app.innerHTML =
      title("Прикорм · с заботой", "Маленькие шаги<br>к большой еде") +
      `<div class="card lavender story-welcome"><img class="story-only story-welcome-art" src="./story-mother.webp" alt="" width="210" height="210"><h2>Ваш спокойный помощник</h2><p>Анкета, гибкий план питания и дневник — на вашем телефоне. Без аккаунта, сервера и передачи ответов.</p></div>${note()}${button(onboarding ? "Продолжить анкету" : "Начать знакомство", "begin", "primary wide")}<a class="button wide" href="#library">📚 Библиотека · 119 продуктов и 216 рецептов</a><a class="button wide" href="#reactions">⚠️ Памятка по реакциям</a><p class="muted">Материалы предварительные. Они помогают проверить приложение, а не заменяют консультацию врача.</p>`;
    return;
  }
  if (route === "swap") renderSwap(arg);
  else if (route === "clarify") renderClarify(arg);
  else if (route === "plan") await renderPlan(arg);
  else if (route === "diary") {
    if (arg) {
      delete s.ui.doctorReview;
      if (s.decisions[arg] === "pending" && idx.has(arg)) s.ui.doctorReview = arg;
    }
    renderDiary();
    if (arg) $("#doctor-review")?.scrollIntoView({block:"start"});
  }
  else if (route === "meal") renderMeal(arg);
  else if (route === "forecast-meal" && forecastCard) renderMeal(arg, forecastCard);
  else if (route === "forecast-meal") go("plan");
  else if (route === "entry") renderEntry();
  else if (route === "editplan") renderEditPlan();
  else if (route === "shopping") renderShopping();
  else await renderToday(arg);
}
function renderQuestion() {
  onboarding ||= {
    name: "",
    born: "",
    ready: false,
    started: false,
    introduced_names: [],
    excluded_names: [],
    risk: "unknown",
    zone: "Europe/Moscow",
    food_skill: "puree",
    notifications_requested: false,
  };
  const a = onboarding;
  if (!a.consent) {
    app.innerHTML =
      title("Перед началом", "Согласие на хранение данных") +
      '<img class="story-only story-consent-art" src="./story-mother.webp" alt="" width="150" height="150">' +
      `<p>${E.NOTICE}</p><p>Анкета, дневник, реакции и выбранные фотографии хранятся только на устройстве. Передачи в облако нет. Данные можно удалить в настройках. При очистке браузера они могут потеряться.</p><form id="consent"><label><input type="checkbox" required>Разрешаю локальное хранение данных для плана и дневника</label><button class="primary">Продолжить</button></form>${button("Не согласен(на)", "decline")}<a class="button" href="#library">Библиотека без анкеты</a>`;
    $("#consent").onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        Object.assign(a, {
          consent: true,
          consent_version: E.CONSENT_VERSION,
          consent_at: new Date().toISOString(),
        });
        step = 0;
        s.draft = { type: "onboarding", answers: a, step };
        await persist();
        renderQuestion();
      });
    };
    return;
  }
  const qs = [
    [
      "name",
      "Как зовут ребёнка?",
      field(
        "Имя (можно вымышленное)",
        "name",
        a.name,
        "text",
        'required maxlength="100"',
      ),
    ],
    [
      "born",
      "Когда родился ребёнок?",
      field("Дата рождения", "born", a.born, "date", `required max="${day()}"`),
    ],
    [
      "ready",
      "Готовность к прикорму",
      select(
        "Есть ли признаки готовности?",
        "ready",
        [
          ["no", "Пока нет"],
          ["yes", "Да"],
        ],
        a.ready ? "yes" : "no",
      ) +
        "<p>Удержание головы, вертикальное положение с необходимой поддержкой, координация рук, глаз и рта, проглатывание пищи. Самостоятельное сидение не обязательно. Обсудите готовность с педиатром.</p>",
    ],
  ];
  if (E.earlyStartRequired(a, day())) qs.push([
    "early_info", "Раннее начало", `<p class="notice">${esc(POLICY.readiness.early_advice)}</p>` +
      select(earlyAgreementQuestion, "early_doctor_confirmed",
        [["no", "Пока нет"], ["yes", "Да"]], a.early_doctor_confirmed === true ? "yes" : "no")
  ]);
  qs.push([
    "started",
    "Уже начали прикорм?",
    select(
      "Прикорм начат?",
      "started",
      [
        ["no", "Нет"],
        ["yes", "Да"],
      ],
      a.started ? "yes" : "no",
    ),
  ]);
  if (a.started)
    qs.push(
      [
        "feeding_start_date",
        "Когда начали?",
        field(
          "Дата начала, если известна",
          "feeding_start_date",
          a.feeding_start_date || "",
          "date",
          `max="${day()}"`,
        ),
      ],
      [
        "introduced",
        "Какие продукты уже ввели?",
        field(
          "Названия через запятую",
          "introduced",
          a.introduced_names.join(", "),
          "text",
          'maxlength="5000"',
        ),
      ],
    );
  qs.push(
    [
      "reactions",
      "Известные реакции",
      field(
        "На какие продукты были реакции (необязательно)",
        "reaction_foods",
        a.reaction_foods || "",
        "text",
        'maxlength="5000"',
      ),
    ],
    [
      "risk",
      "Медицинские ограничения",
      select(
        "Ограничения или рекомендации врача",
        "risk",
        [
          ["unknown", "Нужно уточнить с педиатром"],
          ["no", "Нет"],
          ["yes", "Да"],
        ],
        a.risk,
      ) +
        `<label><input name="severe_eczema" type="checkbox" ${a.severe_eczema ? "checked" : ""}>Тяжёлая экзема</label><label><input name="known_food_allergy" type="checkbox" ${a.known_food_allergy ? "checked" : ""}>Известная пищевая аллергия</label><p>В этих случаях знакомство с соответствующим новым аллергеном нужно согласовать с врачом.</p>`,
    ],
    [
      "excluded",
      "Что семья не хочет вводить?",
      field(
        "Продукты или группы через запятую",
        "excluded",
        a.excluded_names.join(", "),
        "text",
        'maxlength="5000"',
      ),
    ],
    [
      "skill",
      "Что ребёнок уже умеет?",
      select(
        "Освоенная текстура",
        "food_skill",
        [
          ["puree", "Пюре"],
          ["soft_lumps", "Мягкие комочки"],
          ["soft_pieces", "Мягкие кусочки"],
          ["family", "Адаптированная семейная еда"],
        ],
        a.food_skill,
      ) +
        `<label><input name="skills_confirmed" type="checkbox" ${a.skills_confirmed ? "checked" : ""}>Подтверждаю устойчивое вертикальное положение, контроль головы и корпуса и освоение выбранной текстуры</label><p>Для кусочков также нужны навыки захвата и обработки пищи. Наличие зубов не обязательно.</p>` +
        select("Предпочтительный подход", "texture_approach", textureApproaches, a.texture_approach || "mixed"),
    ],
    [
      "notifications",
      "Напоминания",
      select(
        "Показывать напоминания внутри приложения?",
        "notifications",
        [
          ["no", "Нет"],
          ["yes", "Да"],
        ],
        a.notifications_requested ? "yes" : "no",
      ) +
        "<p>Это сообщения в открытом приложении. Фоновая доставка пока не подключена.</p>",
    ],
  );
  if (a.notifications_requested)
    qs.push([
      "time",
      "Когда напомнить?",
      field("Утром", "time", a.time || "09:00", "time", "required") +
        field(
          "Вечером",
          "evening_time",
          a.evening_time || "19:00",
          "time",
          "required",
        ),
    ]);
  qs.push(["summary", "Всё верно?", summary(a)]);
  step = Math.max(0, Math.min(step, qs.length - 1));
  const [key, head, body] = qs[step];
  app.innerHTML =
    title(`Анкета · ${step + 1} из ${qs.length}`, head) +
    `<form id="question">${body}<div class="actions">${step ? button("← Назад", "back") : ""}<button class="primary">${key === "summary" ? "Всё верно" : "Далее →"}</button></div></form><p class="muted">Сохраняем автоматически. Можно продолжить после закрытия.</p>`;
  function capture() {
    const f = new FormData($("#question"));
    if (key === "name") a.name = String(f.get("name")).trim();
    if (key === "born") a.born = f.get("born");
    if (key === "ready") {
      a.ready = f.get("ready") === "yes";
      a.readiness_answer = a.ready ? "yes" : "no";
    }
    if (key === "early_info") a.early_doctor_confirmed = f.get("early_doctor_confirmed") === "yes";
    if (key === "started") {
      a.started = f.get("started") === "yes";
      if (!a.started) {
        a.introduced_names = [];
        a.feeding_start_date = null;
      }
    }
    if (key === "feeding_start_date")
      a.feeding_start_date = f.get("feeding_start_date") || null;
    if (key === "introduced") a.introduced_names = E.split(f.get("introduced"));
    if (key === "reactions") a.reaction_foods = f.get("reaction_foods");
    if (key === "risk") {
      a.risk = f.get("risk");
      a.severe_eczema = f.has("severe_eczema");
      a.known_food_allergy = f.has("known_food_allergy");
    }
    if (key === "excluded") a.excluded_names = E.split(f.get("excluded"));
    if (key === "skill") {
      a.food_skill = f.get("food_skill");
      a.texture_approach = f.get("texture_approach") || "mixed";
      a.skills_confirmed = f.has("skills_confirmed");
    }
    if (key === "notifications")
      a.notifications_requested = f.get("notifications") === "yes";
    if (key === "time") {
      a.time = f.get("time");
      a.evening_time = f.get("evening_time");
    }
    s.draft = { type: "onboarding", answers: a, step };
  }
  $("#question").oninput = () => {
    capture();
    persist().catch(errorMessage);
  };
  $("#question").onchange = $("#question").oninput;
  $("#question").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      capture();
      if (key === "born" && (!E.validDate(a.born) || a.born > day()))
        throw Error("Проверьте дату рождения");
      if (key === "skill" && a.food_skill !== "puree" && !a.skills_confirmed)
        throw Error("Для новой текстуры необходимо подтвердить навыки");
      if (
        key === "feeding_start_date" &&
        a.feeding_start_date &&
        (a.feeding_start_date < a.born || a.feeding_start_date > day())
      )
        throw Error("Проверьте дату начала");
      if (key === "summary") {
        s.profile = {
          ...a,
          active: true,
          app_started_at: day(),
          feeding_started_on: a.feeding_start_date || null,
          start_date_known: Boolean(a.feeding_start_date),
        };
        for (const term of E.split(a.reaction_foods)) {
          const matches = E.resolve(lib, term);
          if (matches.length === 1)
            E.ingredients(lib, matches[0].id).forEach(
              (id) => (s.decisions[id] = "pending"),
            );
          else s.profile.excluded_names.push(term);
        }
        s.draft = null;
        onboarding = null;
        const date = day();
        const access = E.feedingAccess(s.profile, date);
        if (E.earlyStartRequired(s.profile, date)) E.openEarlyPlan(lib, s, date);
        else E.createPeriod(lib, s, date);
        await persist();
        go(["preparation", "agreement"].includes(access) ? "preparation" : "plan");
        return;
      }
      step++;
      s.draft.step = step;
      await persist();
      renderQuestion();
    });
  };
}

const textureApproaches = [
  ["puree", "Пюре"], ["pieces", "Кусочки"], ["mixed", "Смешанный подход"],
];

function summary(a) {
  return `<div class="card child-profile"><img class="story-only story-child-art" src="./story-child.webp" alt="" width="96" height="96"><h2>${esc(a.name)}</h2><p>Дата рождения: ${dateText(a.born)}<br>Готовность: ${a.ready ? "Да" : "Нет"}<br>Прикорм начат: ${a.started ? "Да" : "Нет"}<br>Дата начала: ${dateText(a.feeding_started_on || a.feeding_start_date)}<br>Ввели: ${esc(a.introduced_names.join(", ") || "—")}<br>Ограничения: ${a.risk === "yes" ? "Да" : a.risk === "no" ? "Нет" : "Нужно уточнить"}<br>Исключения: ${esc(a.excluded_names.join(", ") || "—")}<br>Напоминания в приложении: ${a.notifications_requested ? esc(a.time) : "Нет"}</p></div>`;
}
function renderLibrary() {
  let list = kind === "food" ? lib.foods : lib.recipes;
  const cats = [...new Set(list.map((i) => i.category))].sort();
  list = list.filter(
    (i) =>
      (!category || category === i.category) &&
      (E.norm(i.name).includes(E.norm(search)) || E.recognizeName(lib,search).matches.some(v=>v.id===i.id)),
  );
  page = Math.max(0, Math.min(page, Math.ceil(list.length / 20) - 1));
  app.innerHTML =
    title("Библиотека", "Всё о маленькой еде") +
    '<img class="story-only story-library-art" src="./story-produce.webp" alt="" width="140" height="80">' +
    note() +
    `<div class="row">${button("Продукты · 119", "kind:food", kind === "food" ? "primary" : "")}${button("Рецепты · 216", "kind:recipe", kind === "recipe" ? "primary" : "")}</div>${field("Поиск по названию", "search", search, "search")}<label for="category">Категория</label><select id="category"><option value="">Все категории</option>${cats.map((c) => `<option ${c === category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select><p class="muted">Найдено: ${list.length}. Каталог включает позиции для других возрастов; доступность плана проверяется отдельно.</p><div id="results">${cards(list.slice(page * 20, page * 20 + 20)) || "<p>Ничего не найдено</p>"}</div><div class="row">${page ? button("← Ранее", "page:-1") : ""}${(page + 1) * 20 < list.length ? button("Далее →", "page:1") : ""}</div>${home()}`;
  $("#search").oninput = (e) => {
    search = e.target.value;
    page = 0;
    const pos = e.target.selectionStart;
    renderLibrary();
    $("#search").focus();
    $("#search").setSelectionRange(pos, pos);
  };
  $("#category").onchange = (e) => {
    category = e.target.value;
    page = 0;
    renderLibrary();
  };
}
function specificSafety(item) {
  const foods = item.ingredients
    ? item.ingredients.map((i) => idx.get(i.food_id))
    : [item];
  const notes = new Set();
  for (const f of foods) {
    if (f.category === "Орехи и семена") notes.add(POLICY.safety_text.nuts);
    if (f.category === "Рыба и морепродукты")
      notes.add(POLICY.safety_text.fish);
    if (f.category === "Яйца" || f.category === "Мясо и птица")
      notes.add(POLICY.safety_text.meat_eggs);
    if (f.category === "Молочные") notes.add(POLICY.safety_text.dairy);
  }
  return [...notes]
    .map((t) => `<p class="notice warning">${esc(t)}</p>`)
    .join("");
}
function cardSection(heading, body, className = "") {
  return `<section class="card-topic ${className}"><h3>${heading}</h3>${body}</section>`;
}

function cardAllergens(food) {
  return [...E.allergenGroups(food), additionalAllergens.get(food.id)].filter(Boolean);
}

function cardPortion(date, foods, meal = null) {
  if (!active()) {
    return "Количество зависит от возраста, этапа прикорма и аппетита. Начните с небольшого количества при подходящих условиях.";
  }
  if (!E.ready(s.profile, date) || !foods.length || foods.some((food) =>
    !E.foodOK(lib, s, food.id, date, Boolean(meal?.mixed)),
  )) {
    return "Для этой даты и текущих условий профиля ориентир не предлагается." +
      (foods.some((food) => cardAllergens(food).length) && (s.profile.severe_eczema || s.profile.known_food_allergy)
        ? " Порядок введения конкретного аллергена обсудите с педиатром."
        : "");
  }
  const age = E.months(s.profile.born, date);
  const known = E.known(lib, s, date);
  const futureSteps = date > day() && meal?.steps;
  const fresh = foods.filter(food => futureSteps
    ? futureSteps.some(step => step.id === food.id)
    : !known.has(food.id));
  const newlyAllergenic = fresh.filter(food => cardAllergens(food).length);
  const familiarize = fresh.filter(food => futureSteps
    ? futureSteps.some(step => step.id === food.id && step.day === 1)
    : !s.diary.some(row => row.status === "eaten" && !row.consumption_unknown &&
        row.day <= date && row.ingredients.includes(food.id)));
  if (newlyAllergenic.length) {
    const guide = E.portionGuidance(lib, s, date, {
      ingredients: foods.map((food) => food.id),
      newIDs: newlyAllergenic.map((food) => food.id),
    });
    const food = newlyAllergenic.length === 1 ? newlyAllergenic[0] : null;
    const step = meal?.steps?.find(item => item.id === food?.id)?.day;
    const escalation = food && E.mainAllergenGroups(food).length && step
      ? step === 1 ? "День 1: предложите совсем немного в безопасной форме, указанной в карточке."
        : `День ${step}: можно предложить чуть больше предыдущей пробы, если не было симптомов. При подозрении на реакцию прекратите давать продукт и свяжитесь с врачом.`
      : "";
    const visualExample = age >= POLICY.readiness.standard_months &&
      food?.name === "куриное яйцо" && step === 1
      ? " Для полностью приготовленного яйца, растёртого до гладкой мягкой консистенции, можно ориентироваться на объём примерно с ноготь мизинца. Это пример для этой текстуры."
      : "";
    const advice = [guide.allergen || POLICY.allergens.initial_notice, escalation + visualExample].filter(Boolean).join(" ");
    return advice + " Предлагайте один новый аллерген за раз, в очень малом количестве и в указанной безопасной форме." +
      ((s.profile.severe_eczema || s.profile.known_food_allergy)
      ? " Следуйте согласованному с врачом плану введения конкретного продукта."
      : "");
  }
  if (fresh.length === 1 && fresh[0].category === "Жиры")
    return "Добавьте небольшое количество масла к уже знакомому овощному пюре. Масло отдельно не предлагают.";
  const singleNewFood = fresh.length === 1 && fresh[0].category !== "Жиры" &&
    !["укроп", "петрушка", "кефир", "коровье молоко"].includes(fresh[0].name);
  const firstTaste = singleNewFood && familiarize.length === 1;
  const repeatTaste = singleNewFood && !familiarize.length;
  const piecesReady = age >= POLICY.readiness.standard_months && s.profile.skills_confirmed &&
    ["soft_pieces", "family"].includes(s.profile.food_skill) && fresh.some(food => food.serving_pieces);
  const firstAmount = `При первом знакомстве в форме пюре — ${POLICY.portions.first_puree}.` +
    (piecesReady ? " Для мягких кусочков начните с одного кусочка безопасной формы, указанной в вариантах подачи." : "");
  const repeatAmount = "При повторном знакомстве предложите 1–2 чайные ложки, если предыдущая проба переносилась и ребёнок хочет ещё.";
  const stop = "Не заставляйте ребёнка доедать.";
  if (age < POLICY.readiness.standard_months) {
    const earlyNote = "При согласованном раннем старте учитывайте индивидуальные рекомендации педиатра, в том числе по объёму.";
    return (firstTaste || repeatTaste
      ? (firstTaste ? firstAmount : repeatAmount) + " Используйте этот объём, только если он соответствует рекомендациям педиатра. "
      : "") + earlyNote + " " + stop;
  }
  const band = POLICY.portions.by_age.find(({ min, max }) => age >= min && age <= max);
  const whole = E.feedingExperience(s.profile, date) < 28
    ? `Ориентир для всего приёма в первые недели — ${POLICY.portions.initial}. Увеличивайте объём постепенно по аппетиту.`
    : band ? `Гибкий ориентир для всего приёма — ${band.amount}.`
      : "Размер порции выбирайте по аппетиту ребёнка и семейному режиму.";
  if (firstTaste || repeatTaste) {
    const taste = firstTaste ? firstAmount : repeatAmount;
    return taste + (foods.length > 1
      ? " Этот объём относится к продукту, с которым ребёнок знакомится. " + whole
      : "") + " " + stop;
  }
  return whole + " Учитывайте аппетит. " + stop;
}

function preparedAvailable(item, date, allowed) {
  const profile = active() ? s.profile : null;
  const age = profile ? E.months(profile.born, date) : 6;
  if (!allowed || age < POLICY.readiness.minimum_months) return false;
  const glutenExcluded = item.id === "f_afc222f7ea983c27" && profile &&
    [...(profile.excluded_names || []), ...(profile.unavailable_foods || [])]
      .some((name) => E.norm(name).includes("глютен"));
  return !glutenExcluded && Boolean(preparedOption(item.id, age < POLICY.readiness.standard_months));
}

function cardChoice([heading, ...paragraphs]) {
  return `<div class="card-choice"><h4>${esc(heading)}</h4>${paragraphs.map(text => `<p>${esc(text)}</p>`).join("")}</div>`;
}

function preparedLabelForm(item, date) {
  return `<details class="card-topic"><summary>Проверить состав на упаковке</summary>
    <p>Отметьте ингредиенты помимо основного продукта и воды.</p>
    <form class="prepared-label-form" data-food="${esc(item.id)}" data-date="${date}">
      <label>Возраст на упаковке, месяцев <input name="age" type="number" min="4" max="36" required></label>
      ${POLICY.prepared_label.map(entry => `<label><input type="checkbox" name="extra" value="${esc(entry.name)}"> ${esc(entry.name)}</label>`).join("")}
      <label><input type="checkbox" name="other"> Другой или неясный ингредиент</label>
      <button type="submit">Проверить состав</button>
      <p class="notice" role="status" hidden></p>
    </form>
  </details>`;
}

app.addEventListener("submit", event => {
  const form = event.target;
  if (!form.matches(".prepared-label-form")) return;
  event.preventDefault();
  const data = new FormData(form);
  const result = E.assessPreparedLabel(lib, s, form.dataset.date, form.dataset.food,
    Number(data.get("age")), data.getAll("extra"));
  const advice = [];
  if (!result.ageMatches) advice.push("Маркировка не подходит по возрасту. Выберите другую упаковку или домашний вариант.");
  if (result.restricted.length) advice.push(`В составе есть исключённые ингредиенты: ${result.restricted.join(", ")}. Выберите другой состав.`);
  if (result.allergens.length) advice.push(`Незнакомые компоненты с аллергенами: ${result.allergens.join(", ")}. Для знакомства с основным продуктом выберите более простой состав или домашнее блюдо.`);
  if (result.unfamiliar.length) advice.push(`Незнакомые пищевые ингредиенты: ${result.unfamiliar.join(", ")}. Выберите более простой состав или домашнее блюдо.`);
  if (data.has("other")) advice.push("Если состав неясен, выберите вариант с понятным составом.");
  if (!advice.length) advice.push("По отмеченным позициям препятствий не найдено. Проверьте полный состав и инструкции производителя.");
  if (result.derivatives.length) advice.push(`Очищенные производные: ${result.derivatives.join(", ")}. Они не засчитываются как знакомство с исходным продуктом. Учитывайте маркировку, следы аллергенов и индивидуальные ограничения.`);
  const output = form.querySelector('[role="status"]');
  output.textContent = advice.join(" ");
  output.hidden = false;
});

function preparationChoices(item, date, allowed) {
  const profile = active() ? s.profile : null;
  const early = Boolean(profile && E.earlyStartRequired(profile, date));
  const standardStart = !profile || E.months(profile.born, date) >= POLICY.readiness.standard_months;
  const prepared = preparedAvailable(item, date, allowed);
  const skills = allowed && standardStart && profile?.skills_confirmed
    ? profile.food_skill : "puree";
  const family = skills === "family" && E.months(profile.born, date) >= 10 && E.known(lib, s, date).has(item.id);
  const choices = servingChoices(item, { prepared, early, skills, family });
  if (profile?.texture_approach === "pieces") {
    const piece = choices.findIndex(([heading]) => heading.includes("Мягкие кусочки"));
    if (piece > 0) choices.unshift(...choices.splice(piece, 1));
  }
  return {choices,early,prepared,profile,standardStart,skills};
}

function foodPreparation(item,date,allowed) {
  const {choices,early,prepared,profile,standardStart,skills}=preparationChoices(item,date,allowed);
  const note = early && allowed
    ? '<p class="muted">При раннем старте используйте только форму, которую одобрил педиатр. Возраст на упаковке должен подходить.</p>'
    : "";
  const readiness = profile && standardStart && allowed && item.serving_pieces &&
    !["soft_pieces", "family"].includes(skills)
    ? '<p class="muted">Для кусочков нужны подтверждённые навыки: устойчивое вертикальное положение с поддержкой, контроль головы и корпуса, умение поднести еду ко рту и справиться с текстурой.</p>'
    : "";
  return cardSection("Варианты подачи", `${note}
    ${choices.map(cardChoice).join("") || "<p>Форма подачи пока не уточнена.</p>"}${readiness}${prepared && profile ? preparedLabelForm(item, date) : ""}`);
}

function recipePreparation(item, foods, date) {
  const age = active() ? E.months(s.profile.born, date) : 0;
  const needsPieces = ["soft_pieces", "family"].includes(item.texture);
  const hasPieces = active() && age >= POLICY.readiness.standard_months &&
    s.profile.skills_confirmed && ["soft_pieces", "family"].includes(s.profile.food_skill);
  const textureAvailable = !needsPieces || hasPieces;
  const preparationText = textureAvailable
    ? esc(item.how || "Рецепт требует уточнения.")
    : "Эту форму приготовления можно предложить после подтверждения навыков мягких кусочков.";
  const texture = textureAvailable
    ? esc(item.form || "Форма подачи пока не уточнена.")
    : esc(piecesReadiness);
  const early = active() && E.earlyStartRequired(s.profile, date);
  const readyIngredients = [...new Map(foods.map(food => [food.id, food])).values()]
    .filter(food => preparedAvailable(food, date, !active() || E.foodOK(lib, s, food.id, date, true)))
    .map(food => {
      const [heading, ...paragraphs] = preparedOption(food.id, early);
      return cardChoice([`${heading} · ${food.name}`, ...paragraphs]);
    });
  const ready = readyIngredients.length
    ? cardSection("Готовые варианты для отдельных ингредиентов",
      `<p class="muted">Эти варианты относятся к указанным ингредиентам. Сохраняйте состав и подходящую ребёнку текстуру блюда.</p>${readyIngredients.join("")}`)
    : "";
  return cardSection("Варианты приготовления", `
    <h4>Ингредиенты для приготовления</h4>
    <ul>${item.ingredients.map((i) => `<li>${cap(idx.get(i.food_id)?.name)} — ${esc(i.amount ?? "-")} ${esc(i.unit || "")}</li>`).join("")}</ul>
    <p class="muted">Количество для приготовления, не норма съедания.</p>
    <h4>Как приготовить</h4><p>${preparationText}</p>`) + ready +
    cardSection("Безопасная текстура", `<p>${texture}</p>`) +
    `<details class="card-topic"><summary>Безопасность ингредиентов и хранение</summary>
      ${foods.map((food) => `<p><strong>${cap(food.name)}</strong> · ${esc(food.condition || "")} ${esc(food.safety || "")}</p>`).join("")}
      <p>${esc(item.storage || "Хранение не уточнено")}. ${esc(item.reheat || "Повторный разогрев не уточнён")}.</p></details>`;
}

function details(item, { titled = false, date = day(), meal = null, showPortion = true } = {}) {
  const food = item.ingredients ? item : idx.get(item.id) || item;
  const foods = item.ingredients
    ? item.ingredients.map((i) => idx.get(i.food_id)).filter(Boolean)
    : food.id ? [food] : [];
  const allergens = [...new Set(foods.flatMap(cardAllergens))];
  const allergy = allergens.length ? "⚠️ Аллергены: " + allergens.join(", ")
    : foods.some((food) => food.allergen == null) ? "Аллергенность не уточнена" : "";
  const allowed = !active() || E.eligible(lib, s, food, date);
  const warning = food.safety && /перекрыть дыхательные|аллерген|отравлен|глютен|молочный белок/.test(food.safety);
  const specific = foods.length ? specificSafety(food) : "";
  const content = item.ingredients ? recipePreparation(item, foods, date)
    : foodPreparation(food, date, allowed) +
      cardSection("Безопасная текстура",
        `<p>${esc(food.serving_form ? safeTexture(food) : "Текстуру пока уточняем.")}</p>`);
  const supervision = item.ingredients ? "" :
    '<p class="muted">Кормите ребёнка в вертикальном положении и оставайтесь рядом на протяжении всего кормления.</p>';
  return `<section class="card food-details">
    ${foodIllustration(food, "story-food-detail")}
    ${titled ? "" : `<h2>${cap(item.name)}</h2>`}
    ${showPortion ? cardSection("Сколько предложить", `<p>${esc(cardPortion(date, foods, item.ingredients ? { mixed: true, ...meal } : meal))}</p>`) : ""}
    ${content}
    ${specific || food.safety || allergy || supervision ? cardSection(warning || specific || allergens.length ? "Важные предупреждения" : supervision ? "Важно" : "Дополнительно", `
      ${supervision}${specific}${food.safety ? `<p class="${warning ? "warning" : "muted"}">${esc(food.safety)}</p>` : ""}
      ${allergy ? `<p class="allergen-label">${esc(allergy)}</p>` : ""}`) : ""}
  </section>`;
}
function renderCard(id) {
  const item = idx.get(id);
  if (!item) {
    go("library");
    return;
  }
  app.innerHTML =
    title("Карточка", cap(item.name)) +
    (active() && !item.ingredients ? `<p class="notice">${statusText(E.introduction(lib,s,item.id))}</p>` : "") +
    details(item, { titled: true }) +
    (active()
      ? `<div class="notice ${E.eligible(lib, s, item, day()) ? "" : "warning"}">${E.eligible(lib, s, item, day()) ? "Доступно с текущими возрастом, навыками и ограничениями." : "Не предлагается автоматически с текущим возрастом, навыками или ограничениями."}</div>${button("➕ Добавить в дневник", `add:${id}`, "primary")}${!item.ingredients ? button("✅ Уже пробовали", `known:${id}`) : ""}`
      : "") +
    '<a class="button" href="#library">← Библиотека</a>' +
    home();
}
function clarifyLinks() {
  return E.profileNameIssues(lib,s.profile,s).length ? `<a class="button primary" href="#clarify/${encodeURIComponent(location.hash.slice(1)||"today")}">Уточнить продукт</a>` : '';
}
function nameIssueNotice() {
 const issues=E.profileNameIssues(lib,s.profile,s);
 return issues.length?`<div class="notice"><p>Нужно уточнить: ${issues.map(i=>esc(i.term)).join(", ")}. Неоднозначные названия не подменяются автоматически.</p>${clarifyLinks()}</div>`:"";
}
function renderClarify(arg) {
 if(arg){let route="today";try{route=decodeURIComponent(arg)}catch{};s.ui.clarifyReturn=/^(today|plan|settings|diary)(\/|$)/.test(route)?route:"today";}
 const issues=E.profileNameIssues(lib,s.profile,s),labels={excluded_names:"Исключения",unavailable_foods:"Недоступные продукты",introduced_names:"Уже введены",unknown_reactions:"Реакция — продукт на проверку"};
 const query=s.ui.clarifyQuery||"",found=E.recognizeName(lib,query,{foodsOnly:true}),choices=[...new Map([...found.matches,...found.suggestions].map(f=>[f.id,f])).values()];
 const candidate=s.ui.nameFix,draft=candidate&&["excluded_names","unavailable_foods","introduced_names","unknown_reactions"].includes(candidate.field)&&Number.isInteger(candidate.index)&&candidate.index>=0&&lib.foods.some(f=>f.id===candidate.key)?candidate:null;
 app.innerHTML=title("Профиль", "Уточним названия")+field("Найти продукт в библиотеке", "clarify-query",query,"text")+(draft?`<div class="card"><p>${draft.field==="unknown_reactions" ? `Указать «${cap(idx.get(draft.key)?.name)}» как подозреваемый продукт? История реакции сохранится, продукт будет на проверке педиатра. Это не диагноз.` : `Заменить «${esc(draft.raw)}» на «${cap(idx.get(draft.key)?.name)}» в разделе «${labels[draft.field]}»?`}</p>${button("Подтвердить название","confirmName","primary")}</div>`:"")+issues.map(i=>`<div class="card"><h2>${esc(i.term)}</h2><p>${labels[i.field]}: ${i.status==="ambiguous"?"подходит несколько названий — выберите нужное":"такого названия не удалось найти"}.</p>${(query?choices:i.suggestions).map(f=>button(cap(f.name),`fixName:${i.field}|${i.index}|${f.id}`,"wide")).join("")}<p>Если нужного варианта нет, исправьте название в профиле. Медицинские исключения не будут проигнорированы.</p></div>`).join("")+(issues.length?"":"<p>Названия уточнены. Меню можно открыть.</p>")+`<a class="button" href="#settings">Исправить в профиле</a><a class="button" href="#plan">План на месяц</a><a class="button" href="#${esc(s.ui.clarifyReturn||"today")}">Назад</a>`;
 const input=$("#clarify-query");input.oninput=()=>{const position=input.selectionStart;s.ui.clarifyQuery=input.value;persist().catch(errorMessage);renderClarify();$("#clarify-query").focus();$("#clarify-query").setSelectionRange(position,position);};
}
function renderSwap(arg) {
 const [date,id]=decodeURIComponent(arg||"").split("|"),meal=s.menus[date]?.find(m=>m.id===id);
 if(!meal||meal.status!=="pending"){go("today/"+date);return}
 const allOptions=E.mealChangeOptions(lib,s,date,id),draft=s.ui.swap?.context===arg?s.ui.swap:null;
 const query=draft?.query||"",options=Object.fromEntries(Object.entries(allOptions).map(([mode,items])=>[mode,items.filter(i=>!query||E.norm(i.name).includes(E.norm(query))||E.recognizeName(lib,query).matches.some(f=>f.id===i.id))]));
 const labels={same:"Другое блюдо с тем же новым продуктом",new:"Другой подходящий новый продукт",familiar:"Блюдо из знакомых продуктов"};
 app.innerHTML=title("Меню дня", "Чем заменим блюдо?")+`<p>${cap(meal.name)}</p>`+(!draft?.confirm?field("Поиск вариантов", "swap-search",query,"text"):"")+(draft?.confirm?`<div class="card"><h2>Проверьте замену</h2><p>${cap(meal.name)} → ${cap(idx.get(draft.key)?.name)}</p><p>${draft.mode==="familiar"?"Знакомство с новым продуктом перенесётся. Продукт не будет считаться введённым.":"Изменится предложение в меню, а не фактическая запись дневника."}</p>${button("Подтвердить замену","swapConfirm","primary")}</div>`:"")+Object.entries(labels).map(([mode,label])=>`<div class="card">${button(label,`swapMode:${mode}`,"wide")}${draft?.mode===mode&&!draft.confirm?(options[mode].length?options[mode].map(i=>button(cap(i.name),`swapPick:${date}|${id}|${mode}|${i.id}`,"wide")).join(""):(query&&allOptions[mode].length?'<p>По этому названию ничего не найдено. Очистите поиск или выберите другое действие.</p>'+button('Очистить поиск','swapClear'):'<p>Сейчас подходящих вариантов нет с учётом возраста, навыков, ограничений и сегодняшнего знакомства. Можно выбрать другое действие ниже.</p>')):""}</div>`).join("")+button("Указать, что ребёнок съел",`other:${date}|${id}`,"wide")+button("Пропустить приём прикорма",`skip:${date}|${id}`,"wide")+`<a class="button" href="#meal/${encodeURIComponent(date+"|"+id)}">Назад</a>`;
 const input=$("#swap-search");if(input)input.oninput=()=>{const position=input.selectionStart;s.ui.swap={...(s.ui.swap||{}),context:arg,query:input.value};persist().catch(errorMessage);renderSwap(arg);$("#swap-search").focus();$("#swap-search").setSelectionRange(position,position);};
}
function hasFamiliarMenu(date) {
  const known = E.known(lib, s, date);
  return lib.foods.some((food) => known.has(food.id) && E.foodOK(lib, s, food.id, date));
}
const earlyAgreementQuestion = "Вы согласовали начало прикорма с педиатром?";

function earlyStartActions(date) {
  if (date !== day() || !E.earlyStartRequired(s.profile, date)) return "";
  const access = E.feedingAccess(s.profile, date);
  if (access === "agreement") return `<section class="card"><h2>${earlyAgreementQuestion}</h2><div class="row">${button("Да, согласовано", "earlyAgreement:yes", "primary")}${button("Пока нет", "earlyAgreement:no")}</div></section>`;
  if (access === "readiness") return `<section class="card"><h2>Есть ли признаки готовности к прикорму?</h2><p>Ребёнок удерживает голову и корпус вертикально с поддержкой, координирует движения рук, глаз и рта и может проглатывать пищу.</p>${button("Подтверждаю готовность", "earlyReady", "primary")}</section>`;
  return "";
}

function earlyStartNotice(date) {
  return E.earlyStartRequired(s.profile, date) ? `<p class="notice">${esc(POLICY.readiness.early_advice)}</p>` : "";
}
const mealSlotIcons = new Map([
  ["Завтрак", "☀️"],
  ["Обед", "🍲"],
  ["Перекус", "🍎"],
  ["Полдник", "🍎"],
  ["Ужин", "🌙"],
]);

function mealSlotLabel(slot) {
  const icon = mealSlotIcons.get(slot);
  return `<span class="meal-slot">${icon ? `<span aria-hidden="true">${icon}</span> ` : ""}${esc(slot)}</span>`;
}

function todayMealCard(meal, date, isToday) {
  const status = {
    done: "Сохранено",
    skipped: "Не пробовали",
    refused: "Отказался",
    pending: isToday ? "Не отмечено" : "Запланировано",
  }[meal.status];
  const allergen = meal.ingredients.some((id) => E.allergenGroups(idx.get(id)).length);
  return `<button class="card item meal-card" data-action="meal:${date}|${esc(meal.id)}">
    <span>
      <small class="meal-meta">${mealSlotLabel(meal.slot)} · ${status}</small>
      <strong>${cap(meal.name)}${meal.newIDs.length ? '&nbsp;<span class="meal-new" role="img" aria-label="Новый продукт">🆕</span>' : ""}</strong>
      ${allergen ? '<small class="meal-allergen">⚠️ Аллерген</small>' : ""}
    </span>
    <span class="meal-card-end">${foodIllustration(idx.get(meal.key) || idx.get(meal.ingredients[0]), "story-meal-art")}<span aria-hidden="true">›</span></span>
  </button>${isToday && meal.entryID ? button("Изменить запись", "editentry:" + meal.entryID) : ""}`;
}

function todayDiaryCard(row) {
  const status = {
    eaten: "Поели",
    offered: "Было предложено",
    skipped: "Не пробовали",
    refused: "Отказался",
  }[row.status];
  const slot = row.slot && row.slot !== "-" ? mealSlotLabel(row.slot) : "";
  const serving = [row.form, row.quantity].filter((value) => value && value !== "-").join(" · ");
  const note = [row.reaction === "Нет реакции" ? "" : row.reaction, row.comment]
    .filter((value) => value && value !== "-").join(" · ");
  return `<article class="card item meal-card">
    <div>
      <small class="meal-meta">${slot}${slot && status ? " · " : ""}${esc(status)}</small>
      <strong>${cap(row.dish || row.name)}</strong>
      ${serving ? `<small class="meal-meta">${esc(serving)}</small>` : ""}
      ${note ? `<small class="meal-meta">${esc(note)}</small>` : ""}
    </div>
  </article>
    ${!row.consumption_unknown ? button("Изменить запись", `editentry:${row.id}`) : ""}`;
}

function dueNext(period, date) {
  if (!period || period.anchor_pending) return null;
  const next = E.periodEnd(s,period);
  if (date < E.addDays(next,-7) || next >= E.addMonths(s.profile.born,24)) return null;
  return s.periods.find(item=>item.start===next && !item.accepted);
}

function todayApprovals(period, date) {
  const reviews = lib.foods.filter(food => s.decisions[food.id] === "pending");
  const plan = period && !period.accepted && (period.ids.length || hasFamiliarMenu(date))
    ? period : dueNext(period,date);
  if (!reviews.length && !plan) return "";
  return `<section class="today-approvals card" aria-labelledby="today-approvals-heading">
    <h2 id="today-approvals-heading">На согласовании</h2>
    ${reviews.map(food => `<div class="today-approval">
      <h3>🩺 ${cap(food.name)}</h3>
      <p>Знакомство приостановлено. Ожидается решение врача.</p>
      <a class="button" href="#diary/${esc(food.id)}">Указать решение врача</a>
    </div>`).join("")}
    ${plan ? `<div class="today-approval">
      <h3>📋 Новый план прикорма готов</h3>
      <p>Посмотрите продукты, с которыми малыш познакомится в ближайший месяц.</p>
      <a class="button" href="${plan === period ? "#plan" : `#plan/${plan.start}`}">Посмотреть план</a>
    </div>` : ""}
  </section>`;
}

function currentPlan(date) {
  const period = E.currentPeriod(lib, s, date);
  if (period?.accepted && !period.anchor_pending && period.projected_from < date)
    E.refreshPeriods(lib, s, date);
  return period;
}

async function renderToday(selected) {
  const today = day();
  const date = E.validDate(selected) ? selected : today;
  const isToday = date === today;
  const isPast = date < today;
  todayRenderedOn = today;
  const period = isToday ? currentPlan(date) : null;
  if (period?.accepted && !period.anchor_pending && E.addDays(E.periodEnd(s, period), -7) <= today)
    E.createPeriod(lib, s, E.periodEnd(s, period));
  const menu = isPast ? [] : E.previewMenu(lib, s, date, today);
  if (isToday) await persist();

  const age = E.months(s.profile.born, date);
  const suggestion = E.textureSuggestion(s.profile, date);
  const needsPlan = period && !period.accepted && (period.ids.length || hasFamiliarMenu(date));
  const reason = E.reason(lib, s, date);
  const safetyNotice = nameIssueNotice();
  const medicalRisk = s.profile.risk !== "no" || !s.profile.ready;
  const water = age >= POLICY.readiness.standard_months
    ? POLICY.water.text
    : "Вопрос воды при раннем старте согласуйте с врачом.";
  let mealCards;
  if (isPast) {
    const history = s.diary.filter(row => row.day === date);
    const missed = E.hasUnmarkedMeals(lib, s, date, today);
    mealCards = (history.map(todayDiaryCard).join("") ||
      '<p class="notice">За этот день нет записей в дневнике.</p>') +
      (missed ? '<p class="notice">Неотмеченные приёмы учтены как пропуск.</p>' : "") +
      (date >= s.profile.born ? button("Добавить запись за этот день", `addPast:${date}`) : "");
  } else if (menu.length) {
    mealCards = menu.map((meal) => todayMealCard(meal, date, isToday)).join("");
  } else if (!isToday) {
    mealCards = '<p class="notice">На этот день меню пока не запланировано.</p>';
  } else if (!needsPlan) {
    mealCards = `<div class="card"><h2>План пока недоступен</h2><p>${esc(reason)}</p>
      <a class="button" href="#settings">Проверить профиль</a>
      <a class="button" href="#preparation">Подготовка</a></div>`;
  } else {
    mealCards = "";
  }

  if (isToday) {
    const shown = new Set(menu.map(m => m.entryID).filter(Boolean));
    mealCards += s.diary.filter(r => r.day === date && !shown.has(r.id)).map(todayDiaryCard).join("");
    mealCards += button("Добавить запись за этот день", "addPast:" + date);
  }
  app.innerHTML = `<div class="today-screen">
    <h1 class="today-heading">Что сегодня на столе?</h1>
    <p class="today-child">${esc(s.profile.name)} · ${age} мес.</p>
    ${isToday ? todayApprovals(period, date) : ""}
    ${safetyNotice}
    ${medicalRisk && (menu.length || needsPlan || date > today) ? `<p class="notice warning">${esc(reason)}</p>` : ""}
    <div class="today-meals">
      ${mealCards}
      ${isToday ? earlyStartActions(date) : ""}
    </div>
    <details class="notice today-guidance">
      <summary>Рекомендации по прикорму</summary>
      ${earlyStartNotice(date)}
      ${suggestion ? `<p>${esc(suggestion.text)}. Пюре можно сохранять. Текстура не меняется автоматически.</p>
        <a href="#settings">Проверить освоенные навыки</a>` : ""}
      <p>${esc(water)} ${esc(POLICY.feeding_reminder)} Объём — по аппетиту.</p>
      <h3>Как постепенно менять текстуру</h3>
      <ul>${textureSteps.map(([stage, text]) => `<li><strong>${esc(stage)}</strong> · ${esc(text)}</li>`).join("")}</ul>
      <p>${esc(piecesReadiness)}</p>
      <h3>Готовое детское питание</h3>
      <ul>${jarChecklist.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>
    </details>
    <div class="today-date">
      ${isPast || age < POLICY.readiness.minimum_months ? "" : `<details class="notice"><summary>${esc(s.feeding_pauses?.[date] || "Отметить вакцинацию, болезнь или паузу")}</summary><form id="feeding-pause">${select("На выбранную дату", "reason", [["", "Без паузы"], ...E.feedingPauseReasons.map(reason => [reason, reason])], s.feeding_pauses?.[date] || "")}<button type="submit">Сохранить отметку</button></form></details>`}
      <div class="today-date-controls" role="group" aria-label="Выбор дня">
        <button data-action="day:${E.addDays(date, -1)}" aria-label="Предыдущий день">←</button>
        <time datetime="${date}" aria-live="polite">${dateText(date)}</time>
        <button data-action="day:${E.addDays(date, 1)}" aria-label="Следующий день">→</button>
      </div>
      ${isToday ? "" : button("Вернуться к сегодня", "day:today")}
    </div>
  </div>`;
  const pause = $("#feeding-pause");
  if (pause) pause.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      E.setFeedingPause(lib, s, date, new FormData(pause).get("reason"), today);
      await persist();
      await renderToday(date);
    });
  };
}

function renderSkipChoice(arg){
 const [date,id]=decodeURIComponent(arg||"").split("|");
 const menu=s.menus[date]||[];if(!menu.some(m=>m.id===id&&m.status==="pending")){go("today/"+date);return;}
 app.innerHTML=title("Меню дня","Что пропускаем?")+button("Только этот приём",`skip:${date}|${id}`)+button("Весь день",`skipWhole:${date}`)+`<a class="button" href="#meal/${encodeURIComponent(date+"|"+id)}">Назад</a>`;
}
function renderMeal(arg, projection) {
  const [d, id] = decodeURIComponent(arg || "").split("|");
  const isFuture = d > day();
  const menu = projection?.meals || (isFuture ? E.previewMenu(lib, s, d) : s.menus[d] || []);
  const meal = menu.find((item) => item.id === id);
  if (!meal) {
    go("today");
    return;
  }
  if (!projection && d <= day()) {
    s.ui.lastMeal = { day: d, id };
    persist().catch(errorMessage);
  }
  const components = meal.snapshot.components || [];
  const hasMultiple = components.length > 1;
  const mealContext = { count: menu.length, mixed: Boolean(hasMultiple || meal.snapshot.ingredients), steps: meal.introduction_steps };
  const foodItems = meal.ingredients.map((id) => idx.get(id)).filter(Boolean);
  const allergens = [...new Set(foodItems.flatMap(E.mainAllergenGroups))];
  const steps = (meal.introduction_steps || []).map(step => {
    const name = meal.ingredients.length > 1 ? `${cap(idx.get(step.id)?.name)} · ` : "";
    return `<p><strong>${esc(name)}${step.day === 1 ? "Новое знакомство" : "Знакомство"} · День ${step.day} из ${step.total}</strong></p>`;
  }).join("");
  const timing = steps ? "В первой половине дня, при хорошем самочувствии." : {
    "Завтрак": "Утром.",
    "Обед": "Днём.",
    "Ужин": "Вечером.",
    "Перекус": "Между основными приёмами, по аппетиту.",
    "Полдник": "Во второй половине дня.",
  }[meal.slot];
  const status = steps || (meal.newIDs.length && meal.status !== "pending" ? "<p>Знакомство отмечено в дневнике</p>" : "<p>Знакомые продукты</p>");
  const mealStatus = `<div class="card">${status}${allergens.length ? `<p>Основные аллергены: ${esc(allergens.join(", "))}</p>` : ""}${timing ? `<p>Когда предложить: ${timing}</p>` : ""}</div>`;
  app.innerHTML =
    title(`${dateText(d)} · ${mealSlotLabel(meal.slot)}`, cap(meal.name)) + mealStatus +
    (hasMultiple
      ? `<div class="card food-details">${cardSection("Сколько предложить", `<p>${esc(cardPortion(d, foodItems, mealContext))}</p>`)}</div>` +
        components.map(component => details(component, { date: d, showPortion: false })).join("")
      : details(components[0] || meal.snapshot, { titled: true, date: d, meal: mealContext })) +
    (!projection && meal.status === "pending" && d <= day()
      ? button("✅ Поели", `ate:${d}|${id}`, "primary") +
        button("Пропустили день", `skipChoice:${d}|${id}`) +
        button("Отказался", `refuse:${d}|${id}`) +
        button("Поели другое", `other:${d}|${id}`)
      : `<p>${projection ? "Только просмотр. Дневник не изменяется." : d > day() ? "Будущий день: только просмотр. Дата и дневник не изменяются." : "Этот приём уже отмечен."}</p>`) +
    `<a class="button" href="#${projection ? "plan/" + projection.start : "today/" + d}">${projection ? "← К прогнозу месяца" : "← К меню дня"}</a>`;
}

function grouped(ids) {
  const groups = new Map();
  for (const id of ids) {
    const i = idx.get(id);
    if (!i) continue;
    const c = i.category;
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(i);
  }
  return [...groups]
    .map(
      ([c, items]) =>
        `<details open class="plan-group"><summary>${storyIcon(categoryIllustrations.get(c) || "basket", "story-category-art")}${esc(c)} · ${items.length}</summary><ul>${items.map((i) => `<li data-food-id="${esc(i.id)}">${cap(i.name)} ${E.allergenGroups(i).length ? "⚠️ Аллерген" : ""} ${E.known(lib, s).has(i.id) ? "<small>уже введён</small>" : ""}</li>`).join("")}</ul></details>`,
    )
    .join("");
}
function replacePlanFoods(period, proposals) {
  period.ids = [...new Set(period.ids.map(id => proposals.find(([from]) => from === id)?.[1] || id))];
  period.omitted = [...new Set([...(period.omitted || []), ...proposals.map(([id]) => id)])];
  period.replacement_ids = [...new Set([...(period.replacement_ids || []), ...proposals.map(([, id]) => id)])];
  period.revision++;
}

function applySimulation(target, changes, date) {
  const period = target.periods.find(item => item.start === changes.start);
  const excluded = new Set(changes.excluded);
  const occupied = new Set(period?.ids || []);
  for (const [from, to] of changes.replacements) {
    if (!occupied.has(from) || occupied.has(to) || excluded.has(to) ||
        !E.foodOK(lib, target, to, date, true, true))
      throw Error("Выберите безопасную замену из доступных продуктов.");
    occupied.delete(from);
    occupied.add(to);
  }
  if (period && changes.replacements.length) replacePlanFoods(period, changes.replacements);
  if (excluded.size) {
    target.profile.excluded_names = [...new Set([
      ...(target.profile.excluded_names || []), ...[...excluded].map(id => idx.get(id).name),
    ])];
  }
  E.reconcileProfile(lib, target, date);
}

function readSimulationChanges(form) {
  const fields = new FormData(form);
  const excluded = E.split(fields.get("excluded")).map(name => E.resolve(lib,name).filter(food => !food.ingredients));
  if (excluded.some(matches => matches.length !== 1)) throw Error("Уточните названия продуктов для исключения.");
  const from = fields.getAll("replace_from"), to = fields.getAll("replace_to");
  if (from.some((value, index) => Boolean(value) !== Boolean(to[index])))
    throw Error("Укажите оба продукта для каждой замены.");
  return {...simulation, excluded:[...new Set(excluded.map(([food]) => food.id))],
    replacements:from.map((value,index) => [value,to[index]]).filter(([value]) => value)};
}

function simulationForm(period, date) {
  const choices = [...lib.foods].sort((a,b) => a.name.localeCompare(b.name, "ru"));
  const recipeOptions = choices.filter(food => !period?.ids.includes(food.id) &&
    E.foodOK(lib, s, food.id, date, true, true));
  return `<section class="card" aria-label="Предпросмотр изменений"><h2>Предпросмотр изменений</h2>
    <p>Вы можете посмотреть, как изменится питание малыша. Ваш текущий план и дневник пока не изменены.</p>
    <form id="plan-simulation">
      <label>Временно исключить продукты (через запятую)
        <input name="excluded" value="${esc(simulation.excluded.map(id => idx.get(id).name).join(", "))}" maxlength="5000">
      </label>
      <details ${simulation.replacements.length || simulation.slots > 1 ? "open" : ""}><summary>Замены в текущем плане</summary>
        ${Array.from({length:simulation.slots || 1}, (_,i) => `<fieldset>
          ${select("Какой продукт заменить", "replace_from", [["", "Без замены"], ...(period?.ids || []).map(id => [id, cap(idx.get(id)?.name)])], simulation.replacements[i]?.[0] || "", `replace_from_${i}`)}
          ${select("На какой продукт", "replace_to", [["", "Выберите продукт"], ...recipeOptions.map(food => [food.id, cap(food.name)])], simulation.replacements[i]?.[1] || "", `replace_to_${i}`)}
        </fieldset>`).join("")}
        ${button("Добавить ещё замену", "simulationAdd")}
      </details>
      <button>Обновить предпросмотр</button>
    </form>
    ${button("Применить изменения", "simulationApply", "primary")}
    ${button("Отменить", "simulationCancel")}
  </section>`;
}

function forecastRows(period, rows, history) {
  const byDate = new Map();
  for (const row of history) {
    const list = byDate.get(row.day) || [];
    list.push(row);
    byDate.set(row.day, list);
  }
  const lines = [];
  for (let date = period.start; date < period.end; date = E.addDays(date, 1)) {
    const projected = rows.get(date);
    const entries = (byDate.get(date) || []).filter(row =>
      !projected?.meals.some(meal => meal.entryID === row.id || meal.id === row.id));
    const facts = entries.map(row => esc(row.dish || row.name)).join(", ");
    lines.push(`<li><strong>${dateText(date)}</strong> · ${projected?.meals.length
      ? projected.meals.map(meal => {
        const tag = meal.ingredients.some(id => E.allergenGroups(idx.get(id)).length) ? " · ⚠️ Аллерген" : "";
        const intro = meal.introduction_steps?.map(step => ` · ${step.day === 1 ? "Новый продукт" : "Знакомство"}: ${cap(idx.get(step.id)?.name)} · День ${step.day} из ${step.total}`).join("") || "";
        return `<div>${button(`${mealSlotLabel(meal.slot)} — ${esc(meal.name)}${tag}${intro}`, `forecastDish:${date}|${meal.id}`)}</div>`;
      }).join("") + facts : entries.length ? facts :
        esc(s.feeding_pauses?.[date] || "Нет записей или подходящего меню")}</li>`);
  }
  return lines.join("");
}

async function renderPlan(selected) {
  const now = day();
  const dayLimit = E.addMonths(s.profile.born, 24);
  const realAnchor = E.feedingAnchor(s, "");
  const anchor = realAnchor || now;
  const current = Math.min(E.feedingMonth(anchor, now), Math.max(0,E.feedingMonth(anchor,E.addDays(dayLimit,-1))));
  const last = Math.max(0, E.feedingMonth(anchor, E.addDays(dayLimit, -1)));
  const index = E.validDate(selected) ? Math.min(last, E.feedingMonth(anchor, selected)) : current;
  if (now >= dayLimit && !realAnchor) {
    app.innerHTML = title("План прикорма", "Прогноз завершён") + "<p>Прогноз доступен до двухлетнего возраста.</p>";
    return;
  }
  const start = E.addMonths(anchor, index);
  const edge = E.addMonths(anchor, index + 1);
  const end = edge < dayLimit ? edge : dayLimit;
  const period = {start, end};
  const date = start > now ? start : now;
  const previous = index < current || now >= dayLimit;
  const currentStart = E.addMonths(anchor,current);
  const knownPeriod = s.periods.find(item => item.start === currentStart || item.anchor_pending);
  const editable = index === current && !previous && !simulation;
  const currentPeriod = editable ? currentPlan(now) : knownPeriod;
  if (editable && currentPeriod?.accepted && !currentPeriod.anchor_pending && E.addDays(E.periodEnd(s, currentPeriod), -7) <= now)
    E.createPeriod(lib, s, E.periodEnd(s, currentPeriod));
  const live = previous ? null : index === current ? currentPeriod : s.periods.find(item => item.start === start);
  if (editable) await persist();
  const status = previous ? "Завершённый период" : live?.accepted ? "Согласовано" :
    live ? "Ожидает согласования" : "Прогноз";
  const history = s.diary.filter(row => row.day >= start && row.day < end);
  const controls = `<div class="today-date-controls" role="group" aria-label="Выбор месяца">
    ${index ? `<a class="button" href="#plan/${E.addMonths(anchor,index-1)}" aria-label="Предыдущий месяц">←</a>` : "<span></span>"}
    <strong>${index + 1}-й месяц прикорма</strong>
    ${index < last ? `<a class="button" href="#plan/${E.addMonths(anchor,index+1)}" aria-label="Следующий месяц">→</a>` : "<span></span>"}
    </div>${index !== current ? '<a class="button" href="#plan">Вернуться к текущему месяцу</a>' : ""}`;
  if (location.hash.split("/")[0] !== "#plan") return;
  app.innerHTML = title("План на месяц", "Ваш ближайший месяц") + controls +
    `<p>${dateText(start)} — ${dateText(E.addDays(end,-1))} · ${status}</p>
    ${realAnchor ? "" : "<p>Даты предварительные и уточнятся после первого фактического кормления.</p>"}
    ${live && !live.accepted && live.legacy_plans?.length ? '<p class="notice">План обновлён. Подтвердите новый список продуктов.</p>' : ""}
    ${!live && index === current && !previous ? `<p>${esc(E.reason(lib,s,now))}</p>` : ""}
    ${index > current ? "<p>Предварительный план. Будет автоматически уточняться по мере знакомства малыша с продуктами.</p>" : ""}
    ${nameIssueNotice()} ${index === current ? earlyStartActions(now) : ""}
    ${simulation ? simulationForm(currentPeriod, now) : button("Попробовать изменить план", "simulationStart")}
    <section id="plan-overview" aria-live="polite"></section>
    <details id="plan-days"><summary>Посмотреть меню на месяц</summary><ol></ol></details>
    <div id="month-actions"></div>`;
  const actions = $("#month-actions");
  const showActions = (ids, rows) => {
    if (previous || simulation || !E.ready(s.profile,date) || (index===current && !live)) return;
    const key = live?.start || start;
    const menuFoods = rows ? [...new Set([...rows.values()].filter(r=>r.day>=date && r.day<end)
      .flatMap(r=>r.meals.filter(m=>m.status==="pending").flatMap(m=>m.ingredients)))] : [];
    monthView = {start:key, ids:[...ids], menuFoods};
    const unavailable = (live?.initial_ids || []).filter(id => !live.omitted?.includes(id) &&
      !E.known(lib,s,now).has(id) && !E.planFoodOK(lib,s,id,E.addDays(end,-1),true));
    const postponed = (live?.replacement_ids || []).filter(id => !ids.includes(id) &&
      !live.omitted?.includes(id) && !unavailable.includes(id) && !E.known(lib,s,now).has(id));
    const names = list => list.map(id=>cap(idx.get(id)?.name)).join(", ");
    actions.innerHTML =
      (unavailable.length ? `<p class="notice">Возраст или ограничения не позволяют включить в меню: ${names(unavailable)}.</p>` : "") +
      (postponed.length ? `<p class="notice">Срок знакомства уточнён с учётом предыдущих проб и готовности к другим продуктам: ${names(postponed)}.</p>` : "") +
      `<div class="row">
        ${live?.accepted ? '<button type="button" disabled>✓ План принят</button>' : button("Согласовать план", "accept:"+key, "primary")}
        ${button(s.draft?.type==="replace" && s.draft.start===key ? "Продолжить замены" : "Изменить план", "edit:"+key)}
      </div>` + (live ? `<a class="button" href="#shopping/${key}">🛒 Список покупок</a>` : "");
  };
  if (editable && live) showActions(live.ids);
  const form = $("#plan-simulation");
  if (form) form.onsubmit = event => {
    event.preventDefault();
    run(() => {
      const changes = readSimulationChanges(form);
      applySimulation(structuredClone(s), changes, now);
      simulation = changes;
      renderPlan(selected).catch(errorMessage);
    });
  };

  const panel = $("#plan-overview");
  const calendar = $("#plan-days");
  calendar.open = forecastCard?.start === start;
  forecastCard = null;
  const draw = (ids, rows, model = s) => {
    const visibleRows = new Map([...rows].filter(([date]) => date >= start && date < end));
    for (const row of history) {
      if (simulation || row.day >= now || !row.snapshot || row.status !== "eaten") continue;
      const actual = visibleRows.get(row.day) || {day:row.day,meals:[]};
      if (actual.meals.some(m => m.entryID === row.id || m.id === row.id)) continue;
      actual.meals.push({id:row.id,slot:row.slot,name:row.dish || row.name,ingredients:row.ingredients,
        newIDs:row.newIDs || [],snapshot:row.snapshot,status:"done"});
      visibleRows.set(row.day,actual);
    }
    const startAge = E.months(s.profile.born,start), endAge = E.months(s.profile.born,E.addDays(end,-1));
    const mealCounts = [...visibleRows.values()].filter(row => row.meals.length).map(row => row.meals.length);
    const serving = E.textureSuggestion(s.profile, date);
    const familiar = [...E.known(lib, model, E.addDays(start,-1))].map(id => idx.get(id));
    const previousCategories = new Set(familiar.map(food => food?.category));
    const previousAllergens = new Set(familiar.flatMap(E.mainAllergenGroups));
    const categories = [...new Set(ids.map(id => idx.get(id)?.category))]
      .filter(category => category && !previousCategories.has(category));
    const allergens = [...new Set(ids.flatMap(id => E.mainAllergenGroups(idx.get(id))))]
      .filter(group => !previousAllergens.has(group));
    panel.innerHTML = `<h2>Новые продукты</h2>${ids.length ? grouped(ids) : "<p>Новых продуктов нет.</p>"}
      <section class="card"><h2>Развитие питания</h2>
        <p>Возраст малыша: ${startAge === endAge ? startAge : `${startAge}–${endAge}`} мес.</p>
        <p>Приёмы прикорма в день: ${mealCounts.length ? [...new Set(mealCounts)].sort().join("–") : E.slots(s.profile,date).length}.</p>
        <p>Новые категории: ${esc(categories.join(", ") || "—")}.</p>
        <p>Новые аллергены: ${esc(allergens.join(", ") || "—")}.</p>
        <p>${esc(serving?.text || piecesReadiness)} Текстура меняется после подтверждения навыков.</p></section>`;
    calendar.ontoggle = () => {
      if (!calendar.open) return;
      calendar.querySelector("ol").innerHTML = forecastRows(period, visibleRows, history);
      calendar.onclick = event => {
        const action = event.target.closest("[data-action^='forecastDish:']");
        if (!action) return;
        const key = action.dataset.action.slice("forecastDish:".length);
        const row = visibleRows.get(key.split("|")[0]);
        if (!row) return;
        forecastCard = {...row, start};
        go("forecast-meal/" + encodeURIComponent(key));
      };
    };
  };
  if (previous) {
    const knownBefore = E.known(lib,s,E.addDays(start,-1));
    draw([...new Set(history.filter(row => row.status === "eaten" && !row.consumption_unknown)
      .flatMap(row => row.ingredients))].filter(id => !knownBefore.has(id)), new Map());
    return;
  }

  const signature = JSON.stringify([now,s.profile,s.diary,s.periods,s.decisions,s.feeding_pauses,s.meal_overrides,s.menus,s.changes,simulation]);
  if (forecastSession?.signature !== signature) {
    const copy = structuredClone(s);
    if (simulation) applySimulation(copy, simulation, now);
    forecastSession = {signature, session:E.monthlyForecast(copy,now)};
  }
  const {session} = forecastSession;
  if (editable && live) draw(live.ids.filter(id => !E.known(lib,s,now).has(id)), session.rows);
  else panel.innerHTML = '<p>Рассчитываем прогноз…</p>';
  const openMenu = () => {
    if (!calendar.open) return;
    calendar.querySelector("ol").innerHTML = "<li>Рассчитываем прогноз…</li>";
  };
  calendar.ontoggle = openMenu;
  while (session.next < end && panel.isConnected) {
    await new Promise(resolve => setTimeout(resolve, 0));
    if (panel.isConnected) E.advanceForecast(lib,session,end,2);
  }
  if (!panel.isConnected) return;
  const existing = E.known(lib,s,now);
  const ids = [...new Set([...session.rows.values()].filter(row => row.day >= start && row.day < end)
    .flatMap(row => row.meals).filter(meal => meal.status === "pending").flatMap(meal => meal.newIDs))]
    .filter(id => !existing.has(id));
  const displayed = editable && live ? live.ids.filter(id=>!existing.has(id)) : ids;
  draw(displayed,session.rows,session.state);
  showActions(displayed,session.rows);
  calendar.ontoggle();
}

function monthFoods(date) {
  if (!E.validDate(date)) return [];
  const period=s.periods.find(p=>p.accepted && (p.anchor_pending ? date===day() :
    p.start<=date && date<E.periodEnd(s,p)));
  if (!period) return [];
  return [...new Set([...(period.initial_ids||[]),...period.ids])]
    .filter(id=>idx.has(id) && !period.omitted?.includes(id) && !period.excluded_ids?.includes(id));
}

function entrySuggestions(ids,date) {
  if (!E.validDate(date)) return "";
  return ids.map(id=>{
    const item=idx.get(id);
    if (!item) return "";
    const title=item.name==="кукурузная крупа" ? "Кукурузная каша" : cap(item.name);
    if (!E.eligible(lib,s,item,date))
      return `<p class="notice">${cap(item.name)}. Можно записать фактическое кормление. Рекомендации сейчас недоступны.</p>`;
    const {choices}=preparationChoices(item,date,true);
    return `<details class="card-topic"><summary>${title} · приготовление и подача</summary>
      <button type="button" data-fill="dish" value="${title}">Указать блюдо «${title}»</button>
      ${choices.map(([label,...notes])=>`<p><button type="button" data-fill="preparation" value="${esc(label)}">${esc(label)}</button></p>
      ${notes.map(note=>`<p>${esc(note)}</p>`).join("")}`).join("")}</details>`;
  }).join("");
}

function renderEntry() {
 const d=s.draft?.type==="entry"?s.draft:null;if(!d){go("diary");return;}
 d.originDay ||= d.day;
 d.slot ||= s.menus[d.originDay]?.find(m=>m.id===d.mealID)?.slot || "-";d.ids ||= [...(d.ingredients||[])];d.consumed_ids ||= [...(d.ids||[])];
 if(!d.v23_entry_normalized){d.symptoms=[d.symptoms,d.extra_comment].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join("\n");d.v23_entry_normalized=true;}
 const reactions = ["Нет реакции", ...symptomChoices];
 if(d.reaction==="Другое")d.reaction="Другая реакция";
 if(!d.reaction||d.reaction==="-")d.reaction="Нет реакции";
 const displayedReaction = reactions.includes(d.reaction) ? d.reaction : "Другая реакция";
 const selectedSymptoms = d.symptom_codes || [];
 const reactionAdvice = () => {
   const symptoms = [d.reaction,...(d.symptom_codes || [])];
   const individual = symptoms.map(symptom=>E.reactionGuidance(symptom,d.symptoms))
     .find(guide=>guide.urgent);
   return individual || E.reactionGuidance(symptoms.join(" "),d.symptoms);
 };
 const selectedForms=(d.form||"").toLocaleLowerCase("ru").split(", ");
 const slots = [["-","Не указан"],["Завтрак","Завтрак"],["Обед","Обед"],["Ужин","Ужин"],["Перекус","Перекус"],["Полдник","Полдник"]];
 const results = [["eaten","Поели"],["refused","Отказался"],["skipped","Не пробовали"]];
 const extra = select("Приём пищи","slot",slots,d.slot||"-") + select("Результат кормления","result",results,d.status||"eaten") +
   field("Блюдо","dish",d.dish||"","text",'maxlength="500"') +
   field("Способ приготовления","preparation",d.preparation||"","text",'maxlength="500"');
 const remove = d.editID ? button("Удалить запись","deleteEntry") +
   `<dialog id="delete-confirm"><p>Удалить запись о кормлении? Прогресс знакомства и будущий план будут автоматически пересчитаны</p>${button("Отмена","cancelDelete")}${button("Удалить","confirmDelete","primary")}</dialog>` : "";
 const chips=()=>d.consumed_ids.map(id=>`<span class="food-chip">${cap(idx.get(id)?.name)} ${button("×",`removeIngredient:${id}`)}</span>`).join("");
 const manual = field("Фактически съели (через запятую)","name",d.picker?d.searchText||"":d.name,"text",'maxlength="5000"');
 const picker = `<fieldset><legend>Продукты согласованного плана</legend><div id="month-foods"></div>
   <button type="button" id="more-foods">Другое</button>
   <div id="food-search" ${d.searchOpen?"":"hidden"}>${manual}</div></fieldset>`;
 app.innerHTML=title("Дневник","Что получилось попробовать?")+`<form id="entry">${d.consumption_unknown?'<label><input name="confirm_ate" type="checkbox" required>Подтверждаю, что ребёнок действительно съел продукт</label>':""}${field("Дата","date",d.day,"date",`required max="${day()}"`)}${extra}<label>Продукты</label>${d.planned?`<div class="food-chips">${chips()}</div>${button("Изменить состав","editComposition")}`:d.picker?picker:manual}<div id="entry-options"></div><div id="urgent" class="emergency" hidden></div>${select("Реакция","reaction",reactions.map(r=>[r,r]),displayedReaction)}<details><summary>Дополнительные симптомы</summary>${symptomChoices.map(symptom=>`<label><input type="checkbox" name="symptom_codes" value="${esc(symptom)}" ${selectedSymptoms.includes(symptom) ? "checked" : ""}> ${esc(symptom)}</label>`).join("")}</details><div id="reaction-advice" class="notice lavender" hidden></div><fieldset><legend>Форма подачи</legend>${["Пюре","Кусочки"].map(v=>`<label><input name="serving" type="checkbox" value="${v}" ${selectedForms.includes(v.toLocaleLowerCase("ru"))?"checked":""}>${v}</label>`).join("")}</fieldset><details><summary>Указать съеденный объём</summary><p class="muted">Можно оставить пустым.</p>${field("Фактическое количество", "quantity", d.quantity === "-" ? "" : d.quantity || "", "text", 'maxlength="100"')}</details><label for="symptoms">Комментарий (необязательно)</label><textarea id="symptoms" name="symptoms" maxlength="5000">${esc(d.symptoms||d.extra_comment||"")}</textarea><label for="suspected">Продукт на проверку врачу (необязательно)</label><input id="suspected" name="suspected_name" list="suspected-options" value="${esc(d.suspected_name||idx.get(d.suspected)?.name||"")}" maxlength="500"><datalist id="suspected-options"></datalist><div id="reaction-photo" hidden><details><summary>Фото реакции — по желанию</summary><label for="photo">Фото только на устройстве</label><input id="photo" type="file" accept="image/jpeg,image/png,image/webp"><label><input type="checkbox" id="photo-consent">Разрешаю сохранить выбранное фото в дневнике</label>${d.photo?"<p>Фото сохранено в черновике</p><button type=button data-action=removePhoto>Удалить фото</button>":""}</details></div><button class="primary" type="submit">Сохранить</button><a class="button" href="#${esc(d.returnRoute||(d.mealID?"meal/"+encodeURIComponent(d.originDay+"|"+d.mealID):"diary"))}">Назад</a>${remove}</form>`;
 const form=$("#entry");
 function drawFoods(){
   const choices=monthFoods(d.day);
   const selected=d.selectedFoods || [];
   const outside=selected.filter(id=>!choices.includes(id));
   const choice=id=>`<label><input type="checkbox" name="monthFood" value="${esc(id)}" ${selected.includes(id)?"checked":""}>${cap(idx.get(id)?.name)}</label>`;
   $("#month-foods").innerHTML=(choices.map(choice).join("") || "<p>На эту дату нет согласованного списка.</p>") +
     (outside.length ? "<p>Выбрано дополнительно</p>"+outside.map(choice).join("") : "");
 }
 if(d.picker){
   drawFoods();
   $("#more-foods").onclick=()=>{
     d.searchOpen=true;
     $("#food-search").hidden=false;
     form.elements.namedItem("name").focus();
     persist().catch(errorMessage);
   };
 }
 $("#entry-options").onclick=event=>{
   const option=event.target.closest("[data-fill]");
   if(!option)return;
   const input=form.elements.namedItem(option.dataset.fill);
   input.value=option.value;
   input.dispatchEvent(new Event("input",{bubbles:true}));
 };
 let previousOptions;
 function updateOptions(){
   if(d.planned)return;
   const ids=actualIDs(), signature=JSON.stringify([ids,d.day]);
   if(signature===previousOptions)return;
   previousOptions=signature;
   $("#entry-options").innerHTML=entrySuggestions(ids,d.day);
 }

 function actualIDs(){if(d.planned)return d.consumed_ids;if(d.editID&&d.name===d.originalName)return d.ingredients;return [...new Set(E.split(d.name).flatMap(n=>{const r=E.recognizeName(lib,n);return r.status==="resolved"?E.ingredients(lib,r.matches[0].id):[]}))];}
 function advice(){updateOptions();const guide=reactionAdvice();$("#urgent").hidden=!guide.urgent;$("#urgent").textContent=guide.urgent?guide.text:"";$("#reaction-advice").hidden=!guide.text||guide.urgent;$("#reaction-advice").textContent=guide.text;$("#reaction-photo").hidden=d.planned&&!d.editID&&d.reaction==="Нет реакции"&&!d.symptom_codes?.length&&!guide.urgent;$("#suspected-options").innerHTML=actualIDs().map(id=>`<option value="${esc(idx.get(id)?.name)}">`).join("");}
 form.oninput=(event)=>{
   const f=new FormData(form);
   if (d.picker) {
     d.selectedFoods=f.getAll("monthFood");
     d.searchText=f.get("name");
     d.name=[...new Set([...d.selectedFoods.map(id=>idx.get(id).name),...E.split(d.searchText)])].join(", ");
   }
   Object.assign(d,{day:f.get("date"),slot:f.get("slot"),dish:f.get("dish"),preparation:f.get("preparation"),status:f.get("result"),name:d.planned||d.picker?d.name:f.get("name"),form:f.getAll("serving").join(", ")||(event?.target?.name==="serving"?"-":d.form||"-"),reaction:event?.target?.name==="reaction" ? f.get("reaction") : d.reaction,symptom_codes:f.getAll("symptom_codes"),quantity:f.get("quantity")?.trim()||"-",symptoms:f.get("symptoms"),suspected_name:f.get("suspected_name")});if(d.picker&&event.target.name==="date")drawFoods();advice();persist().catch(errorMessage);};form.onchange=form.oninput;advice();
 $("#photo").onchange=e=>run(async()=>{if(!$("#photo-consent").checked){e.target.value="";throw Error("Сначала разрешите локальное хранение выбранного фото");}d.photo=await localPhoto(e.target.files[0]);await persist();announce("Фото сохранено только на устройстве");});
 form.onsubmit=e=>{e.preventDefault();run(async()=>{
  if (s.draft !== d) return;
  if (!E.validDate(d.day) || d.day < s.profile.born || d.day > day()) throw Error("Проверьте дату");
  const guide=reactionAdvice();if(guide.urgent&&!confirm("Экстренная инструкция показана. Сначала вызовите помощь. Сохранить запись?"))return;
  const ids=actualIDs();if(d.planned&&!ids.length)throw Error("Если ребёнок не ел, отметьте отказ или пропуск в меню дня.");
  const names=d.planned?ids.map(id=>idx.get(id).name):E.split(d.name);if(!names.length)throw Error("Укажите, что ребёнок съел.");
  const unknown=names.filter(n=>E.recognizeName(lib,n).status!=="resolved");if(unknown.length&&d.name!==d.originalName&&!confirm("Есть неизвестные или неоднозначные названия. Сохранить как непроверенную запись без рекомендаций?"))return;
  const hasReaction=d.reaction!=="Нет реакции"||d.symptom_codes?.length||guide.urgent;
  const reaction=hasReaction?(d.reaction==="Нет реакции"?(d.symptom_codes?.[0] || d.symptoms):d.reaction):"Нет реакции";
  const name=d.editID && d.name===d.originalName ? d.name : names.join(", ");
  const status=d.status==="offered" ? "eaten" : d.status||"eaten";
  const slot=d.slot||"-";
  const suspect=E.recognizeName(lib,d.suspected_name||"",{foodsOnly:true});
  if(!E.isEmptyName(d.suspected_name)&&suspect.status!=="resolved"&&!confirm("Название продукта для проверки не уточнено. Сохранить без рекомендаций и уточнить позже?"))return;
  const suspected=suspect.status==="resolved"?[suspect.matches[0].id]:undefined;
  let row,original;
  if(d.editID){
    row=s.diary.find(r=>r.id===d.editID);
    if(!row)throw Error("Запись не найдена");
    if(!E.validDate(d.day)||d.day>day())throw Error("Проверьте дату");
    original=structuredClone(row); const candidates=suspected || ids;
    const clinicalChanged=JSON.stringify([row.day,row.ingredients,row.reaction,row.symptom_codes||[],row.suspected||row.ingredients])!==
      JSON.stringify([d.day,ids,reaction,d.symptom_codes||[],candidates]);
    if (row.day!==d.day || row.slot!==slot) E.detachMeal(row);
    if (name!==row.name || JSON.stringify(ids)!==JSON.stringify(row.ingredients)) {
      row.snapshot=null;
      row.dish_id=E.resolve(lib,name).length===1 ? E.resolve(lib,name)[0].id : null;
      row.unplanned=true;
    }
    Object.assign(row,{name,day:d.day,ingredients:ids,form:d.form||"-",quantity:d.quantity||"-",
      reaction,comment:d.symptoms||"",status,consumption_unknown:false,photo:d.photo||null,
      symptom_codes:d.symptom_codes||[]});
    if (clinicalChanged) row.reaction_revision=(row.reaction_revision||0)+1;
    if (hasReaction) {
      row.suspected=candidates;
      if (clinicalChanged) candidates.forEach(id=>{if(!["excluded","deferred"].includes(s.decisions[id]))s.decisions[id]="pending";});
    }

  }
  else {
    const linked=d.mealID && d.day===d.originDay && d.mealID===d.day+":"+slot &&
      s.menus[d.day]?.some(m=>m.id===d.mealID && m.status==="pending");
    const changedComposition=JSON.stringify(d.ids)!==JSON.stringify(ids);
    const saved=E.record(lib,s,{day:d.day,mealID:linked?d.mealID:undefined,
      name,ids,form:d.form||"-",quantity:d.quantity||"-",reaction,
      symptomCodes:d.symptom_codes||[],comment:d.symptoms||"",suspected,photo:d.photo||null,
      unplanned:!d.planned || !linked || changedComposition,token:d.token,skip:status==="skipped",refused:status==="refused"});
    if(!saved)return;
    row=s.diary.at(-1);
  }
  Object.assign(row,{slot,dish:d.dish||"",preparation:d.preparation||"",updatedAt:new Date().toISOString()});
  row.newIDs=ids.filter(id=>!E.known(lib,s,E.addDays(row.day,-1)).has(id));
  if(d.editID){
    // Avoid retaining duplicate photos in the change log.
    const {photo:oldPhoto,...before}=original, {photo:newPhoto,...after}=row;
    s.changes.push({action:"edit",id:row.id,before,after,at:row.updatedAt});
  }
  if(suspected&&!hasReaction&&(!original||original.suspected?.[0]!==suspected[0])){
    for(const id of suspected) if(!["excluded","deferred"].includes(s.decisions[id])) s.decisions[id]="pending";
    row.review_requested=suspected;
  }
  const unresolved=[...(hasReaction?unknown:[]),...(!E.isEmptyName(d.suspected_name)&&suspect.status!=="resolved"?[d.suspected_name]:[])];
  for(const term of new Set(unresolved)){s.unknown_reactions ||= [];if(!s.unknown_reactions.some(r=>r.term===term && r.rowID===row.id))s.unknown_reactions.push({term,rowID:row.id});}
  E.reconcileDiary(lib,s);
  const back=d.mealID ? "today/"+d.originDay : (d.returnRoute || "diary");
  s.draft=null;
  await persist();
  announce(d.day!==d.originDay ? "Кормление сохранено за "+dateText(d.day) : "Запись внесена в дневник");
  go(back);
 });};
}
function diaryEntry(row) {
  const values = [...new Set([row.reaction,...(row.symptom_codes || [])])]
    .filter(value => value && value !== "-");
  const decisions = E.reactionReviewsForRow(s,row);
  const oldReturns = values.some(value=>E.norm(value)!=="нет реакции")
    ? (row.suspected?.length ? row.suspected : row.ingredients).filter(id =>
      s.decisions[id]==="returned" && !decisions.some(decision=>decision.food_id===id))
    : [];
  const statuses = row.ingredients.map(id=> {
    const progress=E.introduction(lib,s,id,row.day);
    return `<p><strong>${cap(idx.get(id)?.name)}</strong> · ${statusText(progress)}${progress.factualDays ?
      ` · Засчитано ${progress.count} из ${progress.total}. Дней с фактической пробой: ${progress.factualDays}.` : ""}</p>`;
  }).join("");
  return `<div class="card diary-entry"><small>${dateText(row.day)} · ${esc(row.slot)} · ${
    {eaten:"Поели",offered:"Ранее отмечено; факт поедания не уточнён",skipped:"Не пробовали",refused:"Отказался"}[row.status]}</small>
    <h3>${cap(row.dish || row.name)}</h3>
    ${row.dish ? `<p>Состав: ${esc(row.name)}</p>` : ""}
    ${row.preparation ? `<p>Приготовление: ${esc(row.preparation)}</p>` : ""}
    <p><strong>Форма подачи:</strong> ${esc(row.form && row.form !== "-" ? row.form : "не указана")}</p>
    <p><strong>Количество:</strong> ${esc(row.quantity && row.quantity !== "-" ? row.quantity : "Не указан")}</p>
    <p><strong>Отмеченные симптомы:</strong> ${esc(values.join(", ") || "не указаны")}</p>
    ${row.comment ? `<p><strong>Комментарий:</strong> <span class="diary-comment">${esc(row.comment)}</span></p>` : ""}
    ${row.photo ? `<p><strong>Фото:</strong></p><img class="diary-photo" src="${row.photo}" alt="Фото к записи">` : ""}
    ${decisions.map(decision=>`<p><strong>Решение врача · ${cap(idx.get(decision.food_id)?.name)}:</strong> ${esc(E.doctorOutcomes[decision.outcome])}</p>`).join("")}
    ${oldReturns.map(id=>button(`Уточнить решение врача · ${cap(idx.get(id)?.name)}`,`return:${id}`)).join("")}
    ${statuses}${!row.consumption_unknown ? button("Изменить запись", `editentry:${row.id}`) : ""}</div>`;
}

function reviewButtons(food, status) {
  const id=food.id;
  return ["pending","excluded","deferred"].includes(s.decisions[id])
    ? button("Врач разрешил продолжить знакомство", `return:${id}`) +
      (status==="review" ? button("Отложить продукт", `reviewDecision:${id}|deferred`) : "") +
      (status!=="excluded" ? button("Исключить продукт", `reviewDecision:${id}|excluded`) : "")
    : "";
}

function renderDiary() {
  const date=day(), known=E.known(lib,s,date);
  const order = {"Завтрак":0,"Обед":1,"Полдник":2,"Перекус":2,"Ужин":3};
  const rows=[...s.diary].sort((a,b)=>b.day.localeCompare(a.day) ||
    (order[a.slot] ?? 4)-(order[b.slot] ?? 4) || (a.createdAt||"").localeCompare(b.createdAt||""));
  const statuses = new Map(lib.foods.map(food=>[food.id,E.introduction(lib,s,food.id,date)]));
  const introducing=[...statuses.values()].filter(progress=>progress.status==="introducing").length;
  const period=E.currentPeriod(lib,s,date);
  const goals=(period?.initial_ids || period?.ids || []).filter(id=>!period?.omitted?.includes(id));
  const groupLabels={
    introduced:"✅ Введённые", introducing:"🌱 В процессе знакомства", not_introduced:"🥕 Ещё не введённые",
    review:"🩺 На проверку врачу", excluded:"Исключённые", deferred:"Отложенные",
  };
  const draft=s.ui.doctorReview, selected=idx.get(draft);
  const review = selected ? `<div class="card" id="doctor-review">
     <h2>Решение врача · ${cap(selected.name)}</h2>
     <p>Выберите рекомендацию, которую вы получили на консультации.</p>
     ${["continue","repeat","restart"].map(outcome=>button(E.doctorOutcomes[outcome],`reviewDecision:${draft}|${outcome}`,"wide")).join("")}
     ${button("Отмена","cancelReview")}
     </div>` : "";
  app.innerHTML=title("Дневник и прогресс","Маленькие открытия")+
    `<div class="card lavender"><h2>Всего введено: ${known.size} из ${lib.foods.length} продуктов</h2>
      <p>В процессе знакомства: ${introducing}.</p>
      <p>План на месяц: ${goals.filter(id=>known.has(id)).length} из ${goals.length} продуктов введено.</p></div>
      ${button("➕ Добавить продукты","manual","primary")}
      ${s.draft?.type==="entry" ? '<a class="button" href="#entry">Продолжить запись</a>' : ""}
      <div class="pdf-actions">${button("Открыть PDF","pdf:open")}${button("Сохранить PDF","pdf:save")}${button("Поделиться PDF","pdf:share")}</div>
      ${review}
      <h2>Фактические кормления</h2>${rows.map(diaryEntry).join("") || "<p>Пока нет записей.</p>"}
      ${Object.entries(groupLabels).map(([status,label])=>{
        const foods=lib.foods.filter(food=>{
          const progress=statuses.get(food.id);
          return progress.status===status || (status==="not_introduced" && progress.status==="planned");
        });
        return `<details ${status==="review" ? "open" : ""}><summary>${label} · ${foods.length}</summary>${
          foods.map(food=> {
            const progress=statuses.get(food.id);
            return `<div class="diary-status"><p>${cap(food.name)} ${E.allergenGroups(food).length ? "⚠️" : ""} <small>${statusText(progress)}</small></p>
              ${status==="review" && progress.factualDays ? `<p>Проба состоялась. Засчитано ${progress.count} из ${progress.total} дней.</p>` : ""}
              ${reviewButtons(food,status)}</div>`;
          }).join("")}</details>`;
      }).join("")}
      <a class="button" href="#reactions">Памятка по реакциям</a>`;
}

function renderPreparation() {
  const labels = {
    preparation: "Безопасная подготовка",
    shopping: "Что подготовить",
    method: "Способы приготовления",
    not_ready: "Если готовность пока не подтверждена",
  };
  app.innerHTML =
    title("Перед первым шагом", "Подготовка к прикорму") +
    `<div class="card"><h2>Пищевой интерес</h2><ul><li>Пусть ребёнок наблюдает за семейными приёмами пищи.</li><li>Знакомьте его с запахами во время приготовления.</li><li>Показывайте, как моете, очищаете и готовите продукты.</li><li>Для сенсорного знакомства используйте безопасные предметы без кормления и риска проглатывания пищи.</li></ul></div>` +
    `<details class="card"><summary>Возрастные ограничения</summary>
      <ul><li>До года исключите мёд, коровье молоко как напиток, фруктовый сок и добавленную соль.</li>
      <li>До двух лет исключите добавленный сахар, грибы и консервы с повышенным риском ботулизма. Это ограничение для консервов не касается подходящего промышленного детского питания.</li>
      <li>После года добавляйте соль и мягкие неострые специи умеренно.</li>
      <li>Избегайте непастеризованных молочных продуктов. Яйца, мясо, рыбу и морепродукты готовьте до полной готовности. Небезопасные консервы не подходят в любом возрасте.</li></ul></details>` +
    lib.materials
      .filter((m) => labels[m.id])
      .map(
        (m) =>
          `<div class="card"><h2>${labels[m.id]}</h2><p>${esc(m.text)}</p></div>`,
      )
      .join("") +
    home();
}
function renderReactions() {
  app.innerHTML =
    title("Рядом, когда тревожно", "Памятка по реакциям") +
    `<div class="emergency"><strong>При нарушении дыхания, отёке языка/горла, потере сознания или удушье — немедленно вызовите скорую помощь по местному номеру (в России — 112 или 103).</strong><p>Не ждите заполнения дневника. Приложение не диагностирует и не назначает лечение.</p></div>${note()}${lib.reactions.map((r) => `<details class="card"><summary>${esc(r.symptoms)}</summary><p><strong>${esc(r.urgency)}</strong></p><p>${esc(r.text)}</p></details>`).join("")}${home()}`;
}
function renderSettings() {
  app.innerHTML =
    storyIcon("sprig", "story-settings-art") +
    title("Всё под вашим контролем", "Настройки") +
    `<details class="card"><summary>О приложении</summary><p>${esc(E.NOTICE)}</p></details>` +
    `<section class="card appearance-card"><h2>Оформление</h2>${select(
      "Тема оформления", "appearance", [["story", "Новая"], ["classic", "Классическая"]],
      document.documentElement.dataset.appearance,
    )}</section>` +
    `<details><summary>Дополнительные настройки: резервная копия</summary><div class="card"><h2>На вашем телефоне</h2><p>Данные находятся в этом браузере. Аккаунта и синхронизации нет. Сохраните резервную копию перед очисткой браузера или сменой телефона.</p>${button("Экспорт резервной копии", "export", "primary")}<label for="import">Восстановить из файла</label><input id="import" type="file" accept="application/json,.json"><p class="muted">Импорт заменит данные после проверки и подтверждения. Копия содержит личные сведения — не публикуйте её.</p></div></details>` +
    (active()
      ? `<form id="preferences" class="card"><h2>Профиль и безопасность</h2>${summary(s.profile)}${field("Имя ребёнка", "profile_name", s.profile.name, "text", 'required maxlength="100"')}${field("Дата рождения ребёнка", "profile_born", s.profile.born, "date", `required max="${day()}"`)}${field("Уже введённые продукты через запятую", "introduced_names", s.profile.introduced_names.join(","), "text", 'maxlength="5000"')}${select(
          "Медицинские ограничения",
          "risk",
          [
            ["no", "Нет"],
            ["yes", "Да"],
            ["unknown", "Нужно уточнить с врачом"],
          ],
          s.profile.risk,
        )}${select(
          "Освоенная текстура (по навыкам, не возрасту)",
          "food_skill",
          [
            ["puree", "Пюре"],
            ["soft_lumps", "Мягкие комочки"],
            ["soft_pieces", "Мягкие кусочки"],
            ["family", "Адаптированная семейная еда"],
          ],
          s.profile.food_skill,
        )}${select(
          "Готовность к прикорму",
          "ready",
          [
            ["yes", "Подтверждена"],
            ["no", "Пока нет"],
          ],
          s.profile.ready ? "yes" : "no",
        )}${select(
          "Число приёмов по аппетиту и готовности",
          "meal_count",
          [
            ["", "По возрастному ориентиру"],
            ["1", "1"],
            ["2", "2"],
            ["3", "3"],
            ["4", "4"],
            ...(s.profile.meal_count === 5 ? [["5", "Ранее выбрано 5, сейчас доступно до 4"]] : []),
          ],
          s.profile.meal_count || "",
        )}${field("Исключения через запятую", "excluded", s.profile.excluded_names.join(","), "text", 'maxlength="5000"')}${field("Недоступные продукты через запятую", "unavailable", (s.profile.unavailable_foods || []).join(","), "text", 'maxlength="5000"')}${field("Часовой пояс (например Europe/Moscow)", "zone", s.profile.zone, "text", "required")}${select(
          "Напоминания внутри приложения",
          "notifications",
          [
            ["no", "Выключены"],
            ["yes", "Включены"],
          ],
          s.profile.notifications_requested ? "yes" : "no",
        )}${field("Утреннее напоминание внутри приложения", "time", s.profile.time || "09:00", "time")}${field("Вечернее напоминание внутри приложения", "evening_time", s.profile.evening_time || "19:00", "time")}<p class="notice">При закрытом приложении уведомления не отправляются. Здесь нет фоновой рассылки.</p><details><summary>Ранний старт</summary><p>${esc(POLICY.readiness.early_advice)}</p><label><input name="early_doctor_confirmed" type="checkbox" ${s.profile.early_doctor_confirmed ? "checked" : ""}>Ранний старт согласован с педиатром</label></details><details><summary>Аллергены и согласование врача</summary><label><input name="severe_eczema" type="checkbox" ${s.profile.severe_eczema ? "checked" : ""}>Тяжёлая экзема</label><label><input name="known_food_allergy" type="checkbox" ${s.profile.known_food_allergy ? "checked" : ""}>Известная пищевая аллергия</label><label><input name="allergen_doctor_confirmed" type="checkbox" ${s.profile.allergen_doctor_confirmed ? "checked" : ""}>Введение указанных аллергенов согласовано с врачом</label>${field("Какие продукты с аллергенами согласованы (через запятую)", "doctor_allergens", (s.profile.doctor_allergen_foods || []).map((id) => idx.get(id)?.name).join(", "), "text", 'maxlength="5000"')}<p>Это не отменяет зарегистрированную реакцию или исключение: их возвращение подтверждается в разделе проверки врача.</p></details><label><input name="skills_confirmed" type="checkbox" ${s.profile.skills_confirmed ? "checked" : ""}>Подтверждаю навыки выбранной текстуры</label>${select("Предпочтительный подход", "texture_approach", textureApproaches, s.profile.texture_approach || "mixed")}<button type="submit" class="primary">Сохранить настройки</button></form><div class="card"><h2>Управление данными</h2>${button("🔄 Начать заново / удалить данные", "reset", "danger")}<p class="muted">Удаляются анкета, согласие, план, дневник и черновики только в этой PWA. Telegram-база не затрагивается.</p></div>`
      : '<a class="button" href="#today">Начать анкету</a>') +
    `<div class="card"><h2>Установить на телефон</h2>${button("Установить приложение", "install")}<p>Android: меню браузера → «Установить приложение». iPhone: откройте в Safari → «Поделиться» → «На экран Домой».</p><p class="muted">Для первого открытия нужен интернет. После загрузки приложение работает офлайн. Для обновления откройте с интернетом и затем закройте все окна приложения.</p>${button("Защитить локальное хранилище от автоочистки", "storage")}</div><a class="button" href="#library">📚 Библиотека</a>${home()}`;
  $("#appearance").onchange = ({ target }) => {
    const appearance = target.value === "classic" ? "classic" : "story";
    document.documentElement.dataset.appearance = appearance;
    try {
      localStorage.setItem("holy-mommy-appearance", appearance);
    } catch {
      announce("Это устройство не сохранило выбор оформления.");
    }
  };
  $("#import").onchange = (e) =>
    run(async () => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 40000000) throw Error("Файл слишком большой");
      let parsed;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw Error(
          "Не удалось прочитать резервную копию. Проверьте выбранный файл.",
        );
      }
      const imported = E.validateBackup(parsed, lib);
      if (!confirm("Заменить все локальные данные этой резервной копией?"))
        return;
      imported._revision=s._revision||0;
      E.upgradeNames(lib,imported);E.upgradePlanning(lib,imported);
      await save(db, imported);
      savedSignature=JSON.stringify(imported);conflicted=false;
      s = imported;
      onboarding = s.draft?.type === "onboarding" ? s.draft.answers : null;
      step = s.draft?.step || 0;
      announce("Резервная копия восстановлена");
      go("today");
    });
  if ($("#preferences")) {
    const form = $("#preferences"),
      draft = s.ui.settingsDraft;
    if (draft)
      for (const element of form.elements)
        if (element.name && Object.hasOwn(draft, element.name)) {
          if (element.type === "checkbox")
            element.checked = draft[element.name] === "on";
          else element.value = element.name === "early" ? (["on", "yes"].includes(draft.early) ? "yes" : "no") : draft[element.name];
        }
    form.oninput = () => {
      s.ui.settingsDraft = Object.fromEntries(new FormData(form));
      for (const control of form.elements)
        if (control.name && control.type === "checkbox")
          s.ui.settingsDraft[control.name] = control.checked ? "on" : "";
      persist().catch(errorMessage);
    };
    form.onchange = form.oninput;
  }
  if ($("#preferences"))
    $("#preferences").onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        const f = new FormData(e.target);
        try {
          E.today(f.get("zone"));
        } catch {
          throw Error("Проверьте часовой пояс, например Europe/Moscow");
        }
        const names = E.split(f.get("doctor_allergens")),
          resolved = names.map((n) => E.resolve(lib, n));
        if (resolved.some((r) => r.length !== 1 || r[0].ingredients))
          throw Error(
            "Уточните названия продуктов из индивидуального плана врача",
          );
        if (
          !E.validDate(f.get("profile_born")) ||
          f.get("profile_born") > day()
        )
          throw Error("Проверьте дату рождения");
        if (f.get("food_skill") !== "puree" && !f.has("skills_confirmed"))
          throw Error("Подтвердите навыки выбранной текстуры");
        const p = s.profile;
        const wasReady = E.ready(p, day());
        Object.assign(p, {
          name: f.get("profile_name").trim(),
          born: f.get("profile_born"),
          risk: f.get("risk"),
          introduced_names: E.split(f.get("introduced_names")),
          food_skill: f.get("food_skill"),
          texture_approach: f.get("texture_approach") || "mixed",
          skills_confirmed: f.has("skills_confirmed"),
          ready: f.get("ready") === "yes",
          meal_count: f.get("meal_count") ? Number(f.get("meal_count")) : null,
          excluded_names: E.split(f.get("excluded")),
          unavailable_foods: E.split(f.get("unavailable")),
          zone: f.get("zone"),
          notifications_requested: f.get("notifications") === "yes",
          time: f.get("time"),
          evening_time: f.get("evening_time"),
          early_doctor_confirmed: f.has("early_doctor_confirmed") ? true : p.early_doctor_confirmed === true ? false : p.early_doctor_confirmed,
          doctor_consultation_date: s.profile.doctor_consultation_date || null,
          doctor_plan_note: s.profile.doctor_plan_note || null,
          doctor_foods: s.profile.doctor_foods || [],
          severe_eczema: f.has("severe_eczema"),
          known_food_allergy: f.has("known_food_allergy"),
          allergen_doctor_confirmed: f.has("allergen_doctor_confirmed"),
          doctor_allergen_foods: resolved.map((r) => r[0].id),
        });
        if (!wasReady && E.earlyStartRequired(p, day()) && E.ready(p, day())) E.openEarlyPlan(lib, s, day());
        else E.reconcileProfile(lib, s);
        delete s.ui.settingsDraft;
        await persist();
        announce("Настройки сохранены");
        go("today");
      });
    };
}
function renderEditPlan() {
  const d = s.draft;
  if (d?.type !== "replace") {
    go("plan");
    return;
  }
  const stored = s.periods.find(p=>p.start===d.start);
  const p = {start:d.start, ids:d.goals || stored?.ids || [], revision:stored?.revision || 0};
  const choices = [...new Set([...p.ids,...(stored?.excluded_ids || [])])];
  const mealFoods = (d.menuFoods || []).filter(id=>!choices.includes(id));
  choices.push(...mealFoods);
  const exclusions = choices.map(id => `<label><input type="checkbox" name="exclude" value="${esc(id)}"
    ${d.exclusions?.includes(id) ? "checked" : ""}>${cap(idx.get(id)?.name)}</label>`).join("");
  app.innerHTML =
    title("Изменения без спешки", "Замена позиций") +
    `<p>Исходный список целиком:</p>${grouped(p.ids)}<form id="replace"><fieldset><legend>Исключить из меню на этот месяц</legend>${exclusions || "Нет новых продуктов"}</fieldset>${field("Что заменить (названия через запятую)", "old", d.old || "", "text", 'maxlength="10000"')}${field("На что заменить (в том же порядке; пусто — подобрать)", "targets", d.targets || "", "text", 'maxlength="10000"')}<button class="primary">Подготовить замены</button></form>${d.proposals ? `<div id="prepared-changes" class="card"><h2>Проверьте изменения</h2>${d.proposals.map(([a, b]) => `<p>${esc(idx.get(a)?.name)} → ${esc(idx.get(b)?.name)}</p>`).join("")}${d.exclusions?.length ? "<p>Исключить: "+d.exclusions.map(id=>cap(idx.get(id)?.name)).join(", ")+"</p>" : ""}${button("Сохранить изменения", "confirmreplace", "primary")}${d.proposals.length ? button("Другие варианты", "replacementOptions") : ""}</div>` : ""}<a class="button" href="#library">Посмотреть варианты из базы</a><a class="button" href="#plan/${p.start}">Назад</a>${home()}`;
  $("#replace").oninput = (e) => {
    const f = new FormData(e.currentTarget);
    d.exclusions = f.getAll("exclude");
    $("#prepared-changes")?.remove();
    d.old = f.get("old");
    d.targets = f.get("targets");
    delete d.proposals;
    persist().catch(errorMessage);
  };
  $("#replace").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      const old = E.split(d.old||"").map((n) => E.resolve(lib, n));
      if (old.some((r) => r.length !== 1 || !p.ids.includes(r[0].id)))
        throw Error(
          "Название не найдено в плане или неоднозначно. Уточните его по полному списку.",
        );
      const targets = E.split(d.targets||""),
        occupied = new Set(p.ids),
        proposals = [];
      if (targets.length && targets.length !== old.length)
        throw Error("Количество замен должно совпадать");
      for (let n = 0; n < old.length; n++) {
        const a = old[n][0];
        let b;
        if (targets.length) {
          const matches = E.resolve(lib, targets[n]);
          if (matches.length !== 1)
            throw Error(
              "Неизвестное или неоднозначное название. Его можно записать в дневник без рекомендаций, но нельзя включить в автоматическое меню.",
            );
          b = matches[0];
        } else
          b = E.replacementCandidates(lib, s, a, p.start).find(
            (i) =>
              i.category === a.category && !occupied.has(i.id) && !d.exclusions?.includes(i.id) &&
              !proposals.some(([, id]) => id === i.id) &&
              E.foodOK(lib, s, i.id, d.start, true, true),
          );
        if (
          !b ||
          b.category !== a.category || d.exclusions?.includes(b.id) ||
          !E.foodOK(lib, s, b.id, d.start, true, true)
        )
          throw Error(
            "Безопасная замена не найдена. Выберите доступную позицию из библиотеки.",
          );
        if (proposals.some(([id]) => id === a.id))
          throw Error("Исходная позиция повторяется");
        occupied.add(b.id);
        proposals.push([a.id, b.id]);
      }
      d.proposals = proposals;
      d.revision = p.revision;
      await persist();
      renderEditPlan();
    });
  };
}
function renderShopping() {
  const period =
    s.periods.find((p) => p.start === location.hash.split("/")[1]) ||
    s.periods.at(-1);
  if (!period) {
    go("plan");
    return;
  }
  const totals = new Map();
  const from = period.start > day() ? period.start : day();
  const days = Math.max(
    0,
    Math.round(
      (Date.parse(E.periodEnd(s, period, period.anchor_pending ? from : period.start)) - Date.parse(from)) / 86400000,
    ),
  );
  let projections;
  if (from > day()) {
    const session=E.monthlyForecast(s,day());
    const end=[E.periodEnd(s,period),E.addMonths(s.profile.born,24)].sort()[0];
    E.advanceForecast(lib,session,end,750);
    projections=[...session.rows.values()].filter(row=>row.day>=from);
  } else projections=E.forecastMenus(lib,s,from,days);
  for (const projected of projections) {
    for (const meal of projected.meals.filter((m) => m.status === "pending")) {
      const item = meal.snapshot;
      const listed=item.ingredients||[],covered=new Set(listed.map(i=>i.food_id));
      for (const ingredient of [...listed,...meal.ingredients.filter(id=>!covered.has(id)).map(id=>({food_id:id,amount:null,unit:""}))]) {
        const f = idx.get(ingredient.food_id);
        if (!f) continue;
        const key = f.id + "|" + ingredient.unit;
        const row = totals.get(key) || {
          name: f.name,
          category: f.category,
          amount: 0,
          unknown: false,
          unit: ingredient.unit,
        };
        if (ingredient.amount == null) row.unknown = true;
        else row.amount += ingredient.amount;
        totals.set(key, row);
      }
    }
  }
  app.innerHTML =
    title("Для будущих блюд", "Список покупок") +
    '<p class="notice">Предварительная закладка для приготовления при успешном знакомстве без пропусков и реакций. Это не норма съедания. Прогноз не записывается в дневник; список пересчитывается по фактическим событиям.</p>' +
    [...totals.values()]
      .sort((a, b) => a.category.localeCompare(b.category))
      .map(
        (i) =>
          `<p><strong>${cap(i.name)}</strong> — ${i.unknown ? "количество не задано" : esc(i.amount + " " + i.unit)}<small> · ${esc(i.category)}</small></p>`,
      )
      .join("") +
    home();
  persist().catch(errorMessage);
}
async function run(fn) {
  if (working) return;
  working = true;
  try {
    await fn();
  } catch (e) {
    errorMessage(e);
  } finally {
    working = false;
  }
}
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  e.preventDefault();
  run(async () => {
    const [action, ...parts] = el.dataset.action.split(":"),
      value = parts.join(":");
    if (action === "earlyAgreement" || action === "earlyReady") {
      const date = day();
      const access = E.feedingAccess(s.profile, date);
      if (action === "earlyAgreement" && access === "agreement") {
        E.confirmEarlyStart(lib, s, value === "yes", date);
      } else if (action === "earlyReady" && access === "readiness" &&
          E.earlyStartRequired(s.profile, date)) {
        s.profile.ready = true;
        s.profile.readiness_answer = "yes";
        E.openEarlyPlan(lib, s, date);
      } else return;
      await persist();
      if (value === "no") go("preparation");
      else await render();
      return;
    }
    if (action === "begin") {
      go("onboarding");
      return;
    }
    if (action === "ack") {
      noticeSeen = true;
      renderQuestion();
      return;
    }
    if (action === "decline") {
      onboarding = null;
      s.draft = null;
      await persist();
      announce("Без согласия анкета не сохраняется. Библиотека доступна.");
      go("library");
      return;
    }
    if (action === "back") {
      step--;
      if (false && step === 8 && !onboarding.notifications_requested) step--;
      if (false && step === 6 && onboarding.risk === "no") step--;
      if (false && step === 4 && !onboarding.started) step--;
      if (onboarding.consent) {
        s.draft = { type: "onboarding", answers: onboarding, step };
        await persist();
      }
      renderQuestion();
      return;
    }
    if (action === "kind") {
      kind = value;
      category = "";
      page = 0;
      renderLibrary();
      return;
    }
    if (action === "page") {
      page += Number(value);
      renderLibrary();
      return;
    }
    if (action === "card") {
      go("card/" + value);
      return;
    }
    if (action === "day") {
      go(value === "today" ? "today" : "today/" + value);
      return;
    }
    if (action === "meal") {
      go("meal/" + encodeURIComponent(value));
      return;
    }
    if (["ate", "other", "reaction"].includes(action)) {
      const [requestedDay,requestedID]=value.split("|");
      if(["ate","other"].includes(action)&&s.draft?.type==="entry"&&s.draft.day===requestedDay&&s.draft.mealID===requestedID&&s.draft.planned===(action!=="other")){go("entry");return;}
      if (
        s.draft?.type === "entry" &&
        !confirm("Заменить незавершённую запись новой?")
      )
        return;
      const [d, id] = value.split("|"),
        m = s.menus[d].find((m) => m.id === id);
      s.draft = {
        type: "entry",
        day: d,
        originDay: d,
        mealID: id,
        slot: m.slot,
        planned: action !== "other",
        picker: action === "other" && app.dataset.screen === "meal",
        selectedFoods: [],
        returnRoute: location.hash.slice(1),
        name: action !== "other" ? m.name : "",
        ids: m.ingredients,
        consumed_ids: [...m.ingredients],
        form: "-",
        quantity: "-",
        reaction: action === "reaction" ? "Другое" : "Нет реакции",
        token: crypto.randomUUID(),
      };
      await persist();
      go("entry");
      return;
    }
    if (action === "dish") { go("swap/"+encodeURIComponent(value)); return; }
    if (action === "swapClear") {if(s.ui.swap)s.ui.swap.query="";await persist();renderSwap(location.hash.split("/")[1]);return;}
    if (action === "swapMode") { s.ui.swap={context:location.hash.split("/")[1],mode:value,query:s.ui.swap?.query||""};await persist();renderSwap(s.ui.swap.context);return; }
    if (action === "swapPick") {
      const [date,id,mode,key]=value.split("|");s.ui.swap={context:encodeURIComponent(date+"|"+id),mode,key,confirm:true};await persist();renderSwap(s.ui.swap.context);return;
    }
    if (action === "swapConfirm") {
      const draft=s.ui.swap;if(!draft?.confirm)throw Error("Выберите замену и подтвердите её.");const [date,id]=decodeURIComponent(draft.context).split("|");E.changeMeal(lib,s,date,id,draft.mode,draft.key);delete s.ui.swap;await persist();announce("Замена сохранена. Дневник не изменён.");go("today/"+date);return;
    }
    if (action === "fixName") {
      const [field,index,key]=value.split("|");s.ui.nameFix={field,index:Number(index),key,raw:field==="unknown_reactions"?s.unknown_reactions[Number(index)].term:s.profile[field][Number(index)]};await persist();renderClarify();return;
    }
    if (action === "confirmName") {
      const d=s.ui.nameFix;
      if(d?.field==="unknown_reactions"){
        const row=s.unknown_reactions?.[d.index];if(!row||row.term!==d.raw||!lib.foods.some(f=>f.id===d.key))throw Error("Выберите продукт ещё раз.");
        row.resolvedID=d.key;s.decisions[d.key]="pending";const entry=s.diary.find(r=>r.id===row.rowID);if(entry)entry.clarified_ingredients=[...(entry.clarified_ingredients||[]),d.key];
        s.changes.push({action:"clarify_reaction",term:d.raw,id:d.key,at:new Date().toISOString()});delete s.ui.nameFix;E.reconcileProfile(lib,s);await persist();go(s.ui.clarifyReturn||"today");return;
      }
      if(!d||!["excluded_names","unavailable_foods","introduced_names"].includes(d.field)||!Number.isInteger(d.index)||d.index<0||!Array.isArray(s.profile[d.field])||!lib.foods.some(f=>f.id===d.key))throw Error("Выберите продукт из библиотеки ещё раз.");if(s.profile[d.field]?.[d.index]!==d.raw)throw Error("Список изменился. Выберите продукт ещё раз.");
      const before=[...s.profile[d.field]];s.profile[d.field][d.index]=idx.get(d.key).name;
      for(const unresolved of s.unknown_reactions||[])if(unresolved.term===d.raw&&!unresolved.resolvedID){
        s.decisions[d.key]="pending";unresolved.resolvedID=d.key;const row=s.diary.find(r=>r.id===unresolved.rowID);if(row)row.clarified_ingredients=[...(row.clarified_ingredients||[]),d.key];
        if(unresolved.auto_exclusion&&d.field==="excluded_names")s.profile[d.field].splice(d.index,1);
      }
      s.changes.push({action:"clarify_name",field:d.field,before,after:[...s.profile[d.field]],at:new Date().toISOString()});delete s.ui.nameFix;E.reconcileProfile(lib,s);await persist();go(s.ui.clarifyReturn||"plan");return;
    }
    if (action === "reloadState") {conflicted=false;s=await load(db);savedSignature=JSON.stringify(s);onboarding=s.draft?.type==="onboarding"?s.draft.answers:null;step=s.draft?.step||0;await render();return;}
    if(action==="removeIngredient"){s.draft.consumed_ids=s.draft.consumed_ids.filter(id=>id!==value);await persist();renderEntry();return;}
    if(action==="skipChoice"){
      const [date,id]=value.split("|"),pending=(s.menus[date]||[]).filter(m=>m.status==="pending");
      if((s.menus[date]||[]).length>1){go("skip/"+encodeURIComponent(value));return;}
      E.record(lib,s,{day:date,mealID:id,skip:true});await persist();go("today/"+date);return;
    }
    if(action==="skipWhole"){E.skipDay(lib,s,value);await persist();go("today/"+value);return;}
    if (action === "skip" || action === "refuse") {
      const [d, id] = value.split("|");
      E.record(lib, s, {
        day: d,
        mealID: id,
        skip: action === "skip",
        refused: action === "refuse",
      });
      await persist();
      announce("Пропуск сохранён. Продукт не считается введённым.");
      go("today/" + d);
      return;
    }
    if (["manual", "add", "addPast"].includes(action)) {
      if (
        s.draft?.type === "entry" &&
        !confirm("Заменить незавершённую запись новой?")
      )
        return;
      s.draft = {
        type: "entry",
        day: action === "addPast" ? value : day(),
        ...(action === "addPast" ? {returnRoute: "today/" + value} : {}),
        name: idx.get(value)?.name || "",
        form: "-",
        quantity: "-",
        reaction: action === "reaction" ? "Другое" : "Нет реакции",
        token: crypto.randomUUID(),
      };
      await persist();
      go("entry");
      return;
    }
    if (action === "known") {
      if (
        !confirm(
          "Отметить как уже знакомый продукт? Дату и количество не добавляем.",
        )
      )
        return;
      const n = idx.get(value).name;
      if (!s.profile.introduced_names.includes(n))
        s.profile.introduced_names.push(n);
      await persist();
      announce("Сохранено в знакомых продуктах");
      renderCard(value);
      return;
    }
    if (action === "deleteEntry") { $("#delete-confirm").showModal(); return; }
    if (action === "cancelDelete") { $("#delete-confirm").close(); return; }
    if (action === "confirmDelete" && $("#delete-confirm")?.open) {
      const {editID,returnRoute} = s.draft;
      E.deleteEntry(lib,s,editID);
      s.draft=null;
      await persist();
      go(returnRoute||"diary");
      return;
    }
    if (action === "removePhoto" || action === "editComposition") {
      if (action === "removePhoto") s.draft.photo=null;
      else {
        s.draft.planned=false;
        s.draft.name=s.draft.consumed_ids.map(id=>idx.get(id).name).join(", ");
      }
      await persist();
      renderEntry();
      return;
    }
    if (action === "editentry") {
      const row = s.diary.find((r) => r.id === value);
      s.draft = {
        type: "entry",
        ...row,
        day: row.day,
        editID: row.id,
        originalName: row.name,
        ...(app.dataset.screen === "today" ? {returnRoute: "today/" + row.day} : {}),
        reaction: row.reaction || "Нет реакции",
        symptoms: row.comment || "",
        suspected_name: row.suspected?.length === 1 ? idx.get(row.suspected[0])?.name || "" : "",
      };
      await persist();
      go("entry");
      return;
    }
    if (action === "print" || action === "pdf") {
      await showPDF(lib, s, value || "save");
      return;
    }
    if (action === "return" || action === "cancelReview") {
      if (action === "return") s.ui.doctorReview = value;
      else delete s.ui.doctorReview;
      if (action === "cancelReview" && location.hash.startsWith("#diary/")) go("diary");
      else {
        renderDiary();
        $("#doctor-review")?.scrollIntoView({block:"start"});
      }
      return;
    }
    if (action === "reviewDecision") {
      const [id,outcome]=value.split("|");
      E.reviewIntroduction(lib,s,id,outcome,day());
      delete s.ui.doctorReview;
      await persist();
      if (location.hash.startsWith("#diary/")) go("diary");
      else renderDiary();
      announce("Решение сохранено. Меню обновлено.");
      return;
    }
    if (action === "accept") {
      if (monthView?.start !== value) return;
      const period=E.saveMonth(lib,s,value,monthView.ids);
      period.accepted=true;
      await persist();
      announce("План принят");
      go(value>E.addDays(day(),7) ? "plan/"+value : "today");
      return;
    }
    if (action === "edit") {
      if (monthView?.start!==value) return;
      if (s.draft?.type==="entry") s.ui.entryBeforePlan=s.draft;
      if (s.draft?.type !== "replace" || s.draft.start !== value)
        s.draft = { type: "replace", start: value, goals:monthView.ids, menuFoods:monthView.menuFoods,
          exclusions:[...(s.periods.find(p=>p.start===value)?.excluded_ids || [])] };
      await persist();
      go("editplan");
      return;
    }
    if (action === "replacementOptions") {
      const draft = s.draft;
      app.innerHTML =
        title("Замена продуктов", "Другие безопасные варианты") +
        (draft.proposals || [])
          .map(([old]) => {
            const food = idx.get(old),
              candidates = E.replacementCandidates(lib, s, food, draft.start);
            return `<details open><summary>Вместо ${cap(food.name)}</summary>${candidates.length ? candidates.map((f) => button(cap(f.name), `pickProduct:${old}|${f.id}`)).join("") : "<p>Безопасной замены нет.</p>"}</details>`;
          })
          .join("") +
        `<a class="button" href="#editplan">Вернуться к подтверждению</a>`;
      return;
    }
    if (action === "pickProduct") {
      const [old, target] = value.split("|"),
        draft = s.draft;
      const pairs = draft.proposals.map(([a, b]) => [
        a,
        a === old ? target : b,
      ]);
      draft.targets = pairs.map(([, id]) => idx.get(id).name).join(", ");
      delete draft.proposals;
      await persist();
      go("editplan");
      return;
    }
    if (action === "simulationStart" || action === "simulationCancel") {
      simulation = action === "simulationStart"
        ? {start:s.periods.find(item => item.anchor_pending || (item.start <= day() && E.periodEnd(s,item) > day()))?.start, excluded:[], replacements:[]} : null;
      renderPlan(location.hash.split("/")[1]).catch(errorMessage);
      return;
    }
    if (action === "simulationAdd" && simulation) {
      const changes = readSimulationChanges($("#plan-simulation"));
      simulation = {...changes, slots:(simulation.slots || 1) + 1};
      renderPlan(location.hash.split("/")[1]).catch(errorMessage);
      return;
    }
    if (action === "simulationApply" && simulation) {
      if (!confirm("Применить изменения к действующему плану?")) return;
      const updated = structuredClone(s);
      applySimulation(updated, readSimulationChanges($("#plan-simulation")), day());
      s = updated;
      simulation = null;
      await persist();
      renderPlan(location.hash.split("/")[1]).catch(errorMessage);
      return;
    }
    if (action === "confirmreplace") {
      const d = s.draft, stored=s.periods.find(p=>p.start===d.start);
      if (!d?.proposals || (stored?.revision || 0) !== d.revision)
        throw Error("План изменился. Подготовьте замены заново.");
      if (
        d.proposals.some(([, id]) => !E.foodOK(lib, s, id, d.start, true, true))
      )
        throw Error("Ограничения изменились. Проверьте замены.");
      const p=E.saveMonth(lib,s,d.start,d.goals || stored.ids);
      const oldExclusions=p.excluded_ids || [];
      p.excluded_ids=d.exclusions || [];
      const restored=oldExclusions.filter(id=>!p.excluded_ids.includes(id));
      const targets=d.proposals.map(([,id])=>id);
      p.omitted=(p.omitted||[]).filter(id=>!restored.includes(id) && !targets.includes(id));
      p.ids=[...new Set([...p.ids,...(d.goals||[]),...restored])];
      replacePlanFoods(p, d.proposals);
      p.omitted=[...new Set([...p.omitted,...p.excluded_ids])];
      p.ids=p.ids.filter(id=>!p.omitted.includes(id) && !E.known(lib,s,day()).has(id));
      p.initial_ids=[...new Set([...(p.initial_ids||[]),...p.ids])].filter(id=>!p.omitted.includes(id));
      s.changes.push({
        at: new Date().toISOString(),
        action: "replace",
        proposals: d.proposals, start:p.start, exclusions:p.excluded_ids,
      });
      E.refreshPeriods(lib, s);
      s.draft = s.ui.entryBeforePlan || null;
      delete s.ui.entryBeforePlan;
      await persist();
      announce("Замены сохранены. Завершённые записи сохранены.");
      go("plan/" + p.start);
      return;
    }
    if (action === "export") {
      const blob = new Blob([JSON.stringify(E.backup(s), null, 2)], {
          type: "application/json",
        }),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `holy-mommy-backup-${day()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (action === "reset") {
      if (
        !confirm(
          "Полностью удалить анкету, дневник и планы на этом устройстве? Сначала сохраните резервную копию.",
        )
      )
        return;
      await clear(db,s._revision||0);
      s = E.emptyState();
      onboarding = null;
      noticeSeen = false;
      step = 0;
      go("today");
      return;
    }
    if (action === "install") {
      if (installPrompt) {
        await installPrompt.prompt();
        installPrompt = null;
      } else
        announce(
          "В меню браузера выберите «Установить» или «На экран Домой». На iPhone используйте Safari → Поделиться.",
        );
      return;
    }
    if (action === "storage") {
      const granted = await navigator.storage?.persist?.();
      announce(
        granted
          ? "Браузер разрешил постоянное хранение. Резервные копии всё равно нужны."
          : "Браузер не дал гарантию хранения. Регулярно сохраняйте резервную копию.",
      );
      return;
    }
  });
});
// Keep the last meal shortcut when the main screen has no pending decisions.
document
  .querySelector('nav a[href="#today"]')
  .addEventListener("click", (e) => {
    if (!s?.ui.lastMeal || s.ui.lastMeal.day !== day()) return;
    const date = day();
    const awaitingDoctor = Object.entries(s.decisions).some(([id, status]) => status === "pending" && idx.has(id));
    const current = s.periods.find(p=>p.anchor_pending || (p.start<=date && E.periodEnd(s,p)>date));
    const awaitingPlan = current && (!current.accepted || dueNext(current,date));
    if (awaitingDoctor || awaitingPlan) return;
    e.preventDefault();
    go("meal/" + encodeURIComponent(date + "|" + s.ui.lastMeal.id));
  });
start();
