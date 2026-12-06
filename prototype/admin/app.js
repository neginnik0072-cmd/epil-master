// PROTOTYPE: compare structure, visual editing and task navigation at ?variant=A/B/C.
const $ = (s) => document.querySelector(s)
const app = $('#app'),
  panel = $('#panel'),
  photos = $('#photos'),
  confirmBox = $('#confirm')
const { revisions, library } = await (await fetch('/api/state')).json()
const copy = structuredClone
let data = copy(revisions[0].content),
  view = 'home',
  selected = 'hero',
  phone = false,
  timer,
  drag,
  formState,
  confirmAction,
  saving = false
const variants = { A: 'Структура', B: 'На странице', C: 'По задачам' }
let variant = new URLSearchParams(location.search).get('variant')
if (!Object.hasOwn(variants, variant)) variant = 'A'
const h = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const sec = (key) => data.sections.find((s) => s.key === key)
const icon = (name, size = 18) =>
  `<i data-lucide="${name}" width="${size}" height="${size}" aria-hidden="true"></i>`
const icons = () => lucide.createIcons({ attrs: { 'stroke-width': 1.65 } })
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
  device: 'Аппарат',
  rate: 'Цена за минуту, ₽',
  branch: 'Филиал',
  category: 'Зона',
  options: 'Варианты ответа, каждый с новой строки',
  label: 'Название раздела',
}
const action = (id, text, ico, cls = 'plain') =>
  `<button type="button" class="${cls}" data-act="${h(id)}" title="${h(text)}" aria-label="${h(text)}">${ico ? icon(ico) : ''}${cls.includes('only') ? '' : `<span>${h(text)}</span>`}</button>`
const tiny = (id, t, i, c = '') => action(id, t, i, 'only ' + c)
const img = (p, alt = '') => `<img src="${h(p)}" alt="${h(alt)}">`
const logo = `<button class="logo" data-act="nav:home">${img('/favicon.svg')}Epil_master</button>`
const dirty = () => JSON.stringify(data) !== JSON.stringify(revisions[0].content)
const undo = [],
  redo = []
function change(fn, msg) {
  undo.push(copy(data))
  if (undo.length > 40) undo.shift()
  redo.length = 0
  fn()
  render()
  if (msg) notify(msg)
}
function notify(msg) {
  clearTimeout(timer)
  $('#notice').textContent = msg
  $('#notice').classList.add('show')
  timer = setTimeout(() => $('#notice').classList.remove('show'), 3200)
}
async function post(path, body) {
  const res = await fetch('/api/' + path, { method: 'POST', headers: { 'X-Epil-Demo': '1' }, body })
  if (!res.ok)
    throw Error(
      res.status === 409 ? 'Версия изменилась. Обновите страницу.' : 'Не удалось сохранить. Проверьте данные.',
    )
  return res.json()
}
function nav(keys) {
  return keys.map((k) => action('nav:' + k, navNames[k], glyph[k], view === k ? 'active' : '')).join('')
}
function sidebar() {
  return `<aside>${logo}<button class="mobile only" aria-label="Закрыть меню" data-act="menu">${icon('x')}</button>
 <nav><p class="micro">Содержание</p>${nav(['home', 'masters', 'prices', 'studio', 'results', 'promo', 'faq'])}
 <p class="micro">Настройки</p>${nav(['quiz', 'contacts', 'seo', 'history'])}</nav>
 <div class="identity">${img('/img/m-vostrikova.webp')}<div>Наталия В.<small>Владелец · Демо</small></div></div></aside>
 <div class="veil" data-act="menu"></div>`
}
function top() {
  const status = dirty() ? 'Есть изменения' : revisions[0].published ? 'Сохранено' : 'Черновик сохранён'
  return `<header>${tiny('menu', 'Открыть меню', 'menu', 'mobile')}<b class="prototype"><i></i>Прототип</b>
 <div class="status">${icon(dirty() ? 'pencil-line' : 'circle-check', 16)}${status}</div>
 <div class="tools">${tiny('undo', 'Отменить изменение', 'undo-2')}${tiny('redo', 'Повторить изменение', 'redo-2')}</div>
 ${action('preview', 'Просмотр', 'eye', 'outline see')}${action('save', 'Сохранить', 'save', 'outline save')}${action('publish', 'Опубликовать', 'arrow-up-right', 'solid publish')}</header>`
}
function switcher() {
  return `<div class="switch" aria-label="Варианты прототипа">${tiny('prev', 'Предыдущий вариант', 'chevron-left')}<b>${variant}</b><span>${variants[variant]}</span>${tiny('next', 'Следующий вариант', 'chevron-right')}</div>`
}
function heading(title, buttons = '', sub = '') {
  return `<div class="heading"><div><h1>${h(title)}</h1>${sub ? `<p>${h(sub)}</p>` : ''}</div>${buttons}</div>`
}
function eyes(s) {
  return tiny(
    'visibility:' + s.key,
    s.visible ? 'Скрыть раздел' : 'Показать раздел',
    s.visible ? 'eye' : 'eye-off',
    'visibility',
  )
}
function rows() {
  return data.sections
    .map(
      (
        s,
        i,
      ) => `<div class="row ${s.visible ? '' : 'hiddenRow'} ${s.key === selected ? 'selected' : ''}" data-key="${s.key}" draggable="true">
 <button class="grip" data-act="move:${s.key}" aria-label="Переместить ${h(s.label)}" title="Перетащить или выбрать позицию">${icon('grip-vertical', 16)}</button>
 <button data-act="select:${s.key}" class="rowname">${icon(glyph[s.key] || 'type', 19)}<span>${h(s.label)}</span>${s.items ? `<small>${s.items.length}</small>` : ''}</button>
 ${eyes(s)}${tiny('edit:' + s.key, 'Редактировать ' + s.label, 'pencil')}${tiny('actions:' + s.key, 'Действия с разделом', 'ellipsis')}
 </div>`,
    )
    .join('')
}
function devices() {
  return `<div class="devices">${tiny('desktop', 'Компьютер', 'monitor', phone ? '' : 'on')}${tiny('phone', 'Телефон', 'smartphone', phone ? 'on' : '')}</div>`
}
function ribbon() {
  return `<svg class="ribbon" viewBox="0 0 600 400" preserveAspectRatio="none" aria-hidden="true">${Array.from({ length: 52 }, (_, i) => `<path d="M${480 - i * 4} -30 C ${720 - i * 3} ${180 - i * 2} ${170 + i * 7} ${190 + i * 2} ${460 + i * 2} 440" fill="none" stroke="#35694f" stroke-opacity=".47" stroke-width=".8"/>`).join('')}</svg>`
}
function mini(s, full = false) {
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
    const shown = full ? items : items.slice(0, 3)
    if (['studio', 'results', 'masters', 'promo'].includes(key))
      rest += `<div class="miniPhotos">${shown.map((it) => `<div>${it.photo ? img(it.photo, it.title) : ''}<b>${h(it.title)}</b>${it.rank ? `<small>${h(it.rank)}</small>` : ''}${full && it.description ? `<p>${h(it.description)}</p>` : ''}</div>`).join('')}</div>`
    else
      rest += shown
        .map(
          (it) =>
            `<div class="miniItem">${it.branch ? `<small>${h([it.branch, it.rank, it.device].filter(Boolean).join(' · '))}</small>` : ''}<b>${h(it.title)} ${it.rate ? ' · ' + h(it.rate) + ' ₽/мин' : ''}</b>${full && it.description ? `<p>${h(it.description)}</p>` : ''}</div>`,
        )
        .join('')
  }
  if (key === 'contacts')
    rest += `<p>${[s.address, s.second, s.phone, s.email, s.booking].map(h).join('<br>')}</p>`
  return `<div class="stage ${['results', 'how', 'school', 'contacts'].includes(key) ? 'deep' : ''}"><div class="eyeline">●　${h(s.label)}</div><h2>${h(title)}</h2><p>${h(description)}</p>${rest}</div>`
}
function previewCard() {
  const s = sec(selected) || data.sections[0]
  return `<section class="preview"><div class="line"><h3>Предпросмотр</h3>${devices()}</div>
 <div class="frame ${phone ? 'phone' : ''}"><div class="mini">${mini(s)}</div></div>
 <div class="previewfoot"><div><small>${s.visible ? 'На странице' : 'Скрыт'}</small><strong>${h(s.label)}</strong></div>${action('edit:' + s.key, 'Изменить', 'pencil', 'outline')}</div></section>`
}
function variantA() {
  return (
    heading('Главная страница', action('add', 'Добавить раздел', 'plus', 'outline add')) +
    `<div class="split"><section class="list"><div class="line"><h3>Разделы <small>${data.sections.length}</small></h3><span class="hint">${icon('grip-vertical', 14)} Перетащите для сортировки</span></div><div class="rows">${rows()}</div></section>
 <div class="sticky">${previewCard()}<div class="strip line"><h3>Мастера <small>${sec('masters')?.items.length ?? 0}</small></h3>${action('nav:masters', 'Все мастера', 'arrow-up-right', 'link')}</div><div class="faces">${(
   sec('masters')?.items || []
 )
   .slice(0, 6)
   .map(
     (m, i) =>
       `<button data-act="item:masters:${i}" title="${h(m.title)}">${m.photo ? img(m.photo, m.title) : h(m.title)}</button>`,
   )
   .join('')}</div></div></div>`
  )
}
function variantB() {
  return (
    heading(
      'Редактор страницы',
      action('add', 'Добавить раздел', 'plus', 'outline add'),
      'Выберите блок на макете, чтобы изменить его.',
    ) +
    `<div class="visual"><div class="visualNav"><h3>На странице</h3>${data.sections.map((s) => `<div>${action('jump:' + s.key, s.label, glyph[s.key] || 'type', 'textlink')}${eyes(s)}</div>`).join('')}</div>
 <div class="canvas">${data.sections.map((s) => `<button class="sheet ${s.visible ? '' : 'hiddenRow'}" id="jump-${s.key}" data-act="edit:${s.key}"><span class="floating">${icon('pencil', 15)} ${s.visible ? 'Изменить' : 'Скрыт'}</span><div class="mini">${mini(s, true)}</div></button>`).join('')}</div></div>`
  )
}
function variantC() {
  const tasks = [
    ['edit:hero', 'Первый экран', 'Изменить заголовок', 's-room'],
    ['nav:masters', 'Команда', 'Обновить карточки мастеров', 'm-vostrikova'],
    ['nav:prices', 'Прайс', 'Изменить цены', 's-work'],
    ['item:studio:new', 'Фотографии', 'Пополнить галерею', 's-awards'],
    ['item:promo:new', 'Акции', 'Добавить предложение', 's-gift'],
    ['item:results:new', 'До и после', 'Добавить работу', 's-trophies'],
  ]
  return (
    heading('Что обновим?', action('add', 'Добавить раздел', 'plus', 'outline add')) +
    `<div class="tasks">${tasks.map(([id, title, txt, p]) => `<button data-act="${id}">${img('/img/' + p + '.webp')}<div><small>${title}</small><strong>${txt}</strong></div>${icon('arrow-up-right')}</button>`).join('')}</div><div class="line strip"><h3>Порядок разделов</h3></div><div class="rows">${rows()}</div>`
  )
}
function catalog(k) {
  const s = sec(k) ?? data[k]
  if (!s) return heading('Раздел удалён', action('nav:history', 'Восстановить версию', 'history', 'solid'))
  if (k === 'seo' || k === 'contacts')
    return (
      heading(navNames[k], action('edit:' + k, 'Изменить', 'pencil', 'solid')) +
      `<div class="fields">${Object.entries(s)
        .filter(([key, v]) => labels[key] && v)
        .map(([key, v]) => `<div><small>${labels[key]}</small><b>${h(v)}</b></div>`)
        .join('')}</div>`
    )
  const cards = ['masters', 'studio', 'results', 'promo'].includes(k)
  const add = {
    masters: 'Добавить мастера',
    studio: 'Добавить фото',
    results: 'Добавить работу',
    promo: 'Добавить акцию',
    prices: 'Добавить тариф',
    faq: 'Добавить вопрос',
  }
  return (
    heading(
      navNames[k] || s.label,
      k === 'quiz'
        ? action('edit:quiz', 'Настройки', 'settings-2', 'outline')
        : action('item:' + k + ':new', add[k] || 'Добавить', 'plus', 'solid'),
      k === 'prices' ? 'Электроэпиляция · тарифы по филиалам' : k === 'quiz' ? s.title : '',
    ) +
    `<div class="${cards ? 'cards' : 'rows catalog'}">${
      s.items
        .map(
          (it, i) => `<article>
 <button class="record" data-act="item:${k}:${i}">
 ${cards ? (it.photo ? img(it.photo, it.title) : icon('image-plus', 45)) : `<small>${String(i + 1).padStart(2, '0')}</small>`}
 <div><strong>${h(it.title)}</strong><small>${h(it.rank || it.category || it.description || it.options || '')}</small>${it.branch ? `<small>${h(it.branch)} · ${h(it.device)} </small>` : ''}</div>
 ${it.rate ? `<b>${h(it.rate)} ₽/мин</b>` : ''}${icon('pencil', 17)}</button>
 ${k !== 'quiz' ? tiny('remove:' + k + ':' + i, 'Удалить запись', 'trash-2', 'trash') : ''}</article>`,
        )
        .join('') || '<p class="empty">Здесь пока нет записей.</p>'
    }</div>`
  )
}
const stamp = (r) =>
  new Date(r.createdAt).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  })
function historyView() {
  return (
    heading('История версий', '', 'Последние 15 сохранений в локальной копии.') +
    `<div class="rows history">${revisions.map((r, i) => `<div class="line"><div><b>${r.published ? 'Демо-версия' : 'Черновик'} №${r.id}</b><small>${stamp(r)}</small></div><div class="revisionTools">${tiny('inspect:' + i, 'Просмотреть версию', 'eye')}${action('restore:' + i, 'Восстановить', 'rotate-ccw', 'outline')}</div></div>`).join('')}</div>`
  )
}
function render() {
  const content =
    view === 'home'
      ? { A: variantA, B: variantB, C: variantC }[variant]()
      : view === 'history'
        ? historyView()
        : catalog(view)
  app.innerHTML = `${sidebar()}<main>${top()}<div class="workspace">${content}</div></main>${switcher()}`
  document.body.classList.remove('menu')
  $('[data-act=undo]').disabled = !undo.length
  $('[data-act=redo]').disabled = !redo.length
  $('.save').disabled = !dirty() || saving
  $('.publish').disabled = saving
  icons()
}
function openModal(el, html) {
  el.innerHTML = html
  icons()
  if (!el.open) el.showModal()
  el.scrollTop = 0
}
function cap(title) {
  return `<div class="cap"><h2>${h(title)}</h2>${tiny('close', 'Закрыть', 'x')}</div>`
}
function confirmIt(title, msg, label, fn) {
  confirmAction = fn
  openModal(
    confirmBox,
    cap(title) +
      `<p class="explain">${h(msg)}</p><footer>${action('close', 'Отмена')}${action('ok', label, null, 'solid')}</footer>`,
  )
}
function field(k, v, name) {
  const label = name || labels[k]
  if (k === 'photo')
    return `<div class="photoField">${v ? img(v) : ''}<div>${action('pick', v ? 'Заменить фото' : 'Выбрать фото', 'image-plus', 'outline')}${v ? action('unpick', 'Убрать фото', 'x', 'link') : ''}</div></div>`
  if (k === 'visible' || k === 'auto')
    return `<label class="toggle"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}>${k === 'auto' ? 'Открывать тест при входе на сайт' : 'Показывать раздел'}</label>`
  if (!label) return ''
  const long = ['description', 'options'].includes(k)
  const attrs = `name="${k}" ${['title', 'rate', 'options', 'label'].includes(k) ? 'required' : ''}`
  return `<label>${h(label)}${long ? `<textarea ${attrs} rows="${k === 'options' ? 7 : 4}">${h(v)}</textarea>` : `<input ${attrs} ${k === 'rate' ? 'type="number" min="1"' : k === 'email' ? 'type="email"' : ''} value="${h(v)}">`}</label>`
}
function edit(k, index) {
  const section = sec(k) ?? data[k]
  if (!section && k !== 'new') {
    notify('Раздел удалён. Восстановите версию в истории.')
    return
  }
  const item = index !== undefined
  const empty = {
    masters: { title: '', rank: '', year: '', photo: '', description: '' },
    studio: { title: '', photo: '' },
    results: { title: '', photo: '', category: 'Лицо' },
    prices: { title: '', branch: '', device: '', rank: '', rate: '' },
    promo: { title: '', photo: '', description: '' },
  }
  const value = copy(
    k === 'new'
      ? {
          key: 'text-' + crypto.randomUUID(),
          label: 'Новый раздел',
          title: '',
          description: '',
          photo: '',
          visible: true,
        }
      : item
        ? index === 'new'
          ? empty[k] || { title: '', description: '' }
          : section.items[index]
        : section,
  )
  formState = { value, k, index }
  const name =
    k === 'new'
      ? 'Новый раздел'
      : item
        ? index === 'new'
          ? 'Новая запись'
          : section.label || navNames[k]
        : section.label || navNames[k]
  const titleName = item
    ? {
        masters: 'Имя и фамилия',
        faq: 'Вопрос',
        quiz: 'Вопрос',
        studio: 'Подпись к фото',
        results: 'Подпись к фото',
        prices: 'Зона или услуга',
      }[k]
    : null
  const fields = Object.entries(value)
    .filter(
      ([key]) =>
        key !== 'items' &&
        key !== 'key' &&
        (key !== 'label' || k === 'new' || k.startsWith('text-')) &&
        (key !== 'description' ||
          value.description ||
          k === 'new' ||
          k.startsWith('text-') ||
          item ||
          k === 'seo'),
    )
    .map(([key, v]) =>
      field(
        key,
        v,
        key === 'title' ? titleName : key === 'description' && k === 'faq' && item ? 'Ответ' : null,
      ),
    )
    .join('')
  openModal(
    panel,
    cap(name) +
      `<form id="editForm"><div class="formBody">${fields}
 ${!item && section?.items ? action('content:' + k, 'Записи раздела (' + section.items.length + ')', 'list', 'outline') : ''}
 ${k === 'quiz' && item ? '<small>Сохраняйте порядок вариантов. От него зависит рекомендация.</small>' : ''}
 </div><footer>${action('close', 'Отмена')}<button class="solid" type="submit">Применить</button></footer></form>`,
  )
  $('#editForm').onsubmit = (e) => {
    e.preventDefault()
    for (const el of e.target.elements)
      if (el.name) value[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim()
    if (!value.title || (value.label !== undefined && !value.label)) {
      const input = e.target.elements.namedItem(!value.title ? 'title' : 'label')
      input.setCustomValidity('Введите название')
      input.reportValidity()
      input.oninput = () => input.setCustomValidity('')
      return
    }
    if (item && ['studio', 'results'].includes(k) && !value.photo) {
      photoPicker()
      return
    }
    if (
      item &&
      k === 'quiz' &&
      value.options.split('\n').filter(Boolean).length !== section.items[index].options.split('\n').length
    ) {
      const opt = e.target.elements.namedItem('options')
      opt.setCustomValidity('Сохраните количество вариантов ответа')
      opt.reportValidity()
      opt.oninput = () => opt.setCustomValidity('')
      return
    }
    panel.close()
    change(() => {
      if (k === 'new') {
        data.sections.push(value)
        selected = value.key
      } else if (item) {
        if (index === 'new') section.items.push(value)
        else section.items[index] = value
      } else if (section.key) {
        data.sections[data.sections.indexOf(section)] = value
        selected = k
      } else data[k] = value
    }, 'Изменения применены к черновику')
  }
}
function refreshPhoto(url) {
  formState.value.photo = url
  panel.querySelector('.photoField').outerHTML = field('photo', url)
  icons()
  photos.close()
}
function photoPicker() {
  openModal(
    photos,
    cap('Выберите фотографию') +
      `<label class="upload">${icon('upload-cloud')} Загрузить с устройства<input type="file" hidden accept="image/jpeg,image/png,image/webp"></label><p class="explain">JPG, PNG или WebP · до 12 МБ</p><div class="library">${library.map((p, i) => `<button data-act="choose:${i}" aria-label="Фото ${i + 1}">${img(p)}</button>`).join('')}</div>`,
  )
  photos.querySelector('input').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const explain = photos.querySelector('p')
    if (file.size > 12582912) {
      explain.textContent = 'Выберите фото до 12 МБ'
      return
    }
    explain.textContent = 'Обрабатываем фотографию…'
    try {
      const { url } = await post('photo', file)
      library.unshift(url)
      refreshPhoto(url)
    } catch {
      explain.textContent = 'Не удалось загрузить фото. Выберите другой файл.'
    }
  }
}
function move(key, to) {
  const s = sec(key)
  change(() => {
    data.sections.splice(data.sections.indexOf(s), 1)
    data.sections.splice(to, 0, s)
  }, 'Порядок разделов изменён')
}
function choosePosition(k) {
  const s = sec(k)
  openModal(
    panel,
    cap(s.label) +
      `<div class="formBody"><label>Позиция на странице<select id="order">${data.sections.map((x, i) => `<option value="${i}" ${x === s ? 'selected' : ''}>${i + 1}. ${h(x.label)}</option>`).join('')}</select></label>
 ${action('place:' + k, 'Переместить', 'arrow-up-down', 'solid')}${action('delete:' + k, 'Удалить раздел', 'trash-2', 'danger')}</div>`,
  )
}
let currentPreview
function preview(content = data) {
  currentPreview = content
  panel.className = 'wide'
  openModal(
    panel,
    cap('Предпросмотр') +
      `<div class="viewtools"><small>Локальная копия · ${content.sections.filter((s) => s.visible).length} разделов</small>${devices()}</div>
 <div class="fullPreview ${phone ? 'phone' : ''}"><div class="mini">${
   content.sections
     .filter((s) => s.visible)
     .map((s) => mini(s, true))
     .join('') || '<p class="empty">Все разделы скрыты</p>'
 }</div></div>`,
  )
}
panel.onclose = () => {
  if (!panel.open) panel.className = ''
}
async function save(published) {
  if (saving) return
  saving = true
  const content = copy(data),
    base = revisions[0].id
  render()
  try {
    const rev = await post('save', JSON.stringify({ content, base, published }))
    revisions.unshift(rev)
    revisions.splice(15)
    notify(published ? 'Демо-версия опубликована локально' : 'Черновик сохранён в Payload')
  } catch (e) {
    notify(e.message)
  } finally {
    saving = false
    render()
  }
}
function navigate(to) {
  view = to
  render()
  window.scrollTo(0, 0)
}
function cycle(delta) {
  const all = Object.keys(variants)
  variant = all[(all.indexOf(variant) + delta + all.length) % all.length]
  history.replaceState(null, '', '?variant=' + variant)
  navigate('home')
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (!el) return
  const [a, k, i] = el.dataset.act.split(':')
  switch (a) {
    case 'menu':
      document.body.classList.toggle('menu')
      break
    case 'nav':
      navigate(k)
      break
    case 'select':
      selected = k
      if (innerWidth < 1000) edit(k)
      else {
        const y = scrollY
        render()
        scrollTo(0, y)
      }
      break
    case 'edit':
      edit(k)
      break
    case 'item':
      if (view === 'home' && variant === 'C' && sec(k)) navigate(k)
      edit(k, i)
      break
    case 'content': {
      const form = $('#editForm')
      const changed = [...form.elements].some(
        (el) => el.name && (el.type === 'checkbox' ? el.checked : el.value) !== formState.value[el.name],
      )
      if (changed) {
        form.requestSubmit()
        if (panel.open) break
      }
      panel.close()
      navigate(k)
      break
    }
    case 'add':
      edit('new')
      break
    case 'visibility':
      change(() => (sec(k).visible = !sec(k).visible))
      break
    case 'desktop':
    case 'phone':
      phone = a === 'phone'
      if (panel.open) preview(currentPreview)
      else render()
      break
    case 'preview':
      preview()
      break
    case 'pick':
      photoPicker()
      break
    case 'choose':
      refreshPhoto(library[k])
      break
    case 'unpick':
      refreshPhoto('')
      break
    case 'move':
    case 'actions':
      choosePosition(k)
      break
    case 'place':
      move(k, Number($('#order').value))
      panel.close()
      break
    case 'delete':
      if (data.sections.length === 1) {
        notify('Оставьте хотя бы один раздел')
        break
      }
      confirmIt(
        'Удалить раздел?',
        sec(k).label + ' исчезнет из макета. Действие можно отменить.',
        'Удалить',
        () => {
          panel.close()
          change(() => {
            data.sections = data.sections.filter((s) => s.key !== k)
            selected = data.sections[0].key
          })
        },
      )
      break
    case 'remove':
      confirmIt('Удалить запись?', sec(k).items[i].title + ' исчезнет из этого раздела.', 'Удалить', () =>
        change(() => sec(k).items.splice(i, 1)),
      )
      break
    case 'save':
      save(false)
      break
    case 'publish':
      confirmIt(
        'Опубликовать в демо?',
        'Изменения сохранятся в локальной версии Payload. Рабочий сайт останется без изменений.',
        'Опубликовать в демо',
        () => save(true),
      )
      break
    case 'inspect':
      preview(revisions[k].content)
      break
    case 'restore':
      confirmIt(
        'Вернуть версию №' + revisions[k].id + '?',
        'Содержимое этой версии станет текущим черновиком.',
        'Восстановить',
        () => {
          change(() => (data = copy(revisions[k].content)))
          navigate('home')
        },
      )
      break
    case 'ok':
      confirmBox.close()
      confirmAction()
      break
    case 'close':
      el.closest('dialog').close()
      break
    case 'undo':
    case 'redo': {
      const [from, to] = a === 'undo' ? [undo, redo] : [redo, undo]
      if (from.length) {
        to.push(copy(data))
        data = from.pop()
        render()
      }
      break
    }
    case 'next':
    case 'prev':
      cycle(a === 'next' ? 1 : -1)
      break
    case 'jump':
      $('#jump-' + k)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      break
  }
})
app.addEventListener('dragstart', (e) => {
  drag = e.target.closest('[data-key]')?.dataset.key
  if (drag) e.dataTransfer.setData('text/plain', drag)
})
app.addEventListener('dragover', (e) => {
  const row = e.target.closest('[data-key]')
  if (row && drag) {
    e.preventDefault()
    row.classList.add('over')
  }
})
app.addEventListener('dragleave', (e) => e.target.closest('[data-key]')?.classList.remove('over'))
app.addEventListener('drop', (e) => {
  e.preventDefault()
  const target = e.target.closest('[data-key]')
  if (target && drag) move(drag, data.sections.indexOf(sec(target.dataset.key)))
  drag = null
})
app.addEventListener('dragend', () => {
  drag = null
  document.querySelectorAll('.over').forEach((r) => r.classList.remove('over'))
})
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.body.classList.remove('menu')
  if (
    $('dialog[open]') ||
    e.target.closest('input,textarea,select,[contenteditable]') ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  )
    return
  if (['ArrowRight', 'ArrowLeft'].includes(e.key)) cycle(e.key === 'ArrowRight' ? 1 : -1)
})
addEventListener('beforeunload', (e) => {
  if (dirty()) {
    e.preventDefault()
    e.returnValue = true
  }
})
render()
