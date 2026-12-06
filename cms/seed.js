import { load } from 'cheerio'
import { questions } from './questions.js'

export function seed(html) {
  const $ = load(html)
  $('img[src^="./img/"]').each((_,el)=>$(el).attr('src',$(el).attr('src').slice(1)))
  const text = (el) => $(el).first().text().replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim()
  const rows = (sel, fn) =>
    $(sel)
      .toArray()
      .map((el, i) => fn($(el), i))
  const images = (sel) => rows(sel, (e) => ({ photo: e.attr('src'), title: e.attr('alt') }))
  const paragraphs = (elements) => elements.toArray().map(text).join('\n')
  const block = (key, label, title, description = '', rest = {}) => ({
    key,
    label,
    title,
    description,
    visible: true,
    ...rest,
  })
  const list = (sel) => rows(sel, (e) => ({ title: text(e.find('h3,h4')), description: text(e.find('p')) }))
  const address = (index) => {
    const element = $('.ccell__branch .ccell__v').eq(index).clone()
    element.find('br').replaceWith(', ')
    return text(element)
  }
  return {
    sections: [
      block('hero', 'Первый экран', rows('.hero__title .ln', text).join(' '), text('.hero__lead'), {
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
          details: paragraphs(e.find('template').contents().find('li')),
          description: paragraphs(e.find('.master__facts li')),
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
        items: [...rows('[data-rate]', (e) => ({
          id:e.attr('data-rate'),title: text(e.find('dt')),
          branch: text(e.closest('[data-branch-prices]').find('h3')),
          rank: text(e.closest('.ratecard__col').find('h4').clone().find('small').remove().end()),
          device: text(e.closest('dl').prev('.ratecard__dev')),
          rate: e.find('data').attr('value'),
        })),
        ...rows('.ccard',(e,i)=>({id:'cata'+i,title:'Катафорез · '+text(e.find('p')),amount:text(e.find('.ccard__v')).replace(/\D/g,'')})),
        ...rows('.wax .plist>div',(e,i)=>({id:'wax'+i,title:text(e.find('dt')),amount:text(e.find('dd')).replace(/\D/g,''),branch:'Воск и сахар'})),
        {id:'electrode',title:'Электрод',amount:$('[data-electrode]').attr('value')}],
        laser:text($('#tab-laser p')),
      }),
      block('promo', 'Акции', 'Специальные предложения', '', {
        items: [
          {
            title: text('.promo__discount h3'),
            description: text('.promo__discount p'),
            photo:'',
          },
          { title: '+5 минут', description: text('.ticket__sub'), photo: $('.ticket__ph img').attr('src'), steps: paragraphs($('.ticket__r li span')) },
        ],
      }),
      block('prep', 'Подготовка', text('.prep h2'), '', { items: list('.prep__tips li') }),
      block('faq', 'Вопросы и ответы', text('.faq h2'), text('.faq__lead'), {
        items: rows('.qa', (e) => ({
          title: text(e.find('.qa__q span').clone().find('em').remove().end()),
          myth: e.hasClass('qa--myth'),
          description: paragraphs(e.find('.qa__a p')),
        })),
      }),
      block('school', 'Обучение', text('.school h2'), text('.school h2 + p'), {
        photo: $('.school img').attr('src'),
      }),
      block('contacts', 'Контакты', text('.contacts__title'), '', {
        phone: text('.ccell a[href^="tel:"]'),
        email: text('a[href^="mailto:"]'),
        address: address(0),
        second: address(1),
        booking: $('.hero__cta a').first().attr('href'),
        telegram:$('.msgr a').eq(1).attr('href'),max:$('.msgr a').eq(0).attr('href'),vk:$('.msgr a').eq(2).attr('href'),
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
