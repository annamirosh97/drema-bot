// Промокоды: список, создание, правка и карточка кода.
//
// Данные и вёрстка здесь вместе: экран маленький и живёт сам по себе,
// а разводить его по трём файлам ради одной таблицы незачем.
//
// Удалять коды нельзя. По коду могли купить план, и запись об этом
// должна остаться читаемой: исчерпавший себя код выключается, а не
// пропадает вместе со следом в заказах.

import { formatMoscow } from "../consents";
import { prisma } from "../prisma";
import { MAX_CODE_LENGTH, normalizeCode } from "../promo";
import { escape, html, page, raw } from "./html";
import { crossLinks } from "./tableChrome";

function money(rub: number): string {
  return `${String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₽`;
}

function when(date: Date | null): string {
  return date ? formatMoscow(date) : "—";
}

// Скидка словами. Одна функция на всю админку: иначе «−50%» и «50%»
// разъедутся по страницам.
export function promoDiscountText(promo: { type: string; percent: number | null }): string {
  return promo.type === "FREE" ? "бесплатно" : `−${promo.percent ?? 0}%`;
}

// Дата для поля ввода: YYYY-MM-DD по Москве, иначе вечером 10 января
// в поле окажется 11-е.
function dateInputValue(date: Date | null): string {
  if (!date) return "";
  const moscow = new Date(date.getTime() + 3 * 3_600_000);
  return moscow.toISOString().slice(0, 10);
}

// Срок действия — до конца указанного дня по Москве: человек, который
// вводит код 10 января вечером, ожидает, что он ещё работает.
export function endOfMoscowDay(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T20:59:59.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// ── Список ──────────────────────────────────────────────────────────

export interface PromoRow {
  id: number;
  code: string;
  type: string;
  percent: number | null;
  active: boolean;
  usedCount: number;
  savedCount: number;
  maxUses: number | null;
  validUntil: Date | null;
  note: string | null;
  createdAt: Date;
}

export async function loadPromos(): Promise<PromoRow[]> {
  const codes = await prisma.promoCode.findMany({
    orderBy: { createdAt: "desc" },
    include: { redemptions: { select: { usedAt: true } } },
  });

  return codes.map((c) => ({
    id: c.id,
    code: c.code,
    type: c.type,
    percent: c.percent,
    active: c.active,
    usedCount: c.redemptions.filter((r) => r.usedAt).length,
    // Сохранённые, но не использованные: код применён, а заказа по нему
    // ещё нет. В лимит они не идут, но показать их стоит — это люди,
    // которые вот-вот купят.
    savedCount: c.redemptions.filter((r) => !r.usedAt).length,
    maxUses: c.maxUses,
    validUntil: c.validUntil,
    note: c.note,
    createdAt: c.createdAt,
  }));
}

// Коды для фильтра в заказах.
export async function promoCodeList(): Promise<string[]> {
  const codes = await prisma.promoCode.findMany({
    orderBy: { code: "asc" },
    select: { code: true },
  });
  return codes.map((c) => c.code);
}

function usesText(row: { usedCount: number; maxUses: number | null }): string {
  return row.maxUses === null
    ? `${row.usedCount} · без лимита`
    : `${row.usedCount} из ${row.maxUses}`;
}

// Почему код не работает — одной строкой, чтобы не считать в голове.
function stateOf(row: PromoRow): { label: string; warn: boolean } {
  if (!row.active) return { label: "выключен", warn: true };
  if (row.validUntil && row.validUntil.getTime() < Date.now()) {
    return { label: "истёк", warn: true };
  }
  if (row.maxUses !== null && row.usedCount >= row.maxUses) {
    return { label: "исчерпан", warn: true };
  }
  if (row.type === "PERCENT" && (row.percent === null || row.percent < 1 || row.percent > 99)) {
    return { label: "скидка испорчена", warn: true };
  }
  return { label: "работает", warn: false };
}

const createForm = html`<div class="card">
  <h2>Новый промокод</h2>
  <form method="post" action="/admin/promos">
    <div class="row-actions">
      <input type="text" name="code" placeholder="КОД" maxlength="${MAX_CODE_LENGTH}" required>
      <select name="type">
        <option value="PERCENT">скидка в процентах</option>
        <option value="FREE">бесплатно</option>
      </select>
      <input type="number" name="percent" placeholder="% скидки" min="1" max="99" style="max-width:120px">
      <input type="number" name="maxUses" placeholder="лимит" min="1" style="max-width:120px">
      <input type="date" name="validUntil">
      <input type="text" name="note" placeholder="заметка" style="min-width:200px">
      <button type="submit">Создать</button>
    </div>
  </form>
  <p class="muted">
    Код пишется латиницей и цифрами, регистр не важен: родитель может ввести его как угодно.
    Процент нужен только скидочному коду, 1–99. Пустой лимит — без ограничения,
    пустая дата — без срока. Срок действует до конца указанного дня по Москве.
  </p>
</div>`;

export function renderPromosPage(data: {
  rows: PromoRow[];
  error?: string;
  created?: string;
  highlight?: string;
}): string {
  const rows = data.rows.map((r) => {
    const state = stateOf(r);
    const current = data.highlight && r.code === data.highlight;
    return html`<tr>
      <td>
        <a href="/admin/promos/${r.id}">${r.code}</a>${current ? " ←" : ""}
      </td>
      <td>${promoDiscountText(r)}</td>
      <td>${usesText(r)}</td>
      <td>${r.savedCount || "—"}</td>
      <td class="muted">${when(r.validUntil)}</td>
      <td><span class="${state.warn ? "pill warn" : "pill"}">${state.label}</span></td>
      <td class="muted">${r.note ?? "—"}</td>
      <td>
        <a href="/admin/orders?promo=${r.code}">заказы</a>
      </td>
    </tr>`;
  });

  const table = data.rows.length
    ? html`<table>
        <tr>
          <th>Код</th>
          <th>Скидка</th>
          <th>Использовано</th>
          <th>Сохранён, не использован</th>
          <th>Действует до</th>
          <th>Состояние</th>
          <th>Заметка</th>
          <th></th>
        </tr>
        ${raw(rows.join(""))}
      </table>`
    : html`<p class="muted">Промокодов пока нет.</p>`;

  return page(
    "Промокоды",
    html`<h1>Промокоды</h1>
      <p class="muted">Найдено ${data.rows.length} · ${raw(crossLinks("/admin/promos"))}</p>
      ${raw(data.error ? html`<div class="card warn"><b>${data.error}</b></div>` : "")}
      ${raw(
        data.created
          ? html`<div class="card"><b>Промокод ${data.created} создан.</b></div>`
          : ""
      )}
      <div class="card">${raw(table)}</div>
      ${raw(createForm)}`
  );
}

// ── Карточка кода ───────────────────────────────────────────────────

export interface PromoCardData extends PromoRow {
  orders: {
    id: number;
    createdAt: Date;
    priceRub: number;
    status: string;
    paidAt: Date | null;
    isTestPayment: boolean;
    parent: string;
    telegramId: string;
  }[];
  revenueRub: number;
  freeCount: number;
  saved: boolean;
}

export async function loadPromoCard(id: number, saved = false): Promise<PromoCardData | null> {
  const promo = await prisma.promoCode.findUnique({
    where: { id },
    include: {
      redemptions: { select: { usedAt: true } },
      orders: {
        orderBy: { createdAt: "desc" },
        include: { session: { select: { firstName: true, username: true } } },
      },
    },
  });
  if (!promo) return null;

  const orders = promo.orders.map((o) => ({
    id: o.id,
    createdAt: o.createdAt,
    priceRub: o.priceRub,
    status: o.status,
    paidAt: o.paidAt,
    isTestPayment: o.isTestPayment,
    telegramId: String(o.telegramId),
    parent: o.session?.firstName
      ? o.session.firstName
      : o.session?.username
        ? `@${o.session.username}`
        : `#${o.telegramId}`,
  }));

  return {
    id: promo.id,
    code: promo.code,
    type: promo.type,
    percent: promo.percent,
    active: promo.active,
    usedCount: promo.redemptions.filter((r) => r.usedAt).length,
    savedCount: promo.redemptions.filter((r) => !r.usedAt).length,
    maxUses: promo.maxUses,
    validUntil: promo.validUntil,
    note: promo.note,
    createdAt: promo.createdAt,
    orders,
    // Тестовые платежи — не деньги, и в выручку кода они не идут.
    revenueRub: orders
      .filter((o) => o.paidAt && !o.isTestPayment && o.priceRub > 0)
      .reduce((sum, o) => sum + o.priceRub, 0),
    freeCount: orders.filter((o) => o.paidAt && o.priceRub === 0).length,
    saved,
  };
}

const ORDER_STATUSES: Record<string, string> = {
  PENDING_PAYMENT: "ждёт оплаты",
  PAID: "оплачен",
  GENERATING: "собирается",
  DRAFT_READY: "черновик готов",
  SENT: "отправлен",
  FAILED: "сломалось",
  CANCELED: "отменён",
};

export function renderPromoCardPage(data: PromoCardData): string {
  const state = stateOf(data);

  const orders = data.orders.map(
    (o) => html`<tr>
      <td><a href="/admin/orders/${o.id}">#${o.id}</a></td>
      <td class="muted">${when(o.createdAt)}</td>
      <td><a href="/admin/users/${o.telegramId}">${o.parent}</a></td>
      <td>${o.priceRub === 0 ? "бесплатно" : money(o.priceRub)}</td>
      <td>${ORDER_STATUSES[o.status] ?? o.status}</td>
      <td class="muted">${when(o.paidAt)}${o.isTestPayment ? " · ТЕСТ" : ""}</td>
    </tr>`
  );

  const ordersTable = data.orders.length
    ? html`<table>
        <tr>
          <th>Заказ</th>
          <th>Создан</th>
          <th>Родитель</th>
          <th>Сумма</th>
          <th>Статус</th>
          <th>Оплачен</th>
        </tr>
        ${raw(orders.join(""))}
      </table>`
    : html`<p class="muted">Заказов по этому коду пока нет.</p>`;

  return page(
    `Промокод ${data.code}`,
    html`<h1>${data.code}</h1>
      <p class="muted">
        <a href="/admin/promos">← все промокоды</a> · создан ${when(data.createdAt)}
      </p>
      ${raw(data.saved ? html`<div class="card"><b>Сохранено.</b></div>` : "")}

      <div class="card">
        <h2>Код</h2>
        <table class="kv">
          <tr><th>Скидка</th><td>${promoDiscountText(data)}</td></tr>
          <tr><th>Состояние</th><td>
            <span class="${state.warn ? "pill warn" : "pill"}">${state.label}</span>
          </td></tr>
          <tr><th>Использовано</th><td>${usesText(data)}</td></tr>
          <tr><th>Сохранён, не использован</th><td>${data.savedCount}</td></tr>
          <tr><th>Действует до</th><td>${when(data.validUntil)}</td></tr>
          <tr><th>Выручка</th><td>${money(data.revenueRub)}</td></tr>
          ${raw(
            data.freeCount
              ? html`<tr><th>Бесплатных планов</th><td>${data.freeCount}</td></tr>`
              : ""
          )}
        </table>

        <form method="post" action="/admin/promos/${data.id}">
          <div class="row-actions">
            <input type="number" name="maxUses" value="${data.maxUses ?? ""}"
                   placeholder="лимит" min="1" style="max-width:120px">
            <input type="date" name="validUntil" value="${dateInputValue(data.validUntil)}">
            <input type="text" name="note" value="${data.note ?? ""}"
                   placeholder="заметка" style="min-width:240px">
            <button type="submit">Сохранить</button>
          </div>
        </form>
        <p class="muted">
          Пустой лимит — без ограничения, пустая дата — без срока.
          Сам код и размер скидки не меняются: по ним уже могли купить план.
        </p>

        <form method="post" action="/admin/promos/${data.id}/active"
              onsubmit="return confirm('${data.active ? "Выключить" : "Включить"} промокод ${data.code}?')">
          <input type="hidden" name="active" value="${data.active ? "0" : "1"}">
          <div class="row-actions">
            <button type="submit" class="secondary">
              ${data.active ? "Выключить код" : "Включить код"}
            </button>
          </div>
        </form>
        <p class="muted">
          Выключенный код родителю отвечает «такого промокода я не нашёл»: кому он
          достался, тот не узнает, что код существовал. Удалить код нельзя —
          по нему есть заказы, и запись о них должна остаться читаемой.
        </p>
      </div>

      <div class="card">
        <h2>Заказы по коду</h2>
        ${raw(ordersTable)}
      </div>`
  );
}

// ── Разбор формы ────────────────────────────────────────────────────

export interface PromoFormResult {
  error?: string;
  code?: string;
  type?: "FREE" | "PERCENT";
  percent?: number | null;
  maxUses?: number | null;
  validUntil?: Date | null;
  note?: string | null;
}

function optionalNumber(value: unknown): number | null | "bad" {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const number = Number(text);
  return Number.isInteger(number) && number >= 1 ? number : "bad";
}

// Проверяем здесь, а не только в модели: испорченный процент код не
// применит, а молча — значит человек увидит полную цену и не поймёт,
// почему. Лучше не дать создать такой код.
export function parsePromoForm(body: Record<string, unknown>, isNew: boolean): PromoFormResult {
  const note = String(body.note ?? "").trim() || null;

  const maxUses = optionalNumber(body.maxUses);
  if (maxUses === "bad") return { error: "Лимит — целое число от 1 или пусто." };

  const dayText = String(body.validUntil ?? "").trim();
  const validUntil = dayText ? endOfMoscowDay(dayText) : null;
  if (dayText && !validUntil) return { error: "Дату не разобрать." };

  if (!isNew) return { maxUses, validUntil, note };

  const code = normalizeCode(String(body.code ?? ""));
  if (!code) return { error: "Код пустой." };
  if (!/^[A-Z0-9]+$/.test(code)) {
    return { error: "Код — только латинские буквы и цифры: родитель вводит его руками." };
  }

  const type = String(body.type ?? "") === "FREE" ? "FREE" : "PERCENT";
  if (type === "FREE") return { code, type, percent: null, maxUses, validUntil, note };

  const percent = Number(String(body.percent ?? "").trim());
  if (!Number.isInteger(percent) || percent < 1 || percent > 99) {
    return { error: "Процент скидки — целое число от 1 до 99." };
  }
  return { code, type, percent, maxUses, validUntil, note };
}
