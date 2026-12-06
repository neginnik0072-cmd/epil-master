import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { load } from 'cheerio'
import { questions } from './questions.js'

const selectors = {
  hero: '.hero', method: '.manifesto', how: '.how', compare: '.compare', safety: '.protocol',
  masters: '.masters', studio: '.studio', results: '.results', prices: '.prices', promo: '.promo',
  prep: '.prep', faq: '.faq', school: '.school', contacts: '.contacts',
}
const required = ['hero', 'contacts']
const sectionFields = {
  hero: ['caption', 'button', 'price'],
  prices: ['items', 'laser'],
  contacts: ['phone', 'email', 'address', 'second', 'booking', 'telegram', 'max', 'vk'],
  school: ['photo'],
}
const itemFields = {
  how: ['description'], safety: ['description'], prep: ['description'],
  masters: ['rank', 'year', 'details', 'description', 'photo'],
  studio: ['photo'], results: ['photo', 'category'],
  faq: ['description', 'myth'], promo: ['description', 'photo', 'steps'],
  prices: ['id', 'branch', 'device', 'rank', 'rate', 'amount'],
}
const sectionLead = {
  method: '.manifesto__text', compare: '.compare__lead', masters: '.masters__intro h2 + p',
  prices: '.prices__lead', faq: '.faq__lead', school: '.school h2 + p',
}
const plain = (s) => typeof s === 'string' && s.trim().length > 0
const lines = (s) => (s || '').split(/\r?\n/).filter(plain)
const customKey = /^text-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/
const priceValue = /^[1-9]\d{0,5}$/
const rasterPath = /^\/(?:[\da-z._-]+\/)*[\da-z._-]+\.(?:avif|jpe?g|png|webp)$/i
const noUnsafeControls = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/

function check(test, message) {
  if (!test) throw new Error(message)
}

function record(value, allowed, message) {
  check(value && typeof value === 'object' && !Array.isArray(value), message)
  for (const [key, val] of Object.entries(value)) {
    check(allowed.includes(key), 'Недопустимое поле: ' + key)
    if (key === 'items' || key === 'sections' || key === 'quiz' || key === 'seo') continue
    if (['visible', 'auto', 'myth'].includes(key)) {
      check(typeof val === 'boolean', 'Недопустимое значение поля')
    } else {
      check(typeof val === 'string' && val.length <= 8000 && noUnsafeControls.test(val), 'Недопустимое значение поля')
    }
  }
}

function validHttps(value) {
  if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password
  } catch {
    return false
  }
}

export function validate(content, base, library) {
  const checkPhoto = (value) => {
    if (!value) return
    check(rasterPath.test(value) && !value.split('/').some((part) => part === '.' || part === '..') && library.includes(value),
      'Фотография не найдена')
  }
  record(content, ['sections', 'quiz', 'seo'], 'Проверьте содержимое страницы')
  check(Array.isArray(content.sections) && content.sections.length <= 60, 'Проверьте разделы страницы')
  const keys = new Set()
  for (const section of content.sections) {
    const key = section?.key
    const ref = base.sections.find((candidate) => candidate.key === key)
    check(typeof key === 'string' && (ref || customKey.test(key)), 'Неизвестный раздел')
    const extraFields = ref ? (sectionFields[key] || []) : ['photo']
    record(section, ['key', 'title', 'description', 'label', 'visible', ...extraFields,
      ...(itemFields[key] ? ['items'] : [])], 'Проверьте разделы страницы')
    const { title, label, visible, items } = section
    check(plain(title) && plain(label) && typeof visible === 'boolean' && !keys.has(key), 'Проверьте названия и порядок разделов')
    keys.add(key)
    if (ref && key !== 'hero' && !sectionLead[key]) {
      check(!plain(section.description), 'Этот раздел не содержит описания')
    }
    if (key === 'hero') {
      check(['caption', 'button', 'price'].every((field) => plain(section[field])), 'Заполните поля первого экрана')
    }
    checkPhoto(section.photo)
    if (itemFields[key]) {
      check(Array.isArray(items) && items.length <= 150, 'Проверьте записи раздела')
      for (const [i, item] of items.entries()) {
        record(item, ['title', ...itemFields[key]], 'Проверьте записи раздела')
        check(plain(item.title), 'Укажите заголовок записи')
        checkPhoto(item.photo)
        if (['masters', 'studio', 'results'].includes(key)) check(plain(item.photo), 'Выберите фотографию')
        if (['faq', 'how', 'safety', 'prep'].includes(key)) check(plain(item.description), 'Заполните описание записи')
        if (key === 'results') check(['Лицо', 'Тело'].includes(item.category), 'Выберите зону')
        if (key === 'prices') {
          const original = ref.items[i]
          check(original && item.id === original.id, 'Сохраните состав тарифов калькулятора')
          const amount = Object.hasOwn(original, 'rate') ? 'rate' : 'amount'
          check(typeof item[amount] === 'string' && item[amount] === item[amount].trim() && priceValue.test(item[amount]),
            'Укажите сумму от 1 до 999 999 ₽')
          check(['branch', 'device', 'rank'].every((field) => item[field] === original[field]) &&
            !Object.hasOwn(item, amount === 'rate' ? 'amount' : 'rate'), 'Проверьте параметры тарифа')
        }
      }
    }
    if (key === 'how') check(items.length === 4, 'Для анимации нужны четыре этапа')
    if (key === 'prices') check(items.length === ref.items.length, 'Сохраните состав тарифов калькулятора')
    if (key === 'contacts') {
      check(typeof section.phone === 'string' && section.phone === section.phone.trim() && /^\+?[\d ().-]+$/.test(section.phone) &&
        /^\+?\d{7,15}$/.test(phoneNumber(section.phone)) &&
        typeof section.email === 'string' && section.email === section.email.trim() &&
        /^[a-z\d.!+_-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(section.email),
      'Проверьте телефон и почту')
      check(plain(section.address) && plain(section.second), 'Укажите адреса филиалов')
      for (const field of ['booking', 'telegram', 'max', 'vk']) {
        check(validHttps(section[field]), 'Используйте ссылки https://')
      }
    }
  }
  check(required.every((key) => content.sections.some((section) => section.key === key && section.visible)),
    'Первый экран и контакты обязательны')
  check(content.sections[0].key === 'hero' && content.sections.at(-1).key === 'contacts',
    'Сохраните первый экран и контакты на своих местах')

  const { seo, quiz } = content
  record(seo, ['title', 'description'], 'Проверьте настройки поиска')
  check(plain(seo.title) && plain(seo.description), 'Укажите заголовок и описание для поиска')
  record(quiz, ['title', 'auto', 'items'], 'Проверьте настройки квиза')
  check(plain(quiz.title) && typeof quiz.auto === 'boolean' && Array.isArray(quiz.items) &&
    quiz.items.length === questions.length, 'Проверьте настройки квиза')
  for (const [i, question] of quiz.items.entries()) {
    record(question, ['title', 'options'], 'Проверьте вопросы квиза')
    check(plain(question.title) && typeof question.options === 'string', 'Заполните вопрос квиза')
    const answers = question.options.split(/\r?\n/)
    check(answers.length === Object.keys(questions[i][1]).length && answers.every(plain), 'Проверьте варианты ответов')
  }
}

const esc = (s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const money = (s) => Number(s).toLocaleString('ru-RU') + ' ₽'
const bullet = (s) => lines(s).map((text) => '<li>' + esc(text) + '</li>').join('')
const phoneNumber = (s) => s.replace(/[^\d+]/g, '')
const branchName = (s) => s.split(/,\s*офис/i)[0].replace(/^ул\.\s*/i, '')
const ordinal = (i) => String(i + 1).padStart(2, '0')
export const digest = (html) => createHash('sha256').update(html).digest('hex')

function updateContacts($, contacts, original) {
  if (same(contacts, original)) return
  $('a[href^="tel:"]').attr('href', 'tel:' + phoneNumber(contacts.phone)).text(contacts.phone)
  $('a[href^="mailto:"]').attr('href', 'mailto:' + encodeURIComponent(contacts.email).replace('%40', '@')).text(contacts.email)
  $('a[href]').filter((_, el) => $(el).attr('href') === original.booking).attr('href', contacts.booking)
  for (const [i, key] of ['max', 'telegram', 'vk'].entries()) $('.msgr a').eq(i).attr('href', contacts[key])
  $('.contacts__title .ln span').text(contacts.title)

  const ld = $('script[type="application/ld+json"]').first()
  const schema = ld.length ? JSON.parse(ld.html()) : null
  for (const [i, field] of ['address', 'second'].entries()) {
    const address = contacts[field]
    const organization = schema?.['@graph']?.[i]
    if (organization) {
      organization.telephone = contacts.phone
      organization.email = contacts.email
      if (contacts.vk !== original.vk) organization.sameAs = [contacts.vk]
    }
    if (address === original[field]) continue

    const branch = $('.ccell__branch').eq(i)
    branch.find('.ccell__v').text(address)
    branch.find('.ccell__links').remove()
    $('.electro-rates h3').eq(i).text(branchName(address))
    const label = $('input[name=branch]').eq(i).next()
    label.contents().filter((_, node) => node.type === 'text').remove()
    label.prepend(esc(branchName(address)))
    if (i === 0) $('[data-calc-address]').text(branchName(address))
    if (organization) {
      organization.address.streetAddress = address
      delete organization.hasMap
    }
  }
  if (contacts.address !== original.address || contacts.second !== original.second) {
    $('.hero__meta > div').eq(1).find('dd').text(`филиала в Тюмени: ${branchName(contacts.address)} и ${branchName(contacts.second)}`)
  }
  if (schema) ld.text(JSON.stringify(schema).replaceAll('<', '\\u003c'))
}

function updatePrices($, prices, original) {
  for (const [i, price] of prices.entries()) {
    const old = original[i]
    if (same(price, old)) continue
    if (price.id === 'electrode') {
      $('[data-electrode]').attr('value', price.amount).text(money(price.amount))
      $('[data-l-time]').closest('li').next().find('span').text(price.title)
      $('[data-l-time]').closest('li').next().find('b').text(money(price.amount))
      if (price.title !== old.title) $('[data-electrode]').closest('div').find('dt').text(price.title)
    } else if (price.id.startsWith('cata')) {
      const n = Number(price.id.slice(4))
      const label = $('input[name=cata]').eq(n + 1).attr('value', price.amount).next()
      $('.ccard__v').eq(n).text(money(price.amount))
      label.find('small').text(money(price.amount))
      if (price.title !== old.title) {
        const name = price.title.replace(/^Катафорез\s*·\s*/, '') || price.title
        $('.ccard__k').eq(n).text(name)
        label.contents().filter((_, node) => node.type === 'text').remove()
        label.prepend(esc(name))
      }
    } else if (price.id.startsWith('wax')) {
      const row = $('.wax .plist > div').eq(Number(price.id.slice(3)))
      row.find('dd').text(money(price.amount))
      if (price.title !== old.title) row.find('dt').text(price.title)
    } else {
      const row = $('[data-rate="' + price.id + '"]')
      row.find('data').attr('value', price.rate).text(money(price.rate) + '/мин')
      row.find('dd i').text(money(60 * price.rate) + '/час')
      if (price.title !== old.title) row.find('dt').text(price.title)
    }
  }
  const rate = $('[data-rate="w-top-std-body"] data').attr('value')
  const minutes = $('input[name=min]').attr('value')
  const treatment = Number(rate) * Number(minutes)
  const electrode = Number($('[data-electrode]').attr('value'))
  $('[data-l-rate]').text(`${rate} ₽/мин × ${minutes} мин`)
  $('[data-l-time]').text(money(treatment))
  $('[data-total]').text((treatment + electrode).toLocaleString('ru-RU'))
}

function configurePreview($) {
  $('head meta[name=robots]').remove()
  $('head').append('<meta name="robots" content="noindex, nofollow">')
  $('script, link[rel=modulepreload], .preloader').remove()
  $('a[href]').removeAttr('href').removeAttr('target').removeAttr('ping').attr('role', 'link').attr('aria-disabled', 'true')
  $('[href^="./"]').each((_, el) => $(el).attr('href', $(el).attr('href').slice(1)))
  $('[src^="./"]').each((_, el) => $(el).attr('src', $(el).attr('src').slice(1)))
  $('[onsubmit]').removeAttr('onsubmit')
  $('head').append('<style>.rv,.rv-img,.rv-img img{opacity:1!important;transform:none!important;clip-path:none!important}.hero__hint{display:none}</style>')
}

function replaceItems($, container, selector, items, originals, renderItem) {
  const templates = container.children(selector).toArray()
  container.children(selector).remove()
  for (const [i, item] of items.entries()) {
    const original = originals.findIndex((entry) => same(item, entry))
    const template = original < 0 ? null : $(templates[original]).clone()
    container.append(renderItem(item, i, template))
  }
}

export function render(html, content, base, preview = false) {
  if (!preview && same(content, base)) return html
  const $ = load(html)
  const set = (selector, value) => $(selector).first().text(value ?? '')
  const byKey = (key) => content.sections.find((section) => section.key === key)
  const original = (key) => base.sections.find((section) => section.key === key)
  const hero = byKey('hero')
  const contacts = byKey('contacts')
  $('body').attr('data-content', JSON.stringify({ quiz: content.quiz, preview, phone: contacts.phone }))
  const dimensions = new Map($('img[width][height]').toArray().map((el) => {
    const image = $(el)
    return [image.attr('src')?.replace(/^\.\//, '/'), [image.attr('width'), image.attr('height')]]
  }))
  const picture = ({ photo, title }) => {
    if (!photo) return ''
    const size = dimensions.get(photo)
    return `<img loading="lazy" src="${esc(photo)}" alt="${esc(title)}"${size ? ` width="${esc(size[0])}" height="${esc(size[1])}"` : ''}>`
  }

  if (content.seo.title !== base.seo.title) {
    set('title', content.seo.title)
    $('meta[property="og:title"]').attr('content', content.seo.title)
  }
  if (content.seo.description !== base.seo.description) {
    $('meta[name=description], meta[property="og:description"]').attr('content', content.seo.description)
  }
  const originalHero = original('hero')
  if (hero.title !== originalHero.title) {
    const words = hero.title.trim().split(/\s+/)
    const last = words.pop()
    $('.hero__title .ln').remove()
    const firstLine = words.length ? `<span class="ln cms-head"><span>${esc(words.join(' '))} </span></span>` : ''
    $('.hero__title').append(`${firstLine}<span class="ln ln--em cms-head"><span><em>${esc(last)}</em></span></span>`)
  }
  if (hero.caption !== originalHero.caption) $('.hero__eyebrow').html('<span class="dot"></span>' + esc(hero.caption))
  if (hero.description !== originalHero.description) set('.hero__lead', hero.description)
  if (hero.button !== originalHero.button) set('.hero__cta a span', hero.button)
  if (hero.price !== originalHero.price) {
    set('.hero__trial-v', hero.price)
    set('.electro-terms div:nth-child(2) dd', hero.price)
  }
  if (content.quiz.title !== base.quiz.title) set('.quiz-banner h3', content.quiz.title)
  updateContacts($, contacts, original('contacts'))

  for (const [key, selector] of Object.entries(selectors)) {
    const section = byKey(key)
    const old = original(key)
    const node = $('main > ' + selector)
    if (!section?.visible) {
      const ids = new Set([node.attr('id'), ...node.find('[id]').toArray().map((el) => $(el).attr('id'))])
      $('a[href^="#"]').each((_, el) => {
        const link = $(el)
        if (!ids.has(link.attr('href').slice(1))) return
        if (link.is('.hero__trial')) link.attr('href', '#messengers')
        else if (link.parent().is('li')) link.parent().remove()
        else link.remove()
      })
      node.remove()
      if (key === 'masters') {
        $('.hero__meta > div').eq(2).remove()
        $('[data-sheet]').remove()
      }
      if (key === 'results') $('[data-lightbox]').remove()
      continue
    }
    if (same(section, old) || required.includes(key)) continue
    if (section.title !== old.title) {
      if (key === 'method') node.find('.label').html('<b>01</b> ' + esc(section.title))
      else if (key === 'promo') node.prepend('<h2 class="h3">' + esc(section.title) + '</h2>')
      else node.find('h2').first().text(section.title)
    }
    const lead = sectionLead[key]
    if (lead && section.description !== old.description) set(lead, section.description)
    if (key === 'school' && section.photo !== old.photo) {
      if (section.photo) node.find('.school__ph').html(picture(section))
      else {
        node.find('figure').remove()
        node.find('.school__in').attr('style', 'grid-template-columns:1fr')
      }
    }
    if (key === 'prices' && section.laser !== old.laser) set('#tab-laser p', section.laser)
    const items = section.items
    if (!items || same(items, old.items)) continue

    if (key === 'masters') {
      $('.hero__meta > div').eq(2).find('dt').text(items.length)
      if (!items.length) $('.hero__meta > div').eq(2).remove()
      replaceItems($, node.find('.masters__track'), '.master', items, old.items, (master, _, template) => {
        if (template) return template
        const name = esc(master.title).replace(' ', '<br>')
        return `<article class="master"><figure class="master__ph">${picture(master)}${master.year ? `<figcaption>в профессии с <b>${esc(master.year)}</b></figcaption>` : ''}</figure>
          <p class="master__rank">${esc(master.rank)}</p><h3 class="master__name">${name}</h3>
          <ul class="master__facts">${bullet(master.description)}</ul><button class="master__more" data-master>Все регалии <span>+</span></button>
          <template>${bullet(master.details || master.description || master.rank)}</template></article>`
      })
    }
    if (key === 'studio') {
      const gallery = node.find('.studio__grid')
      const classes = gallery.children('figure').toArray().map((el) => $(el).attr('class'))
      replaceItems($, gallery, 'figure', items, old.items, (photo, i, template) =>
        template || `<figure class="${classes[i] || 'studio__photo rv-img'}">${picture(photo)}</figure>`)
    }
    if (key === 'results') {
      const category = (item) => item.category === 'Лицо' ? 'face' : 'body'
      replaceItems($, node.find('[data-rgrid]'), '.rcard', items, old.items, (photo, i, template) => {
        if (template) return template.attr('data-n', ordinal(i)).attr('aria-label', `Открыть фото до и после №${i + 1}`)
        return `<button class="rcard" data-cat="${category(photo)}" data-n="${ordinal(i)}" aria-label="${esc(photo.title)}">${picture(photo)}</button>`
      })
      node.find('[data-filter]').each((_, el) => {
        const filter = $(el).attr('data-filter')
        $(el).find('sup').text(items.filter((item) => filter === 'all' || category(item) === filter).length)
      })
    }
    if (key === 'faq') {
      replaceItems($, node.find('.faq__list'), '.qa', items, old.items, (question, _, template) => {
        if (template) return template
        const answer = lines(question.description).map((text) => `<p>${esc(text)}</p>`).join('')
        return `<div class="qa${question.myth ? ' qa--myth' : ''}"><button class="qa__q" aria-expanded="false"><span>${question.myth ? '<em>Миф</em>' : ''}${esc(question.title)}</span><i></i></button><div class="qa__a"><div>${answer}</div></div></div>`
      })
    }
    if (key === 'how') items.forEach((stage, i) => {
      const el = node.find('.how__steps li').eq(i)
      if (stage.title !== old.items[i].title) el.find('h3').text(stage.title)
      if (stage.description !== old.items[i].description) el.find('p').text(stage.description)
    })
    if (key === 'safety') node.find('.protocol__list').html(items.map((item, i) =>
      `<li class="rv"><span class="protocol__n">${ordinal(i)}</span><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p></li>`).join(''))
    if (key === 'prep') node.find('.prep__tips').html(items.map((item) =>
      `<li class="rv"><h4>${esc(item.title)}</h4><p>${esc(item.description)}</p></li>`).join(''))
    if (key === 'promo') {
      replaceItems($, node, '.promo__discount, .ticket', items, old.items, (promo, _, template) => {
        if (template) return template
        if (!lines(promo.steps).length) {
          return `<div class="promo__discount rv"><h3 class="h3">${esc(promo.title)}</h3><p>${esc(promo.description)}</p>${picture(promo)}</div>`
        }
        const steps = lines(promo.steps).map((text, i) => `<li><b>${i + 1}</b><span>${esc(text)}</span></li>`).join('')
        return `<div class="ticket rv"><div class="ticket__l"><h3 class="h3">${esc(promo.title)}</h3><p class="ticket__sub">${esc(promo.description)}</p></div><div class="ticket__r"><ol>${steps}</ol></div>${promo.photo ? `<figure class="ticket__ph">${picture(promo)}</figure>` : ''}</div>`
      })
    }
    if (key === 'prices') updatePrices($, items, old.items)
  }

  const contactsNode = $('main > .contacts')
  const baselineOrder = base.sections.map((section) => section.key)
  const actualOrder = content.sections.filter((section) => section.visible).map((section) => section.key)
  if (!same(actualOrder, baselineOrder.filter((key) => byKey(key)?.visible))) {
    for (const section of content.sections) {
      if (!section.visible || required.includes(section.key)) continue
      if (Object.hasOwn(selectors, section.key)) $('main > ' + selectors[section.key]).insertBefore(contactsNode)
      else contactsNode.before(`<section class="cms-section" id="${esc(section.key)}"><div><p class="label">${esc(section.label)}</p><h2 class="h2">${esc(section.title)}</h2><p>${esc(section.description)}</p></div>${picture(section)}</section>`)
    }
  }
  if (preview) configurePreview($)
  return $.html()
}
