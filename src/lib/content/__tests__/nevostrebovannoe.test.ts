import { chooseTags, runStoryDay } from './helpers/story-runner';
import type { Flags } from '@/lib/types/database';

const slug = 'nevostrebovannoe';
function play(day: number, tags: string[] = [], flags: Flags = {}, tag?: string) {
  return runStoryDay(slug, day, { choose: chooseTags(...tags), flags, tag });
}
const join = (r: ReturnType<typeof play>) => r.messages.join('\n');

describe('Невостребованное: право знать и право не знать', () => {
  test.each([
    ['mitten_self', 'self', true, false],
    ['mitten_misha', 'misha', false, true],
    ['mitten_hold', 'desk', false, false],
  ] as const)('первая выдача %s сохраняет одного владельца и одного носителя памяти', (target, holder, mine, borrowed) => {
    const d1 = play(1, ['counter', 'inspect_seam', target]);
    expect(d1.flags.mitten_holder).toBe(holder);
    expect(Boolean(d1.flags.memory_self)).toBe(mine);
    expect(Boolean(d1.flags.borrowed_misha)).toBe(borrowed);
    expect(Boolean(d1.flags.clue_repair)).toBe(true);
    const d2 = play(2, ['d2_quiet','d2_later'], d1.flags);
    expect(d2.flags.mitten_holder).toBe(holder);
    expect(join(d2).includes('Пломба цела')).toBe(holder === 'desk');
    expect(join(d2).includes('Варежка у Миши')).toBe(holder === 'misha');
    expect(join(d2).includes('ты вчера держал')).toBe(mine);
  });

  test('пропуск сравнения на фото не выдаёт шов в журнале', () => {
    const d1 = play(1, ['counter','inspect_label','mitten_hold']);
    expect(d1.flags.clue_repair).toBeUndefined();
    expect(d1.flags.memory_self).toBeUndefined();
  });

  test.each([
    ['d2_ticket', true, false],
    ['d2_door', false, true],
    ['d2_quiet', false, false],
  ] as const)('источник %s раскрывает только известные ему факты', (option, ticket, bell) => {
    const d2 = play(2, [option,'d2_later'], {mitten_holder:'desk'});
    expect(Boolean(d2.flags.clue_ticket)).toBe(ticket);
    expect(Boolean(d2.flags.clue_bell)).toBe(bell);
    const d4 = play(4, ['d4_leave_sheet','d4_stand','d4_no_brother'], d2.flags);
    expect(Boolean(d4.flags.clue_bell)).toBe(true);
    expect(join(d4).includes('Тамара вчера объяснила')).toBe(bell);
    expect(Boolean(d4.flags.proof_sheet)).toBe(false);
  });

  test('даже личное согласие Ирины не разрешает раскрыть её историю', () => {
    const d3 = play(3, ['d3_ask_first','d3_invite','d3_consent']);
    expect(d3.flags.clue_ledger).toBeUndefined();
    expect(d3.flags.mother_private_ok).toBe(true);
    expect(d3.flags.anonymous_ok).toBeUndefined();
    const d4 = play(4, ['d4_sheet','d4_private','d4_invite'], { ...d3.flags, proof_ticket: true, mitten_holder: 'desk' });
    expect(d4.flags.paper_proof).toBe(2);
    const fin = play(5, ['private_end'], d4.flags);
    expect(fin.offered.flat()).not.toContain('both');
    expect(fin.offered.flat()).not.toContain('record_only');
    expect(fin.ending).toBe('blizkie');
    expect(join(fin)).not.toContain('архив уходит');
  });

  test('согласие Ирины на личный разговор не делает её участницей общего чата', () => {
    const flags={mitten_holder:'desk',mother_private_ok:true,misha_agreed:true};
    const privateMeeting=play(5,['private_end'],flags);
    expect(join(privateMeeting)).not.toContain('мы оба здесь');
    expect(join(privateMeeting)).toContain('Сегодня только вдвоём');
    const groupMeeting=play(5,['private_end'],{...flags,mother_group_ok:true});
    expect(join(groupMeeting)).toContain('мы оба здесь');
  });

  test('две независимые записи и согласие открывают анонимную поправку без публикации личного', () => {
    const d1=play(1,['counter','inspect_seam','mitten_hold']);
    const d2=play(2,['d2_ticket','d2_together'],d1.flags);
    const d3=play(3,['d3_copy','d3_letters','d3_neutral'],d2.flags);
    const d4=play(4,['d4_leave_sheet','d4_anonymous','d4_invite'],d3.flags);
    expect(d4.flags.paper_proof).toBe(2);
    const a=play(5,['both'],d4.flags);
    expect(a.ending).toBe('bez_izyatiya');
    expect(a.flags.mitten_holder).toBe('self');
    expect(a.flags.memory_self).toBe(true);
    const b=play(5,['record_only'],d4.flags);
    expect(b.ending).toBe('pod_konvertom');
    expect(b.flags.mitten_holder).toBe('desk');
    expect(b.flags.memory_self).toBeUndefined();
  });

  test('разрешение на поправку без доказательств не показывает кнопку публикации', () => {
    const d4=play(4,['d4_told','d4_anonymous','d4_no_brother'],{mitten_holder:'desk'});
    expect(d4.flags.anonymous_ok).toBe(true);
    expect(d4.flags.dispatcher_witness).toBe(true);
    expect(d4.flags.paper_proof).toBe(0);
    const fin=play(5,['hold_end'],d4.flags);
    expect(fin.offered.flat()).not.toContain('record_only');
    expect(fin.ending).toBe('otmetka');
  });

  test('ошибочная выдача не пропадает до добровольного возврата и не повторяется после', () => {
    const d1=play(1,['counter','inspect_seam','mitten_misha']);
    const f={...d1.flags,anonymous_ok:true,paper_proof:2};
    const kept=play(5,['keep_borrowed','e_wrong'],f);
    expect(kept.ending).toBe('chuzhaya_ruka');
    expect(kept.flags.borrowed_misha).toBe(true);
    expect(kept.flags.mitten_holder).toBe('misha');
    const receipt=play(5,['keep_borrowed','e_record_keep'],f);
    expect(receipt.ending).toBe('pod_konvertom');
    expect(receipt.flags.mitten_holder).toBe('misha');
    const recovered=play(5,['reset_mitten','both'],f);
    expect(recovered.ending).toBe('bez_izyatiya');
    expect(recovered.flags.borrowed_misha).toBe(false);
    expect(recovered.flags.mitten_holder).toBe('self');
    expect(join(recovered)).toContain('Прежняя выдача отменена');
  });

  test('после первоначальной правильной выдачи финал не вручает ту же вещь повторно', () => {
    const fin=play(5,['both'],{mitten_holder:'self',memory_self:true,anonymous_ok:true,paper_proof:2});
    expect(fin.ending).toBe('bez_izyatiya');
    expect(join(fin)).not.toContain('Мила подаёт варежку');
  });

  test('родители и брат не узнают заранее то, о чём игрок не сообщил', () => {
    const fin=play(5,['new_beginning'],{mitten_holder:'desk'});
    expect(fin.ending).toBe('vmesto_podlinika');
    expect(join(fin)).not.toContain('Я видел возвращённый конверт');
    expect(fin.flags.memory_self).toBeUndefined();
  });
});
