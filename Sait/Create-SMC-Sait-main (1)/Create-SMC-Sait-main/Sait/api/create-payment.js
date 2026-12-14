// Vercel Serverless Function: создание платежа в ЮKassa.
// Секреты берутся из переменных окружения Vercel:
//   YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY, YOOKASSA_RETURN_URL,
//   YOOKASSA_RECEIPT_ENABLED (необязательно), YOOKASSA_VAT_CODE (необязательно),
//   YOOKASSA_PAYMENT_SUBJECT (необязательно).

const crypto = require('crypto');

const API_URL = 'https://api.yookassa.ru/v3/payments';
const DEFAULT_RETURN_URL = 'https://www.s-smc.cc/thanks.html';
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 100000;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return send(res, 405, { error: 'Метод не поддерживается.' });
  }

  const shopId = String(process.env.YOOKASSA_SHOP_ID || '').trim();
  const secretKey = String(process.env.YOOKASSA_SECRET_KEY || '').trim();
  const returnUrl = String(process.env.YOOKASSA_RETURN_URL || DEFAULT_RETURN_URL).trim();

  if (!shopId || !secretKey || shopId.indexOf('ВСТАВЬТЕ') === 0 || secretKey.indexOf('ВСТАВЬТЕ') === 0) {
    return send(res, 503, {
      error: 'Приём донатов не настроен: добавьте YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY в переменные окружения Vercel и перезапустите деплой.'
    });
  }

  if (!/^https:\/\//i.test(returnUrl)) {
    return send(res, 503, {
      error: 'YOOKASSA_RETURN_URL должен начинаться с https:// (например, https://www.s-smc.cc/thanks.html).'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (error) {
      return send(res, 400, { error: 'Некорректный формат запроса.' });
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    body = {};
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return send(res, 422, {
      error: 'Сумма должна быть от ' + MIN_AMOUNT + ' до ' + MAX_AMOUNT + ' ₽.'
    });
  }

  const value = (Math.round(amount * 100) / 100).toFixed(2);

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return send(res, 422, { error: 'Проверьте email для чека.' });
  }

  const receiptEnabled = String(process.env.YOOKASSA_RECEIPT_ENABLED || '').toLowerCase() === 'true';
  if (receiptEnabled && !email) {
    return send(res, 422, { error: 'Для магазина с фискализацией укажите email для чека.' });
  }

  const payment = {
    amount: { value: value, currency: 'RUB' },
    capture: true,
    confirmation: { type: 'redirect', return_url: returnUrl },
    description: 'Добровольная поддержка Create SMC'
  };

  if (receiptEnabled) {
    payment.receipt = {
      customer: { email: email },
      items: [
        {
          description: 'Поддержка проекта Create SMC',
          quantity: '1.00',
          amount: { value: value, currency: 'RUB' },
          vat_code: Number(process.env.YOOKASSA_VAT_CODE || 1),
          payment_mode: 'full_payment',
          payment_subject: String(process.env.YOOKASSA_PAYMENT_SUBJECT || 'another')
        }
      ]
    };
  }

  const auth = Buffer.from(shopId + ':' + secretKey, 'utf8').toString('base64');

  let response;
  let data;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotence-Key': crypto.randomUUID(),
        Authorization: 'Basic ' + auth
      },
      body: JSON.stringify(payment)
    });
    data = await response.json().catch(function () { return null; });
  } catch (error) {
    console.error('[yookassa] fetch error:', error && error.message ? error.message : error);
    return send(res, 502, { error: 'Платёжный сервис недоступен. Попробуйте позже.' });
  }

  if (!response.ok) {
    const reason = data && data.description ? data.description : 'HTTP ' + response.status;
    console.error('[yookassa] API error (HTTP ' + response.status + '): ' + reason);

    if (response.status === 401 || response.status === 403) {
      return send(res, 502, {
        error: 'ЮKassa отклонила авторизацию. Проверьте YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY в настройках Vercel.'
      });
    }

    return send(res, 502, { error: 'ЮKassa отклонила платёж: ' + reason });
  }

  const confirmationUrl = data && data.confirmation ? data.confirmation.confirmation_url : '';
  if (!confirmationUrl) {
    console.error('[yookassa] No confirmation_url in response');
    return send(res, 502, { error: 'ЮKassa не вернула ссылку на оплату.' });
  }

  return send(res, 200, {
    payment_id: data.id || '',
    confirmation_url: confirmationUrl
  });
};
