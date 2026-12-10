import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'cheerio'
import { questions as publicQuestions } from '../src/quiz-model.js'
import { questions } from './questions.js'
import { digest, render, validate } from './render.js'
import { seed } from './seed.js'

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const base = seed(source)
const library = readdirSync(new URL('../public/img/', import.meta.url)).map((file) => '/img/' + file)
const upload = '/photos/de305d54-75b4-431b-adb2-eb6b9e546014.webp'
const locate = (content, key) => content.sections.find((section) => section.key === key)
const custom = {
  key: 'text-c62a920f-e022-4cfb-a5b7-84e997e8fa7a',
  label: 'Обновление', title: 'Новый раздел', description: 'Информация о студии',
  visible: true, photo: upload,
}
const textWithTags = 'Текст <mark>с разметкой</mark> & "кавычками"'
const asNumber = (text) => Number(text.replace(/\D/g, ''))

function edited(fn) {
  const content = structuredClone(base)
  fn(content)
  return content
}

function publish(fn, html = source) {
  const content = edited(fn)
  validate(content, base, [...library, upload])
  return load(render(html, content, base))
}

function editPrice(content, id, fields) {
  Object.assign(locate(content, 'prices').items.find((item) => item.id === id), fields)
}

test('Исходные данные валидны и рендер без правок сохраняет исходную страницу', () => {
  validate(base, base, library)
  assert.equal(base.sections.length, 14)
  assert.equal(locate(base, 'masters').items.length, 6)
  assert.match(locate(base, 'masters').items[0].details, /\n/)
  assert.match(locate(base, 'faq').items[5].description, /\nПоэтому/)
  assert.equal(locate(base, 'prices').items.length, 29)
  assert.deepEqual(questions, publicQuestions)
  assert.equal(render(source, JSON.parse(JSON.stringify(base)), base), source)
  assert.match(digest(source), /^[0-9a-f]{64}$/)
  assert.equal(digest(render(source, base, base)), digest(source))
})

test('Обновляет заголовки, FAQ, SEO и публичную конфигурацию квиза', () => {
  const $ = publish((content) => {
    Object.assign(locate(content, 'hero'), { title: 'Обновлённый первый экран', caption: 'Студия',
      description: textWithTags, button: 'Выбрать время', price: '1 200 ₽' })
    locate(content, 'method').title = textWithTags
    const faq = locate(content, 'faq')
    faq.items.splice(1, 0, { title: textWithTags, description: `${textWithTags}\nВторой абзац`, myth: true })
    content.seo.title = textWithTags
    content.quiz.auto = false
    content.quiz.title = textWithTags
    content.quiz.items[0].title = textWithTags
    content.quiz.items[0].options = content.quiz.items[0].options.replace('Лицо', textWithTags)
  })
  assert.equal($('.hero__title .ln').text(), 'Обновлённый первый экран')
  assert.equal($('.hero__eyebrow').text(), 'Студия')
  assert.equal($('.hero__lead').text(), textWithTags)
  assert.equal($('.hero__lead mark').length, 0)
  assert.equal($('#method .label').text(), textWithTags)
  assert.equal($('.manifesto__text mark').text(), 'любого цвета')
  assert.equal($('.hero__cta a').first().text().trim(), 'Выбрать время')
  assert.equal($('.hero__cta a').first().find('svg').length, 1)
  assert.equal($('.hero__trial-v').text(), '1 200 ₽')
  assert.equal($('.electro-terms > div').eq(1).find('dd').text(), '1 200 ₽')
  assert.equal($('.faq__list .qa').length, 12)
  const item = $('.qa').eq(1)
  assert.equal(item.find('em').text(), 'Миф')
  assert.equal(item.find('.qa__a p').first().text(), textWithTags)
  assert.equal(item.find('.qa__a p').last().text(), 'Второй абзац')
  assert.equal(item.find('mark').length, 0)
  assert.equal($('.qa').eq(6).find('.qa__a p').length, 2)
  assert.equal($('title').text(), textWithTags)
  assert.equal($('meta[property="og:title"]').attr('content'), textWithTags)
  assert.equal($('meta[property="og:description"]').attr('content'), load(source)('meta[property="og:description"]').attr('content'))
  assert.equal($('.quiz-banner h3').text(), textWithTags)
  const { quiz, preview, phone } = JSON.parse($('body').attr('data-content'))
  assert.equal(quiz.auto, false)
  assert.equal(quiz.items[0].title, textWithTags)
  assert.equal(quiz.items[0].options.split('\n')[0], textWithTags)
  assert.equal(preview, false)
  assert.equal(phone, locate(base, 'contacts').phone)
})

test('Обновляет цены, подписи и исходный результат калькулятора', () => {
  const $ = publish((content) => {
    editPrice(content, 'w-top-std-body', { title: 'Руки и ноги', rate: '71' })
    editPrice(content, 'cata0', { title: 'Катафорез · Базовый', amount: '299' })
    editPrice(content, 'wax0', { title: 'Подмышки', amount: '777' })
    editPrice(content, 'electrode', { amount: '240' })
    locate(content, 'prices').laser = 'Запись открыта'
  })
  const rate = $('[data-rate="w-top-std-body"]')
  assert.equal(rate.find('dt').text(), 'Руки и ноги')
  assert.equal(rate.find('data').attr('value'), '71')
  assert.equal(rate.find('data').text(), '71 ₽/мин')
  assert.equal(asNumber(rate.find('i').text()), 4260)
  assert.equal($('[data-electrode]').attr('value'), '240')
  assert.equal($('[data-l-time]').closest('li').next().find('b').text(), '240 ₽')
  assert.equal(asNumber($('[data-total]').text()), 4500)
  const cata = $('input[name=cata]').eq(1)
  assert.equal(cata.attr('value'), '299')
  assert.equal(cata.next().text(), 'Базовый299 ₽')
  assert.equal($('.ccard__k').first().text(), 'Базовый')
  assert.equal($('.ccard__v').first().text(), '299 ₽')
  assert.equal($('.wax .plist dt').first().text(), 'Подмышки')
  assert.equal($('.wax .plist dd').first().text(), '777 ₽')
  assert.equal($('#tab-laser p').text(), 'Запись открыта')
})

test('Обновляет контакты, подписи филиалов и структурированные данные', () => {
  const schema = JSON.stringify({ '@graph': [1, 2].map(() => ({ address: {}, hasMap: 'https://example.com/map' })) })
  const html = source.replace('</head>', `<script type="application/ld+json">${schema}</script></head>`)
  const address = 'ул. Садовая, 12, офис <mark>412</mark>'
  const booking = 'https://example.com/book?a=1&b=2'
  const $ = publish((content) => {
    Object.assign(locate(content, 'contacts'), { title: 'Связаться со студией', phone: '+7 (999) 321-45-67',
      email: 'studio+info@example.com', address, booking, telegram: 'https://example.com/messages',
      vk: 'https://example.com/social' })
  }, html)
  assert.equal($('.contacts__title').text(), 'Связаться со студией')
  assert.equal($('a[href^="tel:"]').attr('href'), 'tel:+79993214567')
  assert.equal($('a[href^="mailto:"]').attr('href'), 'mailto:studio%2Binfo@example.com')
  assert.equal($('a[href]').toArray().filter((el) => $(el).attr('href') === booking).length, 7)
  assert.equal($('.msgr a').eq(1).attr('href'), 'https://example.com/messages')
  assert.equal($('#address-permyakova .ccell__v').text(), address)
  assert.equal($('#address-permyakova .ccell__v mark').length, 0)
  assert.equal($('#address-permyakova .ccell__links').length, 0)
  assert.equal($('#address-nekrasova .ccell__links').length, 1)
  assert.equal($('#rates-permyakova').text(), 'Садовая, 12')
  assert.equal($('[data-calc-address]').text(), 'Садовая, 12')
  assert.match($('input[name=branch]').first().next().text(), /^Садовая, 12/)
  const ld = $('script[type="application/ld+json"]').text()
  assert.ok(!ld.includes('<'))
  const [first, second] = JSON.parse(ld)['@graph']
  assert.equal(first.address.streetAddress, address)
  assert.equal(first.hasMap, undefined)
  assert.equal(second.hasMap, 'https://example.com/map')
  assert.equal(second.telephone, '+7 (999) 321-45-67')
  assert.deepEqual(second.sameAs, ['https://example.com/social'])
})

test('Скрывает и переставляет разделы, добавляет текст и фото из медиатеки', () => {
  const $ = publish((content) => {
    locate(content, 'how').visible = false
    locate(content, 'results').visible = false
    content.sections = content.sections.filter((section) => !['prep', 'prices'].includes(section.key))
    const faq = content.sections.splice(content.sections.indexOf(locate(content, 'faq')), 1)[0]
    content.sections.splice(1, 0, { ...custom, title: textWithTags }, faq)
    locate(content, 'studio').items.push({ photo: upload, title: textWithTags })
    locate(content, 'masters').items.push({ photo: upload, title: 'Имя Фамилия', description: 'О мастере', details: textWithTags })
    locate(content, 'promo').items.push({ title: 'Акция', photo: upload, steps: `Первый шаг\n${textWithTags}` })
  })
  const sections = $('main > section')
  assert.equal(sections.length, 11)
  assert.equal(sections.eq(0).attr('id'), 'top')
  assert.equal(sections.eq(1).attr('id'), custom.key)
  assert.equal(sections.eq(2).attr('id'), 'faq')
  assert.equal(sections.last().attr('id'), 'contacts')
  assert.equal(sections.eq(1).find('h2').text(), textWithTags)
  assert.equal(sections.eq(1).find('img').attr('src'), upload)
  assert.equal($('.how, .results, .prices, .prep, [data-lightbox]').length, 0)
  assert.equal($('a[href="#results"], a[href="#prices"], a[href="#contraindications"]').length, 0)
  assert.equal($('.hero__trial').attr('href'), '#messengers')
  assert.equal($('.studio__grid img').last().attr('alt'), textWithTags)
  assert.equal($('.master').length, 7)
  assert.equal($('.hero__meta > div').eq(2).find('dt').text(), '7')
  assert.equal($('.master').eq(0).find('img').attr('width'), load(source)('.master img').first().attr('width'))
  const newMaster = $('.master').last()
  assert.equal(newMaster.find('.master__name').html(), 'Имя<br>Фамилия')
  assert.equal(newMaster.find('template').contents().find('li').text(), textWithTags)
  assert.equal(newMaster.find('template').contents().find('mark').length, 0)
  assert.equal($('.ticket__big').text(), '+5минут')
  assert.equal($('.ticket').last().find('li span').last().text(), textWithTags)
})

test('В статическом предпросмотре скрыт загрузчик, сохранены ресурсы и отключены действия', () => {
  const html = source.replace('</head>', '<link rel="stylesheet" href="./assets/index.css"></head>')
  const content = edited((draft) => draft.sections.splice(1, 0, custom))
  validate(content, base, [...library, upload])
  const $ = load(render(html, content, base, true))
  assert.equal($('script, .preloader, a[href], a[target], [onsubmit]').length, 0)
  assert.equal($('link[rel=stylesheet]').attr('href'), '/assets/index.css')
  assert.match($('head > style').text(), /\.rv-img/)
  assert.equal($('meta[name=robots]').attr('content'), 'noindex, nofollow')
  assert.equal(JSON.parse($('body').attr('data-content')).preview, true)
  assert.equal($('.cms-section img').attr('src'), upload)
})

test('Предсказуемо отклоняет неполные, неподдерживаемые и недопустимые поля', () => {
  const rejected = [
    [(draft) => delete draft.quiz.items, /настройки квиза/],
    [(draft) => delete draft.quiz.items[0].options, /вопрос квиза/],
    [(draft) => { draft.quiz.items[0].options = 'Один вариант' }, /варианты ответов/],
    [(draft) => { draft.seo.description = '' }, /описание для поиска/],
    [(draft) => { draft.sections[0].visible = false }, /обязательны/],
    [(draft) => draft.sections.unshift(draft.sections.pop()), /на своих местах/],
    [(draft) => draft.sections.push(draft.sections[0]), /порядок разделов/],
    [(draft) => draft.sections.splice(2, 0, { ...custom, key: 'text-invalid' }), /Неизвестный раздел/],
    [(draft) => { draft.sections[0].items = {} }, /Недопустимое поле/],
    [(draft) => { draft.sections[0].unexpected = 'text' }, /Недопустимое поле/],
    [(draft) => { draft.sections[0].button = '' }, /поля первого экрана/],
    [(draft) => { locate(draft, 'how').items.pop() }, /четыре этапа/],
    [(draft) => { locate(draft, 'studio').items[0].photo = '/img/non-existing.webp' }, /Фотография не найдена/],
    [(draft) => { locate(draft, 'masters').items[0].photo = '' }, /Выберите фотографию/],
    [(draft) => { locate(draft, 'results').items[0].category = 'Руки' }, /Выберите зону/],
    [(draft) => { locate(draft, 'faq').items[0].description = '' }, /Заполните описание/],
    [(draft) => editPrice(draft, 'w-top-std-body', { rate: '1000000' }), /Укажите сумму/],
    [(draft) => editPrice(draft, 'w-top-std-body', { rate: '9\n' }), /Укажите сумму/],
    [(draft) => editPrice(draft, 'electrode', { id: 'another' }), /состав тарифов/],
    [(draft) => editPrice(draft, 'w-top-std-body', { branch: 'Другая локация' }), /параметры тарифа/],
    [(draft) => { locate(draft, 'contacts').phone = '-------' }, /телефон и почту/],
    [(draft) => { locate(draft, 'contacts').address = '' }, /адреса филиалов/],
    [(draft) => { locate(draft, 'contacts').booking = 'http://example.com/book' }, /ссылки https/],
    [(draft) => { locate(draft, 'contacts').booking = 'https://user@example.com/book' }, /ссылки https/],
  ]
  for (const [edit, message] of rejected) {
    assert.throws(() => validate(edited(edit), base, library), message)
  }
  const photo = '//example.com/a.webp'
  assert.throws(() => validate(edited((draft) => { locate(draft, 'school').photo = photo }), base, [photo]), /Фотография не найдена/)
})

const dist = new URL('../dist/index.html', import.meta.url)
let built
try { built = readFileSync(dist, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }

test('Собранный шаблон сохраняет поисковую разметку и загружает стили в предпросмотре', { skip: !built }, () => {
  const baseline = seed(built)
  validate(baseline, baseline, library)
  assert.equal(render(built, baseline, baseline), built)
  const content = structuredClone(baseline)
  content.seo.description = 'Описание страницы для поиска'
  const page = load(render(built, content, baseline))
  assert.equal(page('meta[name=description]').attr('content'), content.seo.description)
  assert.equal(page('meta[property="og:description"]').attr('content'), content.seo.description)
  assert.equal(page('script[type="application/ld+json"]').length, 1)
  const preview = load(render(built, content, baseline, true))
  assert.match(preview('link[rel=stylesheet]').attr('href'), /^\/assets\/.+\.css$/)
})
