// Бот поддержки.
//
// Отдельный бот в том же процессе и на той же базе. Родитель пишет ему
// как обычному боту, а его сообщения попадают в свою тему закрытой
// группы; что отвечают в теме, уходит родителю. Про группу он не знает.
//
// Главное правило: основной бот от этого не меняется и не зависит.
// Токена нет — поддержка просто не поднимается. Упала — упала одна: её
// ошибки не выходят за пределы этого файла.

import { Bot, Context, InlineKeyboard } from "grammy";
import { prisma } from "../prisma";
import { env } from "../env";
import { supportTexts } from "./texts";
import { logEvent } from "../events";
import { trackBlockedUsers } from "../blockedTracker";
import { installTelegramRetries } from "../telegramRetry";
import type { CardIdentity } from "./card";
import {
  closeTopic,
  ensureTopic,
  refreshCard,
  getOrCreateThread,
  getSupportGroupId,
  reopenTopic,
  replayPendingThreads,
  setStatus,
  setSupportGroupId,
  storeMessage,
} from "./threads";

function isSupportAdmin(id?: number): boolean {
  return id != null && env.SUPPORT_ADMIN_IDS.includes(String(id));
}

function identity(ctx: Context): CardIdentity {
  return {
    telegramId: BigInt(ctx.from!.id),
    firstName: ctx.from?.first_name ?? null,
    username: ctx.from?.username ?? null,
  };
}

// Что за вложение пришло: по нему в админке видно, чем был ответ, а
// пересылаем мы всё одинаково — копией.
function describe(ctx: Context): { type: string; text: string | null; fileId: string | null } {
  const m = ctx.message ?? ctx.editedMessage;
  if (!m) return { type: "unknown", text: null, fileId: null };

  const caption = m.caption ?? null;
  if (m.text) return { type: "text", text: m.text, fileId: null };
  if (m.photo?.length) return { type: "photo", text: caption, fileId: m.photo.at(-1)!.file_id };
  if (m.voice) return { type: "voice", text: caption, fileId: m.voice.file_id };
  if (m.video_note) return { type: "video_note", text: caption, fileId: m.video_note.file_id };
  if (m.video) return { type: "video", text: caption, fileId: m.video.file_id };
  if (m.document) return { type: "document", text: caption, fileId: m.document.file_id };
  if (m.audio) return { type: "audio", text: caption, fileId: m.audio.file_id };
  if (m.sticker) return { type: "sticker", text: null, fileId: m.sticker.file_id };
  return { type: "unsupported", text: caption, fileId: null };
}

// ── Альбомы ─────────────────────────────────────────────────────────
//
// Telegram присылает альбом не целиком, а по сообщению на вложение, с
// общим media_group_id. Чтобы в теме он остался альбомом, придерживаем
// такие сообщения на секунду и копируем пачкой.

const ALBUM_WAIT_MS = 1000;
const albums = new Map<string, { ids: number[]; timer: NodeJS.Timeout }>();

function collectAlbum(groupKey: string, messageId: number, flush: (ids: number[]) => void) {
  const existing = albums.get(groupKey);
  if (existing) {
    existing.ids.push(messageId);
    return;
  }

  const entry = {
    ids: [messageId],
    timer: setTimeout(() => {
      albums.delete(groupKey);
      flush(entry.ids);
    }, ALBUM_WAIT_MS),
  };
  albums.set(groupKey, entry);
}

// ── Сторона родителя ────────────────────────────────────────────────

async function handleParentMessage(bot: Bot, ctx: Context) {
  const from = ctx.from;
  const message = ctx.message;
  if (!from || !message) return;

  const telegramId = BigInt(from.id);
  const thread = await getOrCreateThread(telegramId);
  const who = identity(ctx);

  // Закрытое обращение открывается заново, и человек снова получает
  // подтверждение: для него это новый разговор.
  const reopened = thread.status === "CLOSED";
  if (reopened) await reopenTopic(bot.api, thread);

  const groupId = await getSupportGroupId();
  let topicId = thread.topicId;
  // Была ли тема до этого сообщения: у новой карточка только что ушла
  // свежей, и обновлять её незачем.
  const hadTopic = Boolean(thread.topicId);

  if (groupId) {
    // Тему могли удалить руками — тогда заводим новую с пометкой.
    const fresh = await prisma.supportThread.findUnique({ where: { telegramId } });
    topicId = await ensureTopic(bot.api, fresh ?? thread, who, {
      recreated: Boolean(fresh?.topicId === null && fresh?.lastUserMessageAt),
    });
  }

  const info = describe(ctx);
  const stored = await storeMessage({
    threadId: thread.id,
    direction: "IN",
    authorTelegramId: telegramId,
    type: info.type,
    text: info.text,
    fileId: info.fileId,
    userMessageId: message.message_id,
  });

  if (info.type === "unsupported") {
    await logEvent(telegramId, "support_unsupported_type");
    await ctx.reply(supportTexts.unsupported);
    return;
  }

  if (groupId && topicId) {
    const flush = async (ids: number[]) => {
      try {
        if (ids.length > 1) {
          await bot.api.copyMessages(groupId, Number(telegramId), ids, {
            message_thread_id: topicId!,
          });
        } else {
          const copied = await bot.api.copyMessage(groupId, Number(telegramId), ids[0], {
            message_thread_id: topicId!,
          });
          await prisma.supportMessage
            .update({ where: { id: stored.id }, data: { groupMessageId: copied.message_id } })
            .catch(() => {});
        }
      } catch (error) {
        console.error(`Не удалось передать сообщение от #${telegramId} в тему:`, error);
      }
    };

    if (message.media_group_id) collectAlbum(message.media_group_id, message.message_id, flush);
    else await flush([message.message_id]);

    // Карточка в шапке темы собирается заново: за время переписки
    // родитель мог пройти анкету, купить план или записаться на
    // консультацию, и отвечать по устаревшей справке — хуже, чем по
    // пустой. Делаем после пересылки, чтобы сбой карточки не задержал
    // само сообщение.
    if (hadTopic) {
      const current = await prisma.supportThread.findUnique({ where: { telegramId } });
      if (current) await refreshCard(bot.api, current, who);
    }
  }

  const updated = await prisma.supportThread.update({
    where: { id: thread.id },
    data: { status: "WAITING", lastUserMessageAt: new Date() },
  });
  await setStatus(bot.api, updated, "WAITING", who);

  // Подтверждение — только на первое сообщение обращения или когда
  // разговор открылся заново. Иначе человек, пишущий в три сообщения,
  // получил бы три одинаковых ответа.
  const isFirst = thread.lastUserMessageAt === null;
  // Открытие обращения отличаем от очередного сообщения: по первому
  // считается, сколько людей вообще обратились, по второму — объём
  // переписки.
  if (isFirst || reopened) await logEvent(telegramId, "support_thread_opened");
  await logEvent(telegramId, "support_message_in");
  if (isFirst || reopened) await ctx.reply(supportTexts.received);
}

// Правку отдельным сообщением: в Telegram нельзя «переправить» уже
// скопированное, а поддержка должна видеть, что текст изменился.
async function handleParentEdit(bot: Bot, ctx: Context) {
  const from = ctx.from;
  const edited = ctx.editedMessage;
  if (!from || !edited?.text) return;

  const telegramId = BigInt(from.id);
  const thread = await prisma.supportThread.findUnique({ where: { telegramId } });
  const groupId = await getSupportGroupId();
  if (!thread?.topicId || !groupId) return;

  await bot.api
    .sendMessage(groupId, supportTexts.edited(edited.text), {
      message_thread_id: thread.topicId,
    })
    .catch((error) => console.error("Не удалось передать правку в тему:", error));

  await storeMessage({
    threadId: thread.id,
    direction: "IN",
    authorTelegramId: telegramId,
    type: "edit",
    text: edited.text,
    userMessageId: edited.message_id,
  });
}

// ── Сторона поддержки ───────────────────────────────────────────────

async function handleGroupMessage(bot: Bot, ctx: Context) {
  const from = ctx.from;
  const message = ctx.message;
  if (!from || !message || !isSupportAdmin(from.id)) return;

  const groupId = await getSupportGroupId();
  if (!groupId || ctx.chat?.id !== groupId) return;

  const topicId = message.message_thread_id;
  if (!topicId) {
    // Общая тема: непонятно, кому отвечать.
    await ctx.reply(supportTexts.generalHint);
    return;
  }

  const thread = await prisma.supportThread.findFirst({ where: { topicId } });
  if (!thread) {
    await ctx.reply(supportTexts.noThreadHere);
    return;
  }

  const who: CardIdentity = { telegramId: thread.telegramId };
  const info = describe(ctx);

  // Заметка для своих: родителю не уходит, в базе остаётся.
  if (info.text?.startsWith("//")) {
    await storeMessage({
      threadId: thread.id,
      direction: "NOTE",
      authorTelegramId: BigInt(from.id),
      type: info.type,
      text: info.text.slice(2).trim(),
      fileId: info.fileId,
      groupMessageId: message.message_id,
    });
    await react(bot, groupId, message.message_id);
    return;
  }

  try {
    const copied = await bot.api.copyMessage(
      Number(thread.telegramId),
      groupId,
      message.message_id
    );

    await logEvent(thread.telegramId, "support_reply_out");
    await storeMessage({
      threadId: thread.id,
      direction: "OUT",
      authorTelegramId: BigInt(from.id),
      type: info.type,
      text: info.text,
      fileId: info.fileId,
      groupMessageId: message.message_id,
      userMessageId: copied.message_id,
    });

    const updated = await prisma.supportThread.update({
      where: { id: thread.id },
      data: { status: "ANSWERED", lastSupportMessageAt: new Date() },
    });
    await setStatus(bot.api, updated, "ANSWERED", who);
    await react(bot, groupId, message.message_id);
  } catch (error) {
    const description = (error as { description?: string })?.description ?? String(error);
    const blocked = /bot was blocked|user is deactivated/i.test(description);

    console.error(`Не удалось доставить ответ родителю #${thread.telegramId}:`, error);
    await storeMessage({
      threadId: thread.id,
      direction: "OUT",
      authorTelegramId: BigInt(from.id),
      type: info.type,
      text: info.text,
      fileId: info.fileId,
      groupMessageId: message.message_id,
      deliveryError: description,
    });

    await ctx.reply(
      blocked ? supportTexts.notDeliveredBlocked : supportTexts.notDelivered(description)
    );
  }
}

// Реакция — тихое «доставлено». Не поставилась (запрещены реакции,
// слишком старое сообщение) — не беда, доставку это не отменяет.
async function react(bot: Bot, chatId: number, messageId: number) {
  await bot.api
    .setMessageReaction(chatId, messageId, [{ type: "emoji", emoji: "👍" }])
    .catch((error) => console.error("Не удалось поставить реакцию:", error));
}

// ── Привязка группы ─────────────────────────────────────────────────

async function handleBind(bot: Bot, ctx: Context) {
  if (!isSupportAdmin(ctx.from?.id)) {
    console.log(
      `/bind от ${ctx.from?.id}: нет в SUPPORT_ADMIN_IDS (${env.SUPPORT_ADMIN_IDS.join(", ")}).`
    );
    return ctx.reply(supportTexts.bindNotAdmin);
  }

  const chat = ctx.chat;
  if (!chat) return;
  if (chat.type === "private") return ctx.reply(supportTexts.bindNotInGroup);

  const full = await bot.api.getChat(chat.id);
  if (!("is_forum" in full) || !full.is_forum) {
    return ctx.reply(supportTexts.bindNeedsTopics);
  }

  const me = await bot.api.getChatMember(chat.id, bot.botInfo.id);
  const missing: string[] = [];
  if (!("can_manage_topics" in me) || !me.can_manage_topics) missing.push("управление темами");
  if (!("can_pin_messages" in me) || !me.can_pin_messages) missing.push("закрепление сообщений");
  if (missing.length) return ctx.reply(supportTexts.bindNeedsRights(missing));

  const current = await getSupportGroupId();
  if (current && current !== chat.id) {
    // Переключение — действие, которое молча делать не стоит: прежняя
    // группа перестанет получать обращения.
    return ctx.reply(supportTexts.bindAlreadyBound(String(current)), {
      reply_markup: {
        inline_keyboard: [
          [{ text: "Да, переключить", callback_data: "support_bind_yes" }],
          [{ text: "Отмена", callback_data: "support_bind_no" }],
        ],
      },
    });
  }

  await setSupportGroupId(chat.id);
  await ctx.reply(supportTexts.bound);

  // Всё, что накопилось без группы, переезжает в темы.
  const moved = await replayPendingThreads(bot.api);
  if (moved) await ctx.reply(`Перенёс накопленных сообщений: ${moved}.`);
}

// ── Команды в теме ──────────────────────────────────────────────────

async function handleDone(bot: Bot, ctx: Context) {
  if (!isSupportAdmin(ctx.from?.id)) return;
  const topicId = ctx.message?.message_thread_id;
  if (!topicId) return;

  const thread = await prisma.supportThread.findFirst({ where: { topicId } });
  if (!thread) return ctx.reply(supportTexts.noThreadHere);

  await setStatus(bot.api, thread, "CLOSED", { telegramId: thread.telegramId });
  await closeTopic(bot.api, thread);
  // Родителю ничего не отправляем: закрытие — наша внутренняя отметка.
}

async function handleCard(bot: Bot, ctx: Context) {
  if (!isSupportAdmin(ctx.from?.id)) return;
  const topicId = ctx.message?.message_thread_id;
  const groupId = await getSupportGroupId();
  if (!topicId || !groupId) return;

  const thread = await prisma.supportThread.findFirst({ where: { topicId } });
  if (!thread) return ctx.reply(supportTexts.noThreadHere);

  await refreshCard(bot.api, thread, { telegramId: thread.telegramId });
}

// ── Запуск ──────────────────────────────────────────────────────────

// Самопроверка при старте. Отвечает на три вопроса, каждый из которых
// выглядит снаружи одинаково — «уведомления не приходят»:
//
// 1. Какой бот сейчас работает. Токен и имя задаются разными
//    переменными, и после смены бота SUPPORT_BOT_USERNAME легко
//    остаётся старым. Тогда родители из меню уходят к прежнему боту, а
//    он никем не обслуживается: сообщений не видит никто.
// 2. Привязана ли группа. Привязка живёт в базе (Setting.supportGroupId),
//    а не в переменных: без неё бот отвечает родителю, а в группу не
//    уходит ничего.
// 3. Есть ли бот в этой группе и с какими правами. Привязка — это
//    просто id чата, она не знает, какой бот в нём состоит. Новый бот в
//    старую группу сам не попадает.
async function reportSupportSetup(bot: Bot, info: { id: number; username?: string }) {
  console.log(
    `Бот поддержки @${info.username} запущен (id ${info.id}). ` +
      `Отвечать и привязывать группу могут: ${env.SUPPORT_ADMIN_IDS.join(", ")}.`
  );

  const expected = env.SUPPORT_BOT_USERNAME;
  if (expected && expected.toLowerCase() !== (info.username ?? "").toLowerCase()) {
    console.warn(
      `⚠️ Работает @${info.username}, а родителей из меню отправляют к @${expected} ` +
        `(SUPPORT_BOT_USERNAME). Их сообщения уйдут к другому боту. ` +
        `Поправьте SUPPORT_BOT_USERNAME или SUPPORT_BOT_TOKEN.`
    );
  }

  const groupId = await getSupportGroupId().catch(() => null);
  if (!groupId) {
    console.warn(
      "⚠️ Группа поддержки НЕ привязана: обращения будут копиться. " +
        "Отправьте /bind в группе с включёнными темами."
    );
    return;
  }

  // Проверяем саму группу: привязка могла остаться от прежнего бота.
  try {
    const chat = await bot.api.getChat(groupId);
    const title = "title" in chat ? chat.title : "без названия";
    const forum = "is_forum" in chat && chat.is_forum;
    const me = await bot.api.getChatMember(groupId, info.id);

    const problems: string[] = [];
    if (!forum) problems.push("в группе выключены темы");
    if (me.status !== "administrator") {
      problems.push(`бот в группе не администратор (${me.status})`);
    } else {
      if (!me.can_manage_topics) problems.push("нет права управлять темами");
      if (!me.can_pin_messages) problems.push("нет права закреплять сообщения");
    }

    console.log(`Группа поддержки привязана: ${groupId} («${title}»).`);
    if (problems.length) {
      console.warn(
        `⚠️ Обращения в группу не дойдут: ${problems.join(", ")}. ` +
          `Поправьте в настройках группы и отправьте /bind.`
      );
    }
  } catch (error) {
    // Самая частая причина — бота в этой группе нет: так бывает после
    // замены бота, потому что привязка хранит только id чата.
    console.warn(
      `⚠️ Группа ${groupId} привязана, но проверить её не удалось: ` +
        `${error instanceof Error ? error.message : error}. ` +
        `Скорее всего, @${info.username} не состоит в этой группе — добавьте его ` +
        `администратором и отправьте /bind.`
    );
  }
}

export function startSupportBot(): void {
  if (!env.SUPPORT_BOT_TOKEN) {
    console.log("SUPPORT_BOT_TOKEN не задан — бот поддержки не запускается.");
    return;
  }

  const bot = new Bot(env.SUPPORT_BOT_TOKEN);
  trackBlockedUsers(bot.api);
  installTelegramRetries(bot.api);

  // Диагностика по группе: по этим строкам видно, доходят ли до бота
  // обновления оттуда, от кого они и считается ли человек своим. В
  // личку не лезем — иначе лог утонет в сообщениях родителей.
  bot.use(async (ctx, next) => {
    const chat = ctx.chat;
    if (chat && chat.type !== "private") {
      const text = ctx.message?.text ?? ctx.editedMessage?.text ?? "";
      console.log(
        `[поддержка] чат ${chat.id} (${chat.type}), тема ${ctx.message?.message_thread_id ?? "общая"}, ` +
          `от ${ctx.from?.id}${isSupportAdmin(ctx.from?.id) ? " — свой" : " — не в SUPPORT_ADMIN_IDS"}` +
          (text ? `, текст: ${text.slice(0, 40)}` : "")
      );
    }
    return next();
  });

  bot.command("start", async (ctx) => {
    if (ctx.chat?.type !== "private") return;
    // Параметр ссылки (/start src_pdf) запоминаем как источник.
    const source = ctx.match?.toString().trim() || undefined;
    await logEvent(ctx.from!.id, "support_started");
    await getOrCreateThread(BigInt(ctx.from!.id), source);
    await ctx.reply(supportTexts.welcome, {
      link_preview_options: { is_disabled: true },
      reply_markup: new InlineKeyboard().text("Задать вопрос", "support_ask"),
    });
  });

  bot.command("bind", async (ctx) => {
    try {
      await handleBind(bot, ctx);
    } catch (error) {
      // Раньше любая ошибка внутри /bind уходила в bot.catch, и со
      // стороны группы бот просто молчал — понять, что случилось, было
      // нельзя. Теперь причина видна там же, где её ждут.
      const reason = (error as { description?: string })?.description ?? String(error);
      console.error("Привязка группы не удалась:", error);
      await ctx.reply(supportTexts.bindFailed(reason)).catch(() => {});
    }
  });
  bot.command("done", (ctx) => handleDone(bot, ctx));
  bot.command("card", (ctx) => handleCard(bot, ctx));

  // Кнопку убираем: она нужна один раз, чтобы подтолкнуть начать.
  bot.callbackQuery("support_ask", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.editMessageReplyMarkup().catch(() => {});
    await logEvent(ctx.from!.id, "support_ask_clicked");
    await ctx.reply(supportTexts.askQuestion);
  });

  bot.callbackQuery("support_bind_yes", async (ctx) => {
    if (!isSupportAdmin(ctx.from?.id) || !ctx.chat) return;
    await setSupportGroupId(ctx.chat.id);
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.reply(supportTexts.bindSwitched);
    await replayPendingThreads(bot.api);
  });

  bot.callbackQuery("support_bind_no", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.reply(supportTexts.bindCancelled);
  });

  bot.on("edited_message", (ctx) => {
    if (ctx.chat?.type !== "private") return;
    return handleParentEdit(bot, ctx);
  });

  bot.on("message", async (ctx) => {
    if (ctx.chat?.type === "private") return handleParentMessage(bot, ctx);
    return handleGroupMessage(bot, ctx);
  });

  bot.catch((err) => {
    console.error("Ошибка в боте поддержки:", err.message, err.error);
  });

  // Не ждём: бот поддержки не должен задерживать запуск основного, а
  // его падение не должно ронять процесс целиком.
  void bot
    .start({
      onStart: (info) => void reportSupportSetup(bot, info),
    })
    .catch((error) => console.error("Бот поддержки не запустился:", error));
}
