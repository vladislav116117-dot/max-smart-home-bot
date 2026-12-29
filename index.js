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
    text: "🏠 СОВЕТЫ ПО УМНОМУ ДОМУ\n\nРазбираемся, как сделать дом удобнее с помощью технологий.\n\nВ этом разделе:\n• Умное освещение и розетки\n• Датчики и автоматизация\n• Zigbee, Wi-Fi и Matter\n• Практические советы по настройке\n\nВернитесь в меню проекта, чтобы выбрать другой раздел."
  },
  articles: {
    text: "📚 СТАТЬИ И ОБЗОРЫ\n\nВ Дзене публикуем подробные материалы:\n\n• Обзоры умных устройств\n• Сравнения моделей и цен\n• Расчёты реальной экономии\n• Практические инструкции\n\nПереходите в наш канал «Технологии в быту»!"
  },
  calculations: {
    text: "💰 РАСЧЁТЫ И ЭКОНОМИЯ\n\nПоможем разобраться, сколько действительно стоят технологии для дома.\n\nВ материалах проекта разбираем:\n• Расчёт расходов на умный дом\n• Экономия электроэнергии\n• Сравнение стоимости устройств\n• Оценка окупаемости покупок\n\nСчитаем реальные деньги, а не рекламные обещания."
  },
  website: {
    text: "🌐 САЙТ ПРОЕКТА\n\nМатериалы проекта «Умный быт 5.0» доступны в наших каналах MAX и Дзена."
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
// Configurable personal contact link; deterministic approved default.
const defaultStudioContact = "https://6max.ru/vladpro";
function getStudioContact() {
  const value = process.env.VP_STUDIO_CONTACT_URL;
  if (!value) return defaultStudioContact;
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        !url.search && !url.hash &&
        ((url.hostname === "6max.ru" && /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) ||
         (url.hostname === "max.ru" && /^\/u\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)))) {
      return url.href;
    }
  } catch { /* use approved contact if config invalid */ }
  return defaultStudioContact;
}
const studioContact = getStudioContact();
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
    text: "◆ VLAD PRO STUDIO\n\nЗдравствуйте! Мы помогаем применять технологии в жизни и бизнесе.\n\nЗдесь можно узнать об услугах студии и наших авторских проектах. Выберите нужный раздел:",
    attachments: [mainKeyboard]
  };
}
// R1.03.2 — client-facing editorial revision of catalog v1.1, approved 2026-12-29.
// No persistence, personal-data processing, paid tools or new infrastructure.
// Explicit IDs only; no dynamic execution or user-supplied links.
const catalogEntries = [
  {
    "code": "A01",
    "title": "Диагностика автоматизации",
    "price": "от 1 900 ₽",
    "problem": "Автоматизация перестала работать: данные не доходят, дублируются или возникают ошибки.",
    "result": "Проверим доступные журналы работы, настройки и схему. Вы получите список найденных причин и план исправления.",
    "bounds": "Проверяем знакомые инструменты: Make, программные интерфейсы (API) и автоматическую передачу событий между сервисами (вебхуки). Ремонт и внедрение оплачиваются отдельно.",
    "term": null
  },
  {
    "code": "A02",
    "title": "Ремонт сценария или интеграции",
    "price": "от 4 500 ₽",
    "problem": "Автоматизация выдаёт ошибки или теряет данные.",
    "result": "Исправим согласованный участок, проверим его работу и опишем изменения.",
    "bounds": "Начинаем после диагностики и проверки доступов. Новые интеграции и дополнительный объём работ согласуются отдельно.",
    "term": null
  },
  {
    "code": "A03",
    "title": "Простой сценарий Make",
    "price": "от 2 000 ₽",
    "problem": "Однотипное действие приходится регулярно выполнять вручную.",
    "result": "Настроим один простой сценарий Make из согласованных доступных модулей, проверим его работу и подготовим инструкцию.",
    "bounds": "Сложные разветвлённые сценарии, подключение новых сервисов и расходы на них согласуются отдельно.",
    "term": null
  },
  {
    "code": "A04",
    "title": "Автоматизация Excel и Google Sheets",
    "price": "от 4 500 ₽",
    "problem": "Ручной перенос, сверка и расчёт данных отнимают время.",
    "result": "Настроим обработку данных в согласованной таблице и проверим результат на контрольных примерах.",
    "bounds": "Сначала проверим структуру и формат данных. Перенос всей базы, внедрение систем управления клиентами (CRM) и 1С не входят в услугу.",
    "term": null
  },
  {
    "code": "A05",
    "title": "Автоматизация коммерческих предложений",
    "price": "от 6 900 ₽",
    "problem": "Менеджеры вручную готовят однотипные коммерческие предложения и рискуют ошибиться.",
    "result": "Настроим формирование коммерческих предложений в PDF или Word из согласованной таблицы и шаблона, предоставим контрольный пример.",
    "bounds": "Сначала проверим исходные данные. Количество шаблонов, источники данных и подключение других систем согласуются отдельно.",
    "term": null
  },
  {
    "code": "A06",
    "title": "Автоматизация отчётов",
    "price": "от 3 000 ₽",
    "problem": "Ручная подготовка отчётов отнимает время и затрудняет контроль.",
    "result": "Настроим автоматическое формирование согласованного отчёта из доступных данных.",
    "bounds": "Сначала проверим источники, периодичность и формат отчёта. Подключение других сервисов согласуется отдельно.",
    "term": null
  },
  {
    "code": "A07",
    "title": "Прайс-листы и номенклатура",
    "price": "от 3 000 ₽",
    "problem": "Разные форматы прайс-листов мешают обновлять каталог и сопоставлять товары.",
    "result": "Обработаем согласованный набор данных, определим правила преобразования и проверим результат.",
    "bounds": "Сначала оценим объём и качество данных. Неоднозначные совпадения товаров требуют подтверждения.",
    "term": null
  },
  {
    "code": "A08",
    "title": "Автоматизация приёма заказов",
    "price": "от 4 500 ₽",
    "problem": "Обращения приходится переносить вручную, часть заявок теряется.",
    "result": "Настроим согласованный процесс приёма и передачи заказов и проверим его на контрольных данных.",
    "bounds": "Сначала проверим площадку, доступы и условия обработки персональных данных. Приём платежей и полноценная система управления клиентами (CRM) не включаются автоматически.",
    "term": null
  },
  {
    "code": "A09",
    "title": "Интеграция сервисов через API",
    "price": "от 5 000 ₽",
    "problem": "Две системы не обмениваются данными или требуют ручного переноса.",
    "result": "Настроим согласованный обмен данными между сервисами, опишем его и проверим работу.",
    "bounds": "Работа возможна, если у сервисов есть доступный программный интерфейс (API), а у клиента — необходимые полномочия. Объём, расходы и сроки определим после технической проверки.",
    "term": null
  },
  {
    "code": "A10",
    "title": "Разработка прикладных программ",
    "price": "от 10 000 ₽",
    "problem": "Стандартные инструменты не решают конкретную рабочую задачу.",
    "result": "Разработаем согласованный программный модуль с проверяемым результатом.",
    "bounds": "Сначала оценим задачу. Крупные корпоративные системы, готовые мобильные приложения и внедрение 1С не обещаем.",
    "term": null
  },
  {
    "code": "B01",
    "title": "MAX-бот BASIC",
    "price": "от 6 900 ₽",
    "problem": "Клиентам трудно найти услуги, контакты и ответы на частые вопросы.",
    "result": "Информационный бот: меню до 5 разделов, до 10 вопросов и ответов, удобные переходы и ссылки. Настройка и проверка включены.",
    "bounds": "Не включает CRM (систему управления клиентами), приём платежей, сложные анкеты, рассылки и интеграции. Telegram и VK — после проверки требований.",
    "term": "3–5 рабочих дней"
  },
  {
    "code": "B02",
    "title": "MAX-бот BUSINESS",
    "price": "от 12 900 ₽",
    "problem": "Заявки и контактные данные собираются вручную.",
    "result": "Всё из BASIC, а также анкета до 8 шагов, сбор необходимых данных, уведомление ответственного сотрудника и подтверждение для клиента.",
    "bounds": "Сначала проверим рабочие системы и условия обработки персональных данных. Полноценная система управления клиентами (CRM), платежи, сложная база данных и автоматическая оценка заявок с помощью искусственного интеллекта не входят.",
    "term": "5–7 рабочих дней"
  },
  {
    "code": "B03",
    "title": "MAX-бот BUSINESS PRO",
    "price": "от 17 900 ₽",
    "problem": "Нужно связать бот с рабочим процессом, чтобы меньше переносить данные вручную.",
    "result": "Бизнес-бот с подключением к согласованной системе и автоматизацией одного рабочего процесса. Проверим результат и предоставим инструкцию.",
    "bounds": "Сначала проверим доступы, рабочие системы и требования к персональным данным. Дополнительные процессы, сложные системы и сопровождение согласуются отдельно.",
    "term": "7–10 рабочих дней"
  },
  {
    "code": "C01",
    "title": "Оформление и запуск канала MAX",
    "price": "от 2 500 ₽",
    "problem": "Бизнесу нужен понятный и аккуратно оформленный канал.",
    "result": "Разработаем согласованную концепцию, оформим и настроим канал, подготовим его к запуску.",
    "bounds": "Объём материалов согласуется заранее. Продвижение, рост числа подписчиков и продажи не гарантируются.",
    "term": null
  },
  {
    "code": "C02",
    "title": "Перенос контента Telegram → MAX",
    "price": "от 3 000 ₽",
    "problem": "Нужно сохранить полезные публикации при переходе на новую площадку.",
    "result": "Перенесём согласованный объём публикаций и проверим доступность материалов.",
    "bounds": "Нужны законный доступ и права на материалы. Подписчики автоматически не переносятся.",
    "term": null
  },
  {
    "code": "C03",
    "title": "Комплексный запуск бизнеса в MAX",
    "price": "от 10 000 ₽",
    "problem": "Компания хочет начать работу в MAX и собрать необходимые инструменты в одном месте.",
    "result": "Подготовим согласованный комплект: канал, оформление и инструменты общения с клиентами.",
    "bounds": "Состав комплекта определим после оценки задачи. Бот, интеграции и продвижение не включаются автоматически.",
    "term": null
  },
  {
    "code": "C04",
    "title": "Ведение канала — 8 публикаций",
    "price": "от 8 000 ₽",
    "problem": "Нет времени регулярно готовить материалы для канала.",
    "result": "Восемь публикаций по утверждённому плану и в согласованном формате.",
    "bounds": "Темы, иллюстрации и порядок размещения согласуем заранее. Рост аудитории и продаж не гарантируется.",
    "term": null
  },
  {
    "code": "C05",
    "title": "Автоматизация публикаций",
    "price": "от 6 900 ₽",
    "problem": "Ручная публикация материалов требует постоянного контроля.",
    "result": "Настроим согласованный процесс плановой передачи материалов и проверки статуса публикации.",
    "bounds": "Сначала проверим возможности площадки, доступы и подключение сервисов. Создание контента и стоимость сервисов оплачиваются отдельно.",
    "term": null
  },
  {
    "code": "D01",
    "title": "Рекламный баннер",
    "price": "от 1 000 ₽",
    "problem": "Нужен понятный рекламный материал, который представит товар или услугу.",
    "result": "Создадим баннер в согласованных размерах и формате по вашим требованиям.",
    "bounds": "Варианты, правки и исходные материалы согласуем заранее. Размещение рекламы и гарантии продаж не входят.",
    "term": null
  },
  {
    "code": "D02",
    "title": "Комплект рекламных изображений",
    "price": "от 3 000 ₽",
    "problem": "Разрозненные изображения затрудняют узнаваемое оформление.",
    "result": "Создадим комплект согласованных рекламных изображений в единой концепции.",
    "bounds": "Количество, размеры и права на исходные материалы согласуем до начала работы.",
    "term": null
  },
  {
    "code": "D03",
    "title": "Оформление карточек товаров",
    "price": "от 1 500 ₽",
    "problem": "Карточкам товара не хватает понятной визуальной подачи.",
    "result": "Подготовим согласованный набор оформленных изображений с предоставленными характеристиками товара.",
    "bounds": "Цена зависит от числа карточек и сложности. Не добавляем вымышленные характеристики и не гарантируем продажи.",
    "term": null
  },
  {
    "code": "D04",
    "title": "Предметная нейрофотография",
    "price": "от 1 500 ₽",
    "problem": "Нужны изображения товара без обязательной отдельной фотосъёмки.",
    "result": "Подготовим согласованные изображения по предоставленным образцам и техническому заданию.",
    "bounds": "Проверяем точность изображения товара. Нужны права на исходные материалы; документальная точность не обещается без проверки.",
    "term": null
  },
  {
    "code": "D05",
    "title": "Деловой портрет",
    "price": "от 350 ₽",
    "problem": "Нужен профессиональный образ для профиля или деловых материалов.",
    "result": "Подготовим согласованный деловой нейропортрет на основе ваших фотографий.",
    "bounds": "Количество кадров и сроки согласуем заранее. Проверяем сохранение индивидуальности и не меняем внешность без согласования.",
    "term": null
  },
  {
    "code": "D06",
    "title": "Индивидуальная нейрофотосессия",
    "price": "от 350 ₽",
    "problem": "Нужны художественные портреты в выбранной концепции.",
    "result": "Подготовим согласованную серию изображений на основе оригинальных фотографий.",
    "bounds": "Количество образов и дополнительные корректировки согласуем заранее. Требуется разрешение на использование фотографий.",
    "term": null
  },
  {
    "code": "D07",
    "title": "Семейная нейрофотосессия до 3 человек",
    "price": "от 650 ₽",
    "problem": "Семье нужны совместные художественные портреты.",
    "result": "Подготовим согласованные семейные изображения по предоставленным фотографиям и образцам.",
    "bounds": "До 3 человек. Состав участников и объём согласуем заранее; необходимы права и согласие на использование исходных фотографий.",
    "term": null
  },
  {
    "code": "D08",
    "title": "Ретушь и оформление фотографий",
    "price": "от 700 ₽",
    "problem": "Фотографиям требуется аккуратная коррекция или оформление.",
    "result": "Подготовим обработанные копии в согласованном формате, сохраним оригиналы.",
    "bounds": "Сначала проверим исходное качество. Глубокое восстановление, добавление новых объектов и дополнительные варианты согласуются отдельно.",
    "term": null
  },
  {
    "code": "E01",
    "title": "Сопровождение чат-ботов",
    "price": "от 3 000 ₽/мес.",
    "problem": "Действующему боту нужны регулярные проверки и небольшие исправления.",
    "result": "Согласованный объём диагностики и поддержки на месяц.",
    "bounds": "Сначала проверим используемые технологии. Состав работ и лимит рабочих часов согласуем заранее. Поддержка не безлимитная и не круглосуточная.",
    "term": null
  },
  {
    "code": "E02",
    "title": "Сопровождение автоматизаций",
    "price": "от 3 000 ₽/мес.",
    "problem": "Работающую автоматизацию нужно проверять и обслуживать.",
    "result": "Согласованный объём проверок и работ с действующими сценариями на месяц.",
    "bounds": "Сначала проверим рабочие системы. Состав работ и лимит часов согласуем заранее; новые внедрения оплачиваются отдельно.",
    "term": null
  },
  {
    "code": "E03",
    "title": "Комплексная техническая поддержка",
    "price": "от 5 000 ₽/мес.",
    "problem": "Несколько связанных инструментов нуждаются в технической поддержке.",
    "result": "Согласованный набор работ по обслуживанию доступных систем.",
    "bounds": "Сначала оценим состояние систем. Согласуем количество часов, состав обслуживаемых сервисов и время реакции. Поддержка не безлимитная и не круглосуточная.",
    "term": null
  },
  {
    "code": "E04",
    "title": "Консультации по автоматизации и ИИ",
    "price": "от 1 500 ₽",
    "problem": "Нужно понять, какие инструменты автоматизации и искусственного интеллекта подходят для задачи и стоит ли их внедрять.",
    "result": "Разберём вашу задачу, предложим варианты решения, объясним ограничения и дадим рекомендации.",
    "bounds": "Объём и стоимость согласуем заранее. Внедрение и платные внешние инструменты не включаются автоматически.",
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
 A01:"Диагностика", A02:"Ремонт сценария", A03:"Сценарий Make", A04:"Excel / Sheets", A05:"Предложения", A06:"Отчёты", A07:"Прайсы и товары", A08:"Приём заказов", A09:"Связь сервисов", A10:"Программы",
 B01:"BASIC", B02:"BUSINESS", B03:"BUSINESS PRO",
 C01:"Запуск канала MAX", C02:"Telegram → MAX", C03:"Бизнес в MAX", C04:"8 публикаций", C05:"Автопубликация",
 D01:"Баннер", D02:"Набор изображений", D03:"Карточки товаров", D04:"Предметные фото", D05:"Деловой портрет", D06:"Нейрофотосессия", D07:"Семейная съёмка", D08:"Ретушь",
 E01:"Поддержка ботов", E02:"Поддержка процессов", E03:"Техническая помощь", E04:"Консультации"
};
const catalogGroupLabels = {A:"Автоматизация", B:"Чат-боты", C:"Каналы и контент", D:"Дизайн и фото", E:"Сопровождение"};
// Approved quick-access entries; internal IDs never shown as client text.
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
  return message("💼 КАТАЛОГ И ЦЕНЫ\n\nВыберите направление или воспользуйтесь быстрым выбором основных услуг. В каталоге указаны минимальные цены. Стоимость и сроки согласуем до начала работ.", [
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
    "\n\nУсловия: " + entry.bounds +
    "\n\nДля уточнения деталей услуги, стоимости и оформления заказа воспользуйтесь кнопкой „Обсудить заказ“.",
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
    case "vp:navigation": return message("🧭 НАВИГАЦИЯ ПО КАНАЛАМ\n\nВыберите проект, чтобы открыть его материалы и услуги.", [
      cb("🏠 Умный быт 5.0", "vp:smart"),
      cb("◆ Vlad Pro Studio", "vp:studio"),
      channelBack, mainBack
    ]);
    case "menu": // old main-menu buttons must still return to smart-home
    case "vp:smart": return { text: "🏠 УМНЫЙ БЫТ 5.0\n\nСоветы, статьи и расчёты для вашего дома. Выберите раздел:", attachments: [smartHomeKeyboard] };
    case "vp:studio_channel": return message("◆ VLAD PRO STUDIO\n\nПока вы можете узнать об услугах студии и связаться с нами в MAX.", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "vp:studio": return message("◆ VLAD PRO STUDIO\n\nАвтоматизация бизнеса, чат-боты, развитие каналов, рекламный дизайн и сопровождение.", [
      studioChannelButton(),
      cb("💼 Каталог и цены", "vp:catalog"),
      cb("📁 Портфолио", "vp:portfolio"),
      siteButton(), link("💬 Написать", studioContact), mainBack
    ]);
    case "vp:portfolio": return message("📁 ПОРТФОЛИО И КЕЙСЫ\n\nПримеры работ, относящиеся к вашей задаче, можно запросить у студии в MAX.", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "vp:site": return message("🌐 САЙТ VLAD PRO STUDIO\n\nИнформацию об услугах и условиях заказа можно уточнить у студии в MAX.", [link("💬 Написать", studioContact), studioBack, mainBack]);
    case "articles": return message(pages.articles.text, [link("Открыть Дзен", dzenChannel), cb("← Умный быт 5.0", "menu"), mainBack]);
    default:
      if (typeof payload === "string" && Object.hasOwn(pages, payload)) {
        return { text: pages[payload].text, attachments: [homeKeyboard] };
      }
      return { ...mainMenu(), text: "Этот раздел недоступен. Выберите нужный пункт в главном меню." };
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
              text: "Чтобы найти услугу или материалы проекта, воспользуйтесь кнопками меню ниже.",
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
    res.setHeader("X-Vlad-Pro-Bot-Release", "R1.03.2");
    sendJson(res, 200, { status: "online" });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server started on port ${PORT}`);
});
