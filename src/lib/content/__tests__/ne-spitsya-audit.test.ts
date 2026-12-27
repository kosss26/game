import { chooseTags, runStoryDay } from './helpers/story-runner';
import { loadContent } from '../loader';

const story = 'ne-spitsya';
const text = (result: ReturnType<typeof runStoryDay>) => result.messages.join('\n');

describe('Не спится: маршрутные регрессии', () => {
  test.each(['ev_ring', 'ring_police'])('кольцо без записи не ведёт к аресту: %s', ring => {
    const noRecord = runStoryDay(story, 5, { tag: 'last_req', flags: { has_ring: true, [ring]: true } });
    expect(noRecord.ending).toBe('ekho');
    expect(text(noRecord)).not.toContain('Ремеза взяли в аэропорту');

    const withRecord = runStoryDay(story, 5, { tag: 'last_req', flags: { has_ring: true, [ring]: true, record_police: true } });
    expect(withRecord.ending).toBe('rassvet');
    expect(text(withRecord)).toContain('Прокурор получил запись');
  });

  test('запись, отправленная публично, также передана прокурору', () => {
    const result = runStoryDay(story, 4, {
      tag: 'rec_file',
      choose: chooseTags('rec_air', 'ring_keep', 'lz_skip', 'lf_life', 'deal_no', 'rel_stall'),
    });
    expect(result.flags.ev_record).toBe(true);
    expect(result.flags.record_police).toBe(true);
    expect(text(result)).toContain('переслал соколовой оригинал из чата');
  });

  test('запись в эфире во время звонка Ремеза тоже доходит до прокуратуры', () => {
    const result = runStoryDay(story, 5, {
      tag: 'remez_call',
      flags: { has_record: true, location_public: true },
      choose: chooseTags('rz_on', 'rz_record', 'lt_q', 'lt_honest', 'lt_sok', 'keep_air', 'fin_name'),
    });
    expect(result.ending).toBe('rassvet');
    expect(text(result)).toContain('Вадик переслал мне исходный файл');
    expect(text(result)).toContain('Запись у прокуратуры');
  });

  test('02:31 — начало кампании, а не первое сообщение Натальи', () => {
    const result = runStoryDay(story, 2, { tag: 'q2', choose: chooseTags('q2_soft', 'b_air') });
    const early = result.messages.findIndex(line => line.includes('Это провокация конкурентов'));
    const later = result.messages.findIndex(line => line.includes('С 02:31 сорок аккаунтов'));
    expect(early).toBeGreaterThanOrEqual(0);
    expect(later).toBeGreaterThan(early);
    const clue = loadContent().find(entry => entry.slug === story)?.meta?.clues?.bots?.text;
    expect(clue).toContain('рассылают в чате');
    expect(clue).not.toContain('созданных');
  });

  test.each([false, true])('для города адрес назван ровно один раз (найден в эфире: %s)', onAir => {
    const route = onAir
      ? runStoryDay(story, 3, { tag: 'ch_air', flags: { clue_tram: true, clue_horn: true }, choose: chooseTags('fa_defend') })
      : runStoryDay(story, 3, { tag: 'ch_sok', flags: { sok_voice1: true, sok_voice2: true }, choose: chooseTags('fa_defend') });
    expect(route.flags.clue_location).toBe(true);
    expect(Boolean(route.flags.location_public)).toBe(onAir);
    const reveal = runStoryDay(story, 4, { tag: 'lz_life', flags: route.flags });
    expect(text(reveal).includes('Вы передаёте названный Лизой адрес')).toBe(!onAir);
    expect(reveal.flags.location_public).toBe(true);
    const ending = runStoryDay(story, 5, { tag: 'dawn', flags: reveal.flags });
    expect(text(ending)).toContain('я у элеватора');
    expect(text(ending)).not.toContain('Мы ждём Лизу у старого мукомольного');
  });

  test('в старом сохранении в пятой главе адрес звучит до приезда Рустама', () => {
    const legacy = runStoryDay(story, 5, { tag: 'dawn', flags: { clue_location: true, lisa_public: true } });
    const announcement = legacy.messages.findIndex(line => line.includes('Мы ждём Лизу у старого мукомольного'));
    const rustam = legacy.messages.findIndex(line => line.includes('я у элеватора'));
    expect(announcement).toBeGreaterThanOrEqual(0);
    expect(rustam).toBeGreaterThan(announcement);
  });

  test('крик слышен городу после истечения семи секунд', () => {
    const result = runStoryDay(story, 4, { tag: 'gp_scream' });
    expect(text(result)).toContain('семь секунд уже прошли. Крик слышит весь город');
    expect(text(result)).toContain('Я это слышала. Мазур тоже');
  });
});
