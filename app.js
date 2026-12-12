const S=window.Sudoku,$=id=>document.getElementById(id),digits='〇一二三四五六七八九';
const examples=['530070000600195000098000060800060003400803001700020006060000280000419005000080079','870210403020380701135090862501039206007052030302060500703520080200978305058043027','360005491758491200419236070005604007004000920800109040000900700000042000000000050'];
let board=[],given=[],removed={},notes={},selected=0,history=[],step=null,level=0,auto=false,noteMode=false,snyder=false,chinese=false,hintStartedAt=0,stats={};
try{stats=JSON.parse(localStorage.getItem('sensei-stats')||'{}')}catch{}
const show=n=>chinese?digits[n]:String(n);
let mistakeKey, mistakes = [];
function loadMistakes(puzzle) {
  mistakeKey = 'sensei-mistakes-' + puzzle;
  mistakes = [];
  try {
    const saved = JSON.parse(localStorage.getItem(mistakeKey));
    if (Array.isArray(saved)) mistakes = saved;
  } catch {}
  $('move-feedback').textContent = '';
  $('mistake-list').replaceChildren();
  for (const message of mistakes) appendMistake(message);
  $('mistake-count').textContent = mistakes.length;
}

function appendMistake(message) {
  const item = document.createElement('li');
  item.textContent = message;
  $('mistake-list').prepend(item);
}

function recordMistake(n, reason) {
  const message = S.name(selected) + ' · ' + show(n) + '. ' + reason;
  mistakes.push(message);
  appendMistake(message);
  $('mistake-count').textContent = mistakes.length;
  $('move-feedback').textContent = 'Error ' + mistakes.length + '. ' + message;
  try { localStorage.setItem(mistakeKey, JSON.stringify(mistakes)); } catch {}
}

let ready = false, clockId, elapsed = 0, lastStep = 0, runningSince = null, hadHint = false;
let times = [];
const sessionKey = 'sensei-session-v1';
let sessionStarted = false, loadingSession = true;

function persistSession() {
  if (loadingSession) return;
  try {
    localStorage.setItem(sessionKey, JSON.stringify({
      given, board, notes, removed, history, selected, level, hadHint, hintStartedAt,
      elapsed: totalTime(), lastStep, sessionStarted, auto, noteMode, snyder, chinese,
      training: $('training').value
    }));
    $('storage-warning').hidden = true;
  } catch {
    $('storage-warning').hidden = false;
  }
}

function restoreSession() {
  const saved = JSON.parse(localStorage.getItem(sessionKey));
  const validBoard = values => Array.isArray(values) && values.length === 81 &&
    values.every(n => Number.isInteger(n) && n >= 0 && n <= 9);
  const validMarks = marks => marks && typeof marks === 'object' && !Array.isArray(marks) &&
    Object.entries(marks).every(([cell, digits]) =>
      /^(0|[1-9]\d?)$/.test(cell) && Number(cell) < 81 && Array.isArray(digits) &&
      digits.every(n => S.D.includes(n)));
  const validPosition = position => validBoard(position.board) && validMarks(position.notes) &&
    validMarks(position.removed) && saved.given.every((n,i) => !n || n === position.board[i]);
  if (!saved || !validBoard(saved.given) || !validPosition(saved) ||
      !Array.isArray(saved.history) || !saved.history.every(item => validPosition(JSON.parse(item))) ||
      !Number.isFinite(saved.elapsed) || saved.elapsed < 0 ||
      !Number.isFinite(saved.lastStep) || saved.lastStep < 0 || saved.lastStep > saved.elapsed ||
      !Number.isInteger(saved.selected) || saved.selected < -1 || saved.selected > 80) return false;

  reset(saved.given.join(''));
  ({board, notes, removed, history, selected, elapsed, lastStep, sessionStarted,
    hadHint, hintStartedAt, auto, noteMode, snyder, chinese} = saved);
  if (exercises[saved.training]) $('training').value = saved.training;
  updateStartButton();
  if ([1, 2, 3].includes(saved.level)) {
    const deduction = S.analyze(board, removed);
    if (deduction.type) {
      step = deduction;
      level = saved.level;
      $('status').textContent = 'Siguiente técnica: ' + step.type;
      hint();
    }
  }
  render();
  displayClock();
  return true;
}
const effects = new Map();

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function totalTime() {
  return elapsed + (runningSince === null ? 0 : performance.now() - runningSince);
}

function displayClock() {
  const total = totalTime();
  $('total-time').textContent = formatTime(total);
  $('step-time').textContent = formatTime(total - lastStep);
}

function syncClock() {
  const shouldRun = ready && board.includes(0);
  $('pause').hidden = !shouldRun;
  if (shouldRun && runningSince === null) {
    runningSince = performance.now();
    clockId = setInterval(displayClock, 250);
  } else if (!shouldRun && runningSince !== null) {
    elapsed = totalTime();
    runningSince = null;
    clearInterval(clockId);
  }
  displayClock();
}

function appendTime(entry) {
  const item = document.createElement('li');
  item.textContent = entry.label + ' · ' + (entry.ms / 1000).toFixed(1) + ' s';
  $('time-list').prepend(item);
}

function recordStep(label) {
  const now = totalTime();
  const entry = {label, ms: Math.round(now - lastStep)};
  times.push(entry);
  appendTime(entry);
  lastStep = now;
  hadHint = false;
  try { localStorage.setItem('sensei-times-' + given.join(''), JSON.stringify(times)); } catch {}
}

function markCell(cell, result) {
  const old = effects.get(cell);
  if (old) clearTimeout(old.timer);
  const button = $('board').children[cell];
  button.dataset.result = result;
  if (result === 'wrong' && old?.result === result) {
    for (const animation of button.getAnimations()) animation.currentTime = 0;
  }
  const timer = setTimeout(() => {
    effects.delete(cell);
    delete $('board').children[cell].dataset.result;
  }, result === 'right' ? 2000 : 700);
  effects.set(cell, {result, timer});
}

function prepareExercise(puzzle) {
  ready = false;
  sessionStarted = false;
  hintStartedAt = 0;
  syncClock();
  elapsed = lastStep = 0;
  hadHint = false;
  for (const effect of effects.values()) clearTimeout(effect.timer);
  effects.clear();
  times = [];
  try {
    const saved = JSON.parse(localStorage.getItem('sensei-times-' + puzzle));
    if (Array.isArray(saved)) times = saved;
  } catch {}
  $('time-list').replaceChildren();
  times.forEach(appendTime);
  updateStartButton();
  setExerciseControls(false);
  displayClock();
}

function setExerciseControls(active) {
  ready = active;
  $('board').inert = $('keys').inert = !active;
  $('undo').disabled = $('analyze').disabled = !active;
  $('coach-step').hidden = !active;
  $('start-overlay').hidden = active;
  syncClock();
}

function updateStartButton() {
  const button = $('start');
  button.textContent = sessionStarted ? 'Continuar' : 'Iniciar ejercicio';
  if (sessionStarted) {
    button.dataset.key = 'P';
    button.setAttribute('aria-keyshortcuts', 'P');
  } else {
    delete button.dataset.key;
    button.removeAttribute('aria-keyshortcuts');
  }
}

function pauseExercise() {
  if (!ready || runningSince === null) return;
  updateStartButton();
  setExerciseControls(false);
  persistSession();
  if (document.hasFocus()) $('start').focus({preventScroll: true});
}

$('pause').onclick = pauseExercise;
window.addEventListener('blur', pauseExercise);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseExercise();
});

$('start').onclick = () => {
  if (ready || document.hidden) return;
  sessionStarted = true;
  setExerciseControls(true);
  persistSession();
  focusCell();
};

function save(){history.push(JSON.stringify({board,removed,notes}));}
function reset(p,ex={}){prepareExercise(p);loadMistakes(p);board=p.split('').map(Number);given=[...board];removed=ex;notes={};history=[];selected=board.indexOf(0);clearHint();render();}
function clearHint(){$('move-feedback').textContent='';step=null;level=0;$('status').textContent='Analiza el tablero para recibir una recomendación.';$('hint').textContent='';$('reveal').disabled=true;$('apply').disabled=true;}
function render(){const c=S.candidates(board,removed),sy={};if(snyder)for(const u of S.boxes)for(const n of S.D){const a=u.filter(i=>c[i].includes(n));if(a.length===2)for(const i of a)(sy[i]??=[]).push(n);}
 $('board').replaceChildren(...board.map((v,i)=>{const b=document.createElement('button');b.className='cell'+(given[i]?' given':'')+([2,5].includes(Math.floor(i/9))?' band':'')+(i===selected?' selected':'')+(v && i!==selected && v===board[selected]?' same-digit':'')+(level>=2&&step?.focus?.includes(i)?' focus':'')+(level>=3&&step?.elim?.some(e=>e[0]===i)?' target':'');if(effects.has(i)) b.dataset.result=effects.get(i).result;b.setAttribute('aria-label',S.name(i)+(v?' · '+show(v):' · vacía'));b.tabIndex=i===Math.max(0,selected)?0:-1;b.onclick=()=>{selected=i;render();focusCell()};if(v)b.textContent=show(v);else{const a=document.createElement('div');a.className='mini';const visible=new Set([...(auto?c[i]:notes[i]||[]),...(sy[i]||[]),...(level>=2&&step?.focus?.includes(i)?c[i]:[]),...(level>=3?step?.elim?.filter(e=>e[0]===i).map(e=>e[1])||[]:[])]);for(const n of S.D){const t=document.createElement('span');t.textContent=visible.has(n)?show(n):'';if(level>=3&&step?.elim?.some(e=>e[0]===i&&e[1]===n))t.className='cut';a.append(t)}b.append(a)}return b}));
 const filled = board.filter(Boolean).length;
 $('progress').value = filled;
 $('filled').textContent = filled + ' / 81';
 $('keys').replaceChildren(...[...S.D, 0].map(n => {
   const button = document.createElement('button');
   button.textContent = n ? show(n) : '⌫ Borrar';
   button.onclick = () => enter(n);
   return button;
 }));
 for (const [id, active] of [['notes', noteMode], ['auto', auto], ['snyder', snyder]]) {
   $(id).setAttribute('aria-pressed', String(active));
 }
 $('stats').textContent=Object.entries(stats).map(([k,v])=>`${k}: ${v.count} aplicadas · ${Math.round(v.ms/v.count/1000)} s promedio`).join(' | ')||'Todavía no hay deducciones registradas.';
 persistSession();
}
function enter(n) {
  if (!ready || selected < 0 || given[selected]) return;
  const editingNote = noteMode && !board[selected];
  if (!editingNote && board[selected] === n) return;
  if (!editingNote && n) {
    const reason = S.placementError(board, selected, n);
    if (reason) {
      recordMistake(n, reason);
      markCell(selected, 'wrong');
      return;
    }
  }
  if (effects.has(selected)) {
    clearTimeout(effects.get(selected).timer);
    effects.delete(selected);
  }
  save();
  if (editingNote) {
    const previous = notes[selected] || [];
    notes[selected] = n ? (previous.includes(n) ? previous.filter(x => x !== n) : [...previous, n]) : [];
  } else {
    if (n) recordStep(S.name(selected) + (hadHint ? ' · con pista' : ' · manual'));
    board[selected] = n;
    removed = {};
  }
  clearHint();
  render();
  if (!editingNote && n) markCell(selected, 'right');
  syncClock();
}
function hint(){if(!step)return;$('hint').textContent=level===1?'Intenta localizar esta técnica antes de revelar la zona.':level===2?'Busca en las casillas verdes. '+(step.unit!=null?'Unidad: '+S.unitName(step.unit)+'.':''):step.detail+(step.place?` ${S.name(step.place[0])} = ${step.place[1]}.`:' '+step.elim.map(([i,n])=>`${S.name(i)}: quitar ${n}`).join('; '));$('reveal').disabled=level>=3;$('apply').disabled=level<3;render();}
$('analyze').onclick=()=>{step=S.analyze(board,removed);level=0;if(step.error||step.done||step.unsupported){$('status').textContent=step.error||(step.done?'¡Tablero completo!':'No se encontró una deducción con las técnicas implementadas.');$('hint').textContent='';$('reveal').disabled=true;$('apply').disabled=true;return;}hadHint=true;hintStartedAt=totalTime();level=1;$('status').textContent='Siguiente técnica: '+step.type;hint();};$('reveal').onclick=()=>{level=Math.min(3,level+1);hint()};$('apply').onclick=()=>{if(!step?.type||level<3)return;save();const placed=step.place?.[0];recordStep(step.type + (placed == null ? ' · eliminación guiada' : ' · ' + S.name(placed) + ' · guiada'));const x=S.apply(board,removed,step);board=x.board;removed=x.removed;const v=stats[step.type]??={count:0,ms:0};v.count++;v.ms+=totalTime()-hintStartedAt;try{localStorage.setItem('sensei-stats',JSON.stringify(stats))}catch{}clearHint();render();if(placed!=null)markCell(placed,'right');syncClock()};
$('undo').onclick=()=>{if(history.length)Object.assign(window,{}),({board,removed,notes}=JSON.parse(history.pop()));for(const effect of effects.values()) clearTimeout(effect.timer);effects.clear();clearHint();render();syncClock()};$('notes').onclick=()=>{noteMode=!noteMode;render()};$('auto').onclick=()=>{auto=!auto;render()};$('snyder').onclick=()=>{snyder=!snyder;render()};$('notation').onclick=()=>{chinese=!chinese;render()};$('sample').onclick=()=>reset(examples[0]);$('empty').onclick=()=>reset('0'.repeat(81));
function importPuzzle(text) {
  const puzzle = text.replace(/\s/g, '').replace(/\./g, '0');
  if (!/^[0-9]{81}$/.test(puzzle) || S.conflict([...puzzle].map(Number))) {
    alert('Introduce 81 dígitos sin duplicados en las unidades.');
    return false;
  }
  if (!S.hasCompletion([...puzzle].map(Number))) {
    alert('Este tablero no tiene solución. Revisa los números importados.');
    return false;
  }
  reset(puzzle);
  return true;
}
$('load').onclick = () => importPuzzle($('import').value);
const exercises={};for(const p of examples){let b=[...p].map(Number),r={};for(let j=0;j<200;j++){const t=S.analyze(b,r);if(!t.type)break;(exercises[t.type]??=[]).push({p:b.join(''),r:structuredClone(r)});({board:b,removed:r}=S.apply(b,r,t));}}for(const t of Object.keys(exercises)){const o=document.createElement('option');o.value=t;o.textContent=t;$('training').append(o)}$('practice').onclick=()=>{const a=exercises[$('training').value];if(a?.length){const x=a[Math.floor(Math.random()*a.length)];reset(x.p,x.r);}};
const palette = $('palette');
palette.value = document.documentElement.dataset.palette || 'sage';
palette.onchange = () => {
  document.documentElement.dataset.palette = palette.value;
  try { localStorage.setItem('sensei-palette', palette.value); } catch {}
};

const themeControl = $('theme');
themeControl.value = document.documentElement.style.colorScheme;
themeControl.onchange = () => {
  document.documentElement.style.colorScheme = themeControl.value;
  try {
    if (themeControl.value) localStorage.setItem('sensei-theme', themeControl.value);
    else localStorage.removeItem('sensei-theme');
  } catch {}
};

function focusCell() {
  $('board').children[Math.max(0, selected)]?.focus({preventScroll: true});
}

window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey ||
      event.altKey || event.shiftKey || event.target.closest?.('textarea, select, input, [contenteditable]')) return;
  const {key} = event;
  if (key.toLowerCase() === 'p') {
    if (event.repeat || !sessionStarted || (ready && $('pause').hidden)) return;
    event.preventDefault();
    $(ready ? 'pause' : 'start').click();
    return;
  }
  if (!ready) return;
  const inBoard = $('board').contains(document.activeElement);
  if (/^[0-9]$/.test(key) || key === 'Backspace' || key === 'Delete') {
    event.preventDefault();
    if (!event.repeat) enter(Number(key) || 0);
  } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
    event.preventDefault();
    const index = Math.max(0, selected);
    const row = Math.floor(index / 9), column = index % 9;
    if (key === 'ArrowLeft') selected = row * 9 + Math.max(0, column - 1);
    if (key === 'ArrowRight') selected = row * 9 + Math.min(8, column + 1);
    if (key === 'ArrowUp') selected = Math.max(0, row - 1) * 9 + column;
    if (key === 'ArrowDown') selected = Math.min(8, row + 1) * 9 + column;
    render();
    focusCell();
    return;
  } else {
    if (!/^[a-z]$/i.test(key) || event.repeat) return;
    const button = document.querySelector('[data-key="' + key.toUpperCase() + '"]');
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  }
  if (inBoard) focusCell();
});
$('training').addEventListener('change', persistSession);
window.addEventListener('pagehide', () => {
  if (ready) persistSession();
});
try {
  if (!restoreSession()) reset(examples[0]);
} catch {
  reset(examples[0]);
}
loadingSession = false;
