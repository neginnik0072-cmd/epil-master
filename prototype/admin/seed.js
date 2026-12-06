import { readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { questions } from '../../src/quiz-model.js'

export function seed() {
  const $ = load(readFileSync('../../index.html', 'utf8'))
  const text = (el) => $(el).first().text().replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim()
  const rows = (sel, fn) =>
    $(sel)
      .toArray()
      .map((el, i) => fn($(el), i))
  const images = (sel) => rows(sel, (e) => ({ photo: e.attr('src'), title: e.attr('alt') }))
  const block = (key, label, title, description = '', rest = {}) => ({
    key,
    label,
    title,
    description,
    visible: true,
    ...rest,
  })
  const list = (sel) => rows(sel, (e) => ({ title: text(e.find('h3,h4')), description: text(e.find('p')) }))
  return {
    sections: [
      block('hero', 'Первый экран', 'Гладкая кожа — навсегда', text('.hero__lead'), {
        caption: text('.hero__eyebrow'),
        button: text('.hero__cta a'),
        price: text('.hero__trial-v'),
      }),
      block('method', 'О методе', 'Электроэпиляция', text('.manifesto__text')),
      block('how', 'Этапы процедуры', text('#how-title'), '', { items: list('.how__steps li') }),
      block('compare', 'Сравнение методов', text('.compare h2'), text('.compare__lead')),
      block('safety', 'Безопасность', text('.protocol h2'), '', { items: list('.protocol__list li') }),
      block('masters', 'Мастера', text('.masters h2'), text('.masters__intro h2 + p'), {
        items: rows('.master', (e) => ({
          title: e.find('img').attr('alt'),
          photo: e.find('img').attr('src'),
          rank: text(e.find('.master__rank')),
          year: text(e.find('figcaption b')),
          description: e.find('.master__facts li').toArray().map(text).join('\n'),
        })),
      }),
      block('studio', 'Фотографии студии', text('.studio h2'), '', { items: images('.studio img') }),
      block('results', 'До и после', text('.results h2'), '', {
        items: rows('.rcard', (e) => ({
          title: e.find('img').attr('alt'),
          photo: e.find('img').attr('src'),
          category: e.attr('data-cat') === 'face' ? 'Лицо' : 'Тело',
        })),
      }),
      block('prices', 'Услуги и цены', text('.prices h2'), text('.prices__lead'), {
        items: rows('[data-rate]', (e) => ({
          title: text(e.find('dt')),
          branch: text(e.closest('[data-branch-prices]').find('h3')),
          rank: text(e.closest('.ratecard__col').find('h4').clone().find('small').remove().end()),
          device: text(e.closest('dl').prev('.ratecard__dev')),
          rate: e.find('data').attr('value'),
        })),
      }),
      block('promo', 'Акции', 'Специальные предложения', '', {
        items: [
          {
            title: text('.promo__discount h3'),
            description: text('.promo__discount p'),
            photo: '/img/s-gift.webp',
          },
          { title: '+5 минут в подарок', description: text('.ticket__sub'), photo: '' },
        ],
      }),
      block('prep', 'Подготовка', text('.prep h2'), '', { items: list('.prep__tips li') }),
      block('faq', 'Вопросы и ответы', text('.faq h2'), text('.faq__lead'), {
        items: rows('.qa', (e) => ({
          title: text(e.find('.qa__q span')),
          description: text(e.find('.qa__a')),
        })),
      }),
      block('school', 'Обучение', text('.school h2'), text('.school h2 + p'), {
        photo: $('.school img').attr('src'),
      }),
      block('contacts', 'Контакты', 'Контакты', '', {
        phone: text('.ccell a[href^="tel:"]'),
        email: text('a[href^="mailto:"]'),
        address: 'ул. Пермякова, 7/1, офис 724',
        second: 'ул. Некрасова, 10, офис 618',
        booking: $('.hero__cta a').first().attr('href'),
      }),
    ],
    quiz: {
      title: 'Какой способ удаления волос подойдёт именно вам?',
      auto: true,
      items: questions.map(([title, opts]) => ({ title, options: Object.values(opts).join('\n') })),
    },
    seo: { title: text('title'), description: $('meta[name="description"]').attr('content') },
  }
}
