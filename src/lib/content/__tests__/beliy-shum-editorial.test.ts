import { chooseTags, runStoryDay } from './helpers/story-runner';

const story = 'beliy-shum';

test('Полина остаётся единственным свидетелем, который видел Марка на лестнице в момент отправки', () => {
  const dima = runStoryDay(story, 5, { tag: 'd_alibi' });
  expect(dima.flags.clue_dima_alibi).toBe(true);
  expect(dima.flags.clue_attic_who).toBeUndefined();
  const onlyDima = runStoryDay(story, 6, { tag: 'mark_case', flags: dima.flags });
  expect(onlyDima.messages.join('\n')).toContain('около 14:30');
  expect(onlyDima.messages.join('\n')).not.toContain('Полина видела, как ты поднимался');

  const polina = runStoryDay(story, 2, { tag: 'p_attic', flags: { t_polina: 2 } });
  expect(polina.flags.clue_attic_who).toBe(true);
  expect(polina.messages.join('\n')).toContain('В 14:25 спустился');
  const both = runStoryDay(story, 5, { tag: 'd_alibi', flags: polina.flags });
  expect(both.flags.evidence).toBe(polina.flags.evidence);
  const scene = runStoryDay(story, 6, { tag: 'mark_case', flags: both.flags });
  expect(scene.messages.join('\n')).toContain('Спустился ты в 14:25, уже после сообщения');
});

test('осмотр при Марке не раскрывает люк: остаются лес, признание незнания и поиск спасателей', () => {
  const search = runStoryDay(story, 5, { tag: 'shed_all' });
  expect(search.flags.heard_hollow).toBeUndefined();
  for (const tag of ['ns_forest', 'ns_unknown']) {
    const night = runStoryDay(story, 7, { tag: 'night_search', flags: search.flags, choose: chooseTags(tag) });
    expect(night.offered.some(opts => opts.includes(tag))).toBe(true);
    expect(night.messages.join('\n')).toContain('Спасатели поднимают лодку');
    expect(night.flags.dead).toBe(true);
  }
});

test.each([2, 4])('ожидание полиции зависит от доверия Полины: %s', t_polina => {
  const night = runStoryDay(story, 7, { tag: 'ns_wait', flags: { t_polina } });
  expect(night.messages.join('\n').includes('Дождусь спасателей')).toBe(t_polina < 4);
  expect(night.flags.dead === true).toBe(t_polina < 4);
});

test.each([true, false])('признание Марка не добавляет гибель Леры на ветке спасения: %s', dead => {
  const scene = runStoryDay(story, 7, { tag: 'lh_mark_caught', flags: { found: true, dead, found_at: 5 } });
  expect(scene.messages.join('\n').includes('чуть не довёл до второй')).toBe(!dead);
});
