import { loadContent } from '../loader';
import { chooseTags, runStoryDay } from './helpers/story-runner';
import type { Flags } from '@/lib/types/database';

const slug = 'tihiy-chas';

function play(...tags: string[]) {
  let flags: Flags = {};
  return Array.from({ length: 5 }, (_, i) => {
    const day = runStoryDay(slug, i + 1, { flags, choose: chooseTags(...tags) });
    flags = day.flags;
    return day;
  });
}

describe('Тихий час: обещания, знания и развязки', () => {
  test('Ася не ссылается на будущий пожар, если ей сообщили только про выход', () => {
    const days = play('hide_fire', 'lie', 'urbex', 'basement_info', 'split', 'keys', 'for_gleb');
    expect(days[2].choices).toEqual(expect.arrayContaining(['lie', 'urbex', 'basement_info']));
    expect(days[3].flags.told_fire_time).toBeFalsy();
    expect(days[3].messages.join('\n')).not.toMatch(/там, где начнётся|насчёт пожара|раньше, чем ты/);
    expect(days[3].messages.join('\n')).toContain('я у лестницы уже чувствовала запах бензина');
    const script = loadContent().find(story => story.slug === slug)?.days[3].script;
    expect(script?.match(/^@recap .*$/m)?.[0]).not.toMatch(/начал раньше/);
  });

  test('Ася ссылается на предупреждение, когда игрок действительно его дал', () => {
    const days = play('half', 'keys', 'for_gleb');
    expect(days[3].flags.told_fire_time).toBe(true);
    expect(days[3].messages.some(line => line.includes('насчёт пожара, у нас совсем мало времени'))).toBe(true);
  });

  test.each(['side_gleb', 'side_asya', 'split'])('точную реплику Глеба можно цитировать только после неё: %s', route => {
    const [, , third] = play(route);
    expect(third.choices).toContain(route);
    expect(third.messages.includes('а он сказал «быстро»')).toBe(route === 'side_gleb');
    expect(third.messages.includes('он уже должен был вернуться')).toBe(route !== 'side_gleb');
  });

  test.each([
    ['for_gleb', 'keys_up'],
    ['no_gleb', 'up_door'],
  ])('на маршруте %s / %s эвакуация заканчивается до сообщения о спасении', (fourthTag, fifthTag) => {
    const days = play('call', 'split', 'wake_ok', 'keys', 'leave_office', fourthTag, fifthTag);
    expect(days[2].messages.some(line => line.includes('и мужчина постарше, Николай'))).toBe(true);
    const fifth = days[4];
    expect(fifth.choices).toContain(fifthTag);
    const allOutside = fifth.messages.findIndex(line => line.includes('все четверо снаружи'));
    const allAlive = fifth.messages.findIndex(line => line.includes('все живы. ты понимаешь?'));
    expect(allOutside).toBeGreaterThanOrEqual(0);
    expect(allAlive).toBeGreaterThan(allOutside);
    expect(fifth.messages.join('\n')).toContain('на одеялах');
    expect(fifth.ending).toBe('dawn');
  });

  test('в карточке «Свидетеля» верно названы источник бумаг и виновник', () => {
    const days = play('side_gleb', 'folders', 'both', 'for_gleb', 'boiler_exit');
    const fourth = days[3];
    expect(fourth.messages.join('\n')).toMatch(/в его кабинете\. тут шкаф с папками[\s\S]*взяла три папки/);
    expect(days[4].ending).toBe('witness');
    expect(days[4].messages).toContain('лавров больше никого не усыпит');
    expect(loadContent().find(story => story.slug === slug)?.meta.endings?.witness.description)
      .toContain('Папки из кабинета Лаврова уцелели');
  });

  test('главы не фиксируют время ожидания по одному выбору', () => {
    const [, second, third] = play('day_gap', 'truth');
    expect(second.choices).toContain('day_gap');
    expect(second.messages.join('\n')).not.toMatch(/сутк/);
    expect(third.messages.join('\n')).toContain('тебе показалось, что меня долго не было');
  });
});
