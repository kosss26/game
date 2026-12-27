import type {HistoryEntry} from "@/lib/types/database";
/** Two devices can preserve timestamps differently; the authored history path must be a prefix. */
export function historyExtends(saved:HistoryEntry[],incoming:HistoryEntry[]):boolean{
 if(saved.length>incoming.length)return false;
 return saved.every((a,i)=>{const b=incoming[i];return !!b&&a.id===b.id&&a.kind===b.kind&&a.speaker===b.speaker&&a.text===b.text&&(a.character||null)===(b.character||null)&&(a.thread||null)===(b.thread||null)&&!!a.hidden===!!b.hidden&&!!a.past===!!b.past;});
}
