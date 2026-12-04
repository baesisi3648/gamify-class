// 판 상태 머신 (DESIGN §5) — 가짜 시계로 단계 전이·시간 경계·일시정지·롤백·멱등·복원을 검증
import test from 'node:test';
import assert from 'node:assert/strict';
import { OASIS, SPAWN_CELL, ZONES, isOasis, neighbors, zoneOf } from '../src/game/board.ts';
import { trapsPerTeam } from '../src/game/setup.ts';
import { validMove } from '../src/game/rules.ts';
import { createRoom, handle, nextAlarm, wheelPoints, DEFAULT_CONFIG, type Actor, type CommandIn, type RoomConfig, type RoomState } from '../src/game/room.ts';
import { mainRemaining, phaseRemaining } from '../src/game/clock.ts';
import { teacherView } from '../src/game/views.ts';
import type { BankQuestion } from '../src/game/questions.ts';
import type { Level } from '../src/game/types.ts';

const bank: BankQuestion[] = (['쉬움', '보통', '어려움'] as Level[]).flatMap((level) =>
  Array.from({ length: 12 }, (_, i) => ({ id: `${level}-${i}`, level, text: `${level} 문제 ${i}`, choices: ['가', '나', '다', '라'], answer: 1, explanation: '해설' })));
const creds = { hostKey: 'H', tvKey: 'T', tvGen: 1, pins: Array(8).fill('0000'), pinGen: Array(8).fill(1), controlToken: Array(8).fill(null), controlGen: Array(8).fill(1), pinFails: Array.from({ length: 8 }, () => ({ count: 0, until: 0 })) };
const T: Actor = { kind: 'teacher' };
const team = (t: number): Actor => ({ kind: 'team', team: t });
const SYS: Actor = { kind: 'system' };

class Sim {
  s: RoomState; now = 1_000_000;
  constructor(config: Partial<RoomConfig> = {}, seed = 7) {
    const count = config.teamCount ?? 8;
    const roomCreds = { ...creds, pins: creds.pins.slice(0, count), pinGen: creds.pinGen.slice(0, count), controlToken: creds.controlToken.slice(0, count), controlGen: creds.controlGen.slice(0, count), pinFails: creds.pinFails.slice(0, count) };
    const r = createRoom({ code: 'ABCD', title: '테스트', setName: '세트', config: { ...DEFAULT_CONFIG, ...config }, seed, creds: roomCreds }, bank, this.now);
    if ('error' in r) throw new Error(r.error);
    this.s = r.state;
  }
  do(actor: Actor, cmd: CommandIn) { const o = handle(this.s, bank, actor, cmd, this.now); this.s = o.state; return o; }
  ok(actor: Actor, cmd: CommandIn) { const o = this.do(actor, cmd); assert.ok(o.result.ok, `${cmd.type}: ${JSON.stringify(o.result)}`); return o; }
  at(ms: number) { this.now += ms; return this.do(SYS, { type: 'tick' }); }
  /** 로비 → 진행(1라운드 이동 단계)까지 */
  start() { this.ok(T, { type: 'draw' }); this.ok(T, { type: 'startSetup' }); for (let t = 0; t < this.s.creds.pins.length; t++) this.ok(team(t), { type: 'trapConfirm' }); this.ok(T, { type: 'startGame' }); return this; }
  pos(t: number) { return this.s.committed!.teams[t].pos; }
  /** 지금 열린 이동 라운드 / 문제 라운드 / 결과 라운드 */
  r() { return this.s.committed!.round + 1; }
  qr() { return this.s.pending!.round; }
  next() { return this.ok(T, { type: 'next', round: this.s.committed!.round }); }
  skipNoQuestion() { if (this.s.step === 'QUESTION_OPEN') for (const l of this.s.pending!.landings) if (l.questionId === null) this.ok(team(l.team), { type: 'skipSpin', round: this.s.pending!.round }); }
  /** 덫 없는 이웃 칸 하나 (오아시스 제외) */
  safeNeighbor(t: number) { const traps = this.s.committed!.traps; return neighbors(this.pos(t)).find((c) => !isOasis(c) && !this.s.committed!.puddles?.includes(c) && !traps.some((x) => x.active && x.cell === c))!; }
  trapNeighbor(t: number) { const traps = this.s.committed!.traps; return neighbors(this.pos(t)).find((c) => traps.some((x) => x.active && x.cell === c)); }
  moveAll(pick: (t: number) => number | null) { for (let t = 0; t < this.s.creds.pins.length; t++) { const to = pick(t); if (to !== null) this.do(team(t), { type: 'move', round: this.r(), to }); } }
}

test('선택한 4~8팀만 추첨·설치·이동·공개 화면에 참여하고 나머지 팀은 거절', () => {
  for (const count of [4, 5, 6, 7, 8]) {
    const sim = new Sim({ teamCount: count });
    assert.equal(teacherView(sim.s, bank, sim.now).teams.length, count);
    sim.ok(T, { type: 'draw' });
    assert.equal(sim.s.zones!.length, count);
    assert.equal(new Set(sim.s.zones).size, count);
    sim.ok(T, { type: 'startSetup' });
    assert.equal(sim.s.setupTraps!.length, count * trapsPerTeam(count));
    if (count < 8) assert.deepEqual(sim.do(team(count), { type: 'trapConfirm' }).result, { ok: false, error: 'BAD_TEAM' });
    for (let t = 0; t < count; t++) sim.ok(team(t), { type: 'trapConfirm' });
    assert.equal(sim.s.phase, 'READY');
    sim.ok(T, { type: 'startGame' });
    assert.equal(sim.s.committed!.teams.length, count);
    sim.moveAll((t) => sim.safeNeighbor(t));
    assert.equal(sim.s.committed!.round, 1);
    assert.equal(teacherView(sim.s, bank, sim.now).teams.length, count);
  }
  for (const teamCount of [3, 9, 4.5]) {
    assert.deepEqual(createRoom({ code: 'X', title: 't', setName: 's', config: { ...DEFAULT_CONFIG, teamCount }, seed: 1, creds }, bank, 0), { error: 'BAD_CONFIG' });
  }
});

test('기존 8팀 판에 teamCount 설정이 없어도 계속 진행된다', () => {
  const sim = new Sim();
  delete sim.s.config.teamCount;
  assert.equal(teacherView(sim.s, bank, sim.now).config.teamCount, 8);
  sim.start();
  assert.equal(sim.s.committed!.teams.length, 8);
});

test('히든 스팟 20곳의 위치는 공개하고 효과는 발견 전까지 숨기며 보호 구역에서 한 칸 떨어진다', () => {
  const sim = new Sim({ teamCount: 4 }).start();
  const spots = sim.s.committed!.hiddenSpots!;
  assert.equal(spots.length, 20);
  assert.equal(new Set(spots.map((x) => x.cell)).size, 20);
  assert.deepEqual([...new Set(spots.map((x) => x.effect))].sort(), ['drain', 'gain', 'stride', 'swap', 'teleport', 'trap']);
  for (const effect of ['drain', 'gain', 'stride', 'swap', 'teleport', 'trap']) assert.ok(spots.filter((x) => x.effect === effect).length >= 3);
  for (const spot of spots) {
    assert.equal(zoneOf(spot.cell), -1);
    assert.equal(isOasis(spot.cell), false);
    assert.equal(sim.s.committed!.traps.some((trap) => trap.cell === spot.cell), false);
    assert.equal(sim.s.committed!.puddles?.includes(spot.cell), false);
    for (const safe of [...ZONES.flat(), ...OASIS]) assert.ok(Math.max(Math.abs(Math.floor(spot.cell / 16) - Math.floor(safe / 16)), Math.abs(spot.cell % 16 - safe % 16)) > 1);
  }
  assert.deepEqual(teacherView(sim.s, bank, sim.now).revealedSpots, []);
  assert.deepEqual(teacherView(sim.s, bank, sim.now).visibleSpots, spots.map((spot) => spot.cell));
});

test('히든 스팟은 4~8팀과 여러 시드에서 항상 20곳 배치된다', () => {
  for (const teamCount of [4, 5, 6, 7, 8]) for (let seed = 1; seed <= 30; seed++) {
    const sim = new Sim({ teamCount }, seed).start();
    assert.equal(sim.s.committed!.hiddenSpots?.length, 20, `${teamCount}팀 seed ${seed}`);
  }
});

test('무작위 웅덩이는 출발·오아시스를 비우고 모든 팀의 오아시스 경로를 남긴다', () => {
  const layouts = new Set<string>();
  for (const teamCount of [4, 6, 8]) for (let seed = 1; seed <= 30; seed++) {
    const sim = new Sim({ teamCount }, seed).start();
    const committed = sim.s.committed!;
    const puddles = committed.puddles ?? [];
    assert.equal(puddles.length, 8);
    assert.equal(new Set(puddles).size, 8);
    layouts.add(puddles.join(','));
    const blocked = new Set(puddles);
    for (const cell of puddles) {
      assert.equal(zoneOf(cell), -1);
      assert.equal(isOasis(cell), false);
      assert.equal(committed.traps.some((trap) => trap.cell === cell), false);
    }
    for (const [teamIndex, team] of committed.teams.entries()) {
      const seen = new Set([team.pos]), queue = [team.pos];
      for (let i = 0; i < queue.length; i++) for (const next of neighbors(queue[i])) {
        if (!blocked.has(next) && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
      assert.ok(OASIS.some((cell) => seen.has(cell)), `team ${teamIndex}, seed ${seed}`);
    }
    committed.teams[0].bonusQueue = ['teleport'];
    assert.equal(validMove(committed, 0, puddles[0], true), false);
  }
  assert.ok(layouts.size > 10, '판마다 웅덩이 배치가 달라야 한다');
});

test('행운 돌림판은 지정 확률 경계와 점수로 결정된다', () => {
  assert.deepEqual([0, .99, 1, 10.99, 11, 50.99, 51, 80.99, 81, 90.99, 91, 99.99].map(wheelPoints),
    [10, 10, 5, 5, 3, 3, 2, 2, 0, 0, -5, -5]);
});

test('문제 없는 팀만 돌림판을 한 번 돌리고, 점수는 라운드 정산 때 반영된다', () => {
  const { sim, target } = simWithTrapForTeam0();
  sim.s.committed!.hiddenSpots = [];
  sim.moveAll((t) => t === 0 ? target : sim.safeNeighbor(t));
  assert.equal(sim.s.step, 'QUESTION_OPEN');
  assert.deepEqual(sim.do(team(0), { type: 'spin', round: 1 }).result, { ok: false, error: 'HAS_QUESTION' });
  const before = sim.s.committed!.teams[1].score;
  const result = sim.ok(team(1), { type: 'spin', round: 1 }).result;
  assert.ok(result.ok);
  const points = (result as { ok: true; data: { points: number } }).data.points;
  assert.ok([10, 5, 3, 2, 0, -5].includes(points));
  assert.equal(sim.s.committed!.teams[1].score, before);
  assert.deepEqual(sim.do(team(1), { type: 'spin', round: 1 }).result, { ok: false, error: 'ALREADY_SPUN' });
  for (let t = 2; t < 8; t++) sim.ok(team(t), { type: 'skipSpin', round: 1 });
  assert.equal(sim.s.step, 'QUESTION_OPEN');
  sim.ok(team(0), { type: 'answer', round: 1, choice: 1 });
  assert.equal(sim.s.step, 'ROUND_SUMMARY');
  assert.equal(sim.s.committed!.teams[1].score, before + 1 + points);
  assert.ok(sim.s.lastEvents.some((event) => event.type === 'spin' && event.team === 1 && event.points === points));
  assert.ok(!sim.s.lastEvents.some((event) => event.type === 'spin' && event.team === 2));
});

test('히든 스팟 보상은 도착 후 한 번만 받고 점수·덫·순간이동에 서버 규칙이 적용된다', () => {
  const sim = new Sim({ teamCount: 4 }).start();
  const c = sim.s.committed!;
  const destination = sim.safeNeighbor(0);
  c.hiddenSpots = [{ cell: destination, effect: 'gain', claimedBy: null }];
  sim.ok(team(0), { type: 'move', round: 1, to: destination });
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 1 } });
  assert.equal(sim.s.committed!.teams[0].score, 9, '안전 칸 +1과 히든 보상 +8');
  assert.deepEqual(teacherView(sim.s, bank, sim.now).revealedSpots, [{ cell: destination, effect: 'gain' }]);
  sim.next();
  const back = c.teams[0].pos;
  sim.ok(team(0), { type: 'move', round: 2, to: back });
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 2 } });
  assert.equal(sim.s.committed!.teams[0].score, 9, '발견한 스팟을 다시 밟아도 보상 없음');

  const t = sim.s.committed!.teams[0];
  t.bonusQueue = ['swap', 'drain', 'trap', 'teleport'];
  t.score = 15; sim.s.committed!.teams[1].score = 4;
  assert.deepEqual(sim.do(team(0), { type: 'swapScores', target: 0 }).result, { ok: false, error: 'BAD_TEAM' });
  sim.ok(team(0), { type: 'swapScores', target: 1 });
  assert.deepEqual([sim.s.committed!.teams[0].score, sim.s.committed!.teams[1].score], [4, 15]);
  sim.ok(team(0), { type: 'drainScore', target: 1 });
  assert.equal(sim.s.committed!.teams[1].score, 5);
  const trapCell = [...Array(256).keys()].find((cell) => zoneOf(cell) === -1 && !isOasis(cell) && !sim.s.committed!.puddles?.includes(cell) && !sim.s.committed!.teams.some((team) => team.pos === cell) && !sim.s.committed!.traps.some((trap) => trap.cell === cell))!;
  const before = sim.s.committed!.traps.length;
  sim.ok(team(0), { type: 'placeTrap', to: trapCell });
  assert.equal(sim.s.committed!.traps.length, before + 1);
  assert.deepEqual(sim.do(team(0), { type: 'placeTrap', to: trapCell }).result, { ok: false, error: 'NO_BONUS' });
  sim.next();
  const remote = [...Array(256).keys()].find((cell) => Math.abs(Math.floor(cell / 16) - Math.floor(sim.pos(0) / 16)) > 3 && !sim.s.committed!.puddles?.includes(cell) && !sim.s.committed!.traps.some((trap) => trap.cell === cell))!;
  assert.deepEqual(sim.do(team(0), { type: 'move', round: 3, to: remote }).result, { ok: false, error: 'BAD_MOVE' });
  sim.ok(team(0), { type: 'teleport', round: 3, to: remote });
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 3 } });
  assert.equal(sim.pos(0), remote);
  assert.equal(sim.s.committed!.teams[0].bonusQueue!.includes('teleport'), false);
});

test('점수 교환은 발견한 결과 화면에서만, 순간이동과 3칸 이동은 다음 라운드까지만 유효하다', () => {
  const sim = new Sim({ teamCount: 4, autoNext: true }).start();
  const destination = sim.safeNeighbor(0);
  sim.s.committed!.hiddenSpots = [{ cell: destination, effect: 'swap', claimedBy: null }];
  sim.ok(team(0), { type: 'move', round: 1, to: destination });
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 1 } });
  assert.equal(sim.s.committed!.teams[0].bonusQueue?.includes('swap'), true);
  assert.equal(sim.s.clock.phaseEndsAt! - sim.now, 30_000, '선택할 시간이 필요한 결과 화면은 30초');
  sim.next();
  assert.equal(sim.s.committed!.teams[0].bonusQueue?.includes('swap'), false);
  assert.deepEqual(sim.do(team(0), { type: 'swapScores', target: 1 }).result, { ok: false, error: 'BAD_PHASE' });

  // 이미 얻은 이동 보상도 해당 라운드를 건너뛰면 사라진다.
  sim.s.committed!.teams[0].bonusQueue = ['teleport'];
  sim.s.committed!.teams[0].boostAvailable = true;
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 2 } });
  assert.equal(sim.s.committed!.teams[0].bonusQueue?.includes('teleport'), false);
  assert.equal(sim.s.committed!.teams[0].boostAvailable, false);
});

test('최대 3칸 이동 보상은 실제 이동 뒤에만 소모된다', () => {
  const sim = new Sim({ teamCount: 4 }).start();
  const from = sim.pos(0);
  const r = Math.floor(from / 16), c = from % 16;
  const target = [...Array(256).keys()].find((cell) => Math.max(Math.abs(Math.floor(cell / 16) - r), Math.abs(cell % 16 - c)) === 3 && !sim.s.committed!.puddles?.includes(cell) && !sim.s.committed!.traps.some((trap) => trap.cell === cell) && !sim.s.committed!.hiddenSpots?.some((spot) => spot.cell === cell))!;
  assert.deepEqual(sim.do(team(0), { type: 'move', round: 1, to: target }).result, { ok: false, error: 'BAD_MOVE' });
  sim.s.committed!.teams[0].boostAvailable = true;
  sim.ok(team(0), { type: 'move', round: 1, to: target });
  assert.equal(sim.s.committed!.teams[0].boostAvailable, true, '확정 전에는 소모하지 않는다');
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 1 } });
  assert.equal(sim.pos(0), target);
  assert.equal(sim.s.committed!.teams[0].boostAvailable, false);
});

test('새 판은 팀명과 동물을 분리하고, 동물 선점이 끝난 뒤에만 출발 자리를 추첨한다', () => {
  const count = 4;
  const roomCreds = { ...creds, pins: creds.pins.slice(0, count), pinGen: creds.pinGen.slice(0, count), controlToken: creds.controlToken.slice(0, count), controlGen: creds.controlGen.slice(0, count), pinFails: creds.pinFails.slice(0, count) };
  const made = createRoom({ code: 'ABCD', title: '테스트', setName: '세트', teamNames: ['별빛', '햇살', '새싹', '바다'], config: { ...DEFAULT_CONFIG, teamCount: count }, seed: 3, creds: roomCreds }, bank, 100);
  if ('error' in made) throw new Error(made.error);
  let state = made.state;
  const run = (actor: Actor, cmd: CommandIn) => { const out = handle(state, bank, actor, cmd, 100); state = out.state; return out.result; };
  assert.deepEqual(run(T, { type: 'draw' }), { ok: false, error: 'ANIMALS_NOT_READY' });
  assert.ok(run(team(0), { type: 'claimAnimal', animal: 5 }).ok);
  assert.deepEqual(run(team(1), { type: 'claimAnimal', animal: 5 }), { ok: false, error: 'ANIMAL_TAKEN' });
  assert.ok(run(team(1), { type: 'claimAnimal', animal: 2 }).ok);
  assert.ok(run(team(2), { type: 'claimAnimal', animal: 7 }).ok);
  assert.ok(run(team(3), { type: 'claimAnimal', animal: 0 }).ok);
  assert.ok(run(T, { type: 'resetAnimal', team: 2 }).ok);
  assert.deepEqual(run(T, { type: 'draw' }), { ok: false, error: 'ANIMALS_NOT_READY' });
  assert.ok(run(team(2), { type: 'claimAnimal', animal: 7 }).ok);
  const view = teacherView(state, bank, 100);
  assert.deepEqual(view.teams.map((t) => [t.teamName, t.animalId, t.animal.name]), [['별빛', 5, '캥거루'], ['햇살', 2, '얼룩말'], ['새싹', 7, '거북이'], ['바다', 0, '치타']]);
  assert.ok(run(T, { type: 'draw' }).ok);
  assert.equal(state.phase, 'DRAWN');
  assert.equal(new Set(state.zones!).size, count);
});

test('교사는 미선택 팀의 동물만 남은 종류에서 자동 배정하고 출발 자리를 추첨할 수 있다', () => {
  const count = 4;
  const roomCreds = { ...creds, pins: creds.pins.slice(0, count), pinGen: creds.pinGen.slice(0, count), controlToken: creds.controlToken.slice(0, count), controlGen: creds.controlGen.slice(0, count), pinFails: creds.pinFails.slice(0, count) };
  const made = createRoom({ code: 'ABCD', title: '테스트', setName: '세트', teamNames: ['별빛', '햇살', '새싹', '바다'], config: { ...DEFAULT_CONFIG, teamCount: count }, seed: 13, creds: roomCreds }, bank, 100);
  if ('error' in made) throw new Error(made.error);
  let state = made.state;
  const run = (actor: Actor, cmd: CommandIn) => { const out = handle(state, bank, actor, cmd, 100); state = out.state; return out.result; };
  assert.ok(run(team(0), { type: 'claimAnimal', animal: 5 }).ok);
  assert.ok(run(team(2), { type: 'claimAnimal', animal: 1 }).ok);
  assert.deepEqual(run(T, { type: 'draw' }), { ok: false, error: 'ANIMALS_NOT_READY' });
  assert.deepEqual(run(team(1), { type: 'drawAuto' }), { ok: false, error: 'FORBIDDEN' });
  assert.ok(run(T, { type: 'drawAuto' }).ok);
  assert.equal(state.phase, 'DRAWN');
  assert.equal(state.animalByTeam![0], 5);
  assert.equal(state.animalByTeam![2], 1);
  assert.equal(new Set(state.animalByTeam).size, count);
  assert.ok(state.animalByTeam!.every((animal) => animal !== null && animal >= 0 && animal < 8));
  assert.equal(new Set(state.zones).size, count);
  assert.deepEqual(run(T, { type: 'drawAuto' }), { ok: false, error: 'BAD_PHASE' });
});

/** 팀 0 이 1라운드에 덫을 밟도록 팀 1 의 덫 하나를 팀 0 출발 칸 옆으로 옮긴 판 */
function simWithTrapForTeam0(config: Partial<RoomConfig> = {}) {
  const sim = new Sim(config);
  sim.ok(T, { type: 'draw' }); sim.ok(T, { type: 'startSetup' });
  const zone0 = sim.s.zones![0], spawn0 = SPAWN_CELL[zone0];
  const target = neighbors(spawn0).find((c) => !isOasis(c) && zoneOf(c) !== sim.s.zones![1] && !sim.s.setupTraps!.some((x) => x.owner === 1 && x.cell === c))!;
  const t1 = sim.s.setupTraps!.find((x) => x.owner === 1)!;
  sim.ok(team(1), { type: 'trapMove', trapId: t1.id, to: target });
  for (let t = 0; t < 8; t++) sim.ok(team(t), { type: 'trapConfirm' });
  sim.ok(T, { type: 'startGame' });
  return { sim, target };
}

test('판 생성 검증: 난이도별 1문항 이상·300문항 이하·형식, 설정 범위, 12문항 미만 경고', () => {
  const mk = (b: BankQuestion[], c: RoomConfig = DEFAULT_CONFIG) => createRoom({ code: 'X', title: 't', setName: 's', config: c, seed: 1, creds }, b, 0);
  assert.deepEqual(mk(bank.filter((q) => q.level !== '어려움')), { error: 'BANK_EMPTY_LEVEL' });
  assert.deepEqual(mk(Array.from({ length: 301 }, (_, i) => ({ ...bank[0], id: 'q' + i }))), { error: 'BANK_TOO_LARGE' });
  assert.deepEqual(mk([...bank, { ...bank[0] }]), { error: 'BANK_INVALID' });
  assert.deepEqual(mk(bank.map((q, i) => (i === 0 ? { ...q, answer: 5 } : q))), { error: 'BANK_INVALID' });
  assert.deepEqual(mk(bank, { ...DEFAULT_CONFIG, quizMs: 5000 }), { error: 'BAD_CONFIG' });
  const few = mk(bank.filter((q) => q.level !== '보통' || q.id === '보통-0')) as { warnings: string[] };
  assert.equal(few.warnings.length, 1);
});

test('정상 흐름: 추첨 → 자동 배치·확정 → 시작 → 전원 이동 시 즉시 착지 → 결과 → 다음 라운드', () => {
  const sim = new Sim();
  assert.equal(sim.s.phase, 'LOBBY');
  sim.ok(T, { type: 'draw' }); assert.equal(sim.s.phase, 'DRAWN');
  sim.ok(T, { type: 'startSetup' }); assert.equal(sim.s.setupTraps!.length, 104);
  assert.equal(sim.do(T, { type: 'startGame' }).result.ok, false, '설치 끝나기 전 시작 불가');
  for (let t = 0; t < 8; t++) sim.ok(team(t), { type: 'trapConfirm' });
  assert.equal(sim.s.phase, 'READY');
  sim.ok(T, { type: 'startGame' });
  assert.deepEqual([sim.s.phase, sim.s.step], ['RUNNING', 'MOVE_OPEN']);
  sim.moveAll((t) => sim.safeNeighbor(t));
  assert.equal(sim.s.step, 'ROUND_SUMMARY', '덫 없는 칸만 → 문제 없이 바로 정산');
  assert.equal(sim.s.committed!.round, 1);
  sim.ok(T, { type: 'next', round: sim.s.committed!.round });
  assert.equal(sim.s.step, 'MOVE_OPEN');
});

test('설치 마감: 시간이 지나면 미확정 팀도 자동 확정 → READY, 확정 팀은 수정 불가', () => {
  const sim = new Sim();
  sim.ok(T, { type: 'draw' }); sim.ok(T, { type: 'startSetup' });
  sim.ok(team(0), { type: 'trapConfirm' });
  const mine = sim.s.setupTraps!.find((x) => x.owner === 0)!;
  assert.equal(sim.do(team(0), { type: 'trapMove', trapId: mine.id, to: 0 }).result.ok, false);
  assert.equal(nextAlarm(sim.s), sim.now + DEFAULT_CONFIG.setupMs);
  sim.at(DEFAULT_CONFIG.setupMs - 1); assert.equal(sim.s.phase, 'TRAP_SETUP');
  sim.at(1); assert.equal(sim.s.phase, 'READY');
});

test('이동 마감(D1): 미제출 팀은 제자리·판정 없음', () => {
  const sim = new Sim().start();
  const before = sim.pos(3);
  for (let t = 0; t < 8; t++) if (t !== 3) sim.do(team(t), { type: 'move', round: sim.r(), to: sim.safeNeighbor(t) });
  assert.equal(sim.s.step, 'MOVE_OPEN');
  sim.at(DEFAULT_CONFIG.moveMs);
  assert.equal(sim.s.step, 'ROUND_SUMMARY');
  assert.equal(sim.pos(3), before);
  assert.ok(sim.s.lastEvents.some((e) => e.type === 'stay' && e.team === 3));
});

test('문제: 첫 답 불변·정오만 응답, 미응답 팀은 마감 때 오답, 돌림판 선택 후 즉시 정산', () => {
  const { sim, target } = simWithTrapForTeam0();
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  assert.equal(sim.s.step, 'QUESTION_OPEN');
  const r = sim.do(team(0), { type: 'answer', round: sim.qr(), choice: 2 });
  assert.deepEqual(r.result, { ok: true, data: { correct: false } });
  assert.equal(sim.s.step, 'QUESTION_OPEN', '문제 없는 팀에게 돌림판 선택 시간이 남는다');
  sim.skipNoQuestion();
  assert.equal(sim.s.step, 'ROUND_SUMMARY');
  assert.equal(sim.do(team(0), { type: 'answer', round: 1, choice: 1 }).result.ok, false, '다시 답할 수 없음');
  assert.equal(sim.s.committed!.quizLog[0].correct, false);
  // 미응답
  const b = simWithTrapForTeam0();
  b.sim.moveAll((t) => (t === 0 ? b.target : b.sim.safeNeighbor(t)));
  b.sim.at(DEFAULT_CONFIG.quizMs);
  assert.equal(b.sim.s.step, 'ROUND_SUMMARY');
  assert.equal(b.sim.s.committed!.quizLog[0].timeout, true);
});

test('D13: 이동 단계 중 메인 타이머 만료 → 그 라운드 폐기 후 종료', () => {
  const sim = new Sim({ durationMs: 60_000, moveMs: 60_000 }).start();
  const before = JSON.stringify(sim.s.committed);
  sim.do(team(0), { type: 'move', round: sim.r(), to: sim.safeNeighbor(0) });
  assert.equal(nextAlarm(sim.s), sim.now + 30_000, '중간 보급 알람이 메인 만료보다 먼저 예약된다');
  sim.at(60_000);
  assert.deepEqual([sim.s.phase, sim.s.endReason], ['FINISHED', 'time']);
  assert.equal(JSON.stringify(sim.s.committed), before, '같은 시각이면 메인 만료가 먼저 → 이동 반영 없음');
});

test('D13: 문제 단계 중 메인 만료 → 열린 문제는 마무리 후 정산하고 종료', () => {
  const { sim, target } = simWithTrapForTeam0({ durationMs: 60_000, quizMs: 120_000 });
  sim.at(10_000);
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  assert.equal(sim.s.step, 'QUESTION_OPEN');
  sim.at(50_000);                    // 메인 만료(누적 60초)
  assert.equal(sim.s.phase, 'RUNNING');
  assert.equal(sim.s.finishAfterRound, true);
  assert.equal(nextAlarm(sim.s), sim.s.clock.phaseEndsAt, '만료 후에는 문제 마감만 예약(즉시 재발화 없음)');
  assert.equal(sim.do(team(0), { type: 'answer', round: sim.qr(), choice: 1 }).result.ok, true, '만료 후에도 이미 받은 문제는 답할 수 있음');
  sim.skipNoQuestion();
  assert.deepEqual([sim.s.phase, sim.s.endReason], ['FINISHED', 'time']);
  assert.equal(sim.s.committed!.round, 1, '그 라운드는 정산됨');
});

test('D5: 문제 단계 중 수동 종료 → 진행 중 라운드 통째로 폐기, 확정 상태 그대로, 취소 문항 기록', () => {
  const { sim, target } = simWithTrapForTeam0();
  const before = JSON.stringify(sim.s.committed);
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  assert.equal(sim.s.step, 'QUESTION_OPEN');
  sim.ok(T, { type: 'finish' });
  assert.deepEqual([sim.s.phase, sim.s.endReason], ['FINISHED', 'manual']);
  assert.equal(JSON.stringify(sim.s.committed), before);
  assert.equal(sim.s.pending, null);
  assert.equal(sim.s.cancelled.length, 1);
  assert.equal(nextAlarm(sim.s), null);
});

test('D11 일시정지: 메인·단계 시간 정지, 학생 명령 거부, alarm 없음, 재개 시 남은 시간 그대로', () => {
  const sim = new Sim().start();
  sim.at(5_000);
  const mainBefore = mainRemaining(sim.s.clock, sim.now), phaseBefore = phaseRemaining(sim.s.clock, sim.now);
  sim.ok(T, { type: 'pause' });
  assert.equal(nextAlarm(sim.s), null);
  sim.at(10 * 60_000);                                     // 10분 멈춰 있음
  assert.equal(sim.s.step, 'MOVE_OPEN');
  assert.equal(mainRemaining(sim.s.clock, sim.now), mainBefore);
  assert.equal(phaseRemaining(sim.s.clock, sim.now), phaseBefore);
  assert.equal(sim.do(team(0), { type: 'move', round: sim.r(), to: sim.safeNeighbor(0) }).result.ok, false);
  assert.equal(sim.do(T, { type: 'next', round: sim.s.committed!.round }).result.ok, false);
  // 일시정지 중 서버 재시작(JSON 왕복) 후 재개
  sim.s = JSON.parse(JSON.stringify(sim.s));
  sim.ok(T, { type: 'resume' });
  assert.equal(phaseRemaining(sim.s.clock, sim.now), phaseBefore);
  assert.equal(nextAlarm(sim.s), sim.now + (phaseBefore as number));
});

test('멱등: 같은 requestId 재전송은 같은 결과(단계가 바뀐 뒤에도), 다른 requestId 두 번째 이동은 거부', () => {
  const sim = new Sim().start();
  const to = sim.safeNeighbor(0);
  const first = sim.do(team(0), { type: 'move', round: sim.r(), to, requestId: 'r1' });
  assert.equal(first.result.ok, true);
  for (let t = 1; t < 8; t++) sim.do(team(t), { type: 'move', round: sim.r(), to: sim.safeNeighbor(t) });
  assert.equal(sim.s.step, 'ROUND_SUMMARY');
  const again = sim.do(team(0), { type: 'move', round: sim.r(), to, requestId: 'r1' });
  assert.deepEqual(again.result, first.result);
  assert.equal(again.changed, false);
  sim.ok(T, { type: 'next', round: sim.s.committed!.round });
  sim.do(team(0), { type: 'move', round: sim.r(), to: sim.safeNeighbor(0), requestId: 'r2' });
  assert.equal(sim.do(team(0), { type: 'move', round: sim.r(), to: sim.safeNeighbor(0), requestId: 'r3' }).result.ok, false);
});

test('alarm 재실행·지연 발화: 같은 시각 tick 두 번째는 변화 없음, 늦게 와도 밀린 마감을 순서대로 적용', () => {
  const sim = new Sim({ autoNext: true }).start();
  const a = sim.at(DEFAULT_CONFIG.moveMs);
  assert.equal(a.changed, true);
  const b = sim.do(SYS, { type: 'tick' });
  assert.equal(b.changed, false);
  // 자동 진행: 결과 5초 뒤 다음 이동 단계. alarm 이 20초 늦게 와도 밀린 전이를 적용하되,
  // 새로 열린 단계의 시간은 **실제로 열린 시각부터** 센다(학생이 화면을 본 순간부터 20초)
  sim.at(25_000);
  assert.equal(sim.s.step, 'MOVE_OPEN');
  assert.equal(sim.s.committed!.round, 1);
  assert.equal(sim.s.clock.phaseEndsAt, sim.now + DEFAULT_CONFIG.moveMs);
});

test('전원 속박이면 이동 단계를 기다리지 않는다', () => {
  const sim = new Sim().start();
  const r = sim.s.committed!.round + 1;
  sim.s.committed!.teams.forEach((t) => (t.bindRounds = [r]));
  sim.moveAll(() => null);
  sim.ok(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: r } });
  assert.equal(sim.s.step, 'ROUND_SUMMARY');
  sim.s.committed!.teams.forEach((t) => (t.bindRounds = [r + 1]));
  sim.ok(T, { type: 'next', round: sim.s.committed!.round });
  assert.equal(sim.s.step, 'ROUND_SUMMARY', '다음 라운드가 열리자마자 자동 정산');
});

test('정찰은 종료 후에도 1회, 복습은 실제로 낸 문항만 공개', () => {
  const { sim, target } = simWithTrapForTeam0();
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  sim.do(team(0), { type: 'answer', round: sim.qr(), choice: 1 });
  sim.skipNoQuestion();
  sim.s.committed!.teams[0].reconAvailable = true;      // 마지막 라운드에 오아시스 도착한 상황
  sim.ok(T, { type: 'finish' });
  sim.ok(team(0), { type: 'recon', topLeft: 0 });
  assert.equal(sim.do(team(0), { type: 'recon', topLeft: 0 }).result.ok, false);
  assert.equal(sim.do(T, { type: 'revealQuestion', questionId: '쉬움-0' }).result.ok, false, '복습 단계 전');
  sim.ok(T, { type: 'review' });
  const used = sim.s.committed!.quizLog[0].questionId;
  sim.ok(T, { type: 'revealQuestion', questionId: used });
  const unused = bank.find((q) => q.id !== used)!.id;
  assert.equal(sim.do(T, { type: 'revealQuestion', questionId: unused }).result.ok, false);
  sim.ok(T, { type: 'revealTraps' });
  assert.equal(sim.s.review.trapsRevealed, true);
});

test('서버 재시작(매 명령 JSON 왕복)해도 결과가 같다 — 난수 상태 포함', () => {
  const play = (restart: boolean) => {
    const sim = new Sim({}, 99).start();
    for (let r = 0; r < 6 && sim.s.phase === 'RUNNING'; r++) {
      sim.moveAll((t) => sim.trapNeighbor(t) ?? sim.safeNeighbor(t));
      if (restart) sim.s = JSON.parse(JSON.stringify(sim.s));
      if (sim.s.step === 'QUESTION_OPEN') for (let t = 0; t < 8; t++) sim.do(team(t), { type: 'answer', round: sim.qr(), choice: (t % 4) + 1 });
      if (restart) sim.s = JSON.parse(JSON.stringify(sim.s));
      if (sim.s.step === 'ROUND_SUMMARY') sim.ok(T, { type: 'next', round: sim.s.committed!.round });
    }
    return JSON.stringify({ c: sim.s.committed, rng: sim.s.rngState });
  };
  assert.equal(play(true), play(false));
});

test('권한: 시스템은 명령 불가, 잘못된 팀 번호 거부, 팀은 교사 명령 불가', () => {
  const sim = new Sim();
  assert.equal(sim.do(SYS, { type: 'draw' }).result.ok, false);
  assert.equal(sim.do(team(9), { type: 'trapConfirm' }).result.ok, false);
  assert.equal(sim.do(team(0), { type: 'draw' }).result.ok, false);
});

// ── 2단계 Codex 검토 반영 회귀 테스트 ───────────────────────────
test('마감 경계: 이동 마감 시각의 교사 \'지금 마감\'은 새로 열린 문제를 닫지 않는다(STALE)', () => {
  const { sim, target } = simWithTrapForTeam0();
  sim.do(team(0), { type: 'move', round: sim.r(), to: target });
  const r = sim.r();
  sim.now += DEFAULT_CONFIG.moveMs;                    // 이동 마감 시각에 교사가 '지금 마감'을 누름
  const out = sim.do(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: r } });
  assert.deepEqual(out.result, { ok: false, error: 'STALE' });
  assert.equal(sim.s.step, 'QUESTION_OPEN', '문제는 열린 채로 남는다');
  assert.equal(sim.do(T, { type: 'next', round: 0 }).result.ok, false, '보고 있던 결과 라운드가 아니면 next 도 STALE');
});

test('지난 라운드의 늦은 이동·답안은 다음 라운드에 적용되지 않는다', () => {
  const { sim, target } = simWithTrapForTeam0();
  const r1 = sim.r();
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  sim.do(team(0), { type: 'answer', round: sim.qr(), choice: 2 });
  sim.skipNoQuestion();
  sim.next();
  assert.deepEqual(sim.do(team(1), { type: 'move', round: r1, to: sim.safeNeighbor(1) }).result, { ok: false, error: 'STALE' });
});

test('처리키가 밀려난 오래된 요청도 재실행되지 않는다(추첨은 로비에서 한 번)', () => {
  const sim = new Sim();
  sim.ok(T, { type: 'draw', requestId: 'D1' });
  const zones = JSON.stringify(sim.s.zones);
  for (let i = 0; i < 80; i++) sim.do(T, { type: 'pause', requestId: 'p' + i }); // 처리키 64개를 밀어낸다
  sim.do(T, { type: 'draw', requestId: 'D1' });
  assert.equal(JSON.stringify(sim.s.zones), zones, '재추첨 없음');
});

test('한 호출이 여러 라운드를 정산하면 이벤트도 라운드별로 따로 나온다', () => {
  const sim = new Sim({ autoNext: true }).start();
  sim.s.committed!.teams.forEach((t) => (t.bindRounds = [1, 2]));
  const out = sim.do(T, { type: 'closePhase', target: { phase: 'RUNNING', step: 'MOVE_OPEN', round: 1 } });
  assert.equal(out.result.ok, true);
  sim.now += 5000;
  const out2 = sim.do(SYS, { type: 'tick' });          // 결과 5초 → 2라운드 열림 → 전원 속박이라 즉시 정산
  const batches = [...out.events, ...out2.events];
  assert.deepEqual(batches.map((b) => b.round), [1, 2]);
  assert.equal(new Set(batches.map((b) => b.seq)).size, 2);
});

test('빈 문항 id 는 판 생성에서 거부', () => {
  const r = createRoom({ code: 'X', title: 't', setName: 's', config: DEFAULT_CONFIG, seed: 1, creds }, bank.map((q, i) => (i === 0 ? { ...q, id: '' } : q)), 0);
  assert.deepEqual(r, { error: 'BANK_INVALID' });
});

test('설치 중 일시정지: 설치 시간 정지, 학생 수정 거부, 재개하면 남은 시간 그대로', () => {
  const sim = new Sim();
  sim.ok(T, { type: 'draw' }); sim.ok(T, { type: 'startSetup' });
  sim.at(30_000);
  sim.ok(T, { type: 'pause' });
  sim.at(10 * 60_000);
  assert.equal(sim.s.phase, 'TRAP_SETUP');
  assert.equal(sim.do(team(0), { type: 'trapConfirm' }).result.ok, false);
  sim.ok(T, { type: 'resume' });
  assert.equal(phaseRemaining(sim.s.clock, sim.now), DEFAULT_CONFIG.setupMs - 30_000);
});

test('정찰 후 수동 종료해도 정찰 결과는 남는다(정보 조회는 즉시 확정)', () => {
  const sim = new Sim().start();
  sim.s.committed!.teams[2].reconAvailable = true;
  sim.ok(team(2), { type: 'recon', topLeft: 0 });
  sim.ok(T, { type: 'finish' });
  assert.ok(sim.s.committed!.teams[2].recon);
});

test('복습 화면 선택: 덫 지도·문항·순위를 교사가 고르고, 공개한 문항을 다시 누르면 다시 띄운다', () => {
  const { sim, target } = simWithTrapForTeam0();
  sim.moveAll((t) => (t === 0 ? target : sim.safeNeighbor(t)));
  sim.do(team(0), { type: 'answer', round: sim.qr(), choice: 1 });
  sim.skipNoQuestion();
  sim.ok(T, { type: 'finish' });
  assert.equal(sim.s.review.display, 'ranking');
  sim.ok(T, { type: 'review' });
  const q = sim.s.committed!.quizLog[0].questionId;
  sim.ok(T, { type: 'revealQuestion', questionId: q });
  assert.deepEqual([sim.s.review.display, sim.s.review.focus], ['question', q]);
  sim.ok(T, { type: 'revealTraps' });
  assert.equal(sim.s.review.display, 'map', '문항을 공개한 뒤에도 덫 지도로 바꿀 수 있다');
  sim.ok(T, { type: 'revealQuestion', questionId: q });
  assert.equal(sim.s.review.display, 'question');
  sim.ok(T, { type: 'showRanking' });
  assert.equal(sim.s.review.display, 'ranking');
});

test('midgame supply adds six safe spots once and respects the paused clock', () => {
  for (const teamCount of [4, 6, 8]) for (const seed of [7, 19, 42]) {
    const sim = new Sim({ teamCount, durationMs: 120_000, moveMs: 60_000 }, seed).start();
    const original = sim.s.committed!.hiddenSpots!.map((spot) => spot.cell);
    sim.at(59_999);
    assert.equal(sim.s.committed!.hiddenSpots!.length, 20);
    sim.ok(T, { type: 'pause' });
    sim.at(60_000);
    assert.equal(sim.s.committed!.hiddenSpots!.length, 20);
    sim.ok(T, { type: 'resume' });
    assert.equal(nextAlarm(sim.s), sim.now + 1);
    sim.at(1);
    const spots = sim.s.committed!.hiddenSpots!;
    assert.equal(spots.length, 26, `${teamCount} teams, seed ${seed}`);
    assert.deepEqual(spots.slice(0, 20).map((spot) => spot.cell), original);
    assert.equal(new Set(spots.map((spot) => spot.cell)).size, 26);
    const occupied = sim.s.committed!.teams.map((team) => team.pos);
    for (const spot of spots.slice(20)) {
      assert.equal(occupied.includes(spot.cell), false);
      assert.equal(sim.s.committed!.puddles!.includes(spot.cell), false);
      assert.equal(sim.s.committed!.traps.some((trap) => trap.cell === spot.cell), false);
    }
    sim.at(1);
    assert.equal(sim.s.committed!.hiddenSpots!.length, 26);
  }
});
