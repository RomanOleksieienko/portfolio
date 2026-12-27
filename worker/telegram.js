// ── Telegram bot: a morning summary, a ping when somebody comes, new notes with buttons ──
// The token is a worker secret (TELEGRAM_BOT_TOKEN). The bot answers one chat only: the one that was
// connected from the admin with a one-time code. Messages are plain text, so visitors cannot add markup.
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const hookSecret = (env) => digest("telegram-hook|" + env.TELEGRAM_BOT_TOKEN);

export const botReady = (env) => !!env.TELEGRAM_BOT_TOKEN;

async function call(env, method, body) {
  const base = env.TELEGRAM_API || "https://api.telegram.org";
  try {
    const r = await fetch(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) {
    return { ok: false }; // never log: the address contains the token
  }
}

export async function say(env, stats, text, buttons, silent) {
  if (!botReady(env)) return;
  const { chat } = await stats(env, "bot");
  if (!chat) return;
  await call(env, "sendMessage", { chat_id: chat, text: text.slice(0, 4000), link_preview_options: { is_disabled: true }, ...(silent ? { disable_notification: true } : {}), ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) });
}

// The list of commands is shown only in Roman's chat. A stranger who finds the bot sees no commands and gets no answer.
export async function menu(env, chat) {
  await call(env, "deleteMyCommands", {});
  await call(env, "setMyCommands", { scope: { type: "chat", chat_id: chat }, commands: [{ command: "today", description: "Сегодня" }, { command: "week", description: "Последние 7 дней" }, { command: "link", description: "Ссылка для компании: /link Название" }, { command: "admin", description: "Открыть админку" }] });
}

// Called from the admin: points Telegram at this worker and returns a link that connects Roman's chat.
export async function connect(env, stats, origin) {
  const me = await call(env, "getMe", {});
  if (!me.ok) return { error: "Telegram не принял токен. Проверь его и задай ещё раз." };
  const hook = await call(env, "setWebhook", { url: origin + "/telegram", secret_token: await hookSecret(env), allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
  if (!hook.ok) return { error: "Telegram не смог подключиться к серверу. Попробуй ещё раз." };
  const code = crypto.randomUUID().replace(/-/g, "");
  await stats(env, "bot_code", { code });
  return { url: `https://t.me/${me.result.username}?start=${code}` };
}

export const noteButtons = (ts, shown) => [[shown ? { text: "Скрыть", callback_data: `hide:${ts}` } : { text: "Показать на сайте", callback_data: `show:${ts}` }, { text: "Удалить", callback_data: `ask:${ts}` }]];

// notes: {set(ts, ok), remove(ts)}; report(period) → text; link(name) → address
export async function handleTelegram(request, env, stats, { readText, notes, report, link }) {
  const no = () => new Response("not found", { status: 404 });
  if (!botReady(env) || request.method !== "POST") return no();
  if ((await digest(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "")) !== (await digest(await hookSecret(env)))) return no();
  const raw = await readText(request, 100000);
  if (raw === null) return no();
  let u;
  try { u = JSON.parse(raw); } catch (e) { return no(); }
  const done = new Response("ok");
  const chat = u.message?.chat || u.callback_query?.message?.chat;
  if (!chat || chat.type !== "private") return done;
  const reply = (text, extra) => call(env, "sendMessage", { chat_id: chat.id, text: text.slice(0, 4000), link_preview_options: { is_disabled: true }, ...extra });

  const text = String(u.message?.text || "");
  const start = text.match(/^\/start ([0-9a-f]{32})$/);
  if (start) {
    if (await stats(env, "bot_pair", { code: start[1], chat: String(chat.id) })) { await menu(env, chat.id); await reply("Готово, бот подключён.\n\nКаждое утро пришлю сводку за вчера, если кто-то заходил. Сразу напишу, когда кто-то зайдёт на сайт, откроет ссылку компании или оставит заметку.\n\n/today: сегодня\n/week: последние 7 дней\n/link Название: ссылка для компании\n/admin: открыть админку"); }
    else await reply("Код устарел. Открой админку и нажми «Подключить» ещё раз.");
    return done;
  }
  // everyone else gets silence
  if (String(chat.id) !== (await stats(env, "bot")).chat) return done;

  if (u.callback_query) {
    const q = u.callback_query, [, act, ts] = String(q.data || "").match(/^(show|hide|ask|del|keep):(\d{13,16})$/) || [];
    let toast = "";
    const id = Number(ts), edit = (markup) => call(env, "editMessageReplyMarkup", { chat_id: chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: markup } });
    if (act === "ask") await edit([[{ text: "Да, удалить навсегда", callback_data: `del:${ts}` }, { text: "Оставить", callback_data: `keep:${ts}` }]]);
    else if (act === "keep") { const n = await notes.get(id); await edit(n ? noteButtons(id, n.ok !== false) : []); }
    else if (act === "del") { toast = (await notes.remove(id)) ? "Удалено" : "Этой заметки уже нет"; await edit([]); }
    else if (act) { const ok = await notes.set(id, act === "show"); toast = !ok ? "Этой заметки уже нет" : act === "show" ? "Теперь видна на сайте" : "Скрыта"; await edit(ok ? noteButtons(id, act === "show") : []); }
    await call(env, "answerCallbackQuery", { callback_query_id: q.id, text: toast });
    return done;
  }
  if (/^\/today\b/.test(text)) await reply(await report("today"));
  else if (/^\/week\b/.test(text)) await reply(await report("week"));
  else if (/^\/link\b/.test(text)) {
    const name = text.slice(5).trim();
    await reply(name ? await link(name) : "Напиши название компании: /link Название");
  } else if (/^\/admin\b/.test(text)) {
    // only the address: the password is still asked for, so a stolen phone or chat does not open the admin
    await menu(env, chat.id);
    await reply("Админка портфолио. Вход по паролю.", { reply_markup: { inline_keyboard: [[{ text: "Открыть админку", url: new URL("/admin", request.url).href }]] } });
  } else if (text) {
    await menu(env, chat.id);
    await reply("/today: сегодня\n/week: последние 7 дней\n/link Название: ссылка для компании\n/admin: открыть админку");
  }
  return done;
}
