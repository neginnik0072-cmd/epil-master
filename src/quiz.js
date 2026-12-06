import './quiz.css';
import { questions, recommend, consentVersion } from './quiz-model.js';

export function initQuiz(lenis) {
  const dialog = document.querySelector('.quiz');
  const stage = dialog.querySelector('.quiz-stage');
  const count = questions.length;
  let answers, step, requestId;

  function screen(label, title, body) {
    stage.innerHTML = `${label ? `<p class="quiz-label">${label}</p>` : ''}
      <h2 id="quiz-title" tabindex="-1">${title}</h2>${body}`;
    dialog.scrollTop = 0;
    stage.querySelector('h2').focus({ preventScroll: true });
  }
  function action(selector, handler) {
    stage.querySelector(selector).addEventListener('click', handler);
  }
  function start() {
    answers = [];
    requestId = crypto.randomUUID();
    screen(null, 'Какой способ удаления&nbsp;волос подойдёт <em>именно&nbsp;вам?</em>', `
      <p class="quiz-intro">Подберём метод с&nbsp;учётом цвета&nbsp;волос, оттенка&nbsp;кожи и&nbsp;ваших целей.</p>
      <button class="btn" type="button">Начать тест <span aria-hidden="true">→</span></button>
      <p class="note">Результат сразу, без&nbsp;регистрации и&nbsp;телефона</p>`);
    action('.btn', () => question(0));
  }
  function question(i) {
    step = i;
    const [title, choices] = questions[i];
    screen(`Вопрос ${i+1} из ${count}`, title, `
      <div class="quiz-progress" aria-hidden="true">${questions.map((_, n) => `<i class="${n<=i?'lit':''}"></i>`).join('')}</div>
      <form>
        <div class="quiz-options ${i===0?'zones':''}" role="radiogroup" aria-labelledby="quiz-title">
          ${Object.entries(choices).map(([key, text]) => `<label>
            <input type="radio" name="answer" value="${key}" required ${answers[i]===key?'checked':''}><span>${text}</span>
          </label>`).join('')}
        </div>
        <div class="quiz-actions">
          <button class="quiz-back" type="button">← Назад</button>
          <button class="btn" ${answers[i]?'':'disabled'}>${i===count-1?'Подобрать мой метод':'Далее →'}</button>
        </div>
      </form>`);
    action('.quiz-back', () => i ? question(i-1) : start());
    const form = stage.querySelector('form');
    form.onchange = () => {
      answers[i] = form.elements.answer.value;
      form.querySelector('.btn').disabled = false;
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (i === count-1) result();
      else question(i+1);
    };
  }
  function result() {
    const r = recommend(answers);
    screen('Ваша рекомендация', r.method, `
      <p class="quiz-zone">Зона · ${questions[0][1][answers[0]]}</p>
      <div class="quiz-copy">
        <p>${r.why}</p>
        <p><strong>Чего ожидать</strong> ${r.effect}</p>
        <p class="quiz-hint"><strong>Ваш следующий шаг</strong> ${r.extra} ${r.zoneNote}</p>
        <p class="note">Это предварительная рекомендация. Мастер уточнит противопоказания, фототип и наличие загара, а для лазера подберёт аппарат и параметры.</p>
      </div>
      <button class="btn">Записаться на консультацию</button>
      <div class="quiz-actions"><button class="quiz-back">← К ответам</button><button class="quiz-reset">Пройти заново</button></div>`);
    action('.quiz-back', () => question(step));
    action('.quiz-reset', start);
    action('.btn', contact);
  }
  function contact() {
    screen('Консультация · Epil_master', 'Как с вами связаться?', `
      <p>Администратор получит ваши ответы и рекомендацию, перезвонит и поможет выбрать время.</p>
      <form class="quiz-contact">
        <label>Имя <small>по желанию</small><input name="client" autocomplete="given-name" maxlength="50" placeholder="Как к вам обращаться"></label>
        <label>Телефон<input required type="tel" name="phone" autocomplete="tel" maxlength="24" placeholder="+7 (___) ___-__-__"></label>
        <label class="quiz-agree"><input type="checkbox" required name="consent">
          <span>Даю <a href="./consent.html" target="_blank" rel="noopener">согласие на обработку персональных данных</a> для консультации по результатам теста.</span>
        </label>
        <a class="note" href="./privacy.html" target="_blank" rel="noopener">Политика обработки персональных данных</a>
        <p role="alert"></p>
        <button class="btn">Отправить заявку</button>
        <button type="button" class="quiz-back">← К рекомендации</button>
      </form>`);
    const form = stage.querySelector('form');
    const { phone, client, consent } = form.elements;
    const submit = form.querySelector('.btn');
    action('.quiz-back', result);
    client.oninput = () => client.setCustomValidity('');
    phone.oninput = () => phone.setCustomValidity('');
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      if (!/^[\p{L}\p{M} .’'-]{0,50}$/u.test(client.value.trim())) {
        client.setCustomValidity('Укажите имя буквами или оставьте поле пустым.');
        client.reportValidity();
        return;
      }
      const digits = phone.value.replace(/[\s()+-]/g, '');
      if (!/^(?:[78])?[3489]\d{9}$/.test(digits)) {
        phone.setCustomValidity('Укажите номер с кодом города или оператора, например +7 900 123-45-67.');
        phone.reportValidity();
        return;
      }
      const payload = { id: requestId, name: client.value.trim(), phone: '+7'+digits.slice(-10), answers,
        consent: consent.checked, version: consentVersion };
      form.querySelector('[role=alert]').textContent = '';
      for (const field of form.elements) field.disabled = true;
      submit.textContent = 'Отправляем…';
      try {
        const res = await fetch('./api/quiz', { method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload), signal:AbortSignal.timeout(15000) });
        if (res.status === 429) throw Error('Слишком много попыток. Попробуйте позже.');
        if (!res.ok || !(await res.json()).ok) throw Error();
        if (!form.isConnected) return;
        screen('Epil_master', 'Заявка принята', `<p>Администратор свяжется с вами по указанному номеру, чтобы согласовать консультацию.</p><button class="btn">Закрыть</button>`);
        action('.btn', () => dialog.close());
      } catch (err) {
        for (const field of form.elements) field.disabled = false;
        submit.textContent = 'Повторить отправку';
        form.querySelector('[role=alert]').textContent = (err.message.startsWith('Слишком') ? err.message : 'Не удалось подтвердить отправку. Попробуйте ещё раз.') + ' Телефон студии +7 982 917-52-58.';
      }
    };
  }
  function open() {
    if (dialog.open) return;
    dialog.showModal();
    lenis?.stop();
    start();
  }
  addEventListener('hashchange', () => {
    if (location.hash !== '#quiz') dialog.close();
    else open();
  });
  dialog.addEventListener('close', () => {
    stage.replaceChildren();
    answers = [];
    if (location.hash === '#quiz') history.replaceState(null, '', location.pathname + location.search);
  });
  if (location.hash === '#quiz') open();
  return open;
}
