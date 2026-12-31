// Deep Dig: the rules. Every number worth tuning is in SETTINGS.
import { Base, clock, clamp } from './kit/base.js';
export const SETTINGS = {
  pickSeconds: 20, showSeconds: 6,
  goldBase: 12, goldPerDepth: 3,        // each dig pays base + depth x this
  haulPerDwarf: 75,                     // gold one hauler can move
  roofPerRound: 6, roofPerDig: 10, roofPerBrace: 32, roofDanger: 50,
  orcsNotice: 120, orcTake: .6, orcBounty: 40,
  raidPerDwarf: 40, raidShare: .3, raidFine: 60,   // a raid takes at most this share of the pile
};
const JOBS = { dig: 'Dig', haul: 'Haul', brace: 'Brace', guard: 'Guard', raid: 'Raid' };

export class Game extends Base {
  constructor() { super([['Ironbeards', '#c8452f'], ['Goldhelms', '#a87a12'], ['Stonefists', '#3f7a52'], ['Frostforges', '#2f6fb0']]); this.opts.rounds = 10; }
  howto = 'You are dwarves in a mine. Each round, pick one job. Dig for gold, haul it to the surface, brace the roof, guard the gold, or raid another mine. Only hauled gold counts, and a big pile of gold brings orcs.';
  begin() { for (const T of this.teams.values()) Object.assign(T, { depth: 0, pile: 0, vault: 0, roof: 0, stolen: 0, orcs: 0, picks: new Map(), log: [], jobs: {} }); this.round = 0; this.next(); }
  next() { if (++this.round > this.opts.rounds) return this.end(); this.stage = 'pick'; this.since = clock(); this.until = this.since + SETTINGS.pickSeconds; for (const T of this.teams.values()) { T.picks = new Map(); T.log = []; T.act = null; } this.event('horn'); }
  roofRisk(T) { return clamp((T.roof - SETTINGS.roofDanger) / 55, 0, .9); }
  orcRisk(T) { return T.pile <= SETTINGS.orcsNotice ? 0 : clamp(.2 + (T.pile - SETTINGS.orcsNotice) / 260, 0, .92); }
  step(now) {
    if (this.stage === 'pick') {
      const all = [...this.teams.values()].every(T => { const m = this.members(T.t, true); return m.length && m.every(id => T.picks.has(id)); });
      if (all) this.until = Math.min(this.until, now + 1.2);
      if (now >= this.until) this.resolve();
    } else if (now >= this.until) this.next();
  }
  resolve() {
    const S = SETTINGS, teams = [...this.teams.values()], u = new Map();
    for (const T of teams) {                       // small teams get stronger dwarves, so 2 v 3 is fair
      const per = 3 / Math.max(1, this.members(T.t).length), c = { dig: 0, haul: 0, brace: 0, guard: 0, raid: 0 };
      for (const j of T.picks.values()) c[j] += per; u.set(T, c); T.jobs = Object.fromEntries([...T.picks].map(([id, j]) => [id, j])); T.before = { depth: T.depth };
    }
    for (const T of teams) {
      const c = u.get(T), h = Math.min(T.pile, Math.round(c.haul * S.haulPerDwarf)); T.pile -= h; T.vault += h; if (h) T.log.push(['good', `Hauled out $${h}`]); else if (c.haul) T.log.push(['', 'Nothing to haul yet']);
      if (c.dig) { T.depth += c.dig; const g = Math.round(c.dig * (S.goldBase + S.goldPerDepth * T.depth)); T.pile += g; T.log.push(['', `Dug up $${g}`]); }
      T.roof = clamp(T.roof + S.roofPerRound + c.dig * S.roofPerDig - c.brace * S.roofPerBrace, 0, 100);
    }
    const snap = new Map(teams.map(T => [T, T.pile]));
    for (const T of teams) {
      const r = u.get(T).raid; if (!r) continue;
      const v = teams.filter(x => x !== T).sort((a, b) => snap.get(b) - snap.get(a))[0]; if (!v) continue; T.act = ['raid', v.t];
      if (u.get(v).guard >= r * .5) { const f = Math.min(T.vault, Math.round(S.raidFine * r)); T.vault -= f; v.vault += f; T.log.push(['bad', `${this.teamName(v.t)} caught your raiders` + (f ? `. Lost $${f}` : '')]); v.log.push(['good', `Caught raiders from ${this.teamName(T.t)}`]); }
      else { const g = Math.min(Math.round(snap.get(v) * S.raidShare), v.pile, Math.round(S.raidPerDwarf * r)); v.pile -= g; T.pile += g; T.stolen += g; T.log.push(['good', `Stole $${g} from ${this.teamName(v.t)}`]); if (g) v.log.push(['bad', `${this.teamName(T.t)} stole $${g}`]); }
    }
    for (const T of teams) {
      if (Math.random() < this.roofRisk(T)) { const l = Math.ceil(T.pile / 2); T.pile -= l; T.depth = Math.max(0, T.depth - 2); T.roof = 15; T.cave = clock(); T.log.push(['bad', `Cave-in! Buried $${l}`]); this.event('rumble'); }
      if (Math.random() < this.orcRisk(T)) {
        const need = T.pile > 300 ? 2 : 1; T.attack = clock(); this.event('alarm');
        if (u.get(T).guard >= need * .99) { T.vault += S.orcBounty; T.log.push(['good', `Beat back the orcs! +$${S.orcBounty}`]); T.held = true; }
        else { const l = Math.round(T.pile * S.orcTake); T.pile -= l; T.orcs += l; T.log.push(['bad', `Orcs took $${l}`]); T.held = false; }
      }
    }
    this.stage = 'show'; this.since = clock(); this.until = this.since + S.showSeconds; this.event('coin');
  }
  input(pid, p, id, v, n) { const T = this.teams.get(p.team); if (id === 'job' && JOBS[v] && this.stage === 'pick' && n === this.round) T.picks.set(pid, v); }
  phone(pid, p, T) {
    const pct = r => r < .01 ? 'none' : r < .3 ? 'low' : r < .6 ? 'high' : 'very high', rr = this.roofRisk({ ...T, roof: T.roof + 6 }), or = this.orcRisk(T);
    const bars = [{ t: 'bar', v: T.pile / 4, text: `Gold in the mine: $${T.pile}` }, { t: 'bar', v: T.roof, cls: T.roof > 50 ? 'danger' : '', text: `Roof strain: cave-in risk ${pct(rr)}` }, { t: 'bar', v: or * 100, cls: 'danger', text: `Orcs: attack risk ${pct(or)}` }];
    const base = { score: '$' + T.vault, n: this.round, until: this.stage === 'pick' ? this.until : 0, since: this.since };
    if (this.stage === 'show') return { ...base, buzz: ['s' + this.round, T.log.some(l => l[0] === 'bad') ? [120, 60, 200] : 40], items: [{ t: 'h', text: 'Round ' + this.round + ' of ' + this.opts.rounds }, ...(T.log.length ? T.log : [['', 'Nobody did any work.']]).map(([c, x]) => ({ t: 'h', text: x, cls: c === 'bad' ? 'danger' : c })), ...bars] };
    const S = SETTINGS, per = 3 / Math.max(1, this.members(p.team).length), who = j => [...T.picks].filter(([id, x]) => x === j && id !== pid).map(([id]) => this.name(id)).join(', ');
    const sub = { dig: `About $${Math.round(per * (S.goldBase + S.goldPerDepth * (T.depth + per)))}. Strains the roof.`, haul: `Move up to $${Math.round(per * S.haulPerDwarf)} to safety.`, brace: 'Hold up the roof.', guard: 'Stop orcs and raiders.', raid: `Steal up to $${Math.round(per * S.raidPerDwarf)} from the biggest pile.` };
    return { ...base, buzz: ['p' + this.round, 60], items: [{ t: 'h', text: `Round ${this.round} of ${this.opts.rounds}. Pick your job.` }, ...Object.entries(JOBS).filter(([j]) => j !== 'raid' || this.teams.size > 1).map(([j, text]) => ({ t: 'btn', id: 'job', v: j, text: text + (who(j) ? ` (${who(j)})` : ''), sub: sub[j], sel: T.picks.get(pid) === j })), ...bars] };
  }
  results() { return { head: ['Hauled out', 'Depth', 'Raided', 'Lost to orcs'], rows: [...this.teams.values()].sort((a, b) => b.vault - a.vault || b.depth - a.depth).map(T => ({ t: T.t, cells: ['$' + T.vault, Math.round(T.depth * 10) + ' ft', '$' + T.stolen, '$' + T.orcs] })) }; }
}
