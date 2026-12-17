// Разметка двух страниц админки: список заказов и страница заказа.
// Данные сюда приходят уже собранными, обращений к базе здесь нет.

import { PdfContent, ScheduleVariant } from "../paidPdf";
import { SCHEDULE_DISCLAIMER } from "../pdfTexts";
import { PDF_LABELS } from "./feedbackPages";
import { planTeaserBlock, type PlanTeaser } from "./queuePages";
import { escape, html, page, raw } from "./html";


// Подсветка по времени ожидания: ТЗ просит отметить заказы старше 12
// часов и отдельно — старше 20, чтобы не пропустить обещанные сутки.
function waitingPill(hours: number, status: string): string {
  if (status === "SENT" || status === "CANCELED") {
    return html`<span class="pill">${Math.round(hours)} ч</span>`;
  }
  const cls = hours > 20 ? "pill danger" : hours > 12 ? "pill warn" : "pill";
  return html`<span class="${cls}">${Math.round(hours)} ч</span>`;
}


// ── Оплата ──────────────────────────────────────────────────────────

export interface OrderPayment {
  status: string;
  // Можно ли закрыть заказ руками: решает сервер, здесь только рисуем.
  cancelable: boolean;
  priceRub: number;
  // Цена без скидки есть у всех заказов с ноября 2026; у старых её нет,
  // и тогда показывать нечего.
  basePriceRub: number | null;
  promoCodeId: number | null;
  promoCode: string | null;
  promoDiscount: string | null;
  paidAt: Date | null;
  paidAmount: number | null;
  provider: string | null;
  isTest: boolean;
  refundedAt: Date | null;
}

function when(date: Date | null): string {
  return date ? date.toLocaleString("ru-RU") : "—";
}

const PROVIDERS: Record<string, string> = {
  ROBOKASSA: "Робокасса",
  MANUAL: "отмечено вручную",
  PROMO: "промокод, без оплаты",
};

// Блок оплаты: он нужен и на странице готового черновика, и на короткой
// странице заказа, у которого черновика ещё нет.
//
// Номер в Робокассе — это номер заказа: мы передаём id как InvId, и
// отдельного номера у платежа нет. Так и пишем, чтобы его не искали.
export function paymentBlock(id: number, p: OrderPayment): string {
  const waiting = p.status === "PENDING_PAYMENT";
  // Цена по промокоду показывается двумя строками: сколько стоит план и
  // сколько человек заплатил. Одна строка «Цена: 0 ₽» выглядела бы как
  // ошибка в базе.
  const priceRows = p.promoCode
    ? html`<tr><th>Цена без скидки</th><td>${p.basePriceRub ?? p.priceRub} ₽</td></tr>
        <tr><th>Цена по промокоду</th><td>${p.priceRub === 0 ? "бесплатно" : `${p.priceRub} ₽`}</td></tr>
        <tr><th>Промокод</th><td>${raw(
          p.promoCodeId
            ? html`<a href="/admin/promos/${p.promoCodeId}">${p.promoCode}</a>`
            : escape(p.promoCode)
        )}${p.promoDiscount ? ` · ${p.promoDiscount}` : ""}</td></tr>`
    : html`<tr><th>Цена</th><td>${p.priceRub} ₽</td></tr>`;

  const rows = [
    priceRows,
    p.paidAt
      ? html`<tr><th>Оплачено</th><td>${when(p.paidAt)}${p.isTest ? " · ТЕСТ" : ""}</td></tr>`
      : html`<tr><th>Оплата</th><td>${waiting ? "ждёт оплаты" : "нет"}</td></tr>`,
    p.paidAmount !== null ? html`<tr><th>Сумма платежа</th><td>${p.paidAmount} ₽</td></tr>` : "",
    p.provider ? html`<tr><th>Как подтверждена</th><td>${PROVIDERS[p.provider] ?? p.provider}</td></tr>` : "",
    html`<tr><th>Номер в Робокассе</th><td>${id} (совпадает с номером заказа)</td></tr>`,
    p.refundedAt ? html`<tr><th>Возврат</th><td>${when(p.refundedAt)}</td></tr>` : "",
  ].join("");

  const markPaid = waiting
    ? html`<form method="post" action="/admin/orders/${id}/paid"
            onsubmit="return confirm('Отметить заказ оплаченным? Это запустит сборку плана.')">
          <button type="submit" class="secondary">Отметить оплаченным</button>
        </form>`
    : "";
  const markRefund =
    p.paidAt && !p.refundedAt
      ? html`<form method="post" action="/admin/orders/${id}/refund"
            onsubmit="return confirm('Отметить возврат? Сам возврат делается в кабинете Робокассы.')">
          <button type="submit" class="secondary">Отметить возврат</button>
        </form>`
      : "";

  // Отмена закрывает заказ, не удаляя его: по закрытому видно, что
  // человек приходил. Родителю бот ничего не пишет — как и при
  // автоматической отмене неоплаченного заказа.
  const cancelWarning =
    p.status === "SENT"
      ? `План уже отправлен родителю, отмена его не заберёт. Отменить заказ ${id}?`
      : `Отменить заказ ${id}? Родителю бот ничего не напишет.`;
  const cancel = p.cancelable
    ? html`<form method="post" action="/admin/orders/${id}/cancel"
            onsubmit="return confirm('${cancelWarning}')">
          <button type="submit" class="secondary">Отменить заказ</button>
        </form>`
    : "";

  const cancelHint = p.cancelable
    ? html`<p class="muted">«Отменить заказ» закрывает его и не трогает родителя. Нужна,
        когда заказ тестовый или создан по ошибке: после отмены человек может купить
        план заново в том же прохождении. Промокод, если он был, снова считается
        неиспользованным.</p>`
    : p.paidAt && !p.refundedAt && !p.isTest && p.priceRub > 0
      ? html`<p class="muted">Отменить оплаченный заказ нельзя, пока не отмечен возврат:
          иначе человек останется без денег и без плана. Отметьте возврат — кнопка
          отмены появится.</p>`
      : "";

  const hint = waiting
    ? html`<p class="muted">«Отметить оплаченным» — на случай, когда деньги в кабинете
        Робокассы есть, а уведомление до бота не дошло. Родителю уйдёт
        «оплата прошла», и план начнёт собираться.</p>`
    : p.paidAt && !p.refundedAt
      ? html`<p class="muted">Возврат делается в кабинете Робокассы. Кнопка только отмечает
          его в базе, родителю бот ничего не пишет.</p>`
      : "";

  return html`<div class="card">
    <h2>Оплата</h2>
    <table class="kv">${raw(rows)}</table>
    <div class="row-actions">${raw(markPaid + markRefund + cancel)}</div>
    ${raw(hint)}${raw(cancelHint)}
  </div>`;
}

// Короткая страница заказа, у которого ещё нет черновика: до оплаты его
// и не может быть. Без неё такой заказ в админке вообще не открыть.
export function renderOrderPaymentPage(data: {
  id: number;
  telegramId: string;
  parent: string;
  createdAt: Date;
  payment: OrderPayment;
  justPaid: boolean;
  justRefunded: boolean;
  justCanceled: boolean;
  error: string;
}): string {
  const banner = data.error
    ? html`<div class="banner warn">${data.error}</div>`
    : data.justPaid
      ? html`<div class="banner">Заказ отмечен оплаченным, план собирается.</div>`
      : data.justRefunded
        ? html`<div class="banner">Возврат отмечен.</div>`
        : data.justCanceled
          ? html`<div class="banner">Заказ отменён. Родителю бот ничего не написал.</div>`
          : "";

  return page(
    `Заказ #${data.id}`,
    html`${raw(banner)}
      <h1>Заказ #${data.id}</h1>
      <p class="muted">
        Создан ${when(data.createdAt)} ·
        <a href="/admin/users/${data.telegramId}">${data.parent}</a>
      </p>
      ${raw(paymentBlock(data.id, data.payment))}
      <div class="card">
        <h2>План</h2>
        <p class="muted">
          Черновика ещё нет: он собирается после оплаты. Когда план будет
          готов, на этой странице появится его содержимое.
        </p>
      </div>
      <p><a href="/admin/orders">← К списку заказов</a></p>`
  );
}

// ── Страница заказа ─────────────────────────────────────────────────

export interface OrderPageData {
  id: number;
  telegramId: string;
  status: string;
  payment: OrderPayment;
  createdAt: Date;
  generationCount: number;
  hasEdits: boolean;
  memoReady: boolean;
  content: PdfContent;
  reviewerNotes: string;
  rawPlan: string;
  questionnaire: string;
  analysis: string;
  // Пункты, обещанные родителю в предложении плана. Проверяющему они
  // нужны рядом с ВЫВОДАМИ: план обязан раскрыть каждый из них.
  planTeaser: PlanTeaser | null;
  message1: string;
  message2: string;
  relaxationMemo: string;
  savedJustNow: boolean;
  regenerating: boolean;
  sentJustNow: boolean;
  sendError: string;
  // Что родитель ответил через неделю после плана. Стоит рядом с
  // черновиком: читать результат имеет смысл вместе с тем, что
  // отправляли.
  feedback: {
    result: string | null;
    comment: string | null;
    skippedComment: boolean;
    askedAt: Date | null;
    answeredAt: Date | null;
    skipReason: string | null;
  } | null;
}

function collapsible(title: string, text: string): string {
  return html`<details><summary>${title}</summary><pre>${text}</pre></details>`;
}

function scheduleRows(variant: ScheduleVariant, vi: number): string {
  const rows = variant.rows.map(
    (row, ri) => html`<div class="schedule-row">
      <input type="text" name="v${vi}_time_${ri}" value="${row.time}" placeholder="08:00">
      <input type="text" name="v${vi}_event_${ri}" value="${row.event}" placeholder="Подъём">
      <input type="text" name="v${vi}_duration_${ri}" value="${row.duration}" placeholder="1:15">
      <button type="button" class="secondary" onclick="this.parentElement.remove()" title="Удалить строку">×</button>
    </div>`
  );

  return html`<div class="card">
    <input type="text" name="v${vi}_title" value="${variant.title}" placeholder="Название варианта">
    <p class="muted" style="margin:10px 0 6px">Время · событие · длительность</p>
    <div id="variant-${vi}">${raw(rows.join(""))}</div>
    <button type="button" class="secondary" onclick="addRow(${vi})">Добавить строку</button>
  </div>`;
}

export function renderOrderPage(data: OrderPageData): string {
  const banner = data.regenerating
    ? html`<div class="banner warn">Перегенерация запущена. Она идёт пару минут — обнови страницу позже.</div>`
    : data.savedJustNow
      ? html`<div class="banner">Правки сохранены.</div>`
      : "";

  const alreadySent = data.status === "SENT";
  const approveDisabled = !data.memoReady
    ? 'disabled title="Памятка для этой группы не готова"'
    : alreadySent
      ? 'disabled title="План уже отправлен"'
      : "";
  const approveHint = !data.memoReady
    ? '<span class="muted">Отправка заблокирована: памятка не готова.</span>'
    : alreadySent
      ? '<span class="muted">План уже отправлен родителю.</span>'
      : '<span class="muted">Отправит PDF родителю и закроет заказ.</span>';

  const memoWarning = data.memoReady
    ? ""
    : html`<div class="banner warn">Памятка для группы ${data.content.relaxationGroup} не готова.
        Отправлять этот план нельзя, пока она не написана.</div>`;

  const sentBanner = data.sentJustNow
    ? html`<div class="banner">План отправлен родителю, заказ закрыт.</div>`
    : data.sendError
      ? html`<div class="banner warn">Отправить не удалось: ${data.sendError}
          Статус заказа не изменился, можно попробовать ещё раз.</div>`
      : "";

  const feedbackBlock = (() => {
    const f = data.feedback;
    if (!f) return html`<p class="muted">Вопрос о результате ещё не запланирован.</p>`;
    if (f.skipReason) return html`<p class="muted">Не спрашивали: ${f.skipReason}.</p>`;
    if (!f.askedAt) return html`<p class="muted">Вопрос запланирован, ещё не отправлен.</p>`;
    if (!f.result) return html`<p class="muted">Спросили ${f.askedAt.toLocaleString("ru-RU")}, ответа нет.</p>`;

    return (
      html`<p><b>${PDF_LABELS[f.result] ?? f.result}</b>
        <span class="muted">· ${f.answeredAt?.toLocaleString("ru-RU") ?? ""}</span></p>` +
      raw(
        f.comment
          ? html`<pre>${f.comment}</pre>`
          : html`<p class="muted">${f.skippedComment ? "комментарий пропущен" : "комментария нет"}</p>`
      )
    );
  })();

  const left = html`<div class="card">
      <h2>Результат через неделю</h2>
      ${raw(feedbackBlock)}
    </div>

    <div class="card">
      <h2>Исходные данные</h2>
      ${raw(collapsible("Ответы анкеты", data.questionnaire))}
      ${raw(collapsible("ВЫВОДЫ анализа", data.analysis))}
      ${raw(planTeaserBlock(data.planTeaser))}
      ${raw(collapsible("Сообщение 1, отправленное родителю", data.message1))}
      ${raw(collapsible("Сообщение 2, отправленное родителю", data.message2))}
      ${raw(collapsible("Полный ответ шага «План» (P1)", data.rawPlan))}
    </div>`;

  const variants = data.content.schedule.variants.map((v, i) => scheduleRows(v, i));

  const right = html`<div class="card notes">
      <h2>Заметки для проверки</h2>
      <pre>${data.reviewerNotes || "нет"}</pre>
    </div>

    <form method="post" action="/admin/orders/${data.id}/save">
      <div class="card">
        <h2>Рекомендации</h2>
        <textarea name="recommendations" rows="22">${data.content.recommendations}</textarea>
      </div>

      <div class="card">
        <h2>Режим дня</h2>
        <p class="muted" style="margin:0 0 6px">Вступление</p>
        <textarea name="scheduleIntro" rows="4">${data.content.schedule.intro}</textarea>
        <p class="muted" style="margin:12px 0 6px">Примечание «Как прийти к этому режиму»</p>
        <textarea name="scheduleNote" rows="4">${data.content.schedule.note}</textarea>
      </div>

      ${raw(variants.join(""))}
      <input type="hidden" name="variantCount" value="${data.content.schedule.variants.length}">

      <div class="row-actions">
        <button type="submit">Сохранить</button>
        <a class="btn secondary" href="/admin/orders/${data.id}/preview" target="_blank">Превью PDF</a>
        <a class="btn secondary" href="/admin/orders/${data.id}/preview-html" target="_blank">Быстрое превью</a>
      </div>
    </form>

    <form method="post" action="/admin/orders/${data.id}/approve"
          onsubmit="return confirm('Отправить план родителю? Отменить отправку будет нельзя.')">
      <div class="row-actions">
        <button type="submit" ${raw(approveDisabled)}>Одобрить и отправить</button>
        ${raw(approveHint)}
      </div>
    </form>

    <div class="card">
      <h2>Памятка</h2>
      <p class="muted">Группа ${data.content.relaxationGroup}. Правится в репозитории,
        в content/relaxation/${data.content.relaxationGroup}.md — здесь только просмотр.</p>
      <details><summary>Показать текст</summary><pre>${data.relaxationMemo}</pre></details>
    </div>

    <form method="post" action="/admin/orders/${data.id}/regenerate"
          onsubmit="return confirmRegen(${data.hasEdits ? "true" : "false"})">
      <div class="card">
        <h2>Перегенерировать</h2>
        <p class="muted">Прогон обоих шагов заново. Комментарий уйдёт модели в задание.
          Исходник от модели перезапишется, ваши правки — нет.</p>
        <textarea name="comment" rows="3" placeholder="Что поправить, например: вечернее бодрствование слишком длинное"></textarea>
        <div class="row-actions"><button type="submit" class="secondary">Перегенерировать</button></div>
      </div>
    </form>`;

  const script = `
    function addRow(vi) {
      const box = document.getElementById('variant-' + vi);
      const i = Date.now();
      const div = document.createElement('div');
      div.className = 'schedule-row';
      div.innerHTML =
        '<input type="text" name="v' + vi + '_time_' + i + '" placeholder="08:00">' +
        '<input type="text" name="v' + vi + '_event_' + i + '" placeholder="Событие">' +
        '<input type="text" name="v' + vi + '_duration_' + i + '" placeholder="1:15">' +
        '<button type="button" class="secondary" onclick="this.parentElement.remove()">×</button>';
      box.appendChild(div);
    }
    function confirmRegen(hasEdits) {
      if (!hasEdits) return true;
      return confirm('По этому заказу уже есть ваши правки. Перегенерация их не тронет, но текст от модели заменится новым. Продолжить?');
    }
  `;

  return page(
    `Заказ #${data.id}`,
    html`<h1>Заказ #${data.id}</h1>
      <p class="muted">
        ${data.status} · создан ${data.createdAt.toLocaleString("ru-RU")} ·
        пользователь #${data.telegramId} · прогонов: ${data.generationCount}
        ${data.hasEdits ? " · есть правки" : ""} ·
        <a href="/admin/orders">ко всем заказам</a>
      </p>
      ${raw(banner)}${raw(sentBanner)}${raw(memoWarning)}
      ${raw(paymentBlock(data.id, data.payment))}
      <div class="cols"><div>${raw(left)}</div><div>${raw(right)}</div></div>
      <script>${raw(script)}</script>`
  );
}

// ── Превью ──────────────────────────────────────────────────────────

// На этом этапе превью — просто HTML. Настоящий PDF с вёрсткой по
// брендбуку появится на следующем этапе, тогда эта функция уступит
// место рендеру через headless-браузер.
export function renderPreview(content: PdfContent, memo: string): string {
  const variants = content.schedule.variants.map(
    (v) => html`<h3>${v.title}</h3>
      <table>
        <tr><th>Время</th><th>Событие</th><th>Длительность</th></tr>
        ${raw(
          v.rows
            .map((r) => html`<tr><td>${r.time}</td><td>${r.event}</td><td>${r.duration}</td></tr>`)
            .join("")
        )}
      </table>`
  );

  return page(
    "Превью плана",
    html`<h1>Персональный план сна</h1>
      <p class="muted">Черновое превью. Вёрстка PDF появится на следующем этапе.</p>

      <div class="card">
        <h2>Часть 1. Что попробовать в вашей ситуации</h2>
        <pre>${content.recommendations}</pre>
      </div>

      <div class="card">
        <h2>Часть 2. Примерный режим дня</h2>
        <p>${content.schedule.intro}</p>
        ${raw(variants.join(""))}
        <div class="sdisc">${SCHEDULE_DISCLAIMER}</div>
        <p style="margin-top:16px"><strong>Как прийти к этому режиму.</strong> ${content.schedule.note}</p>
      </div>

      <div class="card">
        <h2>Часть 3. Памятка: как помочь малышу расслабиться перед сном</h2>
        <pre>${memo}</pre>
      </div>`
  );
}

export { escape };
