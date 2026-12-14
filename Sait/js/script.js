// Create SMC — копирование IP, мобильное меню и донат через ЮKassa
(function () {
  var SERVER_IP = 'smc.wellduck.org';

  function copyText(text, onOk, onFail) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onOk, function () {
        fallbackCopy(text, onOk, onFail);
      });
    } else {
      fallbackCopy(text, onOk, onFail);
    }
  }

  function fallbackCopy(text, onOk, onFail) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) { onOk(); } else if (onFail) { onFail(); }
    } catch (e) {
      if (onFail) { onFail(); }
    }
  }

  function bindCopyButton(btn) {
    if (!btn) { return; }
    var hint = document.getElementById('copyHint');
    var originalLabel = btn.querySelector('.btn__label');
    var originalText = originalLabel ? originalLabel.textContent : null;
    if (btn.dataset.copyBound === 'true') { return; }
    btn.dataset.copyBound = 'true';

    btn.addEventListener('click', function () {
      var ip = btn.getAttribute('data-ip') || SERVER_IP;
      copyText(ip, function () {
        if (originalLabel) {
          originalLabel.textContent = 'IP скопирован!';
          setTimeout(function () { originalLabel.textContent = originalText; }, 2000);
        }
        if (hint) {
          hint.textContent = 'Готово! IP ' + ip + ' скопирован — вставьте его в игре.';
          hint.classList.add('success');
        }
        if (btn.id === 'copyIpBtn2') {
          var old = btn.innerHTML;
          btn.innerHTML = 'Скопировано ✓';
          setTimeout(function () { btn.innerHTML = old; }, 2000);
        }
      }, function () {
        if (hint) { hint.textContent = 'Не удалось скопировать. IP: ' + ip; }
        else { alert('IP сервера: ' + ip); }
      });
    });
  }

  function initDonation() {
    var form = document.getElementById('donateForm');
    if (!form) { return; }

    var amountInput = document.getElementById('donateAmount');
    var emailInput = document.getElementById('donateEmail');
    var statusEl = document.getElementById('donateStatus');
    var submitBtn = document.getElementById('donateSubmit');
    var submitLabel = document.getElementById('donateSubmitLabel');
    var submitSub = document.getElementById('donateSubmitSub');
    var presets = Array.prototype.slice.call(form.querySelectorAll('.amount-chip'));
    var minAmount = 1;
    var maxAmount = 100000;
    var isSubmitting = false;

    function setStatus(message, type) {
      if (!statusEl) { return; }
      statusEl.textContent = message || '';
      statusEl.classList.remove('is-error', 'is-success');
      if (type === 'error') { statusEl.classList.add('is-error'); }
      if (type === 'success') { statusEl.classList.add('is-success'); }
    }

    function setLoading(loading) {
      isSubmitting = loading;
      if (submitBtn) { submitBtn.disabled = loading; }
      if (submitLabel) { submitLabel.textContent = loading ? 'Создаём платёж…' : 'Пожертвовать'; }
      if (submitSub) { submitSub.textContent = loading ? 'Подождите пару секунд' : 'Оплата картой через ЮKassa'; }
    }

    function syncPresets() {
      var value = amountInput ? amountInput.value.trim() : '';
      presets.forEach(function (chip) {
        chip.classList.toggle('is-active', chip.getAttribute('data-amount') === value);
      });
    }

    presets.forEach(function (chip) {
      chip.addEventListener('click', function () {
        if (!amountInput) { return; }
        amountInput.value = chip.getAttribute('data-amount');
        syncPresets();
        setStatus('');
        amountInput.focus();
      });
    });

    if (amountInput) {
      amountInput.addEventListener('input', function () {
        syncPresets();
        setStatus('');
      });
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (isSubmitting) { return; }

      var raw = amountInput ? String(amountInput.value).replace(',', '.').trim() : '';
      var amount = Number(raw);

      if (!raw || !isFinite(amount)) {
        setStatus('Введите сумму пожертвования.', 'error');
        if (amountInput) { amountInput.focus(); }
        return;
      }

      if (amount < minAmount) {
        setStatus('Минимальная сумма — ' + minAmount + ' ₽.', 'error');
        if (amountInput) { amountInput.focus(); }
        return;
      }

      if (amount > maxAmount) {
        setStatus('Максимальная сумма — ' + maxAmount + ' ₽. Для крупного доната напишите нам в Discord.', 'error');
        if (amountInput) { amountInput.focus(); }
        return;
      }

      var email = emailInput ? emailInput.value.trim() : '';
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        setStatus('Проверьте email — кажется, в нём опечатка.', 'error');
        if (emailInput) { emailInput.focus(); }
        return;
      }

      setStatus('');
      setLoading(true);

      fetch('api/create-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ amount: amount, email: email })
      })
        .then(function (response) {
          return response.json().catch(function () {
            throw new Error('Сервер оплаты вернул некорректный ответ.');
          }).then(function (data) {
            if (!response.ok) {
              throw new Error(data && data.error ? data.error : 'Не удалось создать платёж.');
            }
            return data;
          });
        })
        .then(function (data) {
          if (!data || !data.confirmation_url) {
            throw new Error('ЮKassa не вернула ссылку на оплату.');
          }
          setStatus('Платёж создан. Переходим на страницу ЮKassa…', 'success');
          window.location.href = data.confirmation_url;
        })
        .catch(function (error) {
          var message = error && error.message ? error.message : 'Не удалось создать платёж. Попробуйте позже.';
          if (message === 'Failed to fetch' || message === 'Load failed' || message === 'NetworkError when attempting to fetch resource.') {
            message = 'Не удалось связаться с сервером оплаты. Проверьте подключение и попробуйте ещё раз.';
          }
          if (window.location.protocol === 'file:') {
            message = 'Оплата работает только на опубликованном сайте (Vercel), а не при открытии файла локально.';
          }
          setStatus(message, 'error');
          setLoading(false);
        });
    });

    window.addEventListener('pageshow', function () {
      if (isSubmitting) { setLoading(false); }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindCopyButton(document.getElementById('copyIpBtn'));
    bindCopyButton(document.getElementById('copyIpBtn2'));

    // Мобильное меню
    var burger = document.getElementById('burger');
    var nav = document.getElementById('nav');
    if (burger && nav) {
      burger.addEventListener('click', function () {
        var isOpen = nav.classList.toggle('open');
        burger.classList.toggle('open', isOpen);
        burger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        burger.setAttribute('aria-label', isOpen ? 'Закрыть меню' : 'Открыть меню');
      });
      nav.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () {
          nav.classList.remove('open');
          burger.classList.remove('open');
          burger.setAttribute('aria-expanded', 'false');
        });
      });
    }

    initDonation();
  });
})();
