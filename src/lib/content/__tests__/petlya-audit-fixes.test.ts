import { loadContent } from '../loader';
import { chooseTags, runStoryDay } from './helpers/story-runner';

const day5 = (options?: Parameters<typeof runStoryDay>[2]) => runStoryDay('petlya', 5, options);
const wholeText = (r: ReturnType<typeof day5>) => r.messages.join('\n');

describe('04:44 narrative branch fixes', () => {
  test.each([
    ['c_key_gurov', 'достаёт из ватника латунный ключ 001', 'В пакете — латунный ключ'],
    ['c_key_baba', 'В пакете — латунный ключ', 'достаёт из ватника латунный ключ 001'],
  ])('delivers the key by the chosen method (%s), even after arranging a backup', (method, present, absent) => {
    const r = day5({
      flags: { clue_gurov_key: true },
      choose: chooseTags('baba_gurov', 'deal_lie', method, 'c_time_early'),
    });
    expect(r.flags.plan_baba_key).toBe(true);
    expect(r.choices).toContain(method);
    expect(wholeText(r)).toContain(present);
    expect(wholeText(r)).not.toContain(absent);
  });

  test('Danya tries his agreed excuse, but is not released', () => {
    const r = day5({ tag: 'post_talk', choose: chooseTags('post_belly') });
    expect(r.flags.dania_belly_plan).toBe(true);
    expect(wholeText(r)).toContain('Даня сказал, что ему плохо');
    expect(wholeText(r)).toContain('выпустят только после пуска');
  });

  test('Danya acknowledges his promise before saving the player', () => {
    const r = day5({
      tag: 'post_talk',
      flags: { trust_d: 1, has_dup: true, has_gurov_key: true, plan_early: true, sonya_place: 'bridge' },
      choose: chooseTags('post_promise', 'lever_me'),
    });
    expect(r.flags.dania_promised_distance).toBe(true);
    expect(wholeText(r)).toContain('Да, я обещал не подходить');
    expect(r.ending).toBe('post');
  });

  test.each([[true, false], [false, true], [false, false]])('unlocks the crowbar from either clue (%s / %s)', (clue_lom, clue_gurov_lom) => {
    const flags = { clue_lom, clue_gurov_lom };
    const r = day5({ tag: 'c_lever', flags, choose: chooseTags('c_lom_gurov') });
    expect(r.offered[0].includes('c_lom_gurov')).toBe(clue_lom || clue_gurov_lom);
    if (flags.clue_gurov_lom) {
      expect(wholeText(r)).toContain('Попроси показать');
      expect(wholeText(r)).not.toMatch(/завхоз/i);
    }
  });

  test('the bridge framing does not contradict the active floodlights', () => {
    const day2 = runStoryDay('petlya', 2, { tag: 'son_pers' });
    const day3 = runStoryDay('petlya', 3, { tag: 'son_where' });
    const day4 = runStoryDay('petlya', 4, { tag: 'bridge_light' });
    expect(wholeText(day2)).toContain('в кадр не лезут фонари');
    expect(wholeText(day3)).toContain('в кадре были только река и небо');
    expect(wholeText(day4)).toContain('Фонари горят');
  });

  test('both failed escape routes retain the legacy ending ID but differ about memory', () => {
    const stay = day5({ tag: 'no_break', choose: chooseTags('no_break_stay') });
    const leave = day5({ tag: 'no_break', choose: chooseTags('no_break_leave') });
    expect(stay.ending).toBe('petlya');
    expect(leave.ending).toBe('petlya');
    expect(wholeText(stay)).toContain('22:03. Персеиды');
    expect(wholeText(leave)).toContain('И на этот раз это правда');
    const story = loadContent().find(s => s.slug === 'petlya')!;
    expect(story.meta.endings?.petlya.description).toContain('вспомните ли вы');
    expect(story.meta.endings?.vechnaya.description).not.toContain('крыши');
  });

  test.each([false, true])('the deal keeps Sonya away from the bridge (grandma = %s)', plan_baba_sonya => {
    const r = day5({ tag: 'deal_yes', flags: { plan_baba_sonya } });
    expect(r.ending).toBe('vechnaya');
    expect(wholeText(r)).toContain(plan_baba_sonya ? 'Соня у бабушки' : 'Соня снимает звёзды из окна дома');
    expect(wholeText(r)).not.toContain('Соня на пригорке');
  });
});
