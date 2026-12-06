const $ = (selector) => document.querySelector(selector)
const app = $('#app')
const panel = $('#panel')
const photos = $('#photos')
const previewBox = $('#preview')
const confirmBox = $('#confirm')

const copy = structuredClone
const undo = []
const redo = []
const fixedSections = new Set(['hero', 'contacts'])
const fixedRecords = new Set(['how', 'prices', 'quiz'])
const requiredPhoto = new Set(['masters', 'studio', 'results'])
const visibleDescriptions = new Set(['hero', 'method', 'compare', 'masters', 'prices', 'faq', 'school', 'seo'])
const photoCards = new Set(['masters', 'studio', 'results', 'promo'])
const urls = new Set(['booking', 'telegram', 'max', 'vk'])

let data
let base
let revisions = []
let auditEvents
let auditError = ''
let library = []
let email
let publishedId
let mfaEnabled = false
let confirmingFactor = false
let view = 'home'
let selected = 'hero'
let phone = false
let noticeTimer
let drag
let formState
let confirmAction
let saving = false
let conflict = false
let previewResize

const h = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')
const sec = (key) => data.sections.find((section) => section.key === key)
const icon = (name, size = 18) =>
  `<i data-lucide="${name}" width="${size}" height="${size}" aria-hidden="true"></i>`
const icons = () => window.lucide?.createIcons({ attrs: { 'stroke-width': 1.65 } })
const glyph = {
  home: 'panels-top-left',
  hero: 'panel-top',
  method: 'feather',
  how: 'list-ordered',
  compare: 'columns-2',
  safety: 'shield-check',
  masters: 'users-round',
  studio: 'images',
  results: 'gallery-horizontal',
  prices: 'tags',
  promo: 'badge-percent',
  prep: 'clipboard-list',
  faq: 'circle-help',
  school: 'graduation-cap',
  contacts: 'map-pin',
  quiz: 'list-checks',
  seo: 'search',
  history: 'history',
  audit: 'clipboard-list',
}
const navNames = {
  home: 'Страница сайта',
  masters: 'Мастера',
  prices: 'Услуги и цены',
  studio: 'Фотографии',
  results: 'До и после',
  promo: 'Акции',
  faq: 'Вопросы и ответы',
  quiz: 'Квиз',
  contacts: 'Контакты',
  seo: 'Поиск и SEO',
  history: 'История версий',
  audit: 'Журнал действий',
}
const labels = {
  title: 'Заголовок',
  description: 'Описание',
  caption: 'Над заголовком',
  button: 'Текст кнопки',
  price: 'Пробная процедура',
  year: 'В профессии с',
  rank: 'Специализация',
  phone: 'Телефон',
  email: 'Эл. почта',
  address: 'Первый филиал',
  second: 'Второй филиал',
  booking: 'Ссылка на запись',
  telegram: 'Ссылка на Telegram',
  max: 'Ссылка на MAX',
  vk: 'Ссылка на ВКонтакте',
  rate: 'Цена за минуту, ₽',
  amount: 'Сумма, ₽',
  category: 'Зона',
  options: 'Варианты ответа, каждый с новой строки',
  label: 'Название раздела',
  details: 'Все регалии, каждая с новой строки',
  steps: 'Условия акции, каждое с новой строки',
  laser: 'Описание лазерной эпиляции',
}
const toggles = {
  visible: 'Показывать раздел',
  auto: 'Открывать квиз при входе на сайт',
  myth: 'Отметить как миф',
}

const action = (id, label, glyph, cls = 'plain', attrs = '') =>
  `<button type="button" class="${cls}" data-act="${h(id)}" title="${h(label)}" aria-label="${h(label)}" ${attrs}>${glyph ? icon(glyph) : ''}${cls.includes('only') ? '' : `<span>${h(label)}</span>`}</button>`
const tiny = (id, label, glyph, cls = '', attrs = '') => action(id, label, glyph, 'only ' + cls, attrs)
const img = (path, alt = '') => `<img src="${h(path)}" alt="${h(alt)}">`
const logo = `${img('/favicon.svg')}Epil_master`
const dirty = () => !!base && JSON.stringify(data) !== JSON.stringify(base.content)
const showError = (element, message) => { element.textContent = message }

function change(apply, message) {
  undo.push(copy(data))
  if (undo.length > 40) undo.shift()
  redo.length = 0
  apply()
  render()
  if (message) notify(message)
}

function notify(message) {
  clearTimeout(noticeTimer)
  $('#notice').textContent = message
  $('#notice').classList.add('show')
  noticeTimer = setTimeout(() => $('#notice').classList.remove('show'), 4700)
}

async function request(path, payload) {
  const options = { cache: 'no-store', credentials: 'same-origin' }
  if (payload !== undefined) {
    options.method = 'POST'
    options.headers = { 'X-Epil-Admin': '1' }
    if (payload instanceof Blob) {
      options.headers['Content-Type'] = payload.type || 'application/octet-stream'
      options.body = payload
    } else {
      options.headers['Content-Type'] = 'application/json'
      options.body = JSON.stringify(payload)
    }
  }
  let response
  try {
    response = await fetch('/admin/api/' + path, options)
  } catch {
    throw new Error('Нет связи с сервером. Проверьте подключение и повторите.')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'Сервер не смог выполнить запрос. Повторите попытку.')
    error.status = response.status
    throw error
  }
  return result
}

function showLogin(message = '', hint = email) {
  const savedChanges = dirty()
  for (const dialog of [photos, panel, previewBox, confirmBox]) dialog.close()
  formState = undefined
  email = undefined
  document.body.classList.remove('menu')
  app.innerHTML = `<div class="auth"><section class="authCard" aria-labelledby="login-title">
    <div class="logo">${logo}</div>
    <h1 id="login-title">Вход в редактор</h1>
    <form id="login">
      <label>Эл. почта<input type="email" name="email" autocomplete="username" required value="${h(hint)}"></label>
      <label>Пароль<input type="password" name="password" autocomplete="current-password" required></label>
      <p class="formNote" role="status">${h(message)}${savedChanges ? ' Несохранённые правки доступны после повторного входа.' : ''}</p>
      <p class="formError" role="alert"></p>
      <button type="submit" class="solid">Войти</button>
    </form>
  </section></div>`
  const form = $('#login')
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const submit = form.querySelector('button')
    submit.disabled = true
    const err = form.querySelector('.formError')
    showError(err, '')
    try {
      const loginEmail = form.elements.email.value.trim()
      const result = await request('login', {
        email: loginEmail,
        password: form.elements.password.value,
      })
      if (result.challenge) {
        form.elements.password.value = ''
        showSecondFactor(result.challenge, loginEmail, savedChanges)
        return
      }
      await loadState(savedChanges)
    } catch (error) {
      showError(err, error.message)
      form.elements.password.value = ''
      form.elements.password.focus()
    } finally {
      submit.disabled = false
    }
  })
  form.elements[hint ? 'password' : 'email'].focus()
}

function showSecondFactor(challenge, loginEmail, savedChanges) {
  app.innerHTML = `<div class="auth"><section class="authCard" aria-labelledby="factor-title">
    <div class="logo">${logo}</div>
    <h1 id="factor-title">Код входа</h1>
    <form id="factorForm">
      <label>Код из приложения или резервный код<input name="code" autocomplete="one-time-code" maxlength="32" required></label>
      <p class="formError" role="alert"></p>
      <button class="solid" type="submit">Подтвердить вход</button>
      <button type="button" class="plain">Назад к паролю</button>
    </form>
  </section></div>`
  const form = $('#factorForm')
  form.querySelector('button[type=button]').onclick = () => showLogin('', loginEmail)
  form.elements.code.focus()
  form.onsubmit = async event => {
    event.preventDefault()
    const submit = form.querySelector('[type=submit]')
    submit.disabled = true
    try {
      await request('login-factor', {challenge, code: form.elements.code.value.trim()})
      await loadState(savedChanges)
    } catch (error) {
      if (error.status === 401) showLogin(error.message, loginEmail)
      else showError(form.querySelector('.formError'), error.message)
    } finally {
      submit.disabled = false
    }
  }
}

async function loadState(keepChanges = false) {
  const state = await request('state')
  if (!state.revisions?.length) throw new Error('Не найдена первая версия сайта.')
  email = state.email
  revisions = state.revisions
  library = state.library
  publishedId = state.publishedId
  mfaEnabled = state.mfaEnabled === true
  if (keepChanges && dirty()) {
    conflict = revisions[0].id !== base.id
  } else {
    base = revisions[0]
    data = copy(base.content)
    conflict = false
    undo.length = 0
    redo.length = 0
  }
  render()
}

function handleExpired(error) {
  if (error.status !== 401) return false
  showLogin('Сеанс завершён. Войдите снова.')
  return true
}

function nav(keys) {
  return keys.map((key) => action('nav:' + key, navNames[key], glyph[key], view === key ? 'active' : '',
    view === key ? 'aria-current="page"' : '')).join('')
}

function sidebar() {
  return `<aside><button type="button" class="logo" data-act="nav:home">${logo}</button>
    ${tiny('menu', 'Закрыть меню', 'x', 'mobile')}
    <nav aria-label="Редактор сайта">
      <p class="micro">Содержание</p>${nav(['home', 'masters', 'prices', 'studio', 'results', 'promo', 'faq'])}
      <p class="micro">Настройки</p>${nav(['quiz', 'contacts', 'seo', 'history', 'audit'])}
      ${action('factor', 'Двухфакторный вход', 'shield-check', '')}
    </nav>
    <div class="identity">
      <div class="accountLabel"><small>Владелец</small><span title="${h(email)}">${h(email)}</span></div>
      <div class="accountTools">${tiny('account', 'Изменить почту или пароль', 'settings')}${tiny('logout', 'Выйти', 'log-out')}</div>
    </div>
  </aside><div class="veil" data-act="menu"></div>`
}

function top() {
  const changed = dirty()
  const status = saving ? 'Сохранение…' : changed ? 'Есть изменения' : base.id === publishedId ? 'Опубликовано' : 'Черновик сохранён'
  return `<header>${tiny('menu', 'Открыть меню', 'menu', 'mobile')}<b class="brandLabel">Редактор сайта</b>
    <div class="status" role="status" title="${status}">${icon(changed ? 'pencil-line' : 'circle-check', 16)}<span>${status}</span></div>
    <div class="tools">${tiny('undo', 'Отменить изменение', 'undo-2', '', undo.length ? '' : 'disabled')}${tiny('redo', 'Повторить изменение', 'redo-2', '', redo.length ? '' : 'disabled')}</div>
    ${action('preview', 'Просмотр', 'eye', 'outline see')}
    ${action('save', 'Сохранить черновик', 'save', 'outline save', !changed || saving || conflict ? 'disabled' : '')}
    ${action('publish', 'Опубликовать', 'arrow-up-right', 'solid publish', saving || conflict || (!changed && base.id === publishedId) ? 'disabled' : '')}
  </header>`
}

function heading(title, buttons = '', subtitle = '') {
  return `<div class="heading"><div><h1>${h(title)}</h1>${subtitle ? `<p>${h(subtitle)}</p>` : ''}</div>${buttons}</div>`
}

function rows() {
  return data.sections.map((section) => {
    const { key, label, visible, items } = section
    const fixed = fixedSections.has(key)
    return `<div class="row ${visible ? '' : 'hiddenRow'} ${key === selected ? 'selected' : ''}" data-key="${h(key)}" draggable="${!fixed}">
      ${fixed ? `<span class="grip pinned" title="Закреплённый раздел">${icon('lock-keyhole', 14)}</span>`
        : `<button type="button" class="grip" data-act="move:${h(key)}" aria-label="Переместить ${h(label)}" title="Перетащить или выбрать позицию">${icon('grip-vertical', 16)}</button>`}
      <button type="button" data-act="select:${h(key)}" class="rowname">${icon(glyph[key] || 'type', 19)}<span>${h(label)}</span>${items ? `<small>${items.length}</small>` : ''}</button>
      ${fixed ? '<span class="rowPlaceholder"></span>' : tiny('visibility:' + key, visible ? 'Скрыть раздел' : 'Показать раздел', visible ? 'eye' : 'eye-off', 'visibility', `aria-pressed="${visible}"`)}
      ${tiny('edit:' + key, 'Редактировать ' + label, 'pencil')}
      ${fixed ? '<span class="rowPlaceholder"></span>' : tiny('move:' + key, 'Действия с разделом', 'ellipsis')}
    </div>`
  }).join('')
}

function devices() {
  return `<div class="devices" aria-label="Размер предпросмотра">
    ${tiny('desktop', 'Компьютер', 'monitor', phone ? '' : 'on', `aria-pressed="${!phone}"`)}
    ${tiny('phone', 'Телефон', 'smartphone', phone ? 'on' : '', `aria-pressed="${phone}"`)}
  </div>`
}
function ribbon() {
  return `<svg class="ribbon" viewBox="0 0 600 400" preserveAspectRatio="none" aria-hidden="true">${Array.from({ length: 52 }, (_, i) => `<path d="M${480 - i * 4} -30 C ${720 - i * 3} ${180 - i * 2} ${170 + i * 7} ${190 + i * 2} ${460 + i * 2} 440" fill="none" stroke="#35694f" stroke-opacity=".47" stroke-width=".8"/>`).join('')}</svg>`
}
function mini(s) {
  const { key, title, description, items } = s
  const pieces = title.trim().split(/\s+/),
    last = pieces.pop()
  let rest = ''
  if (key === 'hero')
    return `<div class="stage heroMini">${ribbon()}<div class="bar">${img('/favicon.svg')}Epil_master <span>Метод　 Мастера　 Цены</span></div>
 <div class="eyeline">●　${h(s.caption)}</div><h2>${h(pieces.join(' '))} <em>${h(last)}</em></h2><p>${h(description)}</p>
 <div class="minibtn">${h(s.button)}　↗</div><b class="price">${h(s.price)}</b></div>`
  if (s.photo) rest += img(s.photo)
  if (items?.length) {
    const shown = items.slice(0, 3)
    if (['studio', 'results', 'masters', 'promo'].includes(key))
      rest += `<div class="miniPhotos">${shown.map((it) => `<div>${it.photo ? img(it.photo, it.title) : ''}<b>${h(it.title)}</b>${it.rank ? `<small>${h(it.rank)}</small>` : ''}</div>`).join('')}</div>`
    else
      rest += shown
        .map(
          (it) =>
            `<div class="miniItem">${it.branch ? `<small>${h([it.branch, it.rank, it.device].filter(Boolean).join(' · '))}</small>` : ''}<b>${h(it.title)} ${it.rate ? ' · ' + h(it.rate) + ' ₽/мин' : ''}</b></div>`,
        )
        .join('')
  }
  if (key === 'contacts')
    rest += `<p>${[s.address, s.second, s.phone, s.email, s.booking].map(h).join('<br>')}</p>`
  return `<div class="stage ${['results', 'how', 'school', 'contacts'].includes(key) ? 'deep' : ''}"><div class="eyeline">●　${h(s.label)}</div><h2>${h(title)}</h2><p>${h(description)}</p>${rest}</div>`
}
function homeView() {
  const section = sec(selected) || data.sections[0]
  const masters = sec('masters')?.items ?? []
  return heading('Главная страница', action('add', 'Добавить раздел', 'plus', 'outline add',
    data.sections.length >= 60 ? 'disabled' : '')) +
    `<div class="split">
      <section><div class="line"><h3>Разделы <small>${data.sections.length}</small></h3><span class="hint">${icon('grip-vertical', 14)} Перетащите для сортировки</span></div>
        <div class="rows">${rows()}</div>
      </section>
      <div class="sticky"><section class="preview">
        <div class="line"><h3>Обзор раздела</h3>${action('preview', 'Смотреть сайт', 'arrow-up-right', 'link')}</div>
        <div class="frame"><div class="mini">${mini(section)}</div></div>
        <div class="previewfoot"><div><small>${section.visible ? 'На странице' : 'Скрыт'}</small><strong>${h(section.label)}</strong></div>
          ${action('edit:' + section.key, 'Изменить', 'pencil', 'outline')}</div>
      </section>
      <div class="strip line"><h3>Мастера <small>${masters.length}</small></h3>${action('nav:masters', 'Все мастера', 'arrow-up-right', 'link')}</div>
      <div class="faces">${masters.slice(0, 6).map((master, index) =>
        `<button type="button" data-act="item:masters:${index}" title="${h(master.title)}" aria-label="${h(master.title)}">${master.photo ? img(master.photo) : h(master.title)}</button>`).join('')}</div>
      </div>
    </div>`
}

const money = (value) => Number(value).toLocaleString('ru-RU') + ' ₽'
function catalog(key) {
  const section = sec(key) ?? data[key]
  if (!section) return heading('Раздел недоступен')
  const name = navNames[key] || section.label
  const settings = action('edit:' + key, section.items ? 'Настройки раздела' : 'Изменить', 'pencil', 'outline')
  if (!section.items) {
    return heading(name, settings) +
      `<div class="fields">${Object.entries(section)
        .filter(([field, value]) => labels[field] && value)
        .map(([field, value]) => `<div><small>${labels[field]}</small><b>${h(value)}</b></div>`).join('')}</div>`
  }

  const cards = photoCards.has(key)
  const fixed = fixedRecords.has(key)
  const addLabel = {
    masters: 'Добавить мастера',
    studio: 'Добавить фото',
    results: 'Добавить работу',
    promo: 'Добавить акцию',
    faq: 'Добавить вопрос',
    safety: 'Добавить правило',
    prep: 'Добавить совет',
  }[key]
  const add = fixed ? '' : action('item:' + key + ':new', addLabel, 'plus', 'solid',
    section.items.length >= 150 ? 'disabled' : '')
  const status = section.visible === false ? 'Раздел скрыт на сайте' : ''
  const subtitle = key === 'quiz' ? section.title : status
  return heading(name, `<div class="headingActions">${settings}${add}</div>`, subtitle) +
    `<div class="${cards ? 'cards' : 'rows catalog'}">${section.items.map((item, index) => {
      const identifier = key + ':' + index
      const descriptor = key === 'prices' ? [item.branch, item.rank, item.device].filter(Boolean).join(' · ')
        : item.rank || item.category || item.description || item.options
      const price = item.rate ? money(item.rate) + '/мин' : item.amount ? money(item.amount) : ''
      return `<article>
        <button type="button" class="record" data-act="item:${identifier}">
          ${cards ? (item.photo ? img(item.photo) : `<span class="recordPlaceholder">${icon('image-plus', 36)}</span>`)
            : `<small>${String(index + 1).padStart(2, '0')}</small>`}
          <div><strong>${h(item.title)}</strong>${descriptor ? `<small>${h(descriptor)}</small>` : ''}</div>
          ${price ? `<b>${h(price)}</b>` : ''}${cards ? '' : icon('pencil', 17)}
        </button>
        ${fixed ? '' : `<div class="recordTools">
          ${tiny('record-up:' + identifier, 'Переместить выше', 'arrow-up', '', index === 0 ? 'disabled' : '')}
          ${tiny('record-down:' + identifier, 'Переместить ниже', 'arrow-down', '', index === section.items.length - 1 ? 'disabled' : '')}
          ${cards ? tiny('item:' + identifier, 'Редактировать запись', 'pencil', 'editRecord') : ''}
          ${tiny('remove:' + identifier, 'Удалить запись', 'trash-2', 'trash')}
        </div>`}
      </article>`
    }).join('') || '<p class="empty">Здесь пока нет записей.</p>'}</div>`
}

const stamp = (revision) => new Date(revision.createdAt).toLocaleString('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

function historyView() {
  return heading('История версий') +
    `<div class="rows history">${revisions.map((revision, index) => `<div class="line">
      <div><b>${revision.id === publishedId ? 'На сайте' : revision.published ? 'Публикация' : 'Черновик'} №${h(revision.id)}</b>
        <small>${h(stamp(revision))}</small></div>
      <div class="revisionTools">${tiny('inspect:' + index, 'Просмотреть версию', 'eye')}
        ${action('restore:' + index, 'Восстановить', 'rotate-ccw', 'outline')}</div>
    </div>`).join('')}</div>`
}

function auditView() {
  const labels = {
    login_ok: 'Вход в админку',
    login_denied: 'Неудачная попытка входа',
    password_changed: 'Пароль изменён',
    published: 'Версия опубликована',
  }
  const title = heading('Журнал действий', action('refresh-audit', 'Обновить', 'refresh-cw', 'outline'),
    'Последние 100 событий за 90 дней. Время Тюмени.')
  if (auditError) return title + `<p class="formError" role="alert">${h(auditError)}</p>`
  if (auditEvents === undefined) return title + '<p role="status">Загружаем журнал…</p>'
  if (!auditEvents.length) return title + '<p>Записей пока нет.</p>'
  return title + `<div class="rows history">${auditEvents.map(event => {
    const time = new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Asia/Yekaterinburg', dateStyle: 'medium', timeStyle: 'medium',
    }).format(event.created)
    return `<div class="line"><div><b>${h(labels[event.kind] ?? 'Событие')}${event.kind === 'published' ? ' №' + h(event.revision) : ''}</b>
      <small>${h(time)}</small></div></div>`
  }).join('')}</div>`
}

async function loadAudit() {
  auditEvents = undefined
  auditError = ''
  render()
  try {
    const data = await request('audit')
    if (view === 'audit' && email) {
      auditEvents = data.events
      render()
    }
  } catch (error) {
    if (view === 'audit' && !handleExpired(error)) {
      auditError = error.message
      render()
    }
  }
}

function render() {
  if (!email || !data) return
  const content = view === 'home' ? homeView() : view === 'history' ? historyView()
    : view === 'audit' ? auditView() : catalog(view)
  app.innerHTML = `${sidebar()}<main>${top()}<div class="workspace">
    ${conflict ? `<div class="conflict" role="status"><p>На сервере появилась более новая версия. Текущие правки можно просмотреть. Для сохранения откройте актуальную версию.</p>
      ${action('reload', 'Открыть актуальную версию', 'rotate-ccw', 'outline')}</div>` : ''}
    ${content}</div></main>`
  document.body.classList.remove('menu')
  icons()
}

function openModal(element, html) {
  element.innerHTML = html
  icons()
  if (!element.open) element.showModal()
  element.scrollTop = 0
}

function cap(element, title) {
  return `<div class="cap"><h2 id="${element.id}-title">${h(title)}</h2>${tiny('close', 'Закрыть', 'x')}</div>`
}

function confirmIt(title, message, label, apply) {
  confirmAction = apply
  openModal(confirmBox, cap(confirmBox, title) +
    `<p class="explain">${h(message)}</p><footer>${action('close', 'Отмена', null, 'plain', 'autofocus')}${action('ok', label, null, 'solid')}</footer>`)
}

function field(key, value, { label = labels[key], required = false } = {}) {
  if (key === 'photo') return `<div class="photoField">${value ? img(value) : ''}<div>
    ${action('pick', value ? 'Заменить фото' : required ? 'Выбрать фото (обязательно)' : 'Выбрать фото', 'image-plus', 'outline')}
    ${value && !required ? action('unpick', 'Убрать фото', 'x', 'link') : ''}
  </div></div>`
  if (toggles[key]) {
    return `<label class="toggle"><input type="checkbox" name="${key}" ${value ? 'checked' : ''}>${toggles[key]}</label>`
  }
  const attrs = `name="${key}" ${required ? 'required' : ''}`
  if (key === 'category') {
    return `<label>${label}<select ${attrs}>${['Лицо', 'Тело'].map((option) =>
      `<option ${value === option ? 'selected' : ''}>${option}</option>`).join('')}</select></label>`
  }
  if (['description', 'options', 'details', 'steps', 'laser'].includes(key)) {
    return `<label>${h(label)}<textarea ${attrs} maxlength="8000" rows="${key === 'options' ? 7 : 4}">${h(value)}</textarea></label>`
  }
  let format = 'maxlength="8000"'
  if (key === 'rate' || key === 'amount') format = 'inputmode="numeric" pattern="[1-9][0-9]{0,5}" maxlength="6" title="Целое число от 1 до 999 999"'
  if (key === 'email') format = 'type="email"'
  if (key === 'phone') format = 'type="tel"'
  if (urls.has(key)) format = 'type="url" pattern="https://.+" title="Ссылка должна начинаться с https://"'
  return `<label>${h(label)}<input ${attrs} ${format} value="${h(value)}"></label>`
}

const recordTypes = {
  masters: { title: '', photo: '', rank: '', year: '', description: '', details: '' },
  studio: { title: '', photo: '' },
  results: { title: '', photo: '', category: 'Лицо' },
  promo: { title: '', description: '', steps: '', photo: '' },
  faq: { title: '', description: '', myth: false },
  safety: { title: '', description: '' },
  prep: { title: '', description: '' },
}

function editorFields(key, item, value, custom) {
  if (key === 'prices' && item) {
    return [...(value.id.startsWith('wax') ? ['title'] : []), value.rate === undefined ? 'amount' : 'rate']
  }
  if (item) return Object.keys(recordTypes[key] || value).filter((name) => labels[name] || toggles[name] || name === 'photo')
  return Object.keys(value).filter((name) =>
    (labels[name] || toggles[name] || name === 'photo') &&
    (name !== 'label' || custom) &&
    (name !== 'description' || custom || visibleDescriptions.has(key)) &&
    (name !== 'visible' || !fixedSections.has(key)),
  )
}

function edit(key, index) {
  const section = sec(key) ?? data[key]
  const item = index !== undefined
  const newItem = index === 'new'
  if (newItem && (!recordTypes[key] || section.items.length >= 150)) return
  const custom = key === 'new' || key.startsWith('text-')
  const original = key === 'new' || newItem ? undefined : item ? section?.items[index] : section
  const value = copy(key === 'new'
    ? { key: 'text-' + crypto.randomUUID(), label: 'Новый раздел', title: '', description: '', photo: '', visible: true }
    : newItem ? recordTypes[key] : original)
  if (!value) return

  const name = key === 'new' ? 'Новый раздел' : item ? newItem ? 'Новая запись' : value.title : section.label || navNames[key]
  const titleLabel = item ? {
    masters: 'Имя и фамилия', faq: 'Вопрос', quiz: 'Вопрос', studio: 'Подпись к фото', results: 'Подпись к фото', prices: 'Услуга',
  }[key] : undefined
  const descriptionLabel = item && { faq: 'Ответ', masters: 'Кратко о мастере, каждый пункт с новой строки' }[key]
  const mandatory = new Set(['title', 'label', 'options', 'amount', 'rate', 'phone', 'email', ...urls])
  if ((item && ['faq', 'safety', 'prep', 'how'].includes(key)) || key === 'seo') mandatory.add('description')
  if (key === 'hero') for (const name of ['caption', 'button', 'price']) mandatory.add(name)
  if (key === 'contacts') for (const name of ['address', 'second']) mandatory.add(name)
  if (item && requiredPhoto.has(key)) mandatory.add('photo')
  const allowedFields = editorFields(key, item, value, custom)
  const fields = allowedFields.map((name) => field(name, value[name], {
    label: name === 'title' && titleLabel ? titleLabel
      : name === 'description' && descriptionLabel ? descriptionLabel : labels[name],
    required: mandatory.has(name),
  })).join('')
  formState = { value, needsPhoto: mandatory.has('photo') }
  openModal(panel, cap(panel, name) + `
    <form id="editForm"><div class="formBody">${fields}
      ${!item && section?.items ? action('content:' + key, 'Записи раздела (' + section.items.length + ')', 'list', 'outline') : ''}
      ${key === 'quiz' && item ? '<small>Сохраняйте порядок вариантов. От него зависит рекомендация.</small>' : ''}
      <p class="formError" role="alert"></p>
    </div><footer>${action('close', 'Отмена')}<button class="solid" type="submit">Применить</button></footer></form>`)
  const form = $('#editForm')
  const error = form.querySelector('.formError')
  form.addEventListener('input', ({ target }) => {
    target.setCustomValidity?.('')
    showError(error, '')
  })
  form.onsubmit = (event) => {
    event.preventDefault()
    const edited = copy(value)
    for (const element of form.elements) {
      if (!element.name) continue
      edited[element.name] = element.type === 'checkbox' ? element.checked : element.value.trim()
      if (mandatory.has(element.name) && !edited[element.name]) {
        element.setCustomValidity('Заполните поле')
        element.reportValidity()
        return
      }
    }
    if (formState.needsPhoto && !edited.photo) {
      showError(error, 'Выберите фотографию.')
      form.querySelector('[data-act="pick"]').focus()
      return
    }
    if (key === 'quiz' && item) {
      const options = edited.options.split('\n').map((option) => option.trim())
      if (options.length !== section.items[index].options.split('\n').length || options.some((option) => !option)) {
        const input = form.elements.options
        input.setCustomValidity('Сохраните количество вариантов. Каждый вариант должен занимать одну строку.')
        input.reportValidity()
        return
      }
      edited.options = options.join('\n')
    }
    panel.close()
    if (JSON.stringify(original) === JSON.stringify(edited)) return
    change(() => {
      if (key === 'new') {
        data.sections.splice(data.sections.length - 1, 0, edited)
        selected = edited.key
      } else if (item) {
        if (newItem) section.items.push(edited)
        else section.items[index] = edited
      } else if (section.key) {
        data.sections[data.sections.indexOf(section)] = edited
        selected = key
      } else {
        data[key] = edited
      }
    }, 'Изменения применены к черновику')
  }
}
function refreshPhoto(url) {
  if (!formState || !panel.open) return
  formState.value.photo = url
  panel.querySelector('.photoField').outerHTML = field('photo', url, { required: formState.needsPhoto })
  showError(panel.querySelector('.formError'), '')
  icons()
  photos.close()
  panel.querySelector('[data-act="pick"]').focus()
}

function photoPicker() {
  const state = formState
  state.photoOptions = [...library]
  openModal(photos, cap(photos, 'Выберите фотографию') +
    `<label class="upload">${icon('upload-cloud')} <span>Загрузить с устройства</span>
      <input type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-formats"></label>
    <p class="explain" id="photo-formats">JPG, PNG или WebP · до 12 МБ</p>
    <p class="formError photoError" role="alert"></p>
    <div class="library">${state.photoOptions.map((path, index) => `<button type="button" data-act="choose:${index}" aria-label="Фото ${index + 1}">${img(path)}</button>`).join('')}</div>`)
  const input = photos.querySelector('input')
  const error = photos.querySelector('.formError')
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    if (file.size > 12 * 1024 * 1024) {
      showError(error, 'Выберите изображение до 12 МБ.')
      input.value = ''
      return
    }
    input.disabled = true
    showError(error, '')
    const hint = $('#photo-formats')
    hint.textContent = 'Загружаем фотографию…'
    try {
      const { url } = await request('photo', file)
      if (!library.includes(url)) library.unshift(url)
      if (formState === state && photos.open && photos.contains(input)) refreshPhoto(url)
    } catch (failure) {
      if (!handleExpired(failure)) showError(error, failure.message)
    } finally {
      input.disabled = false
      input.value = ''
      hint.textContent = 'JPG, PNG или WebP · до 12 МБ'
    }
  }
}

function move(key, position) {
  if (fixedSections.has(key)) return
  const section = sec(key)
  const from = data.sections.indexOf(section)
  const to = Math.max(1, Math.min(data.sections.length - 2, position))
  if (from < 1 || from === to) return
  change(() => {
    data.sections.splice(from, 1)
    data.sections.splice(to, 0, section)
  }, 'Порядок разделов изменён')
}

function choosePosition(key) {
  if (fixedSections.has(key)) return
  const section = sec(key)
  openModal(panel, cap(panel, section.label) +
    `<div class="formBody"><label>Позиция на странице<select id="order">
      ${data.sections.slice(1, -1).map((other, index) =>
        `<option value="${index + 1}" ${other === section ? 'selected' : ''}>${index + 2}. ${h(other.label)}</option>`).join('')}
    </select></label>
    ${action('place:' + key, 'Переместить', 'arrow-up-down', 'solid')}
    ${key.startsWith('text-') ? action('delete:' + key, 'Удалить раздел', 'trash-2', 'danger') : ''}</div>`)
}

function moveRecord(key, index, delta) {
  if (fixedRecords.has(key)) return
  const items = sec(key).items
  const to = index + delta
  if (to < 0 || to >= items.length) return
  const [record] = items.slice(index, index + 1)
  change(() => {
    items.splice(index, 1)
    items.splice(to, 0, record)
  }, 'Порядок записей изменён')
  const direction = delta < 0 ? 'up' : 'down'
  const control = $(`[data-act="record-${direction}:${key}:${to}"]:not(:disabled)`) ?? $(`[data-act="item:${key}:${to}"]`)
  control.focus({ preventScroll: true })
}

async function preview(content = data) {
  openModal(previewBox, cap(previewBox, 'Предпросмотр сайта') +
    `<div class="viewtools"><small>Размер экрана</small><div class="deviceSlot">${devices()}</div></div>
      <div class="fullPreview ${phone ? 'phone' : ''}">
        <p class="previewMessage" role="status">Готовим страницу…</p>
        <iframe title="Предпросмотр сайта Epil_master" referrerpolicy="no-referrer" sandbox="allow-same-origin" hidden></iframe>
      </div>`)
  const frame = previewBox.querySelector('iframe')
  const viewport = frame.parentElement
  previewResize?.disconnect()
  previewResize = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = viewport
    if (!clientWidth || !clientHeight) return
    const width = phone ? 390 : Math.max(1280, clientWidth)
    const scale = clientWidth / width
    frame.style.width = width + 'px'
    frame.style.height = clientHeight / scale + 'px'
    frame.style.transform = `scale(${scale})`
  })
  previewResize.observe(viewport)
  const status = previewBox.querySelector('.previewMessage')
  try {
    const result = await request('preview', { content })
    if (!previewBox.open || !previewBox.contains(frame)) return
    frame.srcdoc = result.html
    frame.hidden = false
    status.hidden = true
  } catch (error) {
    if (!handleExpired(error)) showError(status, error.message)
  }
}

async function save(published) {
  if (saving || conflict) return
  saving = true
  const content = copy(data)
  render()
  try {
    const revision = await request('save', { content, base: base.id, published })
    base = revision
    revisions = [revision, ...revisions].slice(0, 15)
    if (published) publishedId = revision.id
    notify(published ? 'Изменения опубликованы на сайте' : 'Черновик сохранён')
  } catch (error) {
    if (handleExpired(error)) return
    if (error.status === 409) {
      conflict = true
      try {
        await loadState(true)
      } catch (failure) {
        if (handleExpired(failure)) return
      }
    }
    notify(error.message)
  } finally {
    saving = false
    render()
  }
}

function reloadState() {
  confirmIt('Открыть актуальную версию?', 'Несохранённые правки в этом окне будут сброшены.', 'Открыть версию', async () => {
    try {
      await loadState()
      notify('Актуальная версия открыта')
    } catch (error) {
      if (!handleExpired(error)) notify(error.message)
    }
  })
}

function account() {
  openModal(panel, cap(panel, 'Почта и пароль') +
    `<form id="accountForm"><div class="formBody">
      <label>Эл. почта<input type="email" name="email" autocomplete="username" required value="${h(email)}"></label>
      <label>Текущий пароль<input type="password" name="currentPassword" autocomplete="current-password" required></label>
      <label>Новый пароль<input type="password" name="password" autocomplete="new-password" minlength="14" maxlength="128" aria-describedby="password-length" required>
        <small id="password-length">Не менее 14 символов</small></label>
      ${mfaEnabled ? '<label>Код из приложения или резервный код<input name="code" autocomplete="one-time-code" maxlength="32" required></label>' : ''}
      <p class="formNote">После сохранения войдите с новыми данными.</p>
      <p class="formError" role="alert"></p>
      </div><footer>${action('close', 'Отмена')}<button class="solid" type="submit">Сохранить и выйти</button></footer></form>`)
  const form = $('#accountForm')
  form.onsubmit = async (event) => {
    event.preventDefault()
    const submit = form.querySelector('button[type="submit"]')
    const error = form.querySelector('.formError')
    const updatedEmail = form.elements.email.value.trim()
    submit.disabled = true
    showError(error, '')
    try {
      await request('account', {
        email: updatedEmail,
        currentPassword: form.elements.currentPassword.value,
        password: form.elements.password.value,
        code: form.elements.code?.value.trim(),
      })
      showLogin('Данные для входа обновлены.', updatedEmail)
    } catch (failure) {
      if (!handleExpired(failure)) showError(error, failure.message)
    } finally {
      submit.disabled = false
      form.elements.currentPassword.value = ''
    }
  }
}

function setupFactor() {
  const heading = mfaEnabled ? 'Заменить приложение' : 'Подключить второй фактор'
  openModal(panel, cap(panel, 'Двухфакторный вход') + `<form id="factorSetup">
    <div class="formBody">
      <p>${mfaEnabled ? 'Двухфакторный вход включён.' : 'Подключите приложение-аутентификатор. При входе понадобится пароль и одноразовый код.'}</p>
      <label>Текущий пароль<input name="password" type="password" autocomplete="current-password" required></label>
      ${mfaEnabled ? '<label>Текущий код или резервный код<input name="code" maxlength="32" required></label>' : ''}
      <p class="formError" role="alert"></p>
    </div><footer>${action('close', 'Отмена')}<button class="solid" type="submit">${heading}</button></footer>
  </form>`)
  const form = $('#factorSetup')
  form.onsubmit = async event => {
    event.preventDefault()
    const submit = form.querySelector('[type=submit]')
    submit.disabled = true
    try {
      const setup = await request('mfa/setup', {currentPassword:form.elements.password.value, currentCode:form.elements.code?.value.trim()})
      if (!panel.open || !panel.contains(form)) return
      confirmFactor(setup)
    } catch (error) {
      if (!handleExpired(error)) showError(form.querySelector('.formError'), error.message)
    } finally {
      submit.disabled = false
      form.elements.password.value = ''
    }
  }
}

function confirmFactor(setup) {
  openModal(panel, cap(panel, 'Добавьте сайт в приложение') + `<form id="factorConfirm">
    <div class="formBody">
      <p>Отсканируйте QR-код приложением-аутентификатором или введите ключ вручную. Затем введите код из приложения.</p>
      <img class="factorQr" alt="QR-код для настройки входа" src="${h(setup.qr)}">
      <details><summary>Показать ключ для ручного ввода</summary><code>${h(setup.secret)}</code></details>
      <label>Шестизначный код<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>
      <p class="formError" role="alert"></p>
    </div><footer>${action('close', 'Отмена')}<button class="solid" type="submit">Включить</button></footer>
  </form>`)
  const form = $('#factorConfirm')
  form.onsubmit = async event => {
    event.preventDefault()
    const submit = form.querySelector('[type=submit]')
    submit.disabled = true
    confirmingFactor = true
    for (const close of panel.querySelectorAll('[data-act=close]')) close.disabled = true
    try {
      const {recoveryCodes} = await request('mfa/confirm', {code:form.elements.code.value})
      mfaEnabled = true
      openModal(panel, cap(panel, 'Второй фактор включён') + `<div class="formBody">
        <p>Сохраните эти резервные коды в менеджере паролей. Каждый работает один раз. После закрытия окна список будет недоступен.</p>
        <ul class="factorCodes">${recoveryCodes.map(code=>`<li><code>${h(code)}</code></li>`).join('')}</ul>
      </div><footer>${action('close', 'Готово', null, 'solid')}</footer>`)
    } catch (error) {
      if (!handleExpired(error)) showError(form.querySelector('.formError'), error.message)
    } finally {
      confirmingFactor = false
      submit.disabled = false
      for (const close of panel.querySelectorAll('[data-act=close]')) close.disabled = false
    }
  }
}

panel.addEventListener('cancel', event => {
  if (confirmingFactor) event.preventDefault()
})
panel.addEventListener('close', () => {
  if (!panel.open && panel.querySelector('#factorSetup, #factorConfirm, .factorCodes')) panel.replaceChildren()
})

async function logout() {
  try {
    await request('logout', {})
  } catch (error) {
    if (error.status !== 401) {
      notify(error.message)
      return
    }
  }
  const lastEmail = email
  data = undefined
  base = undefined
  revisions = []
  library = []
  view = 'home'
  selected = 'hero'
  undo.length = 0
  redo.length = 0
  showLogin('', lastEmail)
}

function navigate(key) {
  view = key
  if (view === 'audit') void loadAudit()
  else render()
  window.scrollTo(0, 0)
}

document.addEventListener('click', (event) => {
  const element = event.target.closest('[data-act]')
  if (!element || element.disabled) return
  const [command, key, index] = element.dataset.act.split(':')
  switch (command) {
    case 'menu':
      document.body.classList.toggle('menu')
      if (document.body.classList.contains('menu')) $('aside .mobile').focus()
      else $('header .mobile').focus()
      break
    case 'nav':
      navigate(key)
      break
    case 'refresh-audit':
      void loadAudit()
      break
    case 'select':
      selected = key
      if (innerWidth < 1000) edit(key)
      else {
        render()
        $('[data-act="select:' + key + '"]').focus({ preventScroll: true })
      }
      break
    case 'edit':
      edit(key)
      break
    case 'item':
      edit(key, index)
      break
    case 'content': {
      const form = $('#editForm')
      const changed = [...form.elements].some((input) =>
        input.name && (input.type === 'checkbox' ? input.checked : input.value) !== formState.value[input.name])
      if (changed) {
        form.requestSubmit()
        if (panel.open) break
      }
      panel.close()
      navigate(key)
      break
    }
    case 'add':
      if (data.sections.length < 60) edit('new')
      break
    case 'visibility': {
      if (!fixedSections.has(key)) {
        const section = sec(key)
        change(() => { section.visible = !section.visible })
        $('[data-act="visibility:' + key + '"]').focus({ preventScroll: true })
      }
      break
    }
    case 'desktop':
    case 'phone':
      phone = command === 'phone'
      previewBox.querySelector('.fullPreview').classList.toggle('phone', phone)
      previewBox.querySelector('.deviceSlot').innerHTML = devices()
      icons()
      previewBox.querySelector(`[data-act="${command}"]`).focus({ preventScroll: true })
      break
    case 'preview':
      preview()
      break
    case 'pick':
      photoPicker()
      break
    case 'choose':
      refreshPhoto(formState.photoOptions[key])
      break
    case 'unpick':
      refreshPhoto('')
      break
    case 'move':
      choosePosition(key)
      break
    case 'place':
      move(key, Number($('#order').value))
      panel.close()
      break
    case 'delete':
      if (!key.startsWith('text-')) break
      confirmIt('Удалить раздел?', sec(key).label + ' исчезнет из черновика.', 'Удалить', () => {
        panel.close()
        change(() => {
          data.sections = data.sections.filter((section) => section.key !== key)
          if (selected === key) selected = 'hero'
        })
      })
      break
    case 'record-up':
    case 'record-down':
      moveRecord(key, Number(index), command === 'record-up' ? -1 : 1)
      break
    case 'remove':
      if (fixedRecords.has(key)) break
      confirmIt('Удалить запись?', sec(key).items[index].title + ' исчезнет из этого раздела.', 'Удалить',
        () => change(() => sec(key).items.splice(Number(index), 1)))
      break
    case 'save':
      save(false)
      break
    case 'publish':
      confirmIt('Опубликовать изменения?', 'После публикации посетители увидят эту версию сайта.', 'Опубликовать', () => save(true))
      break
    case 'inspect':
      preview(revisions[key].content)
      break
    case 'restore':
      confirmIt('Вернуть версию №' + revisions[key].id + '?', 'Содержимое этой версии заменит текущий черновик в редакторе.', 'Восстановить', () => {
        change(() => { data = copy(revisions[key].content) })
        navigate('home')
      })
      break
    case 'reload':
      reloadState()
      break
    case 'account':
      account()
      break
    case 'factor':
      setupFactor()
      break
    case 'logout':
      if (dirty()) confirmIt('Выйти из редактора?', 'Несохранённые правки будут сброшены.', 'Выйти', logout)
      else logout()
      break
    case 'ok': {
      const apply = confirmAction
      confirmAction = undefined
      confirmBox.close()
      apply?.()
      break
    }
    case 'close':
      element.closest('dialog').close()
      break
    case 'undo':
    case 'redo': {
      const [from, to] = command === 'undo' ? [undo, redo] : [redo, undo]
      if (!from.length) break
      to.push(copy(data))
      data = from.pop()
      render()
      break
    }
    case 'retry':
      start()
      break
  }
})

app.addEventListener('dragstart', (event) => {
  const row = event.target.closest('[data-key]')
  if (!row?.draggable) return
  drag = row.dataset.key
  event.dataTransfer.setData('text/plain', drag)
  event.dataTransfer.effectAllowed = 'move'
})
app.addEventListener('dragover', (event) => {
  const row = event.target.closest('[data-key]')
  if (!row || !drag) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  row.classList.add('over')
})
app.addEventListener('dragleave', (event) => event.target.closest('[data-key]')?.classList.remove('over'))
app.addEventListener('drop', (event) => {
  const row = event.target.closest('[data-key]')
  if (!row || !drag) return
  event.preventDefault()
  row.classList.remove('over')
  move(drag, data.sections.indexOf(sec(row.dataset.key)))
  drag = undefined
})
app.addEventListener('dragend', () => {
  drag = undefined
  document.querySelectorAll('.over').forEach((row) => row.classList.remove('over'))
})
previewBox.addEventListener('close', () => {
  if (previewBox.open) return
  previewResize?.disconnect()
  previewBox.replaceChildren()
})
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('menu') && !$('dialog[open]')) {
    document.body.classList.remove('menu')
    $('header .mobile')?.focus()
  }
})
addEventListener('beforeunload', (event) => {
  if (dirty()) event.preventDefault()
})

async function start() {
  try {
    await loadState()
  } catch (error) {
    if (error.status === 401) {
      showLogin()
    } else {
      app.innerHTML = `<div class="auth"><section class="authCard"><div class="logo">${logo}</div>
        <h1>Редактор недоступен</h1><p role="alert">${h(error.message)}</p>
        ${action('retry', 'Повторить', 'rotate-ccw', 'solid')}</section></div>`
      icons()
    }
  }
}

start()
