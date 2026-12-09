// Оплата персонального плана через Робокассу.
//
// Здесь только протокол: сборка ссылки, подпись и проверка уведомления.
// Что делать с заказом после оплаты, решает вызывающий код.
//
// Три правила этого файла.
//
// Первое: пароли не покидают его целиком. В логи уходит максимум
// несколько первых знаков подписи — по ним видно, что сравнивали, и
// нельзя восстановить секрет.
//
// Второе: строка, которую мы подписываем, и строка, которую мы
// отправляем, — одна и та же. Робокасса считает подпись по тому, что
// пришло, и любое расхождение в формате суммы или в кодировании чека
// превращается в «неверная подпись» без объяснений.
//
// Третье: тестовый режим — это другие пароли и IsTest=1. Боевые пароли
// в тесте Робокасса отвергает с ошибкой 29, и наоборот, поэтому режим
// выбирается в одном месте, а не на каждом вызове.
//
// Сверено с документацией 09.12.2026:
// https://docs.robokassa.ru/ru/pay-interface
// https://docs.robokassa.ru/ru/notifications-and-redirects
// https://docs.robokassa.ru/ru/fiscalization

import { createHash } from "crypto";
import { env } from "../env";

const PAY_URL = "https://auth.robokassa.ru/Merchant/Index.aspx";

// Название позиции в чеке и в описании платежа. Без скобок и прочих
// знаков: документация требует описание «без спецсимволов».
export const PAYMENT_DESCRIPTION = "Персональный план сна";

// Оплата включена, только если есть логин и обе пары паролей для
// текущего режима. Иначе бот работает по-старому, а предупреждение
// пишется один раз при старте.
export function paymentsEnabled(): boolean {
  if (!env.ROBOKASSA_LOGIN) return false;
  return env.ROBOKASSA_TEST_MODE
    ? Boolean(env.ROBOKASSA_TEST_PASSWORD1 && env.ROBOKASSA_TEST_PASSWORD2)
    : Boolean(env.ROBOKASSA_PASSWORD1 && env.ROBOKASSA_PASSWORD2);
}

function password1(): string {
  return env.ROBOKASSA_TEST_MODE ? env.ROBOKASSA_TEST_PASSWORD1 : env.ROBOKASSA_PASSWORD1;
}

function password2(): string {
  return env.ROBOKASSA_TEST_MODE ? env.ROBOKASSA_TEST_PASSWORD2 : env.ROBOKASSA_PASSWORD2;
}

// Алгоритм берём из настройки магазина. Неизвестное значение — повод
// упасть сразу: молча посчитать другим хешем значит получить «неверная
// подпись» на каждом платеже и искать причину в другом месте.
function hash(source: string): string {
  const algorithm = env.ROBOKASSA_HASH;
  if (algorithm !== "sha256" && algorithm !== "md5") {
    throw new Error(
      `ROBOKASSA_HASH=${algorithm} не поддерживается: допустимы sha256 и md5, и значение должно совпадать с настройкой магазина.`
    );
  }
  return createHash(algorithm).update(source, "utf8").digest("hex");
}

// Сумма строкой с точкой и двумя знаками: «990.00». Ровно эта строка
// уходит в OutSum и в подпись.
export function formatOutSum(rub: number): string {
  return rub.toFixed(2);
}

// Чек для Робочеков. Одна позиция: название плана, количество 1, вся
// сумма. Налога нет — продавец самозанятый. sno не передаём: система
// налогообложения берётся из кабинета.
export function receiptJson(rub: number): string {
  return JSON.stringify({
    items: [
      {
        name: PAYMENT_DESCRIPTION,
        quantity: 1,
        sum: Number(formatOutSum(rub)),
        tax: "none",
        payment_method: "full_payment",
        payment_object: "service",
      },
    ],
  });
}

// Строка, из которой считается подпись ссылки на оплату.
//
// Receipt встаёт между номером заказа и паролем и участвует в подписи
// закодированным ОДИН раз. В самой ссылке он уходит закодированным
// ДВА раза — и это не описка.
//
// В примере документации чек кладут в скрытое поле HTML-формы уже
// закодированным, и той же строкой подписывают. Браузер при отправке
// формы кодирует значение ещё раз, так что до Робокассы доезжает
// двойное кодирование, она снимает один слой и сравнивает с подписью.
// Мы собираем ссылку руками, браузер нам ничего не закодирует, и
// второй слой приходится добавлять самим.
//
// Из-за этого первая версия получала ошибку 29: подписывали «%7B…», а
// на провод уходило «{…», и Робокасса сверяла подпись с сырым JSON.
export function paymentSignatureSource(
  invId: number,
  outSum: string,
  receiptEncoded: string
): string {
  return [env.ROBOKASSA_LOGIN, outSum, String(invId), receiptEncoded, password1()].join(":");
}

export interface PaymentLink {
  url: string;
  outSum: string;
  isTest: boolean;
}

// Ссылка на страницу оплаты. Персональных данных в ней нет и быть не
// должно: ни имени, ни username, ни telegram id — только номер заказа.
export function buildPaymentLink(invId: number, rub: number): PaymentLink {
  if (!paymentsEnabled()) {
    throw new Error("Робокасса не настроена: нет логина или паролей.");
  }
  if (!Number.isInteger(invId) || invId < 1) {
    throw new Error(`Номер заказа для Робокассы должен быть целым от 1, пришло ${invId}.`);
  }

  const outSum = formatOutSum(rub);
  // Один слой кодирования — для подписи, два — для ссылки.
  const receiptSigned = encodeURIComponent(receiptJson(rub));
  const signature = hash(paymentSignatureSource(invId, outSum, receiptSigned));

  const params = [
    `MerchantLogin=${encodeURIComponent(env.ROBOKASSA_LOGIN)}`,
    `OutSum=${outSum}`,
    `InvId=${invId}`,
    `Description=${encodeURIComponent(PAYMENT_DESCRIPTION)}`,
    `Receipt=${encodeURIComponent(receiptSigned)}`,
    `SignatureValue=${signature}`,
    "Culture=ru",
    "Encoding=utf-8",
  ];
  // IsTest в подпись не входит — его в строке подписи нет ни в одном
  // примере документации.
  if (env.ROBOKASSA_TEST_MODE) params.push("IsTest=1");

  return { url: `${PAY_URL}?${params.join("&")}`, outSum, isTest: env.ROBOKASSA_TEST_MODE };
}

// ── Уведомление об оплате ───────────────────────────────────────────

// Строка подписи уведомления: сумма и номер заказа в том виде, в каком
// они пришли, и пароль №2. Сумму не нормализуем намеренно: в бою она
// приходит с шестью знаками после точки, в тесте с двумя, и подпись
// считается по присланному.
export function resultSignatureSource(outSum: string, invId: string): string {
  return [outSum, invId, password2()].join(":");
}

// Сошлась ли подпись уведомления. Сравниваем без учёта регистра:
// документация не обещает, в каком регистре придёт шестнадцатеричная
// строка.
export function verifyResultSignature(
  outSum: string,
  invId: string,
  signature: string
): boolean {
  if (!signature) return false;
  const expected = hash(resultSignatureSource(outSum, invId));
  return expected.toLowerCase() === signature.trim().toLowerCase();
}

// Ответ, которого ждёт Робокасса. Пока она не увидит эту строку, она
// повторяет уведомление.
export function resultOkBody(invId: string | number): string {
  return `OK${invId}`;
}

// Для логов: по нескольким знакам видно, какую подпись сравнивали, и
// ничего нельзя восстановить.
export function signatureHint(signature: string): string {
  return signature ? `${signature.slice(0, 6)}…` : "(пусто)";
}
