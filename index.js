// Render Node.js server — P0 security review candidate
// This file is prepared for review only. It has NOT been deployed.

const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const MAX_API = "https://platform-api2.max.ru";
const MAX_BODY_BYTES = 1024 * 1024;

// Main public menu — preserve the existing five buttons and their payloads.
const mainKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [
      [{ type: "callback", text: "🏠 Советы по умному дому", payload: "tips" }],
      [{ type: "callback", text: "📚 Статьи и обзоры", payload: "articles" }],
      [{ type: "callback", text: "💰 Расчёты и экономия", payload: "calculations" }],
      [{ type: "callback", text: "🌐 Сайт проекта", payload: "website" }],
      [{ type: "callback", text: "🤝 Сотрудничество", payload: "cooperation" }]
    ]
  }
};

const homeKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [[{ type: "callback", text: "🏠 Главное меню", payload: "menu" }]]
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

async function sendMainMenu(userId) {
  return maxRequest(`/messages?user_id=${encodeURIComponent(userId)}`, "POST", {
    text: "Привет! 👋\n\nЯ бот проекта «Умный быт 5.0».\n\nПомогу разобраться в технологиях для дома, выбрать устройства и оценить реальную экономию.\n\nВыберите интересующий раздел:",
    attachments: [mainKeyboard]
  });
}

async function answerCallback(callbackId, payload) {
  let message;

  if (payload === "menu") {
    message = {
      text: "🏠 ГЛАВНОЕ МЕНЮ\n\nВыберите интересующий раздел:",
      attachments: [mainKeyboard]
    };
  } else if (payload === "articles") {
    message = {
      text: pages.articles.text,
      attachments: [{
        type: "inline_keyboard",
        payload: {
          buttons: [
            [{ type: "link", text: "Открыть Дзен", url: "https://dzen.ru/tech50" }],
            [{ type: "callback", text: "🏠 Главное меню", payload: "menu" }]
          ]
        }
      }]
    };
  } else if (pages[payload]) {
    message = { text: pages[payload].text, attachments: [homeKeyboard] };
  } else {
    message = {
      text: "Не удалось определить раздел. Вернёмся в главное меню.",
      attachments: [mainKeyboard]
    };
  }

  return maxRequest(`/answers?callback_id=${encodeURIComponent(callbackId)}`, "POST", { message });
}

async function readRequestBody(req) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > MAX_BODY_BYTES) {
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

  // Queue ingress — secret must be configured and verified before body parsing.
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
          if (text.startsWith("привет")) {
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
          await sendMainMenu(userId);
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

  // Owner-only diagnostics. Use POST for the state-changing webhook registration.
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
    sendJson(res, 200, { status: "online" });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server started on port ${PORT}`);
});// Render Node.js server — P0 security review candidate
// This file is prepared for review only. It has NOT been deployed.

const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const MAX_API = "https://platform-api2.max.ru";
const MAX_BODY_BYTES = 1024 * 1024;

// Main public menu — preserve the existing five buttons and their payloads.
const mainKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [
      [{ type: "callback", text: "🏠 Советы по умному дому", payload: "tips" }],
      [{ type: "callback", text: "📚 Статьи и обзоры", payload: "articles" }],
      [{ type: "callback", text: "💰 Расчёты и экономия", payload: "calculations" }],
      [{ type: "callback", text: "🌐 Сайт проекта", payload: "website" }],
      [{ type: "callback", text: "🤝 Сотрудничество", payload: "cooperation" }]
    ]
  }
};

const homeKeyboard = {
  type: "inline_keyboard",
  payload: {
    buttons: [[{ type: "callback", text: "🏠 Главное меню", payload: "menu" }]]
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

async function sendMainMenu(userId) {
  return maxRequest(`/messages?user_id=${encodeURIComponent(userId)}`, "POST", {
    text: "Привет! 👋\n\nЯ бот проекта «Умный быт 5.0».\n\nПомогу разобраться в технологиях для дома, выбрать устройства и оценить реальную экономию.\n\nВыберите интересующий раздел:",
    attachments: [mainKeyboard]
  });
}

async function answerCallback(callbackId, payload) {
  let message;

  if (payload === "menu") {
    message = {
      text: "🏠 ГЛАВНОЕ МЕНЮ\n\nВыберите интересующий раздел:",
      attachments: [mainKeyboard]
    };
  } else if (payload === "articles") {
    message = {
      text: pages.articles.text,
      attachments: [{
        type: "inline_keyboard",
        payload: {
          buttons: [
            [{ type: "link", text: "Открыть Дзен", url: "https://dzen.ru/tech50" }],
            [{ type: "callback", text: "🏠 Главное меню", payload: "menu" }]
          ]
        }
      }]
    };
  } else if (pages[payload]) {
    message = { text: pages[payload].text, attachments: [homeKeyboard] };
  } else {
    message = {
      text: "Не удалось определить раздел. Вернёмся в главное меню.",
      attachments: [mainKeyboard]
    };
  }

  return maxRequest(`/answers?callback_id=${encodeURIComponent(callbackId)}`, "POST", { message });
}

async function readRequestBody(req) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > MAX_BODY_BYTES) {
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

  // Queue ingress — secret must be configured and verified before body parsing.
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
          if (text.startsWith("привет")) {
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
          await sendMainMenu(userId);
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

  // Owner-only diagnostics. Use POST for the state-changing webhook registration.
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
    sendJson(res, 200, { status: "online" });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server started on port ${PORT}`);
});
