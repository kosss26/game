import { loadContent } from '../loader';
import { chooseTags, runStoryDay } from './helpers/story-runner';

const slug = 'severnoe-siyanie';
const transcript = (result: ReturnType<typeof runStoryDay>) => result.messages.join('\n');

test('закрытый конверт не раскрывает бумаги Зелинского в третьей главе', () => {
  const concealed = runStoryDay(slug, 3, { choose: chooseTags('al_bakh') });
  const read = runStoryDay(slug, 3, { choose: chooseTags('al_inside') });
  const clue = loadContent().find(story => story.slug === slug)?.meta.clues?.envelope;
  expect(clue?.text).not.toContain('платёжек');
  expect(concealed.flags.clue_envelope).toBe(true);
  expect(concealed.flags.clue_envelope_contents).toBeUndefined();
  expect(read.flags.clue_envelope_contents).toBe(true);
});

test('Шольц не цитирует объяснение про механизм, когда игрок молчит', () => {
  const silent = runStoryDay(slug, 5, { tag: 'rm_slow', choose: chooseTags('rm_slow_silent') });
  const answered = runStoryDay(slug, 5, { tag: 'rm_slow', choose: chooseTags('rm_slow_bad') });
  expect(transcript(silent)).toContain('Молчите.');
  expect(transcript(silent)).not.toContain('«Отвык».');
  expect(transcript(answered)).toContain('«Отвык».');
  expect(silent.ending).toBe(answered.ending);
});

test.each([
  [{ envelope: true }, 'Настоящий конверт всё ещё у Лис.'],
  [{ envelope_taken: true }, 'протягивает его Шольцу.'],
  [{}, 'В тайнике подлинных часов лежит настоящий конверт'],
] as const)('после передачи резервного корпуса корректно указано, у кого конверт: %j', (custody, expected) => {
  const result = runStoryDay(slug, 5, { tag: 'rm_real_give', flags: custody });
  expect(transcript(result)).toContain('Шольц кладёт копию с поддельным конвертом на капот.');
  expect(transcript(result)).toContain(expected);
  expect(transcript(result)).not.toContain('Шольц переворачивает часы. Нажимает на бронзовую розетку.');
});

test('после успешной погони Савельев даёт свежий срок вместо ссылки на небывший звонок', () => {
  const chase = runStoryDay(slug, 4, {
    flags: { alarm: 10, caught_risk: true },
    choose: chooseTags('ch_yard'),
  });
  const regular = runStoryDay(slug, 4, { flags: { alarm: 5 } });
  expect(transcript(chase)).toContain('Позвони мне до 01:18.');
  expect(transcript(chase)).not.toContain('из тех тридцати');
  expect(transcript(regular)).toContain('из тех тридцати');
});
