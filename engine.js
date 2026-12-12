const D=[1,2,3,4,5,6,7,8,9];
const rows=Array.from({length:9},(_,r)=>D.map((_,c)=>r*9+c));
const cols=Array.from({length:9},(_,c)=>D.map((_,r)=>r*9+c));
const boxes=Array.from({length:9},(_,b)=>D.map((_,k)=>(Math.floor(b/3)*3+Math.floor(k/3))*9+(b%3)*3+k%3));
const units=[...rows,...cols,...boxes];
const peers=Array.from({length:81},(_,i)=>new Set(units.filter(u=>u.includes(i)).flat().filter(j=>j!==i)));
const name=i=>`F${Math.floor(i/9)+1}C${i%9+1}`;
const unitName=u=>u<9?`fila ${u+1}`:u<18?`columna ${u-8}`:`bloque ${u-17}`;
function candidates(board,removed={}){return board.map((v,i)=>v?[]:D.filter(n=>![...peers[i]].some(j=>board[j]===n)&&!(removed[i]||[]).includes(n)));}
function conflict(board){return board.some((v,i)=>v&&[...peers[i]].some(j=>board[j]===v));}
// Independent feasibility check. Coaching never uses search results as hints.
function hasCompletion(board) {
  if (conflict(board)) return false;
  const trial = board.slice();
  function search() {
    let cell = -1, choices;
    for (let i = 0; i < trial.length; i++) {
      if (trial[i]) continue;
      const used = new Set();
      for (const peer of peers[i]) used.add(trial[peer]);
      const available = D.filter(n => !used.has(n));
      if (!available.length) return false;
      if (!choices || available.length < choices.length) {
        cell = i;
        choices = available;
      }
    }
    if (cell === -1) return true;
    for (const n of choices) {
      trial[cell] = n;
      if (search()) return true;
    }
    trial[cell] = 0;
    return false;
  }
  return search();
}

function placementError(board, cell, digit) {
  for (const [index, unit] of units.entries()) {
    if (unit.includes(cell) && unit.some(i => i !== cell && board[i] === digit)) {
      return 'Se repite en ' + unitName(index) + '.';
    }
  }
  const trial = board.slice();
  trial[cell] = digit;
  return hasCompletion(trial) ? '' : 'Con ese valor el tablero queda sin solución.';
}

function analyze(board,removed={}){
 if(conflict(board))return {error:'Hay números repetidos. Corrige el tablero.'};
 const c=candidates(board,removed); if(c.some((a,i)=>!board[i]&&!a.length))return {error:'Una casilla no tiene candidatos. Revisa los valores o las eliminaciones.'};
 if(board.every(Boolean))return {done:true};
 const make=(type,focus,elim,place,detail,unit)=>({type,focus,elim,place,detail,unit});
 for(let i=0;i<81;i++)if(c[i].length===1)return make('Naked Single',[i],[],[i,c[i][0]],'La fila, columna y bloque excluyen los otros valores.');
 for(let u=0;u<27;u++)for(const n of D){if(units[u].some(i=>board[i]===n))continue;const a=units[u].filter(i=>c[i].includes(n));if(!a.length)return {error:'Una unidad no tiene posición para un número pendiente.'};if(a.length===1)return make('Hidden Single',a,[],[a[0],n],`Solo una casilla admite el ${n} en ${unitName(u)}.`,u);}
 for(const [base,target,type] of [[boxes,[...rows,...cols],'Pointing'],[[...rows,...cols],boxes,'Claiming']])for(const u of base)for(const n of D){const a=u.filter(i=>c[i].includes(n));if(a.length<2)continue;for(const v of target){if(!a.every(i=>v.includes(i)))continue;const e=v.filter(i=>!u.includes(i)&&c[i].includes(n)).map(i=>[i,n]);if(e.length)return make(type,a,e,null,`Todas las posiciones del ${n} en una unidad están dentro de la otra. Elimínalo del resto de la segunda unidad.`,units.indexOf(u));}}
 function combinations(a,k){if(!k)return [[]];return a.flatMap((v,i)=>combinations(a.slice(i+1),k-1).map(t=>[v,...t]));}
 for(const k of [2,3]){
 for(let u=0;u<27;u++)for(const a of combinations(units[u].filter(i=>c[i].length>=2&&c[i].length<=k),k)){const ns=[...new Set(a.flatMap(i=>c[i]))];if(ns.length!==k)continue;const e=units[u].filter(i=>!a.includes(i)).flatMap(i=>c[i].filter(n=>ns.includes(n)).map(n=>[i,n]));if(e.length)return make(k===2?'Naked Pair':'Naked Triple',a,e,null,`Los números ${ns.join(', ')} quedan reservados en ${unitName(u)}.`,u);}
 for(let u=0;u<27;u++)for(const ns of combinations(D.filter(n=>!units[u].some(i=>board[i]===n)),k)){const a=units[u].filter(i=>ns.some(n=>c[i].includes(n)));if(a.length!==k||!ns.every(n=>a.some(i=>c[i].includes(n))))continue;const e=a.flatMap(i=>c[i].filter(n=>!ns.includes(n)).map(n=>[i,n]));if(e.length)return make(k===2?'Hidden Pair':'Hidden Triple',a,e,null,`Los números ${ns.join(', ')} solo aparecen en estas casillas de ${unitName(u)}.`,u);}
 }
 for(const [base,cross] of [[rows,cols],[cols,rows]])for(const n of D){const a=base.map(u=>u.filter(i=>c[i].includes(n)));for(let j=0;j<9;j++)for(let k=j+1;k<9;k++){if(a[j].length!==2||a[k].length!==2)continue;const v=cross.filter(u=>a[j].some(i=>u.includes(i)));if(!v.every(u=>a[k].some(i=>u.includes(i))))continue;const f=[...a[j],...a[k]],e=v.flat().filter(i=>!f.includes(i)&&c[i].includes(n)).map(i=>[i,n]);if(e.length)return make('X-Wing',f,e,null,`El ${n} forma un rectángulo de posiciones exclusivas.`);}}
 const bi=c.map((a,i)=>a.length===2?i:-1).filter(i=>i>=0);for(const p of bi)for(const a of bi.filter(i=>peers[p].has(i)))for(const b of bi.filter(i=>i>a&&peers[p].has(i))){const [x,y]=c[p];for(const [m,n] of [[x,y],[y,x]]){if(!c[a].includes(m)||c[a].includes(n)||!c[b].includes(n)||c[b].includes(m))continue;const z=c[a].find(t=>t!==m);if(!c[b].includes(z))continue;const e=[...peers[a]].filter(i=>i!==p&&i!==b&&peers[b].has(i)&&c[i].includes(z)).map(i=>[i,z]);if(e.length)return make('XY-Wing',[p,a,b],e,null,`El pivote tiene ${x}, ${y}. Una de las alas debe contener ${z}.`);}}
 return {unsupported:true};
}
function apply(board,removed,step){const b=[...board],r=structuredClone(removed);if(step.place)b[step.place[0]]=step.place[1];for(const [i,n] of step.elim||[])r[i]=[...new Set([...(r[i]||[]),n])];return {board:b,removed:r};}
const api={D,rows,cols,boxes,units,peers,name,unitName,candidates,conflict,hasCompletion,placementError,analyze,apply};
if(typeof module!=='undefined')module.exports=api;else window.Sudoku=api;
