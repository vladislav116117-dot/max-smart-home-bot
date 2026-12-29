// Render Node.js server — P0 security review candidate
// Single server instance reconstructed from the current GitHub main source.
// P0 fixes: remove duplicated server block; drain oversized request bodies.

const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const MAX_API = "https://platform-api2.max.ru";
const MAX_BODY_BYTES = 1024 * 1024;

const smartHomeKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [
      [{ type: "callback", text: "🏠 Советы по умному дому", payload: "tips" }],
      [{ type: "callback", text: "📚 Статьи и обзоры", payload: "articles" }],
      [{ type: "callback", text: "💰 Расчёты и экономия", payload: "calculations" }],
      [{ type: "callback", text: "🌐 Сайт проекта", payload: "website" }],
      [{ type: "callback", text: "🤝 Сотрудничество", payload: "cooperation" }],
      [{ type: "link", text: "Канал в MAX", url: "https://max.ru/channel_byt50" }],
      [{ type: "callback", text: "◆ Главное меню", payload: "vp:main" }]
    ]
  }
};

const homeKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [[{ type: "callback", text: "← Умный быт 5.0", payload: "menu" }]]
  }
};

const pages = {
  tips: {
    text: "🏠 СОВЕТЫ ПО УМНОМУ ДОМУ\n\nРазбираемся, как сделать дом удобнее с помощью технологий.\n\nВ этом разделе:\n• Умное освещение и розетки\n• Датчики и автоматизация\n• Zigbee, Wi-Fi и Matter\n• Практические советы по настройке\n\nВыбирайте нужный раздел в главном меню."
  },
  articles: {
    text: "📚 СТАТЬИ И ОБЗОРЫ\n\nВ Дзене публикуем подробные материалы:\n\n• Обзоры умных устройств\n• Сравнения моделей и цен\n• Расчёты реальной экономии\n• Практические инструкции\n\nПереходите в наш канал «Технологии в быту»!"
  },
  calculations: {
    text: "💰 РАСЧЁТЫ И ЭКОНОМИЯ\n\nПоможем разобраться, сколько действительно стоят технологии для дома.\n\nЗдесь будут:\n• Расчёт расходов на умный дом\n• Экономия электроэнергии\n• Сравнение стоимости устройств\n• Оценка окупаемости покупок\n\nСчитаем реальные деньги, а не рекламные обещания."
  },
  website: {
    text: "🌐 САЙТ ПРОЕКТА\n\nНаш сайт пока находится в разработке.\n\nСкоро здесь появится информация о проекте «Умный быт 5.0», полезные материалы и дополнительные возможности.\n\nА пока оставайтесь с нами в MAX и Дзене!"
  },
  cooperation: {
    text: "🤝 СОТРУДНИЧЕСТВО\n\nОткрыты к сотрудничеству с производителями, магазинами и авторами полезных проектов.\n\nВозможные форматы:\n• Рекламные публикации\n• Обзоры устройств\n• Партнёрские материалы\n• Совместные проекты\n\nНапишите нам в MAX с предложением о сотрудничестве."
  }
};

function secureEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || !left || !right) return false;
  const a = crypto.createHash("sha256").update(left, "utf8").digest();
  const b = crypto.createHash("sha256").update(right, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

function bearerToken(req) {
  const value = req.headers.authorization || "";
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : "";
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(value));
}

function requireAdmin(req, res) {
  if (!process.env.RENDER_ADMIN_SECRET) {
    sendJson(res, 503, { error: "Admin authentication is not configured" });
    return false;
  }
  if (!secureEqual(bearerToken(req), process.env.RENDER_ADMIN_SECRET)) {
    res.writeHead(401, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "WWW-Authenticate": "Bearer"
    });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return false;
  }
  return true;
}

async function maxRequest(path, method, data) {
  if (!process.env.MAX_BOT_TOKEN) throw new Error("MAX_BOT_TOKEN is not configured");
  const response = await fetch(MAX_API + path, {
    method,
    headers: {
      Authorization: process.env.MAX_BOT_TOKEN,
      "Content-Type": "application/json"
    },
    body: data ? JSON.stringify(data) : undefined
  });
  const result = await response.text();
  if (!response.ok) throw new Error(`MAX API returned HTTP ${response.status}`);
  return result;
}

// R1.02: stateless channel menus, retaining all legacy callback payloads.
const cb = (text, payload) => [{ type: "callback", text, payload }];
const link = (text, url) => [{ type: "link", text, url }];
const keyboard = buttons => ({ type: "inline_keyboard", payload: { buttons } });
const mainBack = cb("◆ Главное меню", "vp:main");
const studioBack = cb("← Vlad Pro Studio", "vp:studio");
const channelBack = cb("← Наши каналы", "vp:channels");
const studioContact = "https://6max.ru/vladpro";
function studioChannelButton() {
  const value = process.env.VP_STUDIO_CHANNEL_URL;
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.hostname === "max.ru" && !url.username && !url.password && url.pathname !== "/" && !url.pathname.startsWith("/u/")) return link("◆ Канал студии", url.href);
    } catch { /* missing/invalid configuration */ }
  }
  return cb("◆ Канал студии", "vp:studio_channel");
}
const smartChannel = "https://max.ru/channel_byt50";
const dzenChannel = "https://dzen.ru/tech50";

function studioSite() {
  // No invented URL; enable only with the verified landing address.
  const value = process.env.VP_STUDIO_SITE_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* missing/invalid configuration */ }
  return null;
}
function siteButton() {
  const url = studioSite();
  return url ? link("🌐 Сайт студии", url) : cb("🌐 Сайт студии", "vp:site");
}
const mainKeyboard = keyboard([
  cb("📢 Наши каналы", "vp:channels"),
  cb("🧭 Навигация", "vp:navigation"),
  cb("💼 Каталог и цены", "vp:catalog"),
  cb("📁 Портфолио", "vp:portfolio"),
  siteButton()
]);
function message(text, buttons) {
  return { text, attachments: [keyboard(buttons)] };
}
function mainMenu() {
  return {
    text: "◆ VLAD PRO STUDIO\n\nТехнологии для жизни и бизнеса.\n\nНаши авторские проекты, услуги и полезные материалы. Выберите раздел:",
    attachments: [mainKeyboard]
  };
}
// R1.03.1 — direct commercial catalog v1.1, approved 2026-12-29.
// No persistence, personal-data processing, paid tools or new infrastructure.
// Explicit IDs only; no dynamic execution or user-supplied links.
const catalogEntries = [
  {
    "code": "A01",
    "title": "Диагностика автоматизации",
    "price": "от 1 900 ₽",
    "problem": "Сценарий перестал работать, данные не доходят или задваиваются.",
    "result": "Разбор доступных журналов, настроек и схемы; перечень найденных причин и план исправления.",
    "bounds": "Диагностика знакомого стека Make, API и вебхуков; ремонт и внедрение отдельно.",
    "term": null
  },
  {
    "code": "A02",
    "title": "Ремонт сценария или интеграции",
    "price": "от 4 500 ₽",
    "problem": "Действующая автоматизация выдаёт ошибки или теряет данные.",
    "result": "Исправленный согласованный участок, контрольная проверка и описание изменений.",
    "bounds": "После диагностики и проверки доступов; новые интеграции и расширение объёма отдельно.",
    "term": null
  },
  {
    "code": "A03",
    "title": "Простой сценарий Make",
    "price": "от 2 000 ₽",
    "problem": "Повторяющееся действие приходится делать вручную.",
    "result": "Один простой сценарий на согласованном наборе доступных модулей, проверка и инструкция.",
    "bounds": "Простой сценарий; сложные ветвления, новые сервисы и их расходы отдельно.",
    "term": null
  },
  {
    "code": "A04",
    "title": "Автоматизация Excel и Google Sheets",
    "price": "от 4 500 ₽",
    "problem": "Ручной перенос, сверка и расчёт данных отнимают время.",
    "result": "Согласованная таблица с автоматизацией обработки и проверкой на контрольных данных.",
    "bounds": "После проверки структуры и форматов; миграция всей базы, CRM и 1С не входят.",
    "term": null
  },
  {
    "code": "A05",
    "title": "Автоматизация коммерческих предложений",
    "price": "от 6 900 ₽",
    "problem": "Менеджеры вручную собирают однотипные КП и допускают ошибки.",
    "result": "Формирование КП в PDF или Word из согласованной таблицы и шаблона, контрольный пример.",
    "bounds": "После проверки исходных данных; число шаблонов, источники и интеграции согласуются отдельно.",
    "term": null
  },
  {
    "code": "A06",
    "title": "Автоматизация отчётов",
    "price": "от 3 000 ₽",
    "problem": "Ручная отчётность занимает время и затрудняет контроль.",
    "result": "Автоматизированное формирование согласованного отчёта из доступных данных.",
    "bounds": "После проверки источников, периодичности и формата; внешние интеграции по отдельному согласованию.",
    "term": null
  },
  {
    "code": "A07",
    "title": "Прайс-листы и номенклатура",
    "price": "от 3 000 ₽",
    "problem": "Разные форматы прайсов мешают обновлять каталог и сопоставлять позиции.",
    "result": "Обработанный согласованный набор данных с правилами преобразования и контрольной сверкой.",
    "bounds": "После проверки объёма и качества данных; неоднозначные соответствия требуют подтверждения.",
    "term": null
  },
  {
    "code": "A08",
    "title": "Автоматизация приёма заказов",
    "price": "от 4 500 ₽",
    "problem": "Обращения приходится переносить вручную, часть заявок теряется.",
    "result": "Согласованный поток приёма и передачи заказов с проверкой на контрольных данных.",
    "bounds": "После проверки площадки, доступов и обработки персональных данных; платежи и полноценная CRM не входят автоматически.",
    "term": null
  },
  {
    "code": "A09",
    "title": "Интеграция сервисов через API",
    "price": "от 5 000 ₽",
    "problem": "Системы не обмениваются данными или требуют ручного переноса.",
    "result": "Согласованная интеграция с документированным обменом и тестом.",
    "bounds": "Только при доступном API и полномочиях клиента; объём, расходы и сроки после технической проверки.",
    "term": null
  },
  {
    "code": "A10",
    "title": "Прикладные программы",
    "price": "от 10 000 ₽",
    "problem": "Стандартные инструменты не закрывают конкретную рабочую задачу.",
    "result": "Согласованный программный модуль с проверяемым результатом.",
    "bounds": "После оценки задачи; не обещаем крупные корпоративные системы, готовые мобильные приложения или внедрение 1С.",
    "term": null
  },
  {
    "code": "B01",
    "title": "MAX-бот BASIC",
    "price": "от 6 900 ₽",
    "problem": "Клиенты не находят услуги, контакты и ответы на типовые вопросы.",
    "result": "Информационный бот: меню до 5 разделов, до 10 вопросов и ответов, навигация, ссылки, настройка и проверка.",
    "bounds": "Без CRM, платежей, сложных анкет, рассылок и интеграций. Telegram и VK — после проверки требований.",
    "term": "3–5 рабочих дней"
  },
  {
    "code": "B02",
    "title": "MAX-бот BUSINESS",
    "price": "от 12 900 ₽",
    "problem": "Заявки и контактные данные собираются вручную.",
    "result": "Всё из BASIC; анкета до 8 шагов, сбор необходимых данных, уведомление ответственному и подтверждение пользователю.",
    "bounds": "После проверки инфраструктуры и условий обработки персональных данных; без полноценной CRM, платежей, сложной базы данных и ИИ-квалификации.",
    "term": "5–7 рабочих дней"
  },
  {
    "code": "B03",
    "title": "MAX-бот BUSINESS PRO",
    "price": "от 17 900 ₽",
    "problem": "Нужно связать бот с рабочим процессом, чтобы меньше переносить данные вручную.",
    "result": "Бизнес-бот с согласованной интеграцией и автоматизацией одного рабочего процесса; проверка и инструкция.",
    "bounds": "После проверки доступов, инфраструктуры и требований к персональным данным; другие процессы, сложные системы и поддержка отдельно.",
    "term": "7–10 рабочих дней"
  },
  {
    "code": "C01",
    "title": "Оформление и запуск канала MAX",
    "price": "от 2 500 ₽",
    "problem": "Бизнесу нужен понятный и аккуратно оформленный канал.",
    "result": "Согласованная концепция, оформление и настройка канала, подготовка к запуску.",
    "bounds": "Объём материалов согласуется; продвижение, подписчики и продажи не гарантируются.",
    "term": null
  },
  {
    "code": "C02",
    "title": "Перенос контента Telegram → MAX",
    "price": "от 3 000 ₽",
    "problem": "Нужно сохранить полезные публикации на новой площадке.",
    "result": "Перенос согласованного объёма контента с проверкой доступности материалов.",
    "bounds": "Только при наличии законного доступа и прав; подписчики автоматически не переносятся.",
    "term": null
  },
  {
    "code": "C03",
    "title": "Комплексный запуск бизнеса в MAX",
    "price": "от 10 000 ₽",
    "problem": "Нужен связный старт присутствия компании в MAX.",
    "result": "Согласованный комплект канала, оформления и инструментов коммуникации.",
    "bounds": "Состав комплекта определяется после проверки задачи; бот, интеграции и продвижение не включаются автоматически.",
    "term": null
  },
  {
    "code": "C04",
    "title": "Ведение канала — 8 публикаций",
    "price": "от 8 000 ₽",
    "problem": "Нет времени регулярно готовить качественное содержание.",
    "result": "Восемь публикаций по утверждённому плану и согласованному формату.",
    "bounds": "Темы, иллюстрации и порядок размещения согласуются; гарантии роста аудитории и продаж отсутствуют.",
    "term": null
  },
  {
    "code": "C05",
    "title": "Автоматизация публикаций",
    "price": "от 6 900 ₽",
    "problem": "Ручная публикация контента требует постоянного контроля.",
    "result": "Согласованный сценарий плановой передачи материалов и проверки статуса.",
    "bounds": "После проверки интеграций, доступов и возможностей площадки; создание контента и стоимость сервисов отдельно.",
    "term": null
  },
  {
    "code": "D01",
    "title": "Рекламный баннер",
    "price": "от 1 000 ₽",
    "problem": "Нужен понятный визуальный материал для рекламы.",
    "result": "Баннер в согласованных размерах и формате по брифу.",
    "bounds": "Варианты, правки и исходные материалы согласуются; медиаразмещение и гарантии продаж не входят.",
    "term": null
  },
  {
    "code": "D02",
    "title": "Комплект рекламных изображений",
    "price": "от 3 000 ₽",
    "problem": "Разрозненные изображения затрудняют узнаваемое оформление.",
    "result": "Комплект согласованных рекламных изображений в единой концепции.",
    "bounds": "Количество, размеры и права на исходные материалы согласуются до работы.",
    "term": null
  },
  {
    "code": "D03",
    "title": "Оформление карточек товаров",
    "price": "от 1 500 ₽",
    "problem": "Карточкам товара не хватает понятной визуальной подачи.",
    "result": "Согласованный набор оформленных изображений с предоставленными характеристиками.",
    "bounds": "Стоимость по числу карточек и сложности; без вымышленных характеристик и гарантий продаж.",
    "term": null
  },
  {
    "code": "D04",
    "title": "Предметная нейрофотография",
    "price": "от 1 500 ₽",
    "problem": "Нужны визуалы товара без обязательной отдельной фотосъёмки.",
    "result": "Согласованные изображения по предоставленным референсам и техническому заданию.",
    "bounds": "Точность товара проверяется; права на референсы обязательны, документальная точность не обещается без проверки.",
    "term": null
  },
  {
    "code": "D05",
    "title": "Деловой портрет",
    "price": "от 350 ₽",
    "problem": "Нужен профессиональный образ для профиля или деловых материалов.",
    "result": "Согласованный деловой нейропортрет на основе предоставленных фотографий.",
    "bounds": "Количество кадров и сроки уточняются напрямую; сохранение индивидуальности проверяется, изменение внешности не навязывается.",
    "term": null
  },
  {
    "code": "D06",
    "title": "Индивидуальная нейрофотосессия",
    "price": "от 350 ₽",
    "problem": "Нужны художественные портреты в выбранной концепции.",
    "result": "Согласованная серия изображений по оригинальным фотографиям.",
    "bounds": "Число образов и дополнительные коррекции уточняются напрямую; требуется разрешение на использование фотографий.",
    "term": null
  },
  {
    "code": "D07",
    "title": "Семейная нейрофотосессия до 3 человек",
    "price": "от 650 ₽",
    "problem": "Семье нужны совместные художественные портреты.",
    "result": "Согласованные семейные изображения по предоставленным референсам.",
    "bounds": "Состав участников (до 3 человек) и объём уточняются напрямую; необходимы права и согласие на использование исходных фото.",
    "term": null
  },
  {
    "code": "D08",
    "title": "Ретушь и оформление фотографий",
    "price": "от 700 ₽",
    "problem": "Фотографии требуют аккуратной коррекции или оформления.",
    "result": "Обработанные копии в согласованном формате с сохранением оригиналов.",
    "bounds": "После проверки исходного качества; глубокая реконструкция, новые объекты и дополнительные варианты согласуются отдельно.",
    "term": null
  },
  {
    "code": "E01",
    "title": "Сопровождение чат-ботов",
    "price": "от 3 000 ₽/мес.",
    "problem": "Действующему боту требуются регулярные проверки и небольшие исправления.",
    "result": "Согласованный объём диагностики и поддержки на месяц.",
    "bounds": "После проверки стека; состав и лимит рабочих часов оговариваются, не безлимит и не круглосуточное обслуживание.",
    "term": null
  },
  {
    "code": "E02",
    "title": "Сопровождение автоматизаций",
    "price": "от 3 000 ₽/мес.",
    "problem": "Рабочие сценарии нуждаются в контроле и обслуживании.",
    "result": "Согласованный месячный объём проверок и работ с действующими сценариями.",
    "bounds": "После проверки инфраструктуры; лимит часов и состав работ согласуются, новые внедрения отдельно.",
    "term": null
  },
  {
    "code": "E03",
    "title": "Комплексная техническая поддержка",
    "price": "от 5 000 ₽/мес.",
    "problem": "Несколько связанных инструментов нуждаются в поддержке.",
    "result": "Согласованный набор работ по обслуживанию доступной инфраструктуры.",
    "bounds": "После аудита; лимит часов, сервисы и время реакции согласуются; не круглосуточная и не безлимитная поддержка.",
    "term": null
  },
  {
    "code": "E04",
    "title": "Консультации по автоматизации и ИИ",
    "price": "от 1 500 ₽",
    "problem": "Нужно понять, какие инструменты подходят задаче и стоит ли внедрять их.",
    "result": "Разбор задачи, варианты решения, ограничения и рекомендации.",
    "bounds": "Объём и стоимость согласуются; внедрение и оплачиваемые внешние инструменты не входят автоматически.",
    "term": null
  }
];
const catalogGroups = {
  A: "Автоматизация бизнеса",
  B: "Разработка чат-ботов",
  C: "Каналы и контент",
  D: "Дизайн и нейрофотография",
  E: "Техническое сопровождение"
};
// Short mobile labels; full names and prices remain visible in message text.
const catalogLabels = {
 A01:"Диагностика", A02:"Ремонт сценария", A03:"Сценарий Make", A04:"Excel / Sheets", A05:"Автоматизация КП", A06:"Отчёты", A07:"Прайсы и товары", A08:"Приём заказов", A09:"Интеграции API", A10:"Программы",
 B01:"BASIC", B02:"BUSINESS", B03:"BUSINESS PRO",
 C01:"Запуск канала MAX", C02:"Telegram → MAX", C03:"Бизнес в MAX", C04:"8 публикаций", C05:"Автопубликация",
 D01:"Баннер", D02:"Комплект визуалов", D03:"Карточки товаров", D04:"Предметные фото", D05:"Деловой портрет", D06:"Нейрофотосессия", D07:"Семейная съёмка", D08:"Ретушь",
 E01:"Поддержка ботов", E02:"Поддержка сценариев", E03:"Комплексная помощь", E04:"Консультации"
};
const catalogGroupLabels = {A:"Автоматизация", B:"Чат-боты", C:"Каналы и контент", D:"Дизайн и фото", E:"Сопровождение"};
// Convenience shortcuts, not a reconstruction of the inaccessible priority widget.
const quickCatalogCodes = ["A01","A02","A04","A05","A06","B01","B02"];
function catalogQuick() {
  const items = quickCatalogCodes.map(code => catalogEntries.find(e => e.code === code));
  return message("💼 БЫСТРЫЙ ВЫБОР\n\n"+items.map(e => e.title+" — "+e.price).join("\n"),
    [...items.map(e => cb(catalogLabels[e.code], "vp:svc:"+e.code)), catalogBack, mainBack]);
}
const catalogBack = cb("← Каталог", "vp:catalog");
const groupBack = (group, page = 1) => cb("← Категория", "vp:cat:" + group + ":" + page);
const catalogPageSize = 4;
const catalogPricePolicy = "Указана минимальная стоимость услуги. Окончательная цена и сроки определяются после оценки задачи и согласовываются до начала работ";
const catalogPhotoPackages = {
  "D06": [
    "3 разных образа — от 900 ₽",
    "5 разных образов — от 1 400 ₽",
    "Единая фотосессия, 3 кадра — от 1 200 ₽",
    "Единая фотосессия, 5 кадров — от 1 900 ₽"
  ],
  "D07": [
    "Семейная фотосессия, 3 кадра — от 1 800 ₽"
  ]
};
const catalogPhotoCorrections = "Один раунд корректировок включён в стоимость. Исправление технических дефектов бесплатно. Изменение согласованной концепции оплачивается отдельно.";
function catalogHome() {
  return message("💼 КАТАЛОГ И ЦЕНЫ\n\nВыберите направление. Минимальные цены для прямого обращения в Vlad Pro Studio, не тарифы бирж. Окончательные цена и сроки согласуются до начала работ. Просмотр каталога бесплатный.", [
    cb("⚡ Быстрый выбор", "vp:cat:quick"),
    ...Object.entries(catalogGroupLabels).map(([id, title]) => cb(title, "vp:cat:" + id + ":1")),
    studioBack, mainBack
  ]);
}
function catalogGroup(group, page) {
  const entries = catalogEntries.filter(e => e.code[0] === group);
  const last = Math.ceil(entries.length / catalogPageSize);
  if (!Object.hasOwn(catalogGroups, group) || page < 1 || page > last) return catalogHome();
  const start = (page - 1) * catalogPageSize;
  const items = entries.slice(start, start + catalogPageSize);
  const buttons = items.map(e => cb(catalogLabels[e.code], "vp:svc:" + e.code));
  const pagination = [];
  if (page > 1) pagination.push(...cb("← Назад", "vp:cat:" + group + ":" + (page - 1)));
  if (page < last) pagination.push(...cb("Далее →", "vp:cat:" + group + ":" + (page + 1)));
  if (pagination.length) buttons.push(pagination);
  buttons.push(catalogBack, mainBack);
  return message("💼 " + catalogGroups[group] + " · " + page + "/" + last + "\n\n" +
    items.map(e => e.title + " — " + e.price).join("\n") + "\n\nВыберите услугу, чтобы узнать подробности.", buttons);
}
function catalogService(code) {
  const entry = catalogEntries.find(e => e.code === code);
  if (!entry) return catalogHome();
  const group = code[0];
  const index = catalogEntries.filter(e => e.code[0] === group).findIndex(e => e.code === code);
  const page = Math.floor(index / catalogPageSize) + 1;
  return message("◆ " + entry.title + "\n\nЗадача: " + entry.problem +
    "\n\nРезультат: " + entry.result +
    "\n\nСтоимость: " + entry.price +
    "\nСрок: " + (entry.term || "после оценки задачи") +
    "\n\n" + catalogPricePolicy + "." +
    (Object.hasOwn(catalogPhotoPackages, code) ? "\n\nПакеты:\n" + catalogPhotoPackages[code].join("\n") : "") +
    (["D05", "D06", "D07"].includes(code) ? "\n\n" + catalogPhotoCorrections : "") +
    "\n\nГраницы услуги: " + entry.bounds +
    "\n\nЧтобы обсудить заказ, напишите Владиславу и укажите код " + entry.code + ".",
    [link("💬 Обсудить заказ", studioContact), groupBack(group, page), catalogBack, mainBack]);
}
function resolveCatalog(payload) {
  if (typeof payload !== "string") return null;
  if (payload === "vp:catalog") return catalogHome();
  if (payload === "vp:cat:quick") return catalogQuick();
  const category = /^vp:cat:([A-E]):([1-9])$/.exec(payload);
  if (category) return catalogGroup(category[1], Number(category[2]));
  const service = /^vp:svc:([A-E][0-9]{2})$/.exec(payload);
  if (service) return catalogService(service[1]);
  return null;
}
function resolveMenu(payload) {
  const catalog = resolveCatalog(payload);
  if (catalog) return catalog;
  switch (payload) {
    case "vp:main": return mainMenu();
    case "vp:channels": return message("📢 НАШИ КАНАЛЫ\n\nВыберите проект, который хотите открыть:", [
      link("🏠 Умный быт 5.0", smartChannel),
      studioChannelButton(),
      link("📚 Технологии в быту", dzenChannel),
      cb("🧭 Навигация", "vp:navigation"), mainBack
    ]);
    case "vp:navigation": return message("🧭 НАВИГАЦИЯ ПО КАНАЛАМ\n\nУ каждого проекта своё меню.", [
      cb("🏠 Умный быт 5.0", "vp:smart"),
      cb("◆ Vlad Pro Studio", "vp:studio"),
      channelBack, mainBack
    ]);
    case "menu": // old main-menu buttons must still return to smart-home
    case "vp:smart": return { text: "🏠 УМНЫЙ БЫТ 5.0\n\nСоветы, статьи и расчёты для вашего дома. Выберите раздел:", attachments: [smartHomeKeyboard] };
    case "vp:studio_channel": return message("◆ VLAD PRO STUDIO\n\nСсылка на отдельный канал ещё не подключена. Связаться с Владиславом можно в MAX.", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "vp:studio": return message("◆ VLAD PRO STUDIO\n\nАвтоматизация бизнеса, чат-боты, развитие каналов, рекламный дизайн и сопровождение.", [
      studioChannelButton(),
      cb("💼 Каталог и цены", "vp:catalog"),
      cb("📁 Портфолио", "vp:portfolio"),
      siteButton(), link("💬 Написать", studioContact), mainBack
    ]);
    case "vp:portfolio": return message("📁 ПОРТФОЛИО И КЕЙСЫ\n\nРаздел портфолио готовится. Связаться со студией можно здесь:", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "vp:site": return message("🌐 САЙТ VLAD PRO STUDIO\n\nЛендинг готовится к запуску. Пока мы в MAX.", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "articles": return message(pages.articles.text, [link("Открыть Дзен", dzenChannel), cb("← Умный быт 5.0", "menu"), mainBack]);
    default:
      if (typeof payload === "string" && Object.hasOwn(pages, payload)) {
        return { text: pages[payload].text, attachments: [homeKeyboard] };
      }
      return { ...mainMenu(), text: "Не удалось определить раздел. Вернёмся в главное меню." };
  }
}
function startMenu(payload) {
  // MAX bot_started.payload: explicit allowlist, no redirects or execution from input.
  switch (payload) {
    case "smart_home": return resolveMenu("vp:smart");
    case "vlad_pro": return resolveMenu("vp:studio");
    default: return mainMenu();
  }
}
async function sendMainMenu(userId, payload) {
  return maxRequest(`/messages?user_id=${encodeURIComponent(userId)}`, "POST", startMenu(payload));
}
async function answerCallback(callbackId, payload) {
  return maxRequest(`/answers?callback_id=${encodeURIComponent(callbackId)}`, "POST", { message: resolveMenu(payload) });
}

async function readRequestBody(req) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > MAX_BODY_BYTES) {
    req.resume();
    const error = new Error("Payload too large");
    error.statusCode = 413;
    throw error;
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) {
      req.resume();
      const error = new Error("Payload too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON");
    error.statusCode = 400;
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  const path = (req.url || "/").split("?")[0];

  if (path === "/process-update") {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    if (!process.env.QUEUE_FORWARD_SECRET) {
      console.error("QUEUE_FORWARD_SECRET is not configured; refusing update");
      sendJson(res, 503, { error: "Queue authentication is not configured" });
      return;
    }
    if (!secureEqual(req.headers["x-queue-forward-secret"], process.env.QUEUE_FORWARD_SECRET)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    let update;
    try {
      const contentType = String(req.headers["content-type"] || "").toLowerCase();
      if (!contentType.startsWith("application/json")) {
        req.resume();
        sendJson(res, 415, { error: "Content-Type must be application/json" });
        return;
      }
      update = await readRequestBody(req);
    } catch (error) {
      sendJson(res, error.statusCode || 400, {
        error: error.statusCode === 413 ? "Payload too large" : "Invalid request body"
      });
      return;
    }

    try {
      console.log("Incoming MAX update:", {
        update_type: update.update_type || "unknown",
        chat_id: update.chat_id || null,
        timestamp: update.timestamp || null
      });

      if (update.update_type === "message_callback") {
        const callbackId = update.callback?.callback_id;
        const payload = update.callback?.payload;
        if (!callbackId) throw new Error("Callback ID is missing");
        await answerCallback(callbackId, payload);
        console.log("MAX button answered:", payload || "unknown");
      } else if (update.update_type === "message_created") {
        const sender = update.message?.sender;
        const text = (update.message?.body?.text || "").trim().toLowerCase();
        if (sender?.user_id && sender.is_bot !== true) {
          if (text.startsWith("привет") || text === "/start" || text === "/menu" || text === "меню") {
            await sendMainMenu(sender.user_id);
            console.log("MAX welcome menu sent");
          } else {
            await maxRequest(`/messages?user_id=${encodeURIComponent(sender.user_id)}`, "POST", {
              text: "Пока я понимаю только команды из меню 😊\n\nВыберите нужный раздел с помощью кнопок ниже 👇",
              attachments: [mainKeyboard]
            });
            console.log("MAX unsupported message response sent");
          }
        }
      } else if (update.update_type === "bot_started") {
        const userId = update.user?.user_id;
        if (userId) {
          await sendMainMenu(userId, update.payload);
          console.log("MAX welcome menu sent");
        }
      }

      sendJson(res, 200, { success: true });
    } catch (error) {
      console.error("Update processing failed:", error.message);
      sendJson(res, 502, { error: "Update processing failed" });
    }
    return;
  }

  if (path === "/register-webhook") {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    if (!requireAdmin(req, res)) return;
    if (!process.env.MAX_BOT_TOKEN || !process.env.MAX_WEBHOOK_SECRET) {
      sendJson(res, 503, { error: "MAX bot credentials are not configured" });
      return;
    }
    try {
      const result = await maxRequest("/subscriptions", "POST", {
        url: "https://max-smart-home-bot.vladislav116117.workers.dev/webhook",
        update_types: ["message_created", "bot_started", "message_callback"],
        secret: process.env.MAX_WEBHOOK_SECRET
      });
      sendJson(res, 200, { success: true, result });
    } catch (error) {
      console.error("Webhook registration failed:", error.message);
      sendJson(res, 502, { error: "Webhook registration failed" });
    }
    return;
  }

  if (path === "/check-subscriptions" || path === "/check-me") {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    if (!requireAdmin(req, res)) return;
    try {
      const result = path === "/check-subscriptions"
        ? await maxRequest("/subscriptions", "GET")
        : await maxRequest("/me", "GET");
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(result);
    } catch (error) {
      console.error("MAX diagnostic request failed:", error.message);
      sendJson(res, 502, { error: "MAX diagnostic request failed" });
    }
    return;
  }

  if (path === "/") {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    res.setHeader("X-Vlad-Pro-Bot-Release", "R1.03.1");
    sendJson(res, 200, { status: "online" });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server started on port ${PORT}`);
});
