/** Authored visuals for published photo messages. Captions remain the source of truth. */
export type StoryVisual =
  | {kind: "photo"; src: string; width?: number; height?: number; fragment?: boolean; stamp?: string; greeting?: string}
  | {kind: "document"; title: string; theme: "paper" | "grid" | "receipt" | "screen" | "phone" | "badge" | "envelope"}
  | {kind: "chess"; title: string};

export const PHOTO_CATALOG: Array<StoryVisual & {match: string}> = [
  { match: "Кадр из описи № 47: двое детей", kind: "photo", src: "/story-media/nevostrebovannoe/platform.webp", width: 900, height: 600, stamp: "17.10.2003" },
  { match: "Выцветший билет с полукруглой вырубкой", kind: "photo", src: "/story-media/nevostrebovannoe/ticket.webp", width: 900, height: 600 },
  { match: "Зелёная служебная дверь в мокром кирпиче", kind: "photo", src: "/story-media/nevostrebovannoe/door.webp", width: 900, height: 600 },
  { match: "Копия расписки из ячейки 47:", kind: "document", title: "Расписка о хранении · № 47", theme: "receipt" },
  { match: "Возвращённый конверт с пометкой", kind: "document", title: "Возвращённое письмо · ноябрь 2003", theme: "envelope" },
  {
    "match": "Ночь. Вспышка выхватывает лодку с мотором. За рулём смеётся Марк. Рядом Дима с бутылкой и Кира, она прикрывает лицо. Кадр с носа лодки. В углу оранжевые цифры: 14 7 '17 1:52",
    "kind": "photo",
    "src": "/story-media/boat.webp",
    "width": 720, "height": 480,
    "stamp": "14 7 '17 1:52"
  },
  {
    "match": "Ночь. Лодка. За рулём Марк, рядом Дима и Кира. 14 7 '17 1:52",
    "kind": "photo",
    "src": "/story-media/boat.webp",
    "width": 720, "height": 480,
    "stamp": "14 7 '17 1:52"
  },
  {
    "match": "14.07.2017, 01:52. За рулём ты",
    "kind": "photo",
    "src": "/story-media/boat.webp",
    "width": 720, "height": 480,
    "stamp": "14 7 '17 1:52"
  },
  {
    "match": "Записка Леры: «2:30 говорю с М. про 14 июля»",
    "kind": "document",
    "title": "Записка Леры",
    "theme": "grid"
  },
  {
    "match": "Серебряная серьга-капелька на снегу. Рядом след от лыжи",
    "kind": "photo",
    "src": "/story-media/earring.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Листок из блокнота в клетку, Лерин почерк, без заглавных: «если вы это читаете — значит, я не вернулась из сарая. 2:30 говорю с М. про 14 июля. запись тут же. плёнка у тёмы. не дайте им опять соврать. ",
    "kind": "document",
    "title": "Записка Леры",
    "theme": "grid"
  },
  {
    "match": "Ночь. Вспышка выхватывает лодку с мотором. За рулём смеётся Марк. Рядом Дима с бутылкой и Кира, она прикрывает лицо. В углу оранжевые цифры: 14 7 '17 1:52",
    "kind": "photo",
    "src": "/story-media/boat.webp",
    "width": 720, "height": 480,
    "stamp": "14 7 '17 1:52"
  },
  {
    "match": "Телематика служебной машины: четверги — до полуночи в Ильинке",
    "kind": "document",
    "title": "Автопарк · телематика",
    "theme": "screen"
  },
  {
    "match": "Зольник банной печи. Оплавленный блистер, надпись «…ГОКСИН 0,25 мг». Рядом — банка с окурками, тонкие сигареты с белым фильтром",
    "kind": "photo",
    "src": "/story-media/ashes.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Последняя страница тетради. Карандаш: «23.10 — тошнит. 30.10 — всё жёлтое. 6.11 — сердце скачет. 13.11 — совсем плохо. Пятницы. После четвергов. Кто по четвергам? М., С., А. М. и С. уезжают в десять. Остаётся А.? Не верю. Чай?»",
    "kind": "document",
    "title": "Тетрадь Фёдора Ковалёва",
    "theme": "grid"
  },
  {
    "match": "Ниже, ручкой, очень криво: «14.11. Таблетница. Код. Утром спросить ",
    "kind": "document",
    "title": "Тетрадь Фёдора Ковалёва",
    "theme": "grid"
  },
  {
    "match": "Пачка аптечных чеков, сколотая скрепкой. Сверху крупно ручкой: «Дигоксин». Даты: 28.09, 24.10, 03.11, 11.11",
    "kind": "document",
    "title": "Аптечные чеки",
    "theme": "receipt"
  },
  {
    "match": "Скриншот: «Автопарк · А 470 КП 71 · Audi A6 · Ковалёв С. А.». Стоянки: 22.10 — Ильинка, 18:06–00:04. 29.10 — Ильинка, 18:11–00:07. 05.11 — Ильинка, 18:02–00:09. 12.11 — Ильинка, 18:15–00:05. 14.11 — Ильинка, 17:58–23:31",
    "kind": "document",
    "title": "Автопарк · телематика",
    "theme": "screen"
  },
  {
    "match": "Чёрно-белый снимок 1992 года: молодой Фёдор Семёнович в белом халате у печи, в руках — противень с пряниками. На противне выложено «КОВАЛЁВЪ»",
    "kind": "photo",
    "src": "/story-media/bakery.webp",
    "width": 720, "height": 480,
    "stamp": "1992"
  },
  {
    "match": "Шахматная доска на столе деда. Партия не доиграна: у белых ферзь под ударом, на краю доски — его очки с толстыми стёклами",
    "kind": "chess",
    "title": "Недоигранная партия"
  },
  {
    "match": "Недоигранная партия на дедовом столе. Ход белых",
    "kind": "chess",
    "title": "Недоигранная партия"
  },
  {
    "match": "Кабачок размером с небольшую торпеду лежит на табуретке. Рядом для масштаба — кот Барсик, недовольный",
    "kind": "photo",
    "src": "/story-media/zucchini.webp"
  },
  {
    "match": "Ночной мост в свете фонарей. Ограждения нет. Посередине — яма под замену пролёта, обнесённая лентой. Табличка «Ремонт. Объезд по новому мосту»",
    "kind": "photo",
    "src": "/story-media/broken-bridge.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Небо над рекой. Две яркие полосы метеоров крест-накрест. Внизу — тёмный силуэт моста",
    "kind": "photo",
    "src": "/story-media/meteors.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Восход над Ясной. Розовая вода, туман, на перилах нового моста сидят две вороны",
    "kind": "photo",
    "src": "/story-media/dawn.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Открытка: рыжий кот сидит в фарфоровой чашке среди роз. Блестящая надпись «Доброй ночи! Пусть ангел охраняет ваш сон»",
    "kind": "photo",
    "src": "/story-media/cat-postcard.webp",
    "width": 720, "height": 480,
    "greeting": "Доброй ночи! Пусть ангел охраняет ваш сон"
  },
  {
    "match": "Экран телефона: девочка лет шести в больничной пижаме с зайцами, огромный плюшевый медведь за её спиной в коридоре. Она машет в камеру и показывает пальцем на медведя",
    "kind": "photo",
    "src": "/story-media/hospital-girl.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Тусклая лампа в соседнем боксе. На бетоне сидит худой парень в толстовке, руки стянуты стяжками, на запястьях красные следы. Рот заклеен. Глаза бешеные — он смотрит не на Гошу. Мимо него, в дверной проём",
    "kind": "photo",
    "src": "/story-media/shmel.webp",
    "fragment": true,
    "width": 720, "height": 360
  },
  {
    "match": "Два кадра рядом: отражение руки на видео с Костей и рука Бахрама сейчас, в гараже. Те же часы. Стальной браслет, красная стрелка",
    "kind": "photo",
    "src": "/story-media/watch-comparison.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Старая кнопочная «нокия» на ладони Лис. На экране последнее сообщение: «Встреча в шесть. Все шестеро. Часы — первым. Потом — как договаривались»",
    "kind": "document",
    "title": "Последнее сообщение",
    "theme": "phone"
  },
  {
    "match": "При свете лампы гаража: плотный конверт, на нём перьевой ручкой: «Алисе. Если меня не станет — в полицию, не в фонд. Дед»",
    "kind": "document",
    "title": "Конверт для Алисы",
    "theme": "envelope"
  },
  {
    "match": "Особняк Зелинского вечером. Все окна второго этажа горят, на ступенях красная дорожка, у входа швейцар с зонтом. На тротуаре блестят лужи с отражениями фонарей",
    "kind": "photo",
    "src": "/story-media/mansion.webp"
  },
  {
    "match": "При свете экрана телефона: плотный конверт, на нём перьевой ручкой: «Алисе. Если меня не станет — в полицию, не в фонд. Дед». Внутри видны края бумаг и чёрно-белых фотографий",
    "kind": "document",
    "title": "Конверт для Алисы",
    "theme": "envelope"
  },
  {
    "match": "Экран кнопочной «нокии»: «Всё по плану. Едут все. Часы при них. Конверт в тайнике». Отправлено",
    "kind": "document",
    "title": "Последнее сообщение",
    "theme": "phone"
  },
  {
    "match": "Стоп-кадр из видео. Костя сидит на стуле в пустой комнате, бледный, с заклеенной бровью. За ним чёрное окно. В стекле отражается чья-то рука — массивные часы со стальным браслетом и красной секундной стрелкой",
    "kind": "photo",
    "src": "/story-media/kostya.webp",
    "fragment": true,
    "width": 720, "height": 480
  },
  {
    "match": "Ваш подъезд. Дверь с облупленной синей краской, лавочка, на ней кто-то оставил пакет с мандаринами. Снимок сделан сегодня",
    "kind": "photo",
    "src": "/story-media/blue-door.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Тонкое золотое кольцо с маленьким голубым камнем на широкой ладони таксиста. Рядом — лупа Вадика с пульта",
    "kind": "photo",
    "src": "/story-media/ring-hand.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Крупно: внутренняя сторона кольца. Курсив: «Л. от А. Р.»",
    "kind": "photo",
    "src": "/story-media/ring-engraving.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Групповое фото у ёлки в холле «Волны». В углу — охранник в чёрной форме, лет тридцати пяти, коротко стриженный",
    "kind": "photo",
    "src": "/story-media/hotel-party.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Пропуск на шнурке: «Ремез Групп. Служба безопасности. Котов Д. А.»",
    "kind": "document",
    "title": "Служебный пропуск",
    "theme": "badge"
  },
  {
    "match": "Мужчина лет шестидесяти, седой, в дорогой куртке, привязан к офисному стулу скотчем. Бетонная стена, на ней облупленная надпись «ЦЕХ 3». Лицо в свете фонарика",
    "kind": "photo",
    "src": "/story-media/gruzdev-chair.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Тот же мужчина. Рядом со стулом на бетоне лежит строительный нож",
    "kind": "photo",
    "src": "/story-media/gruzdev-floor.webp",
    "width": 720, "height": 480
  },
  {
    "match": "Мужчина на стуле. Над его головой — рука с ножом, лезвие у самого уха",
    "kind": "photo",
    "src": "/story-media/gruzdev-threat.webp",
    "width": 720, "height": 480
  }
];

/** Preserve exact resolved story text; do not mistake the phone brand for its message. */
export function evidenceText(theme: Extract<StoryVisual,{kind:'document'}>['theme'], body:string):string {
  const quotes=Array.from(body.matchAll(/«([^»]+)»/g),m=>m[1]);
  if(theme==='phone' && quotes.length)return quotes[quotes.length-1];
  return ['envelope','grid'].includes(theme) && quotes.length ? quotes.join('\n\n') : body;
}
