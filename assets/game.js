/* Canonical multilingual questions, per-game allocation, and pure scoring. */
(function (root) {
  'use strict';
  const LANGUAGES = Object.freeze(['en', 'zh-Hans', 'zh-Hant']);
  const POINTS = Object.freeze([100, 200, 300, 400, 500, 600, 700, 800]);
  const CHOICE_POINTS = Object.freeze([100, 200, 300, 400]);
  const OPEN_POINTS = Object.freeze([200, 400, 600, 800]);
  const LEGACY_OPEN_POINTS = Object.freeze([500, 600, 700, 800]);
  const MODES = Object.freeze(['together', 'buzz', 'turns']);
  const ID = /^[A-Za-z0-9._-]{1,120}$/;
  const mediaTypes = {image:/\.(?:jpe?g|png)$/i,video:/\.mp4$/i,audio:/\.(?:mp3|flac|wav)$/i};
  function mediaError(add,path,m) {
    if(m===undefined)return;
    if(!object(m)||!Object.hasOwn(mediaTypes,m.kind)){add(path,'media-kind');return;}
    if(typeof m.path!=='string'||!m.path.startsWith('media/')||m.path.length>512||
       /[\\:\x00-\x1f*?"<>|]/.test(m.path)||m.path.split('/').some(x=>!x||x==='.'||x==='..'||/[ .]$/.test(x)))add(path+'.path','media-path');
    else if(!mediaTypes[m.kind].test(m.path))add(path+'.path','media-extension');
    if(m.bytes!==undefined&&(!Number.isInteger(m.bytes)||m.bytes<1||m.bytes>(m.kind==='image'?5:20)*1024*1024))add(path+'.bytes','media-size');
    if(m.sha256!==undefined&&(typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(m.sha256)))add(path+'.sha256','media-hash');
    if(m.alt!==undefined&&(!object(m.alt)||LANGUAGES.some(l=>!text(m.alt[l]))))add(path+'.alt','media-alt');
    if(m.id!==undefined&&!validId(m.id))add(path+'.id','id');
  }
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 12000;
  const validId = v => typeof v === 'string' && ID.test(v);
  const copy = v => JSON.parse(JSON.stringify(v));
  function forms(q) { return Array.isArray(q.formats) ? q.formats : ['choice', 'open']; }
  function levels(q) { return forms(q).map(f => q.difficulty + (f === 'open' ? 4 : 0)).sort((a,b)=>a-b); }
  function validatePack(pack) {
    const errors = [], add = (path, code) => errors.push({path, code});
    const triple = (v, path) => LANGUAGES.forEach(l => { if (!object(v) || !text(v[l])) add(path + '.' + l, 'text'); });
    if (!object(pack)) return [{path:'pack',code:'object'}];
    const legacy = pack.schemaVersion === 1;
    const canonical = pack.schemaVersion === 3;
    if (!legacy && ![2,3].includes(pack.schemaVersion)) add('schemaVersion','version');
    if (!validId(pack.id)) add('id','id');
    if (!text(pack.version)) add('version','text');
    triple(pack.title,'title');
    if (pack.description !== undefined) triple(pack.description,'description');
    if (!Array.isArray(pack.locales) || pack.locales.length !== 3 || LANGUAGES.some(l=>!pack.locales.includes(l))) add('locales','languages');
    const categories = new Set();
    if (!Array.isArray(pack.categories) || !pack.categories.length) add('categories','array');
    (Array.isArray(pack.categories)?pack.categories:[]).forEach((c,i)=>{
      const p=`categories[${i}]`;
      if (!object(c)) {add(p,'object');return;}
      if (!validId(c.id)) add(p+'.id','id');
      if (categories.has(c.id)) add(p+'.id','duplicate');
      categories.add(c.id);triple(c.name,p+'.name');
    });
    if (!Array.isArray(pack.questions) || pack.questions.length>50000) add('questions','array');
    const ids=new Set();
    (Array.isArray(pack.questions)?pack.questions:[]).forEach((q,i)=>{
      const p=`questions[${i}]`;
      if (!object(q)) {add(p,'object');return;}
      if (!validId(q.id)) add(p+'.id','id');
      if (ids.has(q.id)) add(p+'.id','duplicate');
      ids.add(q.id);
      if (!categories.has(q.categoryId)) add(p+'.categoryId','category');
      let fs;
      if (legacy) {
        fs=[q.type];
        if (!['choice','open'].includes(q.type)) add(p+'.type','type');
        if (!(q.type==='choice'?[100,200,300,400]:[500,600,700,800]).includes(q.points)) add(p+'.points','points');
        if (q.baseId!==undefined && !validId(q.baseId)) add(p+'.baseId','id');
      } else {
        fs=forms(q);
        if (!Number.isInteger(q.difficulty) || q.difficulty<1 || q.difficulty>4) add(p+'.difficulty','difficulty');
        if ('level' in q || 'points' in q || 'type' in q) add(p,'derived');
        if (q.formats!==undefined && (!Array.isArray(q.formats)||!q.formats.length||q.formats.length>2||q.formats.some(f=>!['choice','open'].includes(f))||new Set(q.formats).size!==q.formats.length)) add(p+'.formats','formats');
        if (canonical && fs.includes('open') && (!Number.isInteger(q.openPoints) || q.openPoints !== q.difficulty * 200)) add(p+'.openPoints','openPoints');
        if (q.openPoints !== undefined && (!canonical || !Number.isInteger(q.openPoints) || !OPEN_POINTS.includes(q.openPoints))) add(p+'.openPoints','openPoints');
      }
      if (q.tag !== undefined) {
        if (typeof q.tag==='string') {if(!text(q.tag))add(p+'.tag','text');}
        else if(object(q.tag)){LANGUAGES.forEach(l=>{if(!text(q.tag[l]))add(p+'.tag.'+l,'text');});}
        else add(p+'.tag','text');
      }
      mediaError(add, p + '.media', q.media);
      const choice=fs.includes('choice'), open=fs.includes('open');
      const options=Array.isArray(q.options)?q.options:[];
      if (choice) {
        if (options.length!==4) add(p+'.options','options');
        if (options.some(v=>!validId(v))||new Set(options).size!==options.length) add(p+'.options','duplicate');
        if (!options.includes(q.correctOptionId)) add(p+'.correctOptionId','answer');
      } else if ('options' in q || 'correctOptionId' in q) add(p+'.options','openOptions');
      const anyExplanation=LANGUAGES.some(l=>text(q.locales?.[l]?.explanation));
      const anyOpenPrompt=LANGUAGES.some(l=>q.locales?.[l]?.openPrompt!==undefined);
      const anyAnswer=LANGUAGES.some(l=>q.locales?.[l]?.answer!==undefined);
      LANGUAGES.forEach(l=>{
        const tr=q.locales?.[l], lp=`${p}.locales.${l}`;
        if (!object(tr)||!text(tr.prompt)) add(lp+'.prompt','text');
        if (choice) options.forEach(o=>{if (!object(tr?.optionLabels)||!text(tr.optionLabels[o])) add(lp+'.optionLabels.'+o,'text');});
        if (((open&&!choice)||anyAnswer) && !text(tr?.answer)) add(lp+'.answer','text');
        if (anyOpenPrompt && !text(tr?.openPrompt)) add(lp+'.openPrompt','text');
        if (anyExplanation && !text(tr?.explanation)) add(lp+'.explanation','explanation');
        if (tr?.explanation!==undefined && (typeof tr.explanation!=='string'||tr.explanation.length>12000)) add(lp+'.explanation','text');
        if (tr?.acceptedAnswers!==undefined && (!Array.isArray(tr.acceptedAnswers)||!tr.acceptedAnswers.length||tr.acceptedAnswers.some(a=>!text(a)))) add(lp+'.acceptedAnswers','answers');
        if (tr?.rubric!==undefined && !text(tr.rubric)) add(lp+'.rubric','text');
      });
    });
    if (legacy && !errors.length) {
      try { if(validatePack(normalizePack(pack)).length) add('questions','legacyPair'); } catch (_) {add('questions','legacyPair');}
    }
    return errors;
  }
  /* Legacy packs remain importable. A supplied baseId merges explicit pairs. */
  function normalizePack(pack) {
    if (pack.schemaVersion===2 || pack.schemaVersion===3) return copy(pack);
    if (pack.schemaVersion!==1) throw new Error('Unsupported schemaVersion');
    const out=copy(pack);out.schemaVersion=2;
    const groups=new Map();
    for (const q of out.questions) {
      const id=q.baseId||q.id, difficulty=q.points/100-(q.type==='open'?4:0);
      let target=groups.get(id);
      const current={...q,id,difficulty};
      delete current.type;delete current.points;delete current.level;delete current.baseId;
      if (!target) {
        if(q.type==='open') current.formats=['open'];
        groups.set(id,current);continue;
      }
      if(target.categoryId!==q.categoryId||target.difficulty!==difficulty) throw new Error('Inconsistent legacy baseId');
      const targetChoice=Array.isArray(target.options);
      if (targetChoice===(q.type==='choice')) throw new Error('Duplicate legacy variant');
      if(q.type==='choice') {
        LANGUAGES.forEach(l=>{current.locales[l].openPrompt=target.locales[l].prompt;current.locales[l].answer=target.locales[l].answer;});
        groups.set(id,current);
      } else {
        LANGUAGES.forEach(l=>{target.locales[l].openPrompt=q.locales[l].prompt;target.locales[l].answer=q.locales[l].answer;});
      }
    }
    out.questions=[...groups.values()];
    return out;
  }
  function variant(q,level) {
    if (!levels(q).includes(level)) throw new Error('Unavailable question level');
    const open=level>4;
    const points=open?(Number.isInteger(q.openPoints)?q.openPoints:level*100):level*100;
    const v={...q,level,points,type:open?'open':'choice',locales:{}};
    LANGUAGES.forEach(l=>{
      const tr=q.locales[l];
      v.locales[l]={...tr,prompt:open?(tr.openPrompt||tr.prompt):tr.prompt};
      if (open) {
        v.locales[l].answer=tr.answer||tr.optionLabels?.[q.correctOptionId];
        delete v.locales[l].optionLabels;
      } else {
        // Choice presentations reveal the selected option label, never the
        // short-answer/rubric metadata belonging to the open presentation.
        v.locales[l].answer=tr.optionLabels?.[q.correctOptionId];
        delete v.locales[l].openPrompt;
        delete v.locales[l].acceptedAnswers;
        delete v.locales[l].rubric;
      }
    });
    if (open) {delete v.options;delete v.correctOptionId;}
    return v;
  }
  /* Allocate every base question to one level only, then freeze this allocation.
     Balance the two presentations within each category/difficulty group. */
  function allocateBoard(pack, excluded=[], random=Math.random) {
    const blocked=new Set(excluded), groups=new Map(), allocation=[];
    for (const q of pack.questions) {
      if (blocked.has(q.id)) continue;
      const k=q.categoryId+'::'+q.difficulty;
      if(!groups.has(k)) groups.set(k,[]);
      groups.get(k).push(q);
    }
    const unit=()=>{const n=random();if(!Number.isFinite(n)||n<0||n>=1)throw new Error('Invalid RNG');return n;};
    for (const questions of groups.values()) {
      const shuffled=[...questions];
      for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(unit()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
      let counts={choice:0,open:0};
      // Reserve restricted-format questions first, so scarce alternatives remain usable.
      shuffled.sort((a,b)=>forms(a).length-forms(b).length);
      for(const q of shuffled) {
        const fs=forms(q);
        const f=fs.length===1?fs[0]:counts.choice===counts.open?(unit()<.5?'choice':'open'):counts.choice<counts.open?'choice':'open';
        counts[f]++;
        allocation.push({qid:q.id,level:q.difficulty+(f==='open'?4:0)});
      }
    }
    return allocation;
  }
  function rngUnit(random) {
    const r=random();if(!Number.isFinite(r)||r<0||r>=1)throw new Error('Invalid RNG');
    return r;
  }
  function shuffleInPlace(a,random) {
    for(let i=a.length-1;i>0;i--){const j=Math.floor(rngUnit(random)*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    return a;
  }
  /* Constant-size convex min-cost flow: each successive unit through a score
     level costs 1,3,5,..., minimizing squared level counts under capacities. */
  function balancedAssignment(candidates, lowCount, highTarget, random) {
    const pools = Array.from({length: 12}, () => []);
    for (const q of candidates) {
      const fs = forms(q), difficulty = q.difficulty - 1;
      const kind = fs.length === 1 ? (fs[0] === 'choice' ? 0 : 1) : 2;
      pools[difficulty * 3 + kind].push(q);
    }
    const S = 0, P0 = 1, L0 = 13, LG = 21, HG = 22, T = 23, N = 24;
    const edges = Array.from({length: N}, () => []);
    function edge(from, to, capacity, cost = 0, convex = false) {
      const forward = {from, to, cap: capacity, cost, convex, flow: 0, rev: 0, forward: true};
      const reverse = {from: to, to: from, cap: 0, cost: 0, convex: false, flow: 0, rev: 0, forward: false, ref: forward};
      forward.rev = edges[to].length;
      reverse.rev = edges[from].length;
      edges[from].push(forward);
      edges[to].push(reverse);
      return forward;
    }
    const levelRoutes=[];
    for (let i = 0; i < 12; i++) {
      const difficulty = Math.floor(i / 3), kind = i % 3, capacity = pools[i].length, poolNode = P0 + i;
      edge(S, poolNode, capacity);
      if (kind !== 1) levelRoutes.push({pool: i, level: difficulty + 1, edge: edge(poolNode, L0 + difficulty, capacity)});
      if (kind !== 0) levelRoutes.push({pool: i, level: difficulty + 5, edge: edge(poolNode, L0 + 4 + difficulty, capacity)});
    }
    for (let level = 1; level <= 8; level++) {
      const group = level <= 4 ? LG : HG;
      const capacity = level <= 4 ? lowCount : highTarget;
      edge(L0 + level - 1, group, capacity, 1, true);
    }
    edge(LG, T, lowCount);
    edge(HG, T, highTarget);
    let flow = 0;
    while (flow < lowCount + highTarget) {
      const distance = Array(N).fill(Infinity), previous = Array(N), queue = [S], inQueue = Array(N).fill(false);
      distance[S] = 0;
      inQueue[S] = true;
      for (let head = 0; head < queue.length; head++) {
        const node = queue[head];
        inQueue[node] = false;
        for (const candidate of edges[node]) {
          if (!candidate.cap) continue;
          const cost = candidate.forward && candidate.convex ? 2 * candidate.flow + 1 : candidate.forward ? candidate.cost : candidate.ref.convex ? -(2 * candidate.ref.flow - 1) : -candidate.ref.cost;
          if (distance[candidate.to] > distance[node] + cost) {
            distance[candidate.to] = distance[node] + cost;
            previous[candidate.to] = candidate;
            if (!inQueue[candidate.to]) { inQueue[candidate.to] = true; queue.push(candidate.to); }
          }
        }
      }
      if (!previous[T]) return null;
      for (let node = T; node !== S;) {
        const candidate = previous[node];
        candidate.cap--;
        edges[candidate.to][candidate.rev].cap++;
        if (candidate.forward) candidate.flow++; else candidate.ref.flow--;
        node = candidate.from;
      }
      flow++;
    }
    const selected = Array.from({length: 12}, () => ({low: 0, high: 0}));
    for (const route of levelRoutes) {
      const used = route.edge.flow;
      if (used > 0) selected[route.pool][route.level <= 4 ? 'low' : 'high'] += used;
    }
    const out=[];
    for (let i = 0; i < 12; i++) {
      const questions = shuffleInPlace(pools[i].slice(), random), take = selected[i], difficulty = Math.floor(i / 3);
      let index = 0;
      for (let j = 0; j < take.low; j++) out.push({qid: questions[index++].id, level: difficulty + 1});
      for (let j = 0; j < take.high; j++) out.push({qid: questions[index++].id, level: difficulty + 5});
    }
    return shuffleInPlace(out,random);
  }
  function planBoard(pack, excluded=[], count, random=Math.random, options={}) {
    const flexible=options&&options.flexibleCount===true;
    if (!Number.isInteger(count) || (flexible ? count<1 : count < 12 || count % 12 !== 0)) return {feasible: false, reason: flexible ? 'Round count must be positive' : 'Round count must be a multiple of 12'};
    const blocked = new Set(excluded), candidates = [];
    for (const q of pack.questions || []) if (!blocked.has(q.id) && levels(q).length) candidates.push(q);
    if (count > candidates.length) return {feasible: false, reason: 'Not enough eligible questions for this round'};
    shuffleInPlace(candidates, random);
    const lowMin = Math.ceil(5 * count / 8), lowMax = Math.floor(6 * count / 8), preferred = Math.round(2 * count / 3);
    const choiceAvailable = candidates.reduce((n, q) => n + (forms(q).includes('choice') ? 1 : 0), 0);
    const openAvailable = candidates.reduce((n, q) => n + (forms(q).includes('open') ? 1 : 0), 0);
    const lowLo = Math.max(lowMin, count - openAvailable), lowHi = Math.min(lowMax, choiceAvailable);
    if (lowLo > lowHi) return {feasible: false, reason: 'Unable to satisfy the required balanced 5/8–6/8 choice/open board quota with the available question formats and difficulty tiers', choiceCount: 0, openCount: 0, adjusted: false};
    const low = Math.max(lowLo, Math.min(lowHi, preferred));
    const board = balancedAssignment(candidates, low, count - low, random);
    if (!board) return {feasible: false, reason: 'Unable to satisfy the required balanced 5/8–6/8 choice/open board quota with the available question formats and difficulty tiers', choiceCount: 0, openCount: 0, adjusted: false};
    const counts = Array(8).fill(0);
    board.forEach(slot => counts[slot.level - 1]++);
    const ideal = counts.slice(0, 4).every(x => x >= Math.floor(low / 4) && x <= Math.ceil(low / 4)) && counts.slice(4).every(x => x >= Math.floor((count - low) / 4) && x <= Math.ceil((count - low) / 4));
    return {feasible: true, board, counts, choiceCount: counts.slice(0, 4).reduce((a, b) => a + b, 0), openCount: counts.slice(4).reduce((a, b) => a + b, 0), adjusted: low !== preferred || !ideal};
  }
  function drawBoard(pack,excluded,count,random=Math.random,options={}) {
    const plan=planBoard(pack,excluded,count,random,options);if(!plan.feasible)throw new Error(plan.reason);return shuffleInPlace(plan.board.slice(),random);
  }
  function validBoard(game) {
    if(!Array.isArray(game.board)||!Array.isArray(game.seen))return false;
    const qs=new Map(game.pack.questions.map(q=>[q.id,q])), ids=new Set(), boardLevels=new Map();
    for(const s of game.board) {
      if(!s||!qs.has(s.qid)||ids.has(s.qid)||!levels(qs.get(s.qid)).includes(s.level)) return false;
      ids.add(s.qid); boardLevels.set(s.qid,s.level);
    }
    for(const s of Array.isArray(game.retired)?game.retired:[]) {
      if(!s||!qs.has(s.qid)||!levels(qs.get(s.qid)).includes(s.level)) return false;
      if(boardLevels.has(s.qid)&&boardLevels.get(s.qid)!==s.level)return false;
      ids.add(s.qid);
    }
    if(new Set(game.seen).size!==game.seen.length||game.seen.some(id=>!ids.has(id)))return false;
    if(game.current&&!game.board.some(s=>s.qid===game.current.qid&&s.level===game.current.level))return false;
    if(game.current&&!game.seen.includes(game.current.qid))return false;
    return true;
  }
  function remaining(game, excluded=[]) {
    const used=new Set([...game.seen,...excluded]), qs=new Map(game.pack.questions.map(q=>[q.id,q]));
    return game.board.filter(s=>!used.has(s.qid)).map(s=>variant(qs.get(s.qid),s.level));
  }
  /* Pick a replacement without changing the frozen category/format/value contract. */
  function replacement(game, slot, excluded=[], random=Math.random) {
    if(!game||!slot||!Array.isArray(game.pack?.questions))return null;
    const blocked=new Set([...(game.seen||[]),...(game.board||[]).map(s=>s.qid),...(game.retired||[]).map(s=>s.qid),...excluded]);
    const base=game.pack.questions.find(q=>q.id===slot.qid), original=base&&variant(base,slot.level);
    if(!original)return null;
    const categories=root.NeoCategoryFilter||(typeof module!=='undefined'&&module.exports?require('./category-filter.js'):null);
    if(!categories)throw new Error('Category filtering is unavailable');
    const boardIds=new Set((game.board||[]).map(s=>s.qid));
    const selected=game.selectedCategoryIds===undefined
      ? categories.listGroups(game.pack).filter(group=>group.questionIds.some(id=>boardIds.has(id))).map(group=>group.id)
      : game.selectedCategoryIds;
    const originalGroup=categories.listGroups(game.pack).find(group=>group.questionIds.includes(slot.qid));
    const sameTag=new Set(originalGroup?.questionIds||[]);
    const eligible=categories.filterQuestions(game.pack,selected).filter(q=>sameTag.has(q.id));
    const candidates=eligible.filter(q=>!blocked.has(q.id)&&levels(q).some(level=>{try{return variant(q,level).type===original.type&&variant(q,level).points===original.points;}catch(_){return false;}}));
    if(!candidates.length)return null;
    const q=candidates[Math.floor(rngUnit(random)*candidates.length)];
    const level=levels(q).find(level=>variant(q,level).type===original.type&&variant(q,level).points===original.points);
    return {qid:q.id,level};
  }
  function key(packId,questionId){return `${packId}::${questionId}`;}
  const RULES_VERSION=5;
  const LEGACY_RULES_VERSIONS=Object.freeze([2,3,4]);
  const SUPPORTED_RULES_VERSIONS=Object.freeze([2,3,4,5]);
  /* Rules V2 treated every open question as a race. New games (V3) make
     turns mode strictly sequential: the active player answers both forms.
     Passing rulesVersion 2 explicitly retains the old race semantics for
     frozen V2 rounds and compatibility tooling. */
  function isRace(mode,q,rulesVersion){
    const version=rulesVersionOrThrow(rulesVersion);
    return mode==='buzz'||(q.type==='open'&&!(mode==='turns'&&version>=3));
  }
  function isCollective(mode,q){return mode==='together'&&q.type==='choice';}
  function rulesVersionOrThrow(rulesVersion){
    const version=rulesVersion===undefined?RULES_VERSION:rulesVersion;
    if(!SUPPORTED_RULES_VERSIONS.includes(version)) throw new Error('Unsupported rules version');
    return version;
  }
  function wrongCost(mode,q,rulesVersion) {
    const version=rulesVersionOrThrow(rulesVersion);
    if(q.type==='open') return q.points/2;
    return mode==='buzz'?(version>=4?q.points/2:q.points):0;
  }
  function scoreQuestion(mode,q,judgments,answerer,count,rulesVersion) {
    const version=rulesVersionOrThrow(rulesVersion);
    if(!MODES.includes(mode))throw new Error('Invalid mode');
    if(!Number.isInteger(count)||count<2||count>8)throw new Error('Invalid player count');
    const validPoints=q.type==='choice'?CHOICE_POINTS.includes(q.points):[...OPEN_POINTS,...LEGACY_OPEN_POINTS].includes(q.points);
    if(!['choice','open'].includes(q.type)||!validPoints)throw new Error('Invalid points or type');
    const targets=isCollective(mode,q)?Array.from({length:count},(_,i)=>i):[answerer];
    const deltas=Array(count).fill(0);
    targets.forEach(i=>{
      if(!Number.isInteger(i)||i<0||i>=count||typeof judgments[i]!=='boolean')throw new Error('Incomplete judgments');
      deltas[i]=judgments[i]?q.points:-wrongCost(mode,q,version);
      if(Object.is(deltas[i],-0))deltas[i]=0;
    });
    return deltas;
  }
  function scoreRecord(mode,q,record,count,rulesVersion) {
    const version=rulesVersionOrThrow(rulesVersion), r=record||{};
    if(!Array.isArray(r.judgments)||r.judgments.length!==count||!Array.isArray(r.deltas)||r.deltas.length!==count)
      throw new Error('Invalid scoring record');
    if(r.pass===true) {
      if(version<5) throw new Error('Pass unsupported for legacy rules');
      const ordinary=r.judgments.every(v=>v===null), zero=r.deltas.every(v=>v===0);
      if(r.passReason==='abandon') {
        if(mode==='turns'||!Number.isInteger(r.answerer)||!ordinary && r.judgments.filter(v=>v!==null).length!==1)
          throw new Error('Invalid abandon record');
        if(r.judgments[r.answerer]!==false||r.judgments.some((v,i)=>i!==r.answerer&&v!==null)) throw new Error('Invalid abandon record');
        const expected=scoreQuestion(mode,q,r.judgments,r.answerer,count,version);
        if(expected.some((v,i)=>v!==r.deltas[i])) throw new Error('Score mismatch');
        return expected;
      }
      if(r.passReason!==undefined&&r.passReason!=='pass') throw new Error('Invalid pass record');
      if(!ordinary||!zero) throw new Error('Invalid pass record');
      if(isCollective(mode,q) && r.answerer!==null) throw new Error('Invalid pass record');
      if(mode==='turns' && !Number.isInteger(r.answerer)) throw new Error('Invalid pass record');
      return Array(count).fill(0);
    }
    const collective=isCollective(mode,q);
    if (collective) {
      if (r.answerer!==null || r.judgments.some(v=>typeof v!=='boolean')) throw new Error('Invalid collective record');
    } else {
      if (!Number.isInteger(r.answerer) || r.answerer<0 || r.answerer>=count || r.judgments.some((v,i)=>i===r.answerer ? typeof v!=='boolean' : v!==null)) throw new Error('Invalid answer record');
    }
    const expected=scoreQuestion(mode,q,r.judgments,r.answerer,count,version);
    if(expected.some((v,i)=>v!==r.deltas[i])) throw new Error('Score mismatch');
    return expected;
  }
  function scores(game){const totals=Array(game.players.length).fill(0);game.history.filter(h=>!h.voided).forEach(h=>h.deltas.forEach((v,i)=>{totals[i]+=v;}));return totals;}
  function currentPlayer(game){return game.history.filter(h=>!h.voided).length%game.players.length;}
  function googleURL(q,language='en'){
    const l=LANGUAGES.includes(language)?language:'en', prompt=typeof q==='string'?q:q.locales[l].prompt;
    const u=new URL('https://www.google.com/search');u.searchParams.set('q',prompt);u.searchParams.set('hl',{en:'en','zh-Hans':'zh-CN','zh-Hant':'zh-TW'}[l]);return u.href;
  }
  function rank(game){const totals=scores(game),rows=game.players.map((name,index)=>({name,index,score:totals[index]})).sort((a,b)=>b.score-a.score||a.index-b.index);rows.forEach((r,i)=>{r.rank=i&&rows[i-1].score===r.score?rows[i-1].rank:i+1;});return rows;}
  const api={LANGUAGES,POINTS,CHOICE_POINTS,OPEN_POINTS,LEGACY_OPEN_POINTS,MODES,RULES_VERSION,LEGACY_RULES_VERSIONS,SUPPORTED_RULES_VERSIONS,forms,levels,validatePack,normalizePack,variant,allocateBoard,planBoard,drawBoard,validBoard,remaining,replacement,key,isRace,isCollective,wrongCost,scoreQuestion,scoreRecord,scores,currentPlayer,googleURL,rank};
  root.NeoCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Interface copy: English, Simplified Chinese, Traditional Chinese. */
window.NeoI18n = {
  "mediaExportMissing": ["Reload the original media package before exporting.", "请先重新加载对应的媒体题库包，再导出。", "請先重新載入對應的媒體題庫包，再匯出。"],
  "mediaSaveMismatch": [
    "The current bank does not match this game. Load the original files in Settings using the same merge or replace option, then import the save again. {banks}",
    "当前题库与存档不符。请在设置里按开局时的合并或替换方式加载原题包，再导入存档。{banks}",
    "目前題庫與存檔不符。請在設定裡按開局時的合併或取代方式載入原題包，再匯入存檔。{banks}"
  ],
  "mediaSaveMissing": [
    "Import these media banks in Settings before loading the save. {banks}",
    "请先到设置中的本地题库加载以下媒体包，再导入存档。{banks}",
    "請先到設定中的本地題庫載入以下媒體包，再匯入存檔。{banks}"
  ],
  "bankMediaError": [
    "Check {name} and its media. Your previous bank is unchanged.",
    "请检查 {name} 和对应的素材文件。原题库已保留。",
    "請檢查 {name} 和對應的素材檔案。原題庫已保留。"
  ],
  "brand": [
    "Quiz Party",
    "问答派对",
    "問答派對"
  ],
  "library": [
    "Question library",
    "题库",
    "題庫"
  ],
  "libraryBlocked": [
    "Question library is available after the answer is revealed.",
    "显示答案后才能查看题库。",
    "顯示答案後才能查看題庫。"
  ],
  "rules": [
    "How to play",
    "玩法",
    "玩法"
  ],
  "settings": [
    "Settings",
    "设置",
    "設定"
  ],
  "sound": [
    "Sound effects",
    "音效",
    "音效"
  ],
  "full": [
    "Full screen",
    "全屏",
    "全螢幕"
  ],
  "exitFull": [
    "Exit full screen",
    "退出全屏",
    "退出全螢幕"
  ],
  "uiLanguage": [
    "Interface language",
    "界面语言",
    "介面語言"
  ],
  "home": [
    "Home",
    "主界面",
    "主畫面"
  ],
  "back": [
    "Back",
    "返回",
    "返回"
  ],
  "close": [
    "Close",
    "关闭",
    "關閉"
  ],
  "cancel": [
    "Cancel",
    "取消",
    "取消"
  ],
  "confirm": [
    "Confirm",
    "确认",
    "確認"
  ],
  "hero": [
    "Up for a quiz?",
    "来一局问答？",
    "來一局問答？"
  ],
  "sharedScreen": [
    "{range} players on one screen",
    "支持 {range} 位玩家同屏游玩",
    "支援 {range} 位玩家同螢幕遊玩"
  ],
  "together": [
    "All together",
    "一起回答",
    "一起回答"
  ],
  "buzz": [
    "Buzz together",
    "一起抢答",
    "一起搶答"
  ],
  "turns": [
    "Take turns",
    "轮流回答",
    "輪流回答"
  ],
  "primary": [
    "THE MAIN EVENT",
    "主力模式",
    "主力模式"
  ],
  "togetherDesc": [
    "Choose privately, then share your choices at the same time.",
    "各自选好答案，再一起公布。",
    "各自選好答案，再一起公布。"
  ],
  "togetherNote": [
    "Multiple-choice questions are answered by everyone together with no penalty for a wrong answer. Short-answer questions are answered by one player first, and a wrong answer loses half the question value.",
    "选择题一起回答，答错不扣分。简答题一人抢答，答错扣该题分值的一半。",
    "選擇題一起回答，答錯不扣分。簡答題一人搶答，答錯扣該題分值的一半。"
  ],
  "buzzDesc": [
    "One player answers each question. A right answer adds points. A wrong answer loses half the question value.",
    "每题由一人抢答，答对加分，答错扣该题分值的一半。",
    "每題由一人搶答，答對加分，答錯扣該題分值的一半。"
  ],
  "turnsDesc": [
    "Take turns on every question, including short-answer questions.",
    "选择题和简答题，都按玩家顺序轮流回答。",
    "選擇題和簡答題，都按玩家順序輪流回答。"
  ],
  "play": [
    "Choose this mode",
    "选择此模式",
    "選擇此模式"
  ],
  "setupKicker": [
    "Game setup",
    "对局设置",
    "對局設定"
  ],
  "setupTitle": [
    "Who's in this game?",
    "这一局都有谁？",
    "這一局都有誰？"
  ],
  "setupSub": [
    "Add 2–8 players. Choose one person to operate the game.",
    "设置2至8位玩家，由一人负责游戏操作。",
    "設定2至8位玩家，由一人負責遊戲操作。"
  ],
  "playerCount": [
    "Number of players",
    "玩家人数",
    "玩家人數"
  ],
  "names": [
    "Player names",
    "玩家名字",
    "玩家名字"
  ],
  "duplicateNames": [
    "Player names must be unique (ignoring case and surrounding spaces).",
    "玩家姓名不能重复（不区分大小写和首尾空格）。",
    "玩家姓名不能重複（不區分大小寫和首尾空格）。"
  ],
  "player": [
    "Player {n}",
    "玩家{n}",
    "玩家{n}"
  ],
  "pack": [
    "Question pack",
    "题包",
    "題包"
  ],
  "start": [
    "Start game",
    "开始游戏",
    "開始遊戲"
  ],
  "pauseQuestionDesc": [
    "Return home and keep this question open. Use Continue game to return. To give up the question, use its Pass button instead.",
    "返回主界面并保留当前题目，稍后可继续本局。若要放弃作答，请使用本题的弃答按钮。",
    "返回主界面並保留目前題目，稍後可繼續本局。若要放棄作答，請使用本題的棄答按鈕。"
  ],
  "chooseBuzzerFirst": [
    "Select who signalled first. If the order is unclear, use the priority shown below.",
    "先选出最先示意的玩家。分不清先后时，按下方名单顺序裁决。",
    "先選出最先示意的玩家。分不清先後時，按下方名單順序裁決。"
  ],
  "rulesTogether": [
    "Multiple choice (100, 200, 300, 400 points). Choose privately, then show your choices together. Wrong answers cost nothing. Short answer (200, 400, 600, 800 points). Select whoever buzzed first. You can change the player until you reveal the answer. A wrong answer or giving up costs half. No buzzer scores zero.",
    "选择题（100、200、300、400 分）各自选好答案，再同时亮出。答错不扣分。简答题（200、400、600、800 分）由最先抢到的人口头回答。显示答案前可以换人。答错或放弃扣一半，无人抢答记 0 分。",
    "選擇題（100、200、300、400 分）各自選好答案，再同時亮出。答錯不扣分。簡答題（200、400、600、800 分）由最先搶到的人口頭回答。顯示答案前可以換人。答錯或放棄扣一半，無人搶答記 0 分。"
  ],
  "rulesBuzz": [
    "Select whoever buzzed first. If it’s a tie, use the rotating order shown on screen. Pick their choice or listen to their spoken answer. You can change the player and choice until you reveal the answer. Correct answers earn full points. A wrong answer or giving up costs half. No buzzer scores zero.",
    "谁先示意就选谁。分不清先后时，按屏幕上的轮换顺序决定。选择题点选答案，简答题口头回答。显示答案前可以换人、改选项。答对加分，答错或放弃扣一半，无人抢答记 0 分。",
    "誰先示意就選誰。分不清先後時，按螢幕上的輪換順序決定。選擇題點選答案，簡答題口頭回答。顯示答案前可以換人、改選項。答對加分，答錯或放棄扣一半，無人搶答記 0 分。"
  ],
  "rulesTurns": [
    "Players take turns in the listed order. The round length is a complete number of turns, so everyone gets the same number of questions. The current player chooses or answers aloud. Reveal the answer when the player has finished. A wrong choice costs 0. A wrong short answer costs half. A pass costs 0 and moves to the next player. Confirm the score, then continue. A revealed question cannot be answered again.",
    "所有题目按玩家顺序轮流回答。本局题数按完整轮次计算，确保每人题数相同。当前玩家选择或口头回答，答完后显示答案。选择题答错 0 分，简答题答错扣一半。弃答记 0 分并轮到下一位。确认积分后继续，显示答案后不能重答。",
    "所有題目依玩家順序輪流回答。本局題數按完整輪次計算，確保每人題數相同。目前玩家選擇或口頭回答，答完後顯示答案。選擇題答錯 0 分，簡答題答錯扣一半。棄答記 0 分並輪到下一位。確認積分後繼續，顯示答案後不能重答。"
  ],
  "boardTitle": [
    "Which one this time?",
    "这次选哪道？",
    "這次選哪道？"
  ],
  "choice": [
    "Multiple choice",
    "选择题",
    "選擇題"
  ],
  "open": [
    "Short answer",
    "简答题",
    "簡答題"
  ],
  "participationAll": [
    "All",
    "全体",
    "全體"
  ],
  "participationBuzz": [
    "Buzz-in",
    "抢答",
    "搶答"
  ],
  "participationTurns": [
    "Turns",
    "轮流",
    "輪流"
  ],
  "completed": [
    "Questions scored: {n}",
    "已计分{n}题",
    "已計分{n}題"
  ],
  "available": [
    "Available questions: {n}",
    "{n}题可用",
    "{n}題可用"
  ],
  "selectQ": [
    "Choose a {p}-point question",
    "选择{p}分题",
    "選擇{p}分題"
  ],
  "finish": [
    "Finish game",
    "结束本局",
    "結束本局"
  ],
  "finishTitle": [
    "Finish this game?",
    "结束本局？",
    "結束本局？"
  ],
  "finishDesc": [
    "End the game now and show the final scores. Only confirmed scores count.",
    "现在结束本局并查看最终成绩，只计入已经确认的分数。",
    "現在結束本局並查看最終成績，只計入已經確認的分數。"
  ],
  "finishRoundPendingTitle": ["Finish this game?", "要结束本局吗？", "要結束本局嗎？"],
  "finishRoundPendingDesc": [
    "Turns remaining ({remaining}) · {names}. Finishing now counts only confirmed scores.",
    "本轮还有 {remaining} 人没答（{names}）。现在结束只计入已确认的分数。",
    "本輪還有 {remaining} 人沒答（{names}）。現在結束只計入已確認的分數。"
  ],
  "finishRoundAfter": ["Finish after this round", "完成本轮后结束", "完成本輪後結束"],
  "finishNow": ["Finish now", "立即结束", "立即結束"],
  "cancelFinish": ["Keep playing after this round", "取消本轮后结束", "取消本輪後結束"],
  "finishRoundNotice": ["Final round · {remaining} left", "本轮结束后结算 · 还剩 {remaining} 人", "本輪結束後結算 · 還剩 {remaining} 人"],
  "finishRoundNoCandidates": [
    "There are not enough unused questions to complete this round. Finish now or continue with the available board.",
    "剩余可用题目不足，无法完成本轮。请立即结束，或继续使用当前题板。",
    "剩餘可用題目不足，無法完成本輪。請立即結束，或繼續使用目前題板。"
  ],
  "nextTurn": [
    "Your turn: {name}",
    "轮到：{name}",
    "輪到：{name}"
  ],
  "questionPicker": [
    "Question picker: {name}",
    "选题者：{name}",
    "選題者：{name}"
  ],
  "google": [
    "Search Google",
    "用 Google 搜索",
    "用 Google 搜尋"
  ],
  "remove": [
    "Hide question",
    "隐藏这道题",
    "隱藏這道題"
  ],
  "deleteTitle": [
    "Hide this question?",
    "隐藏这道题？",
    "隱藏這道題？"
  ],
  "deleteDesc": [
    "This question, in every format, will be unavailable in this and future games until you restore it in Hidden questions. Hiding is separate from No answer and does not record a score. Confirmed scores are kept.",
    "隐藏后，本局和之后的对局都不能再选到此题的任何题型，可在“已隐藏题目”中恢复。隐藏与“无人作答”分开，不会记录本题分数。已经确认的分数保留。",
    "隱藏後，本局和之後的對局都不能再選到此題的任何題型，可在「已隱藏題目」中復原。隱藏與「無人作答」分開，不會記錄本題分數。已經確認的分數保留。"
  ],
  "deleteConfirm": [
    "Hide this question",
    "隐藏这道题",
    "隱藏這道題"
  ],
  "voidQuestion": [
    "Void question",
    "作废本题",
    "作廢本題"
  ],
  "voidQuestionTitle": [
    "Void this question?",
    "作废这道题？",
    "作廢這道題？"
  ],
  "voidQuestionDesc": [
    "Withdraw this question's score without using a turn. Replace it with an unused question from the same category, format and point value when available.",
    "撤回本题分数，不消耗轮流机会。若有合适题目，题板会补入同分类、同题型、同分值的新题。",
    "撤回本題分數，不消耗輪流機會。若有合適題目，題板會補入同分類、同題型、同分值的新題。"
  ],
  "questionVoided": [
    "Question voided and replaced.",
    "本题已作废并补充新题。",
    "本題已作廢並補充新題。"
  ],
  "questionVoidedNoReplacement": [
    "Question voided. No matching replacement was available. The round may end with fewer questions.",
    "本题已作废，但没有可替换的同型同分题。本局可能少一道题。",
    "本題已作廢，但沒有可替換的同型同分題。本局可能少一道題。"
  ],
  "deletedToast": [
    "Question hidden. You can restore it in Hidden questions.",
    "题目已隐藏，可在“已隐藏题目”中恢复。",
    "題目已隱藏，可在「已隱藏題目」中復原。"
  ],
  "collectiveHint": [
    "Write down an option privately or hide the number with a hand signal. Get ready without changing it.",
    "私下写下选项或藏好数字手势，准备好后不要再改变。",
    "私下寫下選項或藏好數字手勢，準備好後不要再改變。"
  ],
  "collectiveReadyHint": [
    "Reveal your choices at the same time and keep them unchanged. Then reveal the standard answer.",
    "同时亮出答案并保持不变，再显示标准答案。",
    "同時亮出答案並保持不變，再顯示標準答案。"
  ],
  "racePenalty": [
    "Right +{p} / Wrong −{h}",
    "答对 +{p} / 答错 −{h}",
    "答對 +{p} / 答錯 −{h}"
  ],
  "noPenalty": [
    "Right +{p} / Wrong 0",
    "答对 +{p} / 答错 0",
    "答對 +{p} / 答錯 0"
  ],
  "whoBuzzed": [
    "Who signaled first?",
    "谁先示意作答？",
    "誰先示意作答？"
  ],
  "passTurns": [
    "No answer · 0 points",
    "本题不答 · 0分",
    "本題不答 · 0分"
  ],
  "passCollective": [
    "Everyone passes · 0 points",
    "全员不答 · 0分",
    "全員不答 · 0分"
  ],
  "passRace": [
    "No one buzzed · 0 points",
    "无人抢答 · 0分",
    "無人搶答 · 0分"
  ],
  "legacyRound": ["Earlier scoring rules", "旧规则存档", "舊規則存檔"],
  "legacySkip": ["Skip under earlier rules", "跳过本题（旧规则）", "跳過本題（舊規則）"],
  "legacySkipDesc": [
    "This saved game keeps its original rules. Skip without changing scores or advancing the turn. Start a new game to use the new pass rules.",
    "这个存档保留原规则。跳过本题不改变分数，也不推进轮流顺序。新开一局即可使用弃答推进的新规则。",
    "這個存檔保留原規則。跳過本題不改變分數，也不推進輪流順序。新開一局即可使用棄答推進的新規則。"
  ],
  "abandonAnswer": [
    "Give up · −{h} points",
    "放弃作答 · −{h}分",
    "放棄作答 · −{h}分"
  ],
  "passTurnsTitle": [
    "Pass this turn?",
    "本题弃答？",
    "本題棄答？"
  ],
  "passTurnsDesc": [
    "This player scores 0 and the next player takes the next question.",
    "本题记 0 分，下一题轮到下一位玩家。",
    "本題記 0 分，下一題輪到下一位玩家。"
  ],
  "passCollectiveTitle": [
    "Everyone passes?",
    "全员不答？",
    "全員不答？"
  ],
  "passCollectiveDesc": [
    "Everyone scores 0 for this question.",
    "本题全员记 0 分。",
    "本題全員記 0 分。"
  ],
  "passRaceTitle": [
    "No one buzzed?",
    "无人抢答？",
    "無人搶答？"
  ],
  "passRaceDesc": [
    "No player is recorded as the answerer. This question scores 0.",
    "不记录作答者，本题记 0 分。",
    "不記錄作答者，本題記 0 分。"
  ],
  "abandonAnswerTitle": [
    "Abandon {name}'s answer?",
    "{name} 放弃作答？",
    "{name} 放棄作答？"
  ],
  "abandonAnswerDesc": [
    "{name} will lose {h} points.",
    "{name} 将扣 {h} 分。",
    "{name} 將扣 {h} 分。"
  ],
  "confirmPassAnswer": [
    "Confirm",
    "确认",
    "確認"
  ],
  "answerer": [
    "Answering: {name}",
    "作答者：{name}",
    "作答者：{name}"
  ],
  "oralHint": [
    "Answer aloud, then reveal the answer.",
    "先口头回答，再显示答案。",
    "先口頭回答，再顯示答案。"
  ],
  "reveal": [
    "Reveal answer",
    "显示答案",
    "顯示答案"
  ],
  "cardsReady": [
    "Reveal answer",
    "显示答案",
    "顯示答案"
  ],
  "readyToReveal": [
    "Everyone has chosen",
    "全员已选好",
    "全員已選好"
  ],
  "pickFirst": [
    "Select the answering player first.",
    "请先选择作答者。",
    "請先選擇作答者。"
  ],
  "optionFirst": [
    "Choose an option first.",
    "请先选择一个选项。",
    "請先選擇一個選項。"
  ],
  "answer": [
    "Answer",
    "答案",
    "答案"
  ],
  "explanation": [
    "THE STORY BEHIND IT",
    "为什么是这个答案",
    "為什麼是這個答案"
  ],
  "judging": [
    "Who got it right?",
    "谁答对了？",
    "誰答對了？"
  ],
  "judgeSub": [
    "Check each answerer’s result, then confirm the scores.",
    "确认每位作答者的对错，再确认计分。",
    "確認每位作答者的對錯，再確認計分。"
  ],
  "correct": [
    "Correct",
    "答对",
    "答對"
  ],
  "wrong": [
    "Incorrect",
    "答错",
    "答錯"
  ],
  "pending": [
    "Not judged",
    "待判定",
    "待判定"
  ],
  "judgedCount": [
    "{n} / {total} judged",
    "已判定 {n} / {total}",
    "已判定 {n} / {total}"
  ],
  "commit": [
    "Confirm scores",
    "确认计分",
    "確認計分"
  ],
  "scored": [
    "Scores updated!",
    "分数已更新！",
    "分數已更新！"
  ],
  "editJudgment": [
    "Edit result",
    "更正结果",
    "更正結果"
  ],
  "next": [
    "Continue",
    "继续",
    "繼續"
  ],
  "discard": [
    "Skip this question?",
    "跳过这道题？",
    "跳過這道題？"
  ],
  "discardDesc": [
    "Leave this question without recording a score. Use No answer when the question should count as a 0-point pass or move the turn.",
    "离开本题且不记录分数。需要记 0 分或推进轮次时，请使用“无人作答”。",
    "離開本題且不記錄分數。需要記 0 分或推進輪次時，請使用「無人作答」。"
  ],
  "discardEdit": [
    "Discard these changes?",
    "放弃这次更正？",
    "放棄這次更正？"
  ],
  "discardEditDesc": [
    "The previously confirmed scores for this question will be kept.",
    "本题此前确认的分数将保留。",
    "本題先前確認的分數將保留。"
  ],
  "homeConfirm": [
    "Return to Home?",
    "返回主界面？",
    "返回主畫面？"
  ],
  "homeDesc": [
    "You can resume this game from the home screen.",
    "返回主界面后，可以继续本局。",
    "返回主畫面後，可以繼續本局。"
  ],
  "resume": [
    "Resume game",
    "继续本局",
    "繼續本局"
  ],
  "newGameWarn": [
    "Start a new game?",
    "开始新的一局？",
    "開始新的一局？"
  ],
  "newGameDesc": [
    "The current game and its scores will be replaced when you start the new game.",
    "新的一局开始时将替换当前对局的题板及分数。",
    "新的一局開始時將取代目前對局的題板及分數。"
  ],
  "resultsKicker": [
    "Game over",
    "本局结束",
    "本局結束"
  ],
  "winner": [
    "Top score",
    "本局最高分",
    "本局最高分"
  ],
  "tied": [
    "Tied for top score",
    "并列最高分",
    "並列最高分"
  ],
  "replay": [
    "Play again",
    "再来一局",
    "再來一局"
  ],
  "resultsExport": [
    "Export results image",
    "导出成绩图片",
    "匯出成績圖片"
  ],
  "points": [
    "PTS",
    "分",
    "分"
  ],
  "importPack": [
    "Import question pack",
    "导入题包",
    "匯入題包"
  ],
  "exportPack": [
    "Export full pack",
    "导出完整题包",
    "匯出完整題包"
  ],
  "active": [
    "Available questions",
    "可用题目",
    "可用題目"
  ],
  "filter": [
    "Search questions",
    "搜索题目",
    "搜尋題目"
  ],
  "inspect": [
    "View question",
    "查看题目",
    "查看題目"
  ],
  "restore": [
    "Restore question",
    "恢复题目",
    "復原題目"
  ],
  "restored": [
    "No longer hidden. Questions already shown can’t be chosen again this game.",
    "已取消隐藏。本局已展示过的题目不能再次选择。",
    "已取消隱藏。本局已顯示過的題目不能再次選擇。"
  ],
  "noMatches": [
    "No questions to show",
    "没有可显示的题目",
    "沒有可顯示的題目"
  ],
  "page": [
    "Page {n} / {total}",
    "第 {n} 页 / 共 {total} 页",
    "第 {n} 頁 / 共 {total} 頁"
  ],
  "prev": [
    "Previous",
    "上一页",
    "上一頁"
  ],
  "nextPage": [
    "Next",
    "下一页",
    "下一頁"
  ],
  "exportDeletes": [
    "Export hidden list",
    "导出隐藏记录",
    "匯出隱藏紀錄"
  ],
  "importDeletes": [
    "Import hidden list",
    "导入隐藏记录",
    "匯入隱藏紀錄"
  ],
  "importOk": [
    "Question packs imported: {n}.",
    "已导入 {n} 个题包。",
    "已匯入 {n} 個題包。"
  ],
  "importFail": [
    "Cannot import this file",
    "无法导入此文件",
    "無法匯入此檔案"
  ],
  "importFailDesc": [
    "Check the details below, then try importing again.",
    "请按以下提示处理后重新导入。",
    "請依下方提示處理後重新匯入。"
  ],
  "saveConflict": [
    "Another window saved a different game. Export this window’s progress before refreshing to load the latest save.",
    "另一窗口已更新存档。本页进度未保存，请先导出本页存档，再刷新读取最新进度。",
    "另一視窗已更新存檔。本頁進度未儲存，請先匯出本頁存檔，再重新整理以讀取最新進度。"
  ],
  "cacheFail": [
    "Local saving failed. Before closing, export what you need to keep: game saves from Home, and question packs or hidden lists from the library.",
    "本地保存失败。关闭游戏前，请导出需要保留的数据：存档在主界面导出，题包和隐藏记录在题库导出。",
    "本機儲存失敗。關閉遊戲前，請匯出需要保留的資料：存檔在主畫面匯出，題包和隱藏紀錄在題庫匯出。"
  ],
  "cacheRestoreFailed": [
    "The saved game could not be restored. Import its original question pack and reopen the game, or import a game save.",
    "暂时无法恢复上次对局。请导入该局使用的原题包后重新打开游戏，或导入存档继续。",
    "暫時無法恢復上次對局。請匯入該局使用的原題包後重新開啟遊戲，或匯入存檔繼續。"
  ],
  "replacePack": [
    "Replace existing packs?",
    "替换已有题包？",
    "取代現有題包？"
  ],
  "replaceDesc": [
    "Question packs with matching IDs will be replaced. The current game keeps its original questions. Keep a copy of the old packs to load saves made with them.",
    "相同 ID 的题包将被替换，当前对局仍使用原来的题目。如需载入使用旧题包的存档，请保留旧题包。",
    "相同 ID 的題包將被取代，目前對局仍使用原本的題目。如需載入使用舊題包的存檔，請保留舊題包。"
  ],
  "errorObject": [
    "Use a JSON object.",
    "请使用 JSON 对象。",
    "請使用 JSON 物件。"
  ],
  "errorText": [
    "Use text of up to 12,000 characters. Required fields cannot be blank.",
    "请使用不超过 12,000 个字符的文本。必填字段不能为空。",
    "請使用不超過 12,000 個字元的文字。必填欄位不能留白。"
  ],
  "errorVersion": [
    "Use schemaVersion 3 for current-format question packs. Legacy packs can use 1 or 2.",
    "当前格式题包的 schemaVersion 应为 3。旧格式题包可为 1 或 2。",
    "目前格式題包的 schemaVersion 應為 3。舊格式題包可為 1 或 2。"
  ],
  "errorId": [
    "Use an ID of 1–120 characters: A–Z, a–z, 0–9, dots, hyphens, or underscores.",
    "ID 长度须为 1 至 120 个字符，只可使用英文字母、数字、点、连字符和下划线。",
    "ID 長度須為 1 至 120 個字元，只能使用英文字母、數字、點、連字號和底線。"
  ],
  "errorLanguages": [
    "Set locales to exactly en, zh-Hans, and zh-Hant.",
    "locales 必须且只能包含 en、zh-Hans、zh-Hant。",
    "locales 必須且只能包含 en、zh-Hans、zh-Hant。"
  ],
  "errorArray": [
    "Use an array. categories needs at least one item. Questions allows up to 50,000 items.",
    "请使用数组。categories 至少需要 1 项。questions 最多允许 50,000 项。",
    "請使用陣列。categories 至少需要 1 項。questions 最多允許 50,000 項。"
  ],
  "errorDuplicate": [
    "Use unique IDs of 1–120 characters: A–Z, a–z, 0–9, dots, hyphens, or underscores.",
    "请使用不重复的 ID，长度为 1 至 120 个字符，只可使用英文字母、数字、点、连字符和下划线。",
    "請使用不重複的 ID，長度為 1 至 120 個字元，只能使用英文字母、數字、點、連字號和底線。"
  ],
  "errorCategory": [
    "Set categoryId to an ID listed in categories.",
    "请将 categoryId 设为 categories 中已有的 ID。",
    "請將 categoryId 設為 categories 中已有的 ID。"
  ],
  "errorType": [
    "Set type to choice or open.",
    "请将 type 设为 choice 或 open。",
    "請將 type 設為 choice 或 open。"
  ],
  "errorPoints": [
    "For choice, use 100, 200, 300, or 400 points. For open, use 200, 400, 600, or 800.",
    "choice 的 points 只能为 100、200、300、400，open 只能为 200、400、600、800。",
    "choice 的 points 只能為 100、200、300、400，open 只能為 200、400、600、800。"
  ],
  "errorOptions": [
    "Provide exactly 4 option IDs in options (A–D).",
    "请在 options 中填写恰好 4 个选项 ID（A–D）。",
    "請在 options 中填入恰好 4 個選項 ID（A–D）。"
  ],
  "errorAnswer": [
    "Set correctOptionId to one of the IDs in options.",
    "请将 correctOptionId 设为 options 中的一个 ID。",
    "請將 correctOptionId 設為 options 中的一個 ID。"
  ],
  "errorOpenOptions": [
    "For short-answer-only questions, remove options and correctOptionId.",
    "仅含简答题的题目须移除 options 和 correctOptionId。",
    "僅含簡答題的題目須移除 options 和 correctOptionId。"
  ],
  "errorExplanation": [
    "Provide explanation in all three languages, or leave it out of all three.",
    "请补齐 explanation 的三种语言文本，或在三种语言中都省略该字段。",
    "請補齊 explanation 的三種語言文字，或在三種語言中都省略該欄位。"
  ],
  "settingsTitle": [
    "Settings",
    "设置",
    "設定"
  ],
  "localBanks": ["Local question banks", "本地题库", "本地題庫"],
  "manageLocalBanks": ["Manage", "管理", "管理"],
  "localBanksDesc": ["Choose a JSON bank or a ZIP containing bank.json and media/. Changes apply to new games.", "选择 JSON 题库，或包含 bank.json 和 media/ 的 ZIP。新题库从下一局开始使用。", "選擇 JSON 題庫，或包含 bank.json 和 media/ 的 ZIP。新題庫從下一局開始使用。"],
  "addMerge": ["Add and merge", "添加并合并", "新增並合併"],
  "replaceBanks": ["Replace local banks", "替换本地题库", "替換本地題庫"],
  "restoreDefault": ["Restore default", "恢复默认", "恢復預設"],
  "noLocalBanks": ["No local files registered.", "尚未登记本地文件。", "尚未登記本地檔案。"],
  "libraryActionFailed": ["The local-bank action failed.", "本地题库操作失败。", "本地題庫操作失敗。"],
  "localBank": ["Local bank", "本地题库", "本地題庫"],
  "bankLoaded": ["Loaded", "已加载", "已載入"],
  "bankMissing": ["Missing", "缺失", "遺失"],
  "bankInvalid": ["Invalid", "无效", "無效"],
  "bankQuestionCount": ["{n} questions", "{n} 道题", "{n} 題"],
  "bankTotalCount": ["Active bank: {n} questions", "当前题库：{n} 道题", "目前題庫：{n} 題"],
  "forgetBank": ["Forget file", "忘记文件", "忘記檔案"],
  "cancelLoad": ["Cancel loading", "取消加载", "取消載入"],
  "refreshBanks": ["Refresh", "刷新", "重新整理"],
  "bankLibraryTooLarge": ["Those banks are too large to use together. Try merging fewer files or restore the default bank.", "这些题库合并后过大。请减少文件，或恢复默认题库。", "這些題庫合併後過大。請減少檔案，或恢復預設題庫。"],
  "bankFileTooLarge": ["That bank file is too large.", "该题库文件过大。", "該題庫檔案過大。"],
  "bankQuestionLimit": ["That bank has too many questions.", "该题库题目过多。", "該題庫題目過多。"],
  "bankInvalidJson": ["{name} is not valid JSON.", "{name} 不是有效的 JSON 文件。", "{name} 不是有效的 JSON 檔案。"],
  "bankInvalidFormat": ["{name} is not a valid question bank.", "{name} 不是有效的题库文件。", "{name} 不是有效的題庫檔案。"],
  "bankPathInvalid": ["{name} could not be read as a file.", "无法读取 {name} 文件。", "無法讀取 {name} 檔案。"],
  "bankPersistenceFailed": ["The bank selection could not be saved. Try again.", "题库选择无法保存，请重试。", "題庫選擇無法儲存，請重試。"],
  "libraryUpdated": ["Local banks updated ({n} questions).", "本地题库已更新（{n} 道题）。", "本地題庫已更新（{n} 題）。"],
  "exportSaved": ["Saved to {path}.", "已保存到 {path}。", "已儲存到 {path}。"],
  "balanceUnavailableMerge": ["This local-bank mix cannot meet the game balance. Choose Add and merge to include the default bank.", "当前本地题库组合无法满足游戏比例。请选择“添加并合并”以包含默认题库。", "目前本地題庫組合無法符合遊戲比例。請選擇「新增並合併」以包含預設題庫。"],
  "effects": [
    "Sound effects",
    "音效",
    "音效"
  ],
  "music": [
    "Background music",
    "背景音乐",
    "背景音樂"
  ],
  "motion": [
    "Reduce motion",
    "减少动效",
    "減少動效"
  ],
  "enabled": [
    "On",
    "开启",
    "開啟"
  ],
  "disabled": [
    "Off",
    "关闭",
    "關閉"
  ],
  "importedDeletion": [
    "Hidden list imported.",
    "隐藏记录已导入。",
    "隱藏紀錄已匯入。"
  ],
  "fileLarge": [
    "This file is too large. The limit is 20 MiB.",
    "文件过大，单个文件不得超过 20 MiB。",
    "檔案過大，單一檔案不得超過 20 MiB。"
  ],
  "noFullscreen": [
    "Couldn’t switch full-screen mode.",
    "无法切换全屏。",
    "無法切換全螢幕。"
  ],
  "keyboard": [
    "Tab to navigate · Enter to activate · Esc to close",
    "Tab切换控件 · Enter确认 · Esc关闭弹窗",
    "Tab切換控制項 · Enter確認 · Esc關閉彈窗"
  ],
  "level": [
    "LEVEL {n}",
    "第{n}级",
    "第{n}級"
  ],
  "errorDifficulty": [
    "Set difficulty to a whole number from 1 to 4.",
    "请将 difficulty 设为 1 至 4 的整数。",
    "請將 difficulty 設為 1 至 4 的整數。"
  ],
  "errorDerived": [
    "If schemaVersion is 2 or 3, remove the type, points, and level fields.",
    "schemaVersion 为 2 或 3 时，请删除 type、points 和 level 字段。",
    "schemaVersion 為 2 或 3 時，請刪除 type、points 和 level 欄位。"
  ],
  "errorFormats": [
    "Set formats to [\"choice\"], [\"open\"], or [\"choice\", \"open\"].",
    "请将 formats 设为 [\"choice\"]、[\"open\"] 或 [\"choice\", \"open\"]。",
    "請將 formats 設為 [\"choice\"]、[\"open\"] 或 [\"choice\", \"open\"]。"
  ],
  "errorLegacyPair": [
    "Old-format questions sharing a baseId must use the same categoryId and matching difficulty. Keep at most one choice entry and one short-answer entry. The short-answer entry must be worth 400 points more.",
    "旧格式题目共用 baseId 时，categoryId 和基础难度须一致。选择题与简答题各最多一条，简答题须比选择题高 400 分。",
    "舊格式題目共用 baseId 時，categoryId 和基礎難度須一致。選擇題與簡答題各最多一筆，簡答題須比選擇題高 400 分。"
  ],
  "skip": [
    "Skip to content",
    "跳到主要内容",
    "跳到主要內容"
  ],
  "builtin": [
    "Default question bank",
    "默认题库",
    "預設題庫"
  ],
  "choosePack": [
    "Choose a question pack",
    "选择题包",
    "選擇題包"
  ],
  "allPacks": [
    "All question packs",
    "全部题包",
    "全部題包"
  ],
  "pickOption": [
    "Choose option {n}",
    "选择选项 {n}",
    "選擇選項 {n}"
  ],
  "viewOptions": [
    "View options",
    "查看选项",
    "查看選項"
  ],
  "hiddenTitle": [
    "Hidden questions",
    "已隐藏题目",
    "已隱藏題目"
  ],
  "hiddenAt": [
    "Hidden",
    "隐藏于",
    "隱藏於"
  ],
  "hiddenCount": [
    "Hidden questions: {n}",
    "已隐藏 {n} 道题",
    "已隱藏 {n} 道題"
  ],
  "unavailableQuestion": [
    "Import the original question pack to view this question.",
    "导入原题包后即可查看这道题。",
    "匯入原題包後即可查看這道題。"
  ],
  "invalidHidden": [
    "This file is not a valid hidden-question list. Choose a list exported from the game.",
    "这不是有效的隐藏记录文件。请选择从游戏导出的隐藏记录。",
    "這不是有效的隱藏紀錄檔案。請選擇從遊戲匯出的隱藏紀錄。"
  ],
  "resultsHistory": [
    "Game history",
    "历史记录",
    "歷史紀錄"
  ],
  "resultsHistoryCount": [
    "Game history ({n})",
    "历史记录（{n}）",
    "歷史紀錄（{n}）"
  ],
  "historyEmpty": [
    "No games saved yet. Finished games appear here automatically and are included when you export a save.",
    "还没有历史记录。对局结束后会自动保存在这里，导出存档时也会一并保存。",
    "還沒有歷史紀錄。對局結束後會自動儲存在這裡，匯出存檔時也會一併儲存。"
  ],
  "resultsExportFailed": [
    "Couldn’t export the results image. Please try again.",
    "成绩图片导出失败，请重试。",
    "成績圖片匯出失敗，請重試。"
  ],
  "turnOpenReady": [
    "Let {n} answer aloud, then select “Reveal answer”.",
    "由 {n} 口头回答，再点击“显示答案”。",
    "由 {n} 口頭回答，再點選「顯示答案」。"
  ],
  "turnCorrect": [
    "Correct",
    "回答正确",
    "回答正確"
  ],
  "turnWrong": [
    "Incorrect",
    "回答错误",
    "回答錯誤"
  ],
  "turnJudge": [
    "Was the answer correct?",
    "这次回答对了吗？",
    "這次回答對了嗎？"
  ],
  "turnJudgeHint": [
    "Compare the answer with the answer shown. Mark it correct or incorrect, then select “Confirm scores”.",
    "对照显示的答案，判定口头回答对错，再点击“确认计分”。",
    "對照顯示的答案，判定口頭回答對錯，再點選「確認計分」。"
  ],
  "turnConfirmHint": [
    "Select “Confirm scores” to lock this result and continue. A revealed question cannot be answered again.",
    "点击“确认计分”锁定本题结果并继续。显示答案后不能重答。",
    "點選「確認計分」鎖定本題結果並繼續。顯示答案後不能重答。"
  ],
  "selectedAnswer": [
    "Selected: {option}",
    "已选：{option}",
    "已選：{option}"
  ],
  "boardKeys": [
    "↑ ↓ ← → Select · Enter Open",
    "↑ ↓ ← → 选题 · Enter 进入",
    "↑ ↓ ← → 選題 · Enter 進入"
  ],
  "boardKeysEmpty": [
    "No available questions on this page",
    "本页没有可选题目",
    "本頁沒有可選題目"
  ],
  "balanceTitle": [
    "Question values",
    "本局题目分值",
    "本局題目分值"
  ],
  "balanceRatio": [
    "Multiple choice: {percent}%",
    "选择题占比：{percent}%",
    "選擇題佔比：{percent}%"
  ],
  "balanceUnavailable": [
    "Can’t start with this mix of question formats. Multiple-choice questions must make up 62.5%–75% of the game. Try fewer questions, restore hidden questions, or choose another question pack.",
    "当前题型组合无法开局：选择题须占本局题数的 62.5%–75%。可尝试减少题数、恢复隐藏题目或更换题包。",
    "目前題型組合無法開局：選擇題須佔本局題數的 62.5%–75%。可嘗試減少題數、復原隱藏題目或更換題包。"
  ],
  "viewRestore": [
    "View and restore",
    "查看与恢复",
    "查看與復原"
  ],
  "pickedQuestion": [
    "Already picked",
    "已选过",
    "已選過"
  ],
  "viewResults": [
    "View results",
    "查看成绩",
    "查看成績"
  ],
  "importSave": [
    "Import save",
    "导入存档",
    "匯入存檔"
  ],
  "exportSave": [
    "Export save",
    "导出存档",
    "匯出存檔"
  ],
  "noGameSave": [
    "Start a game before exporting a save.",
    "请先开始一局再导出存档。",
    "請先開始一局再匯出存檔。"
  ],
  "saveImported": [
    "Save loaded.",
    "存档已载入。",
    "存檔已載入。"
  ],
  "loadSaveConfirm": [
    "Load this save?",
    "载入这个存档？",
    "載入這份存檔？"
  ],
  "loadSaveDesc": [
    "Loading replaces the current game, hidden-question list, interface language and other settings with those in this save. Game history is merged. For duplicate games, the imported record replaces the current one.",
    "将用存档中的对局、隐藏记录、界面语言及其他设置替换当前内容。历史成绩会合并。同一局重复时，采用导入的记录。",
    "將以存檔中的對局、隱藏紀錄、介面語言及其他設定取代目前內容。歷史成績會合併。同一局重複時，採用匯入的紀錄。"
  ],
  "searchTotal": [
    "Questions: {n}",
    "{n} 道题",
    "{n} 道題"
  ],
  "roundQuestionCount": [
    "Questions per game",
    "本局题数",
    "本局題數"
  ],
  "roundQuestionUnit": [
    "questions",
    "道题",
    "道題"
  ],
  "roundStepHint": [
    "In steps of {step} · current maximum: {max}",
    "每次增减 {step} 题 · 当前上限 {max} 题",
    "每次增減 {step} 題 · 目前上限 {max} 題"
  ],
  "roundStepHintTurns": [
    "One full round at a time ({step} questions) · current maximum: {max}",
    "每次增减一整轮（{step} 题）· 当前人数下上限 {max} 题",
    "每次增減一整輪（{step} 題）· 目前人數下上限 {max} 題"
  ],
  "roundPerPlayer": [
    "{n} each",
    "每人 {n} 题",
    "每人 {n} 題"
  ],
  "roundLess": [
    "{n} fewer questions",
    "减少 {n} 道题",
    "減少 {n} 道題"
  ],
  "roundMore": [
    "{n} more questions",
    "增加 {n} 道题",
    "增加 {n} 道題"
  ],
  "needTwelve": [
    "You need at least 12 available questions to start. Restore hidden questions or choose another question pack.",
    "至少需要 12 道可用题目才能开局。请恢复隐藏题目或更换题包。",
    "至少需要 12 道可用題目才能開局。請復原隱藏題目或更換題包。"
  ],
  "roundProgress": [
    "Questions scored: {n} / {total}",
    "已计分 {n} / {total} 题",
    "已計分 {n} / {total} 題"
  ],
  "tileChoice": [
    "Choice",
    "选择题",
    "選擇題"
  ],
  "tileOpen": [
    "Short answer",
    "简答题",
    "簡答題"
  ],
  "turnChoiceNext": [
    "Choose an option using its number key or a click, then select “Reveal answer”.",
    "按选项的数字键或点击选项，再点击“显示答案”。",
    "按選項的數字鍵或點選選項，再點選「顯示答案」。"
  ],
  "turnChoiceReady": [
    "Selected: {option}. Select “Reveal answer” to continue.",
    "已选 {option}。点击“显示答案”继续。",
    "已選 {option}。點選「顯示答案」繼續。"
  ],
  "raceChoiceNext": [
    "{n} is answering. Click an option or press its number key.",
    "由 {n} 回答。点击选项或按数字键选择答案。",
    "由 {n} 回答。點選選項或按數字鍵選擇答案。"
  ],
  "raceChoiceReady": [
    "{n} chose {option}. You can change either until you reveal the answer.",
    "{n} 选了 {option}。显示答案前可以换人、改选项。",
    "{n} 選了 {option}。顯示答案前可以換人、改選項。"
  ],
  "raceOpenReady": [
    "{n} answers aloud. You can change the player until you reveal the answer.",
    "由 {n} 口头回答。显示答案前可以换人。",
    "由 {n} 口頭回答。顯示答案前可以換人。"
  ],
  "statsTitle": [
    "How did this game go?",
    "这一局，答得如何？",
    "這一局，答得如何？"
  ],
  "statsTabCharts": [
    "Statistics",
    "统计图表",
    "統計圖表"
  ],
  "statsTabRanking": [
    "Final rankings",
    "最终排名",
    "最終排名"
  ],
  "statsLineTitle": [
    "Score progression",
    "分数走势",
    "分數走勢"
  ],
  "statsLineDesc": [
    "Each player’s total after every scored question",
    "每题计分后，各玩家的累计分数",
    "每題計分後，各玩家的累計分數"
  ],
  "statsQuestionAxis": [
    "Questions scored",
    "已计分题数",
    "已計分題數"
  ],
  "statsBarTitle": [
    "Correct answers",
    "答对题数",
    "答對題數"
  ],
  "statsBarDesc": [
    "Multiple choice and short-answer questions",
    "选择题与简答题分别统计",
    "選擇題與簡答題分別統計"
  ],
  "statsAnswered": [
    "Questions scored: {n}",
    "本局已计分 {n} 题",
    "本局已計分 {n} 題"
  ],
  "acceptedAnswers": [
    "Accepted answers",
    "可接受答案",
    "可接受答案"
  ],
  "gradingNotes": [
    "",
    "",
    ""
  ],
  "nameLimit": [
    "Up to 12 characters per name",
    "每个名字最多 12 个字符",
    "每個名字最多 12 個字元"
  ],
  "questionNumber": [
    "Question {n}",
    "第 {n} 号题",
    "第 {n} 號題"
  ],
  "judgingSingle": [
    "Was the answer correct?",
    "答对了吗？",
    "答對了嗎？"
  ],
  "judgeSingleSub": [
    "Check the answerer’s result, then confirm the score.",
    "确认答题者的对错，再确认积分。",
    "確認答題者的對錯，再確認積分。"
  ],
  "saveFileLarge": [
    "This save file is too large. The limit is 32 MiB.",
    "存档文件过大，不得超过 32 MiB。",
    "存檔檔案過大，不得超過 32 MiB。"
  ],
  "confirmSkipQuestion": [
    "Skip question",
    "跳过本题",
    "跳過本題"
  ],
  "confirmDiscardChanges": [
    "Discard changes",
    "放弃更正",
    "放棄更正"
  ],
  "confirmReturnHome": [
    "Return to Home",
    "返回主界面",
    "返回主畫面"
  ],
  "confirmNewGameSetup": [
    "Start",
    "开始",
    "開始"
  ],
  "confirmReplacePacks": [
    "Replace packs",
    "替换题包",
    "取代題包"
  ],
  "confirmFinishGame": [
    "Finish game",
    "结束本局",
    "結束本局"
  ],
  "confirmLoadSave": [
    "Load save",
    "载入存档",
    "載入存檔"
  ],
  "headerNavigation": [
    "Game controls",
    "游戏操作",
    "遊戲操作"
  ],
  "saveNotRecognized": [
    "This file isn't a Quiz Party save. Choose a save file exported by the game.",
    "这不是问答派对的存档文件。请选择从游戏中导出的存档。",
    "這不是問答派對的存檔。請選擇從遊戲中匯出的存檔。"
  ],
  "saveFormatInvalid": [
    "The save's format information is invalid. Choose another save, or export it again from the original game.",
    "存档的格式信息无效。请选择其他存档，或从原来的游戏中重新导出。",
    "存檔的格式資訊無效。請選擇其他存檔，或從原來的遊戲中重新匯出。"
  ],
  "saveRequiresUpdate": [
    "This save needs a newer version of the game. Open it in the version that created it or a compatible newer version.",
    "此存档需要更新版本的游戏。请使用创建它的游戏版本，或兼容的更新版本打开。",
    "此存檔需要更新版本的遊戲。請使用建立它的遊戲版本，或相容的更新版本開啟。"
  ],
  "saveIncomplete": [
    "This save is missing required data. Choose another save, or export it again from the original game.",
    "此存档缺少必要数据。请选择其他存档，或从原来的游戏中重新导出。",
    "此存檔缺少必要資料。請選擇其他存檔，或從原來的遊戲中重新匯出。"
  ],
  "savePackMissing": [
    "Question pack “{packId}” is missing. Import the exact pack used for this save, then try again.",
    "缺少题包“{packId}”。请先导入创建此存档时使用的同一份题包，再重试。",
    "缺少題包「{packId}」。請先匯入建立此存檔時使用的同一份題包，再重試。"
  ],
  "savePackVersionMismatch": [
    "Question pack “{packId}” has a different version. This save needs {expectedVersion}. {installedVersion} is installed. Import the exact pack used for this save, then try again.",
    "题包“{packId}”的版本不符。存档需要 {expectedVersion}，当前安装的是 {installedVersion}。请导入创建此存档时使用的同一份题包，再重试。",
    "題包「{packId}」的版本不符。存檔需要 {expectedVersion}，目前安裝的是 {installedVersion}。請匯入建立此存檔時使用的同一份題包，再重試。"
  ],
  "savePackSchemaMismatch": [
    "Question pack “{packId}” uses a different data format. Import the exact pack used for this save, then try again.",
    "题包“{packId}”的数据格式与此存档不符。请导入创建此存档时使用的同一份题包，再重试。",
    "題包「{packId}」的資料格式與此存檔不符。請匯入建立此存檔時使用的同一份題包，再重試。"
  ],
  "savePackContentMismatch": [
    "Question pack “{packId}” has the right version, but its contents differ from the pack used for this save. Import the original pack, then try again.",
    "题包“{packId}”的版本相同，但内容与创建此存档时使用的题包不同。请导入原来的题包，再重试。",
    "題包「{packId}」的版本相同，但內容與建立此存檔時使用的題包不同。請匯入原來的題包，再重試。"
  ],
  "saveRoundCountInvalid": [
    "The question count in this save is invalid. Choose another save, or export this round again from the original game.",
    "存档中的本局题数无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的本局題數無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveRoundStateInvalid": [
    "The round data in this save is invalid. Choose another save, or export this round again from the original game.",
    "存档中的本局数据无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的本局資料無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveScoringHistoryInvalid": [
    "The scoring history in this save is invalid. Choose another save, or export this round again from the original game.",
    "存档中的计分记录无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的計分紀錄無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveTurnOrderInvalid": [
    "The saved turn order doesn't match the scoring history. Choose another save, or export this round again from the original game.",
    "存档中的轮流顺序与计分记录不符。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的輪流順序與計分紀錄不符。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveJudgmentsInvalid": [
    "The answer judgments in this save are invalid. Choose another save, or export this round again from the original game.",
    "存档中的答案判定记录无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的答案判定紀錄無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveScoreIncomplete": [
    "A score record in this save is incomplete or invalid. Choose another save, or export this round again from the original game.",
    "存档中有计分记录不完整或无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中有計分紀錄不完整或無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveScoreMismatch": [
    "The saved scores don't match the recorded answer judgments. Choose another save, or export this round again from the original game.",
    "存档中的分数与答案判定记录不符。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中的分數與答案判定紀錄不符。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveActiveQuestionInvalid": [
    "The current question's progress in this save is invalid. Choose another save, or export this round again from the original game.",
    "存档中当前题目的作答进度无效。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中目前題目的作答進度無效。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveCommittedScoreMissing": [
    "The current question is marked as scored, but its score record is missing. Choose another save, or export this round again from the original game.",
    "存档中当前题目已标为计分，但缺少对应的计分记录。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中目前題目已標為計分，但缺少對應的計分紀錄。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveActiveScoreMismatch": [
    "The current question's answer judgments don't match its score record. Choose another save, or export this round again from the original game.",
    "存档中当前题目的答案判定与计分记录不符。请选择其他存档，或从原来的游戏中重新导出本局存档。",
    "存檔中目前題目的答案判定與計分紀錄不符。請選擇其他存檔，或從原來的遊戲中重新匯出本局存檔。"
  ],
  "saveHiddenRecordsInvalid": [
    "The hidden-question records in this save are invalid. Choose another save, or export it again from the original game.",
    "存档中的隐藏记录无效。请选择其他存档，或从原来的游戏中重新导出。",
    "存檔中的隱藏紀錄無效。請選擇其他存檔，或從原來的遊戲中重新匯出。"
  ],
  "saveResultsHistoryInvalid": [
    "The past results in this save are invalid. Choose another save, or export it again from the original game.",
    "存档中的历史对局记录无效。请选择其他存档，或从原来的游戏中重新导出。",
    "存檔中的歷史對局紀錄無效。請選擇其他存檔，或從原來的遊戲中重新匯出。"
  ],
  "importJsonInvalid": [
    "This file isn't valid JSON. Choose another copy, or check its JSON format before importing it again.",
    "此文件不是有效的 JSON。请选择其他副本，或检查 JSON 格式后重新导入。",
    "此檔案不是有效的 JSON。請選擇其他副本，或檢查 JSON 格式後重新匯入。"
  ],
  "importFileReadFailed": [
    "Couldn't read this file. Select it again, or try another copy.",
    "无法读取此文件。请重新选择文件，或尝试其他副本。",
    "無法讀取此檔案。請重新選擇檔案，或嘗試其他副本。"
  ],
  "importUnexpectedError": [
    "Couldn't import this file. Try another copy.",
    "无法导入此文件。请尝试其他副本。",
    "無法匯入此檔案。請嘗試其他副本。"
  ],
  "packStorageFailed": [
    "The question bank could not be stored in this browser. The current bank is unchanged. Check browser storage permission and free space, then try again.",
    "题库无法保存到当前浏览器，当前题库未改变。请检查浏览器存储权限和可用空间后重试。",
    "題庫無法儲存到目前瀏覽器，目前題庫未變更。請檢查瀏覽器儲存權限和可用空間後重試。"
  ],
  "actionFailed": [
    "Couldn’t complete that action.",
    "未能完成此操作。",
    "未能完成此操作。"
  ],
  "errorAnswers": [
    "acceptedAnswers must be an array of strings.",
    "acceptedAnswers 必须是字符串数组。",
    "acceptedAnswers 必須是字串陣列。"
  ],
  "errorOpenPoints": [
    "For schemaVersion 3, openPoints must equal difficulty × 200. SchemaVersion 2 cannot include openPoints.",
    "schemaVersion 3 的 openPoints 必须等于 difficulty × 200。schemaVersion 2 不可包含 openPoints。",
    "schemaVersion 3 的 openPoints 必須等於 difficulty × 200。schemaVersion 2 不可包含 openPoints。"
  ],
  "about": [
    "About",
    "关于",
    "關於"
  ],
  "allCorrect": [
    "All correct",
    "全对",
    "全對"
  ],
  "allWrong": [
    "All wrong",
    "全错",
    "全錯"
  ],
  "categoryFilter": [
    "Question categories",
    "题目分类",
    "題目分類"
  ],
  "categorySelection": [
    "Include questions from selected categories",
    "只包含已选分类的题目",
    "只包含已選分類的題目"
  ],
  "includeAll": [
    "Select all",
    "全部选中",
    "全部選取"
  ],
  "clearAll": [
    "Clear all",
    "全部取消",
    "全部取消"
  ],
  "selectedCategories": [
    "{n} of {total} selected",
    "已选 {n} / {total}",
    "已選 {n} / {total}"
  ],
  "noCategories": [
    "Select at least one category",
    "请至少选择一个分类",
    "請至少選擇一個分類"
  ],
  "categoryCount": [
    "{n} categories",
    "{n} 个分类",
    "{n} 個分類"
  ],
  "durationLabel": [
    "Game duration",
    "对局时长",
    "對局時長"
  ],
  "gameDuration": [
    "Game duration",
    "对局时长",
    "對局時長"
  ],
  "durationUnknown": [
    "Not available",
    "暂无记录",
    "暫無記錄"
  ],
  "resultsSinglePage": [
    "Game results",
    "本局结果",
    "本局結果"
  ],
  "contentPages": [
    "Content pages",
    "内容翻页",
    "內容翻頁"
  ]
};

;
/* Local audio: synthesized interaction sounds plus the supplied local BGM. */
window.NeoAudio = (function () {
  'use strict';
  const BGM_URL = 'assets/audio/BGM01.mp3';
  const BGM_GAP_MS = 15000;
  let context, bus, lastHover = 0, unlocked = false;
  let music, musicTimer, musicGeneration = 0, playPending = null;
  let gapDueAt = 0, gapRemaining = 0;
  let options = {sfx: true, music: false};
  const activeMedia = new Set();
  function unlock() {
    try {
      unlocked = true;
      if (!context) {
        const Constructor = window.AudioContext || window.webkitAudioContext;
        if (Constructor) {
          context = new Constructor(); bus = context.createGain(); bus.gain.value = .12; bus.connect(context.destination);
        }
      }
      const resume = context && context.state === 'suspended' ? context.resume() : null;
      if (resume && typeof resume.then === 'function') resume.then(() => syncMusic()).catch(() => {});
      ensureMusic();
      syncMusic();
    } catch (_) { /* Audio is optional. The game remains usable without it. */ }
  }
  function ensureMusic() {
    if (music || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    music = document.createElement('audio'); music.id = 'neo-bgm'; music.preload = 'metadata'; music.src = BGM_URL;
    music.setAttribute('aria-hidden', 'true'); music.addEventListener('ended', scheduleMusic);
    music.addEventListener('error', () => clearMusicTimer());
    if (document.body && typeof document.body.appendChild === 'function') document.body.appendChild(music);
  }
  function clearMusicTimer() { if (musicTimer !== undefined) clearTimeout(musicTimer); musicTimer = undefined; gapDueAt = 0; }
  function stopMusic(resetGap = true) {
    musicGeneration++; playPending = null; clearMusicTimer(); if (resetGap) gapRemaining = 0;
    if (!music) return;
    try { music.pause(); } catch (_) {}
    if (resetGap) { try { music.currentTime = 0; } catch (_) {} }
  }
  function musicEnabled() { return !!options.music; }
  function canPlayMusic() { return unlocked && musicEnabled() && !document.hidden && !activeMedia.size && (!context || context.state === 'running'); }
  function startMusic() {
    if (!canPlayMusic() || !music || playPending) return;
    const generation = musicGeneration; let result;
    try { result = music.play(); } catch (_) { return; }
    if (result && typeof result.then === 'function') {
      playPending = result;
      result.then(() => {
        if (playPending === result) playPending = null;
        // A play promise may settle after a newer request replaced it. Do not
        // pause that newer, authorised playback. If a visibility change left
        // the current element paused, reconcile the latest desired state now.
        if (generation !== musicGeneration) {
          // The operation which advanced the generation already paused the
          // element. A stale promise must never issue another pause because a
          // newer play request may now own the same audio element.
          if (canPlayMusic()) syncMusic();
          return;
        }
        if (!canPlayMusic()) {
          try { music.pause(); } catch (_) {}
        }
      }, () => { if (playPending === result) playPending = null; });
    }
  }
  function scheduleMusic() {
    clearMusicTimer(); if (!canPlayMusic() || !music) return;
    gapRemaining = BGM_GAP_MS; gapDueAt = Date.now() + gapRemaining; const generation = musicGeneration;
    musicTimer = setTimeout(() => { musicTimer = undefined; gapDueAt = 0; gapRemaining = 0; if (generation === musicGeneration) startMusic(); }, gapRemaining);
  }
  function tone(frequency, delay = 0, duration = .12, volume = .4, type = 'sine') {
    if (!context || context.state !== 'running') return;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.type = type; oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(volume, start + .009);
    gain.gain.exponentialRampToValueAtTime(.001, start + duration);
    oscillator.connect(gain); gain.connect(bus); oscillator.start(start); oscillator.stop(start + duration + .025);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  function play(name) {
    if (!options.sfx || !context) return;
    if (name === 'hover') { if (performance.now() - lastHover < 100) return; lastHover = performance.now(); tone(650, 0, .045, .055); }
    if (name === 'click') { tone(380, 0, .06, .16, 'triangle'); tone(570, .026, .075, .09); }
    if (name === 'reveal') [440, 554.37, 659.25].forEach((f, i) => tone(f, i * .045, .25, .22));
    if (name === 'correct') [523.25, 659.25, 783.99].forEach((f, i) => tone(f, i * .05, .2, .2));
    if (name === 'wrong') { tone(240, 0, .12, .14, 'triangle'); tone(170, .08, .18, .12); }
    if (name === 'finish') [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * .11, .4, .2));
  }
  function syncMusic() {
    ensureMusic();
    if (!musicEnabled()) { stopMusic(true); return; }
    if (document.hidden || activeMedia.size) { pauseForHidden(); return; }
    if (!music || (context && context.state !== 'running')) { try { music?.pause(); } catch (_) {} return; }
    if (gapDueAt) { gapRemaining = Math.max(0, gapDueAt - Date.now()); return; }
    if (music.paused && music.ended) scheduleMusic(); else if (music.paused) startMusic();
  }
  function pauseForHidden() {
    if (gapDueAt) gapRemaining = Math.max(0, gapDueAt - Date.now());
    if (musicTimer !== undefined) clearTimeout(musicTimer);
    musicTimer = undefined; gapDueAt = 0; musicGeneration++;
    try { music?.pause(); } catch (_) {}
  }
  function configure(v) { const wasMusic = options.music; options = {...options, ...v}; if (wasMusic && !options.music) stopMusic(true); syncMusic(); }
  function resumeOrPause() {
    if (document.hidden || activeMedia.size) { pauseForHidden(); }
    else if (gapRemaining && musicTimer === undefined) { gapDueAt = Date.now() + gapRemaining; const generation = musicGeneration; musicTimer = setTimeout(() => { musicTimer = undefined; gapDueAt = 0; gapRemaining = 0; if (generation === musicGeneration) startMusic(); }, gapRemaining); }
    else syncMusic();
  }
  function mediaPlaying(owner, playing) {
    if (activeMedia.has(owner) === playing) return;
    if (playing) activeMedia.add(owner); else activeMedia.delete(owner);
    resumeOrPause();
  }
  document.addEventListener('visibilitychange', resumeOrPause);
  return {unlock, configure, play, mediaPlaying};
})();

;
/* A question owns one focusable trigger. Only an open modal owns a decoder. */
(function (root) {
  'use strict';
  const messages = {
    play: ['Play', '播放', '播放'], pause: ['Pause', '暂停', '暫停'],
    restart: ['Replay', '重播', '重播'], volume: ['Volume', '音量', '音量'],
    mute: ['Mute', '静音', '靜音'], sound: ['Unmute', '取消静音', '取消靜音'],
    expand: ['Enlarge', '放大', '放大'], full: ['Full screen', '全屏', '全螢幕'],
    close: ['Close', '关闭', '關閉'], seek: ['Seek', '播放进度', '播放進度'],
    loading: ['Loading…', '正在加载…', '載入中…'], image: ['Question image','题目图片','題目圖片'],
    blocked: ['Press play to start', '点击播放', '點選播放'],
    error: ['Media unavailable. Retry or reload the bank.', '素材无法读取，请重试或重新加载题库。', '素材無法讀取，請重試或重新載入題庫。'],
    retry: ['Retry','重试','重試'], zoomIn: ['Zoom in','放大','放大'], zoomOut: ['Zoom out','缩小','縮小'],
    reset: ['Fit','复位','重設'], audio: ['Play audio','播放音频','播放音訊'],
    photo: ['View image','查看图片','查看圖片'], video: ['Play video','播放视频','播放影片'],
    exitFull: ['Exit full screen','退出全屏','退出全螢幕']
  };
  const tr=(language,k)=>messages[k][language==='en'?0:language==='zh-Hant'?2:1];
  const slot='<div class="qm-slot" data-media-slot></div>';
  const time=v=>Number.isFinite(v)?Math.floor(v/60)+':'+String(Math.floor(v%60)).padStart(2,'0'):'–:––';
  const glyphs={
    image:'<rect x="3" y="4" width="18" height="16" rx="1"/><circle cx="9" cy="9" r="1.4"/><path d="m3 18 5-5 3 3 5-6 5 6"/>',
    video:'<rect x="2" y="4" width="20" height="16" rx="1"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>',
    audio:'<path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6"/>'
  };
  function createSurface(){
    let current=null, trigger=null, popup=null;
    function close(restore=true){
      if(!popup)return;
      popup.destroy();
      popup=null;
      if(restore&&trigger?.isConnected&&!trigger.closest('[inert]')){
        trigger.focus({preventScroll:true});
        trigger.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    }
    function render(host,html,config){
      if(!config?.media||!html.includes('data-media-slot')||current?.key!==config.key||current.phase!==config.phase)close(false);
      host.innerHTML=html;
      current=config;
      const mount=host.querySelector('[data-media-slot]');
      if(!mount||!config?.media){trigger=null;return;}
      const {kind}=config.media;
      trigger=document.createElement('button');
      trigger.type='button';
      trigger.className='qm-trigger';
      trigger.dataset.action='media-view';
      trigger.dataset.qpa='media-view';
      trigger.dataset.keyPreferred='KeyI';
      trigger.setAttribute('aria-haspopup','dialog');
      trigger.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">'+glyphs[kind]+'</svg><span>'+tr(config.language,kind==='image'?'photo':kind)+'</span>';
      trigger.addEventListener('click',e=>{
        e.stopPropagation();
        if(!popup)popup=openPlayer(current,close);
      });
      mount.append(trigger);
    }
    return {render,close:()=>close(false),pause:()=>close(false)};
  }

  function openPlayer({language,media,load},close){
    const photo=media.kind==='image', video=media.kind==='video';
    const label=k=>tr(language,k);
    const life=new AbortController();
    const on=(node,type,handle,opts={})=>node.addEventListener(type,handle,{...opts,signal:life.signal});
    const box=document.createElement('dialog');
    box.className='qm-popup qm-'+media.kind;
    box.setAttribute('aria-label',label(photo?'image':media.kind));
    const button=(action,name,icon,key)=>'<button type="button" data-mcmd="'+action+'" title="'+label(name)+'" aria-label="'+label(name)+'" aria-keyshortcuts="'+(key==='Esc'?'Escape':key)+'"><span aria-hidden="true">'+icon+'</span><kbd>'+key+'</kbd></button>';
    const controls=photo?
      button('minus','zoomOut','−','-')+button('fit','reset','1:1','0')+button('plus','zoomIn','+','='):
      button('play','play','▶','B')+button('restart','restart','↻','L')+
      '<input class="qm-seek" type="range" aria-label="'+label('seek')+'" min="0" max="1" step="0.1" value="0"><span class="qm-clock"></span>'+
      button('volume','mute','♪','M')+'<input class="qm-level" aria-label="'+label('volume')+'" type="range" min="0" max="1" step="0.05" value="1">';
    box.innerHTML='<div class="qm-player"><div class="qm-stage">'+(photo?'<img draggable="false">':video?'<video playsinline preload="auto"></video>':'<audio preload="auto"></audio><span class="qm-sound" aria-hidden="true">♫</span>')+
      '<span class="qm-notice" role="status"></span></div><div class="qm-controls">'+controls+
      button('expand','full','⛶','I')+button('close','close','×','Esc')+'</div></div>';
    const one=s=>box.querySelector(s);
    const stage=one('.qm-stage'),note=one('.qm-notice'),item=one('video,audio,img'),seek=one('.qm-seek'),level=one('.qm-level');
    const ctrl=k=>one('[data-mcmd="'+k+'"]');
    let status,request,timer,url='',volume=1,zoom=1,x=0,y=0,gesture=null;
    const points=new Map();
    const music=active=>root.NeoAudio?.mediaPlaying?.(box,active);
    function icon(id,name,symbol){
      const b=ctrl(id);
      b.title=label(name);b.setAttribute('aria-label',label(name));b.firstElementChild.textContent=symbol;
    }
    function timeUpdate(){
      const duration=Number.isFinite(item.duration)?item.duration:0;
      seek.max=String(duration||1);seek.value=String(item.currentTime||0);
      const text=time(item.currentTime)+' / '+time(duration);
      one('.qm-clock').textContent=text;seek.setAttribute('aria-valuetext',text);
    }
    function reflect(){
      note.textContent=status?label(status):'';note.hidden=!status;
      if(photo){
        item.alt=media.alt?.[language]||label('image');
        item.hidden=status==='error';
        icon('fit',status==='error'?'retry':'reset',status==='error'?'↻':'1:1');
      }else{
        if(status==='error')icon('play','retry','↻');
        else if(item.paused||item.ended)icon('play','play','▶');
        else icon('play','pause','Ⅱ');
        const muted=item.muted||item.volume===0;
        icon('volume',muted?'sound':'mute',muted?'×♪':'♪');
        level.value=muted?0:item.volume;timeUpdate();
      }
    }
    function fail(){
      if(life.signal.aborted)return;
      clearTimeout(timer);status='error';music(false);reflect();
    }
    async function play(){
      if(!url||photo||life.signal.aborted)return;
      const at=request;
      try{if(item.ended)item.currentTime=0;await item.play();}
      catch(e){
        if(at!==request||life.signal.aborted||e.name==='AbortError')return;
        if(e.name==='NotAllowedError'){status='blocked';reflect();}else fail();
      }
    }
    function pause(){if(!photo){item.pause();music(false);}}
    async function read(){
      request?.abort();
      const at=request=new AbortController();
      clearTimeout(timer);
      status='loading';reflect();
      timer=setTimeout(()=>{at.abort();fail();},30000);
      try{
        const blob=await load(at.signal);
        if(at.signal.aborted)return;
        if(!(blob instanceof Blob)||!blob.size)throw Error('Missing media');
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(blob);
        item.src=url;
        if(!photo)item.load();
      }catch{if(!at.signal.aborted)fail();}
    }
    function ready(){
      if(status!=='loading'||life.signal.aborted)return;
      clearTimeout(timer);status='';reflect();
      if(!photo&&box.open&&!document.hidden)void play();
    }
    function transform(){
      const dx=stage.clientWidth*(zoom-1)/2,dy=stage.clientHeight*(zoom-1)/2;
      x=Math.max(-dx,Math.min(dx,x));y=Math.max(-dy,Math.min(dy,y));
      item.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
    }
    function scale(v){zoom=Math.min(6,Math.max(1,v));transform();}
    const player=one('.qm-player');
    function displayFull(expanded){
      box.classList.toggle('qm-full',expanded);
      icon('expand',expanded?'exitFull':'full',expanded?'⤢':'⛶');
      if(photo)transform();
    }
    function full(){
      if(document.fullscreenElement===player){void document.exitFullscreen().catch(()=>{});return;}
      if(box.classList.contains('qm-full')){displayFull(false);return;}
      if(video&&document.fullscreenEnabled&&player.requestFullscreen){
        player.requestFullscreen().catch(()=>{if(box.open)displayFull(true);});
      }else displayFull(true);
    }
    on(document,'fullscreenchange',()=>displayFull(document.fullscreenElement===player));
    function command(action){
      if(action==='close')return close();
      if(action==='expand')return full();
      if(status==='error'){void read();return;}
      if(action==='minus')scale(zoom/1.25);
      if(action==='plus')scale(zoom*1.25);
      if(action==='fit')scale(1);
      if(action==='play'){if(item.paused)void play();else pause();}
      if(action==='restart'&&url){item.currentTime=0;void play();}
      if(action==='volume'){
        if(item.muted||item.volume===0){item.muted=false;item.volume=volume||1;}
        else{volume=item.volume;item.muted=true;}
      }
    }
    on(box,'click',ev=>{
      ev.stopPropagation();
      const action=ev.target.closest('button')?.dataset.mcmd;
      if(action)command(action);
      else if(ev.target===box)close();
      else if(stage.contains(ev.target)&&(!photo||status==='error'))command(photo?'fit':'play');
    });
    on(box,'cancel',ev=>{ev.preventDefault();close();});
    on(root,'keydown',ev=>{
      ev.stopImmediatePropagation();
      if(ev.isComposing||ev.ctrlKey||ev.altKey||ev.metaKey||ev.key==='Tab')return;
      const action=({Escape:'close',KeyI:'expand',KeyB:'play',KeyL:'restart',KeyM:'volume',Minus:'minus',Equal:'plus',Digit0:'fit'})[ev.code];
      if(action&&ctrl(action)){ev.preventDefault();if(!ev.repeat)command(action);}
      else if(ev.code==='Space'&&ev.target.tagName!=='BUTTON'&&!photo){ev.preventDefault();if(!ev.repeat)command('play');}
      else if((ev.code==='Enter'||ev.code==='Space')&&ev.repeat)ev.preventDefault();
    },{capture:true});
    on(document,'visibilitychange',()=>{if(document.hidden)pause();});
    on(root,'pagehide',()=>close(false));
    on(item,'error',()=>{if(url)fail();});
    if(photo){
      on(item,'load',ready);
      on(stage,'wheel',e=>{e.preventDefault();scale(zoom*(e.deltaY<0?1.2:1/1.2));},{passive:false});
      const distance=()=>{const [a,b]=points.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;};
      on(stage,'pointerdown',e=>{
        stage.setPointerCapture(e.pointerId);points.set(e.pointerId,{x:e.clientX,y:e.clientY});
        gesture={x:e.clientX-x,y:e.clientY-y,z:zoom,d:distance()};
      });
      on(stage,'pointermove',e=>{
        if(!points.has(e.pointerId))return;
        points.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(points.size>=2&&gesture.d)scale(gesture.z*distance()/gesture.d);
        else {x=e.clientX-gesture.x;y=e.clientY-gesture.y;transform();}
      });
      const released=e=>{points.delete(e.pointerId);const p=points.values().next().value;if(p)gesture={x:p.x-x,y:p.y-y,z:zoom,d:0};};
      for(const type of ['pointerup','pointercancel','lostpointercapture'])on(stage,type,released);
      on(root,'resize',transform);
    }else{
      on(item,'loadeddata',ready);on(item,'timeupdate',timeUpdate);on(item,'durationchange',timeUpdate);
      on(item,'playing',()=>{status='';music(true);reflect();});
      on(item,'pause',()=>{music(false);reflect();});
      on(item,'ended',()=>{music(false);reflect();});
      on(item,'volumechange',reflect);
      on(seek,'input',()=>{if(Number.isFinite(item.duration))item.currentTime=+seek.value;});
      on(level,'input',()=>{item.muted=false;item.volume=+level.value;});
    }
    document.body.append(box);box.showModal();
    ctrl(photo?'fit':'play').focus({preventScroll:true});
    void read();
    return {destroy(){
      life.abort();request?.abort();clearTimeout(timer);pause();
      item.removeAttribute('src');if(!photo)item.load();
      if(url)URL.revokeObjectURL(url);
      box.close();box.remove();
    }};
  }
  root.QuizMedia={slot,createSurface};
})(window);

;
/* Limit new player names by visible characters, including emoji sequences. */
(function (root) {
  'use strict';
  const LIMIT = 12;
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, {granularity:'grapheme'}) : null;
  function normalize(value, trim = false) {
    let text = String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').normalize('NFC');
    // Leading padding cannot be meaningful in a player name and must be
    // removed before the live 12-grapheme limit. Keep trailing and internal
    // spaces while the field is being edited; the committed form trims both
    // ends.
    text = trim ? text.trim() : text.replace(/^\s+/, '');
    const parts = segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
    // Also bound pathological combining sequences while keeping ordinary names intact.
    let result = '';
    for (const part of parts.slice(0, LIMIT)) {
      if (result.length + part.length > 120) break;
      result += part;
    }
    return trim ? result.trim() : result;
  }
  const api = {LIMIT, normalize};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NeoPlayerNames = api;
})(typeof window === 'object' ? window : globalThis);

;
/* Game duration helpers. A finished legacy game without an end timestamp has no fabricated duration. */
(function(root){
'use strict';
function time(value){
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(value instanceof Date){const n=value.getTime();return Number.isFinite(n)?n:null;}
 if(typeof value!=='string')return null;
 const n=Date.parse(value);return Number.isFinite(n)?n:null;
}
function duration(game,now=Date.now()){
 if(!game||typeof game!=='object')return null;
 const start=time(game.startedAt);if(start===null)return null;
 const end=game.finished?time(game.finishedAt):time(now);
 if(end===null||end<start)return null;
 return Math.max(0,Math.round(end-start));
}
function finish(game,now=new Date()){
 if(!game||typeof game!=='object')throw new TypeError('A game is required');
 if(game.finished)return game;
 const start=time(game.startedAt),requested=now instanceof Date?now.getTime():time(now);
 if(requested===null||!Number.isFinite(requested))throw new TypeError('Invalid finish time');
 if(start!==null){const end=Math.max(start,requested);game.finishedAt=new Date(end).toISOString();game.durationMs=end-start;}
 game.finished=true;
 return game;
}
function validate(game,{strict=false}={}){
 if(!game||typeof game!=='object')return false;
 if(game.finishedAt===undefined&&game.durationMs===undefined)return !strict;
 const start=time(game.startedAt),end=time(game.finishedAt),ms=game.durationMs;
 return game.finished===true&&typeof game.startedAt==='string'&&typeof game.finishedAt==='string'&&start!==null&&end!==null&&end>=start&&Number.isSafeInteger(ms)&&ms>=0&&ms===end-start;
}
function format(ms,language='en'){
 if(!Number.isFinite(ms)||ms<0)return '';
 const sec=Math.floor(ms/1000),h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
 if(language==='zh-Hans')return h?h+'小时 '+m+'分 '+s+'秒':m?m+'分 '+s+'秒':s+'秒';
 if(language==='zh-Hant')return h?h+'小時 '+m+'分 '+s+'秒':m?m+'分 '+s+'秒':s+'秒';
 return h?h+'h '+m+'m '+s+'s':m?m+'m '+s+'s':s+'s';
}
const api={time,duration,finish,validate,format};root.NeoGameClock=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Pure question-tag grouping and filtering for round setup. */
(function (root) {
  'use strict';

  const LANGUAGES = Object.freeze(['en', 'zh-Hans', 'zh-Hant']);
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const clean = value => text(value) ? value.trim() : '';
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  // FNV-1a keeps an ID short while remaining stable across browsers and
  // independent of question order. Labels stay in the group object for UI.
  function hash(value, seed = 2166136261) {
    let result = seed >>> 0;
    for (let i = 0; i < value.length; i++) {
      result ^= value.charCodeAt(i);
      result = Math.imul(result, 16777619);
    }
    return (result >>> 0).toString(16).padStart(8, '0');
  }

  function categoryFor(pack, question) {
    return (Array.isArray(pack?.categories) ? pack.categories : [])
      .find(item => item && item.id === question?.categoryId) || null;
  }

  function rawTag(question) {
    if (text(question?.tag)) return question.tag.trim();
    if (object(question?.tag)) return question.tag;
    if (Array.isArray(question?.tags)) {
      const first = question.tags.find(text);
      if (first) return first.trim();
    }
    return '';
  }

  function firstStringTag(question) {
    return Array.isArray(question?.tags)
      ? clean(question.tags.find(text))
      : '';
  }

  function labelsFor(pack, question) {
    const category = categoryFor(pack, question);
    const categoryName = category?.name;
    const tag = rawTag(question);
    const labels = {};
    const stringTag = typeof tag === 'string' ? clean(tag) : '';
    const arrayTag = firstStringTag(question);
    const fallback = stringTag || arrayTag || clean(question?.categoryId) || 'Uncategorised';
    for (const language of LANGUAGES) {
      const tagValue = stringTag || (object(tag) ? clean(tag[language]) : '') || arrayTag;
      const categoryValue = object(categoryName) ? clean(categoryName[language]) : '';
      labels[language] = tagValue || categoryValue || fallback;
    }
    return labels;
  }

  function groupId(labels) {
    // Keep the displayed labels in the identity. Hash-only IDs can merge two
    // different tags after a collision (and the old separator was itself a
    // possible source of ambiguity). encodeURIComponent keeps the ID safe in
    // data attributes while making the mapping lossless and deterministic.
    return `tag-${encodeURIComponent(JSON.stringify(LANGUAGES.map(language => labels[language])))}`;
  }

  function legacyGroupId(labels) {
    const signature = LANGUAGES.map(language => labels[language]).join('\u001f');
    return `tag-${hash(signature)}-${hash(signature, 2654435761)}`;
  }

  const groupCache = new WeakMap();
  function listGroups(pack) {
    if (pack && typeof pack === 'object') {
      const cached = groupCache.get(pack);
      if (cached) return cached;
    }
    const groups = new Map();
    const questions = Array.isArray(pack?.questions) ? pack.questions : [];
    questions.forEach(question => {
      const labels = labelsFor(pack, question);
      const id = groupId(labels);
      let group = groups.get(id);
      if (!group) {
        group = { id, legacyId: legacyGroupId(labels), labels: Object.freeze({ ...labels }), count: 0, questionIds: [] };
        groups.set(id, group);
      }
      group.count += 1;
      if (question?.id !== undefined && question?.id !== null) group.questionIds.push(String(question.id));
    });
    const result = Object.freeze(Array.from(groups.values()).map(group => Object.freeze({
      ...group,
      questionIds: Object.freeze(group.questionIds.slice())
    })));
    if (pack && typeof pack === 'object') groupCache.set(pack, result);
    return result;
  }

  function normalizeSelection(pack, selection) {
    const all = listGroups(pack).map(group => group.id);
    // Missing state means a new setup: every tag is enabled. [] deliberately
    // means no tags, so an accidental truthiness check cannot select all.
    if (selection === undefined || selection === null) return all;
    const candidate = Array.isArray(selection)
      ? selection
      : (Array.isArray(selection.selectedIds) ? selection.selectedIds : []);
    const groups = listGroups(pack);
    const known = new Set(all);
    const legacy = new Map();
    for (const group of groups) {
      const ids = legacy.get(group.legacyId) || [];
      ids.push(group.id);
      legacy.set(group.legacyId, ids);
    }
    const expanded = [];
    for (const id of candidate.map(String)) {
      const matches = legacy.get(id);
      if (matches) expanded.push(...matches);
      else expanded.push(id);
    }
    return Array.from(new Set(expanded)).filter(id => known.has(id));
  }

  function selectedGroupIds(pack, selection) {
    return new Set(normalizeSelection(pack, selection));
  }

  function groupForQuestion(pack, question) {
    const labels = labelsFor(pack, question);
    return Object.freeze({ id: groupId(labels), labels });
  }

  function matches(pack, question, selection) {
    return selectedGroupIds(pack, selection).has(groupForQuestion(pack, question).id);
  }

  function filterQuestions(pack, selection, questions) {
    const source = Array.isArray(questions) ? questions : (Array.isArray(pack?.questions) ? pack.questions : []);
    const selected = selectedGroupIds(pack, selection);
    return source.filter(question => selected.has(groupForQuestion(pack, question).id));
  }

  const api = Object.freeze({
    LANGUAGES,
    labelsFor,
    listGroups,
    normalizeSelection,
    selectedGroupIds,
    groupForQuestion,
    matches,
    filterQuestions
  });
  root.NeoCategoryFilter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);

;
/* Compact, self-contained finished-game snapshots that travel with saves. */
(function(root){
'use strict';
const SCHEMA_VERSION=1, MAX_JSON=4*1024*1024;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const clone=v=>JSON.parse(JSON.stringify(v));
const core=()=>root.NeoCore||(typeof module!=='undefined'&&module.exports?require('./core.js'):null);
const PlayerNames=(typeof module!=='undefined'&&module.exports)?require('./player-names.js'):root.NeoPlayerNames;
const Clock=(typeof module!=='undefined'&&module.exports)?require('./game-clock.js'):root.NeoGameClock;
function historyError(message){const err=new Error(message);err.code='saveResultsHistoryInvalid';err.params=Object.freeze({});return err;}
function validPlayerName(name,rulesVersion){
  if(typeof name!=='string'||!name.length) return false;
  if(rulesVersion>=4) return PlayerNames ? PlayerNames.normalize(name,true)===name : name.trim()===name&&name.length<=120;
  return name.length<=40;
}
function cleanHistory(list){return list.map(raw=>{const h=clone(raw);if(h&&h.voided){if(h.answerer===undefined)h.answerer=null;if(h.selected===undefined)h.selected=null;}return h;});}
function expectedPoints(pack,q){
  if(q.type==='choice')return q.level*100;
  return pack?.schemaVersion>=3?(q.level-4)*200:q.level*100;
}
function validTimes(game){
  if(game.startedAt!==undefined&&(typeof game.startedAt!=='string'||!Number.isFinite(Date.parse(game.startedAt))))return false;
  if(game.finishedAt!==undefined&&(typeof game.finishedAt!=='string'||!Number.isFinite(Date.parse(game.finishedAt))))return false;
  if(game.durationMs!==undefined&&(!Number.isFinite(game.durationMs)||game.durationMs<0))return false;
  if(Clock&&(game.finishedAt!==undefined||game.durationMs!==undefined)&&!Clock.validate(game,{strict:true}))return false;
  return true;
}
function snapshot(game,recordedAt=new Date().toISOString()) {
  const C=core();
  if(!isObject(game)||game.finished!==true||typeof game.id!=='string'||!game.id||!isObject(game.pack)||!Array.isArray(game.players)||game.players.length<2||game.players.length>8||!Array.isArray(game.history))throw historyError('A finished game is required');
  const variants=[];
  const variantIds=new Set();
  // Without a replacement, a voided tile stays on the board as well as in retired.
  for(const slot of [...(game.board||[]),...(game.retired||[])]){
    if(variantIds.has(slot.qid))continue;
    const base=game.pack.questions?.find(q=>q.id===slot.qid);if(!base)throw historyError('Finished game has an unknown question');
    const q=C.variant(base,slot.level);
    variants.push({id:q.id,level:q.level,type:q.type,points:q.points,...(q.type==='choice'?{options:[...q.options],correctOptionId:q.correctOptionId}:{})});
    variantIds.add(slot.qid);
  }
  if(!validTimes(game))throw historyError('Invalid game duration');
  const compact={rulesVersion:game.rulesVersion,id:game.id,startedAt:game.startedAt,finishedAt:game.finishedAt,durationMs:game.durationMs,finished:true,mode:game.mode,players:[...game.players],questionTarget:game.questionTarget||game.board?.length||0,history:cleanHistory(game.history),current:null,pack:{id:game.pack.id,version:game.pack.version,schemaVersion:game.pack.schemaVersion,title:clone(game.pack.title)},questionVariants:variants};
  const out={schemaVersion:SCHEMA_VERSION,id:game.id,recordedAt,game:compact};
  if(JSON.stringify(out).length>MAX_JSON)throw historyError('Results history record is too large');
  validateRecord(out);return out;
}
function validateRecord(raw){
  if(!isObject(raw)||raw.schemaVersion!==SCHEMA_VERSION||typeof raw.id!=='string'||raw.id.length<1||raw.id.length>160||typeof raw.recordedAt!=='string'||!Number.isFinite(Date.parse(raw.recordedAt))||!isObject(raw.game)||raw.game.finished!==true||typeof raw.game.id!=='string'||raw.game.id!==raw.id||!['together','buzz','turns'].includes(raw.game.mode)||!isObject(raw.game.pack)||typeof raw.game.pack.id!=='string'||typeof raw.game.pack.version!=='string'||!Number.isInteger(raw.game.pack.schemaVersion)||![1,2,3].includes(raw.game.pack.schemaVersion)||!isObject(raw.game.pack.title)||['en','zh-Hans','zh-Hant'].some(l=>typeof raw.game.pack.title[l]!=='string'||!raw.game.pack.title[l].trim())||!Number.isInteger(raw.game.questionTarget)||raw.game.questionTarget<1||!Array.isArray(raw.game.players)||raw.game.players.length<2||raw.game.players.length>8||!Array.isArray(raw.game.questionVariants)||raw.game.questionVariants.length<raw.game.questionTarget||!Array.isArray(raw.game.history)||raw.game.history.length>raw.game.questionVariants.length||raw.game.current!==null||JSON.stringify(raw).length>MAX_JSON)throw historyError('Invalid results history');
  if(!validTimes(raw.game))throw historyError('Invalid results history');
  const C=core(), variants=new Map();
  if(!C.SUPPORTED_RULES_VERSIONS.includes(raw.game.rulesVersion)) throw historyError('Invalid results history');
  const playerKeys=new Set();
  if(raw.game.players.some(n=>!validPlayerName(n,raw.game.rulesVersion)||(raw.game.rulesVersion>=5&&(playerKeys.has(String(n).normalize('NFC').trim().toLocaleLowerCase())||!playerKeys.add(String(n).normalize('NFC').trim().toLocaleLowerCase()))))) throw historyError('Invalid results history');
  if(raw.game.rulesVersion>=5&&raw.game.mode==='turns'&&raw.game.questionTarget%raw.game.players.length!==0) throw historyError('Invalid results history');
  for(const q of raw.game.questionVariants){
    if(!isObject(q)||typeof q.id!=='string'||!Number.isInteger(q.level)||q.level<1||q.level>8||!['choice','open'].includes(q.type)||q.points!==expectedPoints(raw.game.pack,q)||variants.has(q.id))throw historyError('Invalid results history');
    if(q.type==='choice'&&(!Array.isArray(q.options)||!q.options.length||typeof q.correctOptionId!=='string'||!q.options.includes(q.correctOptionId)))throw historyError('Invalid results history');
    variants.set(q.id,q);
  }
  const ids=new Set(),committedCount={value:0};
  for(const h of raw.game.history){
    if(!isObject(h)||typeof h.qid!=='string'||ids.has(h.qid)||!variants.has(h.qid)||typeof h.level!=='number'||typeof h.type!=='string'||typeof h.points!=='number'||typeof h.voided!=='boolean'||!Array.isArray(h.deltas)||h.deltas.length!==raw.game.players.length||!h.deltas.every(Number.isFinite)||!Array.isArray(h.judgments)||h.judgments.length!==raw.game.players.length||h.judgments.some(v=>v!==null&&typeof v!=='boolean'))throw historyError('Invalid results history');
    const q=variants.get(h.qid);if(h.level!==q.level||h.type!==q.type||h.points!==q.points||h.key!==`${raw.game.pack.id}::${h.qid}`)throw historyError('Invalid results history');
    if(h.answerer!==null&&(!Number.isInteger(h.answerer)||h.answerer<0||h.answerer>=raw.game.players.length))throw historyError('Invalid results history');
    if(h.selected!==null&&typeof h.selected!=='string')throw historyError('Invalid results history');
    if(q.type==='choice'&&h.selected!==null&&!q.options.includes(h.selected))throw historyError('Invalid results history');
    if(q.type==='open'&&h.selected!==null)throw historyError('Invalid results history');
    if(!h.voided){if(raw.game.rulesVersion>=5&&raw.game.mode==='turns'&&h.answerer!==committedCount.value%raw.game.players.length)throw historyError('Invalid results history');let expected;try{expected=C.scoreRecord(raw.game.mode,q,h,raw.game.players.length,raw.game.rulesVersion);}catch(_){throw historyError('Invalid results history');}if(expected.some((v,i)=>v!==h.deltas[i]))throw historyError('Invalid results history');committedCount.value++;}
    ids.add(h.qid);
  }
  return raw;
}
function normalize(value,{strict=true}={}) {
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value))throw historyError('Invalid results history');
 const ids=new Map(),out=[];
 for(const item of value){
   let copy;
   try{
     copy=clone(item);
     if(copy?.game?.history)copy.game.history=cleanHistory(copy.game.history);
     validateRecord(copy);
   }catch(_){if(strict)throw historyError('Invalid results history');continue;}
   if(ids.has(copy.id)){
     if(strict)throw historyError('Invalid results history');
     out[ids.get(copy.id)]=copy;
   }else{ids.set(copy.id,out.length);out.push(copy);}
 }
 return out;
}
function upsert(list,game,recordedAt=new Date().toISOString()) {const out=normalize(list),item=snapshot(game,recordedAt),index=out.findIndex(x=>x.id===item.id);if(index>=0)out[index]=item;else out.push(item);return out;}
function find(list,id){return normalize(list).find(x=>x.id===id)||null;}
const api={SCHEMA_VERSION,MAX_JSON,snapshot,normalize,upsert,find,validateRecord};root.NeoResultsHistory=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Shared atomic IndexedDB history storage. Consumers inject their own strict
 * normalizer so online and offline records retain their existing schemas. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NeoHistoryStorage = factory();
})(typeof self === 'object' ? self : globalThis, function () {
  'use strict';
  const DEFAULT_DB = 'quizparty.history.v6';
  const DEFAULT_ERROR = 'HISTORY_STORAGE_FAILED';
  function failure(code, cause) { return Object.assign(new Error('History storage failed'), {code, cause}); }
  function create({indexedDB, databaseName=DEFAULT_DB, normalize, errorCode=DEFAULT_ERROR, openTimeoutMs}={}) {
    if (typeof normalize !== 'function') throw new TypeError('A history normalizer is required');
    const idb = indexedDB || globalThis.indexedDB;
    let openPromise = null;
    function open() {
      if (openPromise) return openPromise;
      openPromise = new Promise((resolve, reject) => {
        let settled=false, request, timer;
        const fail = cause => { if (settled) return; settled=true; if(timer) clearTimeout(timer); reject(failure(errorCode,cause)); };
        try { if(!idb?.open) throw new Error('IndexedDB unavailable'); request=idb.open(databaseName,1); }
        catch(error){ fail(error); return; }
        const closeLate = () => { try { request?.result?.close?.(); } catch {} };
        if (Number.isFinite(openTimeoutMs) && openTimeoutMs>0) timer=setTimeout(()=>{closeLate();fail(new Error('IndexedDB open timed out'));},openTimeoutMs);
        request.onupgradeneeded=()=>{try{const db=request.result;if(!db.objectStoreNames.contains('records'))db.createObjectStore('records',{keyPath:'id'});if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta');}catch(error){try{request.transaction.abort();}catch{} fail(error);}};
        request.onerror=()=>fail(request.error);
        request.onblocked=()=>fail(new Error('Database blocked'));
        request.onsuccess=()=>{if(settled){closeLate();return;}settled=true;if(timer)clearTimeout(timer);resolve(request.result);};
      }).finally(()=>{openPromise=null;});
      return openPromise;
    }
    async function operation(mode, work) {
      const db=await open();
      try { return await new Promise((resolve,reject)=>{let tx,result,settled=false;const fail=error=>{if(settled)return;settled=true;try{tx?.abort();}catch{}reject(failure(errorCode,error));};const guard=fn=>(...args)=>{try{fn(...args);}catch(error){fail(error);}};try{tx=db.transaction(['records','meta'],mode);tx.oncomplete=()=>{if(!settled){settled=true;resolve(result);}};tx.onerror=()=>fail(tx.error);tx.onabort=()=>fail(tx.error);work(tx.objectStore('records'),tx.objectStore('meta'),value=>{result=value;},guard);}catch(error){fail(error);}});}
      finally { db.close(); }
    }
    function validate(records,strict){try{return normalize(records,{strict});}catch(error){throw failure(errorCode,error);}}
    async function read(){const values=await operation('readonly',(records,_meta,set,guard)=>{const req=records.getAll();req.onsuccess=guard(()=>set(req.result||[]));});return normalize(values,{strict:false});}
    async function merge(records){const clean=validate(records,true);await operation('readwrite',(store)=>{for(const record of clean)store.put(record);});return read();}
    async function addMissing(records){const clean=validate(records,true);await operation('readwrite',(store,_meta,_set,guard)=>{for(const record of clean){const req=store.get(record.id);req.onsuccess=guard(()=>{if(req.result===undefined)store.put(record);});}});return read();}
    async function migrate(records){const clean=validate(records,false);await operation('readwrite',(store,meta,_set,guard)=>{const req=meta.get('migrated');req.onsuccess=guard(()=>{if(req.result===true)return;for(const record of clean){const existing=store.get(record.id);existing.onsuccess=guard(()=>{if(existing.result===undefined)store.put(record);});}meta.put(true,'migrated');});});return read();}
    return Object.freeze({read,merge,migrate,addMissing,dbName:databaseName,errorCode});
  }
  return {create,DEFAULT_DB,DEFAULT_ERROR};
});

;
/* Portable and versioned saves. No filesystem permissions or server APIs. */
(function (root) {
'use strict';
const SAVE_VERSION=2, READER_VERSION=7, APP_VERSION=(typeof module!=='undefined'&&module.exports)?require('../package.json').version:root.NEO_APP_VERSION;
const ResultsHistory=(typeof module!=='undefined'&&module.exports)?require('./results-history.js'):root.NeoResultsHistory;
const PlayerNames=(typeof module!=='undefined'&&module.exports)?require('./player-names.js'):root.NeoPlayerNames;
const Clock=(typeof module!=='undefined'&&module.exports)?require('./game-clock.js'):root.NeoGameClock;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const HIDDEN_ID=/^[A-Za-z0-9._-]{1,120}$/;
const HIDDEN_LANGUAGES=['en','zh-Hans','zh-Hant'];
function archiveError(code,message,params={}) {
 const err=new Error(message);err.code=code;err.params=Object.freeze({...params});return err;
}
function ordered(v) {
  if (Array.isArray(v)) return '['+v.map(ordered).join(',')+']';
  if (isObject(v)) return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+ordered(v[k])).join(',')+'}';
  return JSON.stringify(v);
}
/* Fast stable 64-bit (two distinct 32-bit FNV passes), not a security signature. */
function fingerprint(pack) {
  const s=ordered(pack);let a=2166136261,b=0x811c9dc7;
  for(let i=0;i<s.length;i++) {const n=s.charCodeAt(i);a=Math.imul((a^n),16777619);b=Math.imul((b^n),2246822519);}
  return [a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('')+'-'+s.length;
}
function validPlayerName(name,rulesVersion) {
 if(typeof name!=='string'||!name.length) return false;
 if(rulesVersion>=4) return PlayerNames ? PlayerNames.normalize(name,true)===name : name.trim()===name&&name.length<=120;
 return name.length<=40;
}
function exportSave({game,lang,prefs,hidden,activePack,setup,resultsHistory=[]}) {
 if(!game||!isObject(game.pack)) throw archiveError('saveIncomplete','No current game');
 const {pack,...round}=game;
 // Preserve legacy V1 rounds whose frozen board predates the V2 12-question step.
 const legacyRound=round.rulesVersion<5&&Number.isInteger(round.questionTarget)&&round.questionTarget>0&&round.questionTarget===round.board?.length&&round.questionTarget%12!==0;
 const history=ResultsHistory?ResultsHistory.normalize(resultsHistory,{strict:true}):[];
 const historyNeedsV6=history.some(item=>item?.game?.rulesVersion>=4);
 const historyNeedsV7=history.some(item=>item?.game?.rulesVersion>=5||item?.game?.questionVariants?.length>item?.game?.questionTarget);
 const minReaderVersion=Math.max(pack.schemaVersion>=3?5:(history.length?4:(legacyRound?1:(round.rulesVersion>=3?3:2))),round.rulesVersion>=5||round.retired?.length||historyNeedsV7?7:round.rulesVersion>=4||historyNeedsV6?6:0);
 const questionPack={id:pack.id,version:pack.version,schemaVersion:pack.schemaVersion,fingerprint:fingerprint(pack)};
 const used=new Set((round.board||[]).map(tile=>tile.qid));
 const refs=(pack.questions||[]).filter(q=>q.media&&used.has(q.id)).map(q=>({qid:q.id,kind:q.media.kind,sha256:q.media.sha256}));
 if(refs.length){
   questionPack.media=refs;
   questionPack.mediaBanks=pack.mediaBanks||[{id:pack.id,title:pack.title,version:pack.version,fingerprint:questionPack.fingerprint}];
 }
 return {kind:'partyquiz-save',saveSchemaVersion:legacyRound?1:SAVE_VERSION,minReaderVersion,writerAppVersion:APP_VERSION,exportedAt:new Date().toISOString(),questionPack,state:{lang,prefs,hidden,activePack,setup,game:round,resultsHistory:history}};
}
function normalizeHidden(value, strict=false) {
 const fail=()=>{throw archiveError(strict?'saveHiddenRecordsInvalid':'invalidHidden','Invalid hidden question records');};
 if(!isObject(value)) {if(strict)fail();return {};}
 const out=Object.create(null), now=()=>new Date().toISOString();
 const dictionary=(raw,name)=>{
   if(raw===undefined)return undefined;
   if(!isObject(raw)) {if(strict)fail();return undefined;}
   const clean=Object.create(null);
   for(const [language,text] of Object.entries(raw)) {
     if(!HIDDEN_LANGUAGES.includes(language)||typeof text!=='string'||text.length>12000) {if(strict)fail();continue;}
     clean[language]=text;
   }
   return clean;
 };
 for(const [key,raw] of Object.entries(value)) {
   if(!isObject(raw)||typeof raw.packId!=='string'||typeof raw.questionId!=='string'||!HIDDEN_ID.test(raw.packId)||!HIDDEN_ID.test(raw.questionId)||key!==`${raw.packId}::${raw.questionId}`) {if(strict)fail();continue;}
   const record={packId:raw.packId,questionId:raw.questionId};
   for(const name of ['hiddenAt','deletedAt']) {
     if(raw[name]===undefined)continue;
     if(typeof raw[name]!=='string'||raw[name].length>80) {if(strict)fail();continue;}
     record[name]=raw[name];
   }
   record.hiddenAt=record.hiddenAt||record.deletedAt||now();
   const packTitle=dictionary(raw.packTitle,'packTitle'),prompts=dictionary(raw.prompts,'prompts');
   if(packTitle!==undefined)record.packTitle=packTitle;
   if(prompts!==undefined)record.prompts=prompts;
   out[key]=record;
 }
 return out;
}
function inspectSave(doc,packs,core) {
 if(!isObject(doc)||doc.kind!=='partyquiz-save') throw archiveError('saveNotRecognized','Not a PARTY QUIZ save JSON');
 if(!Number.isInteger(doc.saveSchemaVersion)||doc.saveSchemaVersion<1) throw archiveError('saveFormatInvalid','Invalid save format');
 const minReader=doc.minReaderVersion===undefined?1:doc.minReaderVersion;
 if(!Number.isInteger(minReader)||minReader<1) throw archiveError('saveFormatInvalid','Invalid save format');
 if(doc.saveSchemaVersion>SAVE_VERSION||minReader>READER_VERSION) throw archiveError('saveRequiresUpdate','Save requires a newer game version');
 // Future schema versions must explicitly migrate older saves here.
 if(![1,2].includes(doc.saveSchemaVersion)) throw archiveError('saveRequiresUpdate','No compatible save migrator');
 if(!isObject(doc.questionPack)||!isObject(doc.state)||!isObject(doc.state.game))throw archiveError('saveIncomplete','Incomplete save');
 const identity=doc.questionPack;
 if(!Object.prototype.hasOwnProperty.call(identity,'id')||!Object.prototype.hasOwnProperty.call(identity,'version')||!Object.prototype.hasOwnProperty.call(identity,'schemaVersion')||!Object.prototype.hasOwnProperty.call(identity,'fingerprint')||identity.id==null||identity.version==null||identity.schemaVersion==null||identity.fingerprint==null)throw archiveError('saveIncomplete','Incomplete save');
 if(typeof identity.id!=='string'||!identity.id.trim()||typeof identity.version!=='string'||!identity.version.trim()||!Number.isInteger(identity.schemaVersion)||identity.schemaVersion<1||typeof identity.fingerprint!=='string'||!/^[0-9a-f]{16}-\d+$/.test(identity.fingerprint))throw archiveError('saveFormatInvalid','Invalid save format');
 const candidates=Array.isArray(packs)?packs.filter(p=>isObject(p)&&p.id===identity.id):[];
 if(!candidates.length) throw archiveError('savePackMissing','Required question pack is not installed: '+identity.id,{packId:identity.id});
 const versionMatches=candidates.filter(p=>p.version===identity.version);
 if(!versionMatches.length){const installedVersions=[...new Set(candidates.map(p=>String(p.version)))];throw archiveError('savePackVersionMismatch','Question pack version does not match. Save expects '+identity.version,{packId:identity.id,expectedVersion:identity.version,installedVersion:installedVersions.join(', '),installedVersions});}
 const schemaMatches=versionMatches.filter(p=>p.schemaVersion===identity.schemaVersion);
 if(!schemaMatches.length)throw archiveError('savePackSchemaMismatch','Question pack schema does not match',{packId:identity.id,expectedSchemaVersion:identity.schemaVersion,installedSchemaVersions:versionMatches.map(p=>p.schemaVersion)});
 const pack=schemaMatches.find(p=>fingerprint(p)===identity.fingerprint);
 if(!pack)throw archiveError('savePackContentMismatch','Question pack content differs from this save, even though the version string matches',{packId:identity.id,expectedFingerprint:identity.fingerprint});
 const g=JSON.parse(JSON.stringify(doc.state.game));g.pack=JSON.parse(JSON.stringify(pack));
 if(Clock&&!Clock.validate(g))throw archiveError('saveRoundStateInvalid','Invalid game timestamps');
 // Migrate v1 saves that used the whole allocated board without a round target.
  if(doc.saveSchemaVersion===1 && g.questionTarget===undefined)g.questionTarget=g.board?.length;
  if(doc.saveSchemaVersion===1 && g.rulesVersion>=5)throw archiveError('saveRoundCountInvalid','Current rules require save schema 2');
 if(doc.saveSchemaVersion===2 && (!Number.isInteger(g.questionTarget)||g.questionTarget<1||g.questionTarget!==g.board?.length||(g.rulesVersion<5&&(g.questionTarget<12||g.questionTarget%12!==0))))throw archiveError('saveRoundCountInvalid','Invalid round question count');
  const playerKeys=new Set();
  if(!core.SUPPORTED_RULES_VERSIONS.includes(g.rulesVersion)||!core.MODES.includes(g.mode)||!Array.isArray(g.players)||g.players.length<2||g.players.length>8||g.players.some(n=>!validPlayerName(n,g.rulesVersion)||(g.rulesVersion>=5&&(playerKeys.has(String(n).normalize('NFC').trim().toLocaleLowerCase())||!playerKeys.add(String(n).normalize('NFC').trim().toLocaleLowerCase()))))||!Array.isArray(g.history)||typeof g.finished!=='boolean'||(g.current!==null&&!isObject(g.current))||!core.validBoard(g))throw archiveError('saveRoundStateInvalid','Invalid round state');
 const variants=new Map([...g.board,...(g.retired||[])].map(s=>[s.qid,core.variant(g.pack.questions.find(q=>q.id===s.qid),s.level)]));
 const historyIds=new Set(),committedHistoryIds=new Set();
 for(const h of g.history){
   if(!isObject(h)) throw archiveError('saveScoringHistoryInvalid','Invalid scoring history');
   const q=variants.get(h?.qid);
   if(!q||historyIds.has(h.qid)||h.level!==q.level||h.type!==q.type||h.points!==q.points||typeof h.voided!=='boolean'||h.key!==core.key(pack.id,q.id)||!Array.isArray(h.deltas)||h.deltas.length!==g.players.length||!h.deltas.every(Number.isFinite)||!g.seen.includes(q.id))throw archiveError('saveScoringHistoryInvalid','Invalid scoring history');
   const collective=core.isCollective(g.mode,q), legacyVoidedAnswerer=(h.voided&&h.answerer===undefined), legacyVoidedSelection=(h.voided&&h.selected===undefined);
   const pass=h.pass===true;
   const answererValid=legacyVoidedAnswerer||(h.answerer===null||(Number.isInteger(h.answerer)&&h.answerer>=0&&h.answerer<g.players.length));
   const selectedValid=legacyVoidedSelection||(h.selected===null||(q.type==='choice'&&typeof h.selected==='string'&&q.options.includes(h.selected)));
   if(!answererValid||(!legacyVoidedAnswerer&&!pass&&!collective&&h.answerer===null)||(!legacyVoidedAnswerer&&collective&&h.answerer!==null)||!selectedValid||(!legacyVoidedSelection&&q.type==='open'&&h.selected!==null))throw archiveError('saveScoringHistoryInvalid','Invalid scoring history');
    if(g.rulesVersion>=3&&g.mode==='turns'&&!h.voided&&h.answerer!==committedHistoryIds.size%g.players.length)throw archiveError('saveTurnOrderInvalid','Invalid turn order');
   historyIds.add(h.qid);
   if(!Array.isArray(h.judgments)||h.judgments.length!==g.players.length||h.judgments.some(v=>v!==null&&typeof v!=='boolean')||(!pass&&!h.voided&&collective&&h.judgments.some(v=>v===null)))throw archiveError('saveJudgmentsInvalid','Invalid adjudication record');
   if(!h.voided){
      committedHistoryIds.add(h.qid);
       let expected;
       try{expected=core.scoreRecord(g.mode,q,h,g.players.length,g.rulesVersion)}catch(_){throw archiveError('saveScoreIncomplete','Incomplete score record');}
      if(expected.some((x,i)=>x!==h.deltas[i]))throw archiveError('saveScoreMismatch','Score verification failed');
   }
 }
 if(g.finishAfterRound!=null){
   const target=g.finishAfterRound, played=g.history.filter(r=>!r.voided).length;
   if(g.mode!=='turns'||g.finished||!Number.isInteger(target)||target%g.players.length||
      target<played||target>g.questionTarget||target-played>g.players.length||
      (target===played&&g.current?.phase!=='scored'))throw archiveError('saveRoundStateInvalid','Invalid round finish target');
 }
 if(g.current){
   const c=g.current,q=variants.get(c.qid);
   const collective=q&&core.isCollective(g.mode,q),choice=q?.type==='choice';
   const activePass=c.pass===true;
   const answererValid=c.answerer===null||(Number.isInteger(c.answerer)&&c.answerer>=0&&c.answerer<g.players.length);
   const selectedValid=c.selected===null||(choice&&typeof c.selected==='string'&&q.options.includes(c.selected));
   const turnAnswerer=g.rulesVersion>=3&&g.mode==='turns'&&c.phase!=='scored' ? core.currentPlayer(g) : null;
   if(!q||!g.seen.includes(c.qid)||c.level!==q.level||!['answer','judge','scored'].includes(c.phase)||!Array.isArray(c.judgments)||c.judgments.length!==g.players.length||c.judgments.some(v=>v!==null&&typeof v!=='boolean')||!answererValid||!selectedValid||(!activePass&&!collective&&c.phase!=='answer'&&c.answerer===null)||(collective&&c.answerer!==null)||(collective&&c.selected!==null)||(q.type==='open'&&c.selected!==null)||(!activePass&&!collective&&choice&&c.phase!=='answer'&&c.selected===null)||(turnAnswerer!==null&&c.phase!=='scored'&&!activePass&&c.answerer!==turnAnswerer))throw archiveError('saveActiveQuestionInvalid','Invalid active question');
   if(c.phase==='scored'){
     if(!committedHistoryIds.has(c.qid))throw archiveError('saveCommittedScoreMissing','Missing committed score');
     const committed=g.history.find(h=>h.qid===c.qid&&!h.voided);
     if(!committed||committed.judgments.some((v,i)=>v!==c.judgments[i]))throw archiveError('saveActiveScoreMismatch','Active score does not match history');
     if(g.mode==='turns'){
       const latest=historyLastCommitted(g.history);
       if(!latest||latest.qid!==c.qid)throw archiveError('saveActiveScoreMismatch','Active turn score is not the latest committed score');
     }
   }
   if(g.mode==='turns'&&c.phase==='judge'&&g.history.some(h=>h.qid===c.qid&&!h.voided)){
     throw archiveError('saveActiveQuestionInvalid','A turn question cannot be judged again after it has been scored');
   }
 }
 let hidden;try{hidden=normalizeHidden(doc.state.hidden,true);}catch(err){if(err.code==='saveHiddenRecordsInvalid')throw err;throw archiveError('saveHiddenRecordsInvalid',err.message);}
 const resultsHistory=ResultsHistory?ResultsHistory.normalize(doc.state.resultsHistory,{strict:true}):[];
 return {game:g,lang:core.LANGUAGES.includes(doc.state.lang)?doc.state.lang:'zh-Hans',prefs:isObject(doc.state.prefs)?doc.state.prefs:{},hidden,activePack:pack.id,setup:isObject(doc.state.setup)?doc.state.setup:null,resultsHistory};
}
function historyLastCommitted(history){
 for(let i=history.length-1;i>=0;i--)if(!history[i].voided)return history[i];
 return null;
}
const api={SAVE_VERSION,READER_VERSION,APP_VERSION,fingerprint,exportSave,normalizeHidden,inspectSave};
root.NeoArchive=api;
if(typeof module!=='undefined'&&module.exports) module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Compatibility registry for the previous official builtin only.
 * This is deliberately lookup-only: callers keep the returned pack out of
 * the selectable library and use it only to restore an older round. */
(function (root) {
  'use strict';
  const OLD_ID = 'official-v14';
  const OLD_VERSION = 'v14.0.0';
  const OLD_FINGERPRINT = '2559e5acf900e8f6-10812718';
  const OLD_QUESTION_COUNT = 6140;
  const OLD_TITLE = Object.freeze({en:'Official Question Bank V14','zh-Hans':'官方题库 V14','zh-Hant':'官方題庫 V14'});
  const OLD_DESCRIPTION = Object.freeze({en:'Reviewed multilingual question bank V14.','zh-Hans':'经过审阅的三语 V14 题库。','zh-Hant':'經過審閱的三語 V14 題庫。'});
  function object(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
  function fromCurrent(current, Archive){
    if(!object(current)||current.id!==OLD_ID||!Array.isArray(current.questions)||current.questions.length<OLD_QUESTION_COUNT||!Archive||typeof Archive.fingerprint!=='function')return null;
    const pack={schemaVersion:current.schemaVersion,id:OLD_ID,version:OLD_VERSION,title:{...OLD_TITLE},description:{...OLD_DESCRIPTION},locales:Array.isArray(current.locales)?[...current.locales]:[],categories:Array.isArray(current.categories)?current.categories:[],questions:current.questions.slice(0,OLD_QUESTION_COUNT)};
    return Archive.fingerprint(pack)===OLD_FINGERPRINT?pack:null;
  }
  function list(currentPacks, Archive){
    const current=Array.isArray(currentPacks)?currentPacks.find(p=>p&&p.id===OLD_ID&&p.version!=='v14.0.0'):currentPacks;
    const old=fromCurrent(current,Archive);return old?[old]:[];
  }
  const api=Object.freeze({OLD_ID,OLD_VERSION,OLD_FINGERPRINT,OLD_QUESTION_COUNT,fromCurrent,list});
  root.NeoHistoricalBuiltin=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Offline desktop question-bank composition.  Deliberately dependency-light so
 * the same implementation can run in the renderer and in node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NeoBankLibrary = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LANGUAGES = ['en', 'zh-Hans', 'zh-Hant'];
  const ID = /^[A-Za-z0-9._-]{1,120}$/;
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const ordered = value => Array.isArray(value) ? '[' + value.map(ordered).join(',') + ']' : object(value) ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + ordered(value[k])).join(',') + '}' : JSON.stringify(value);
  function hash(text) { let a = 2166136261, b = 0x811c9dc7; for (let i = 0; i < text.length; i++) { const n = text.charCodeAt(i); a = Math.imul(a ^ n, 16777619); b = Math.imul(b ^ n, 2246822519); } return (a >>> 0).toString(16).padStart(8, '0') + '-' + (b >>> 0).toString(16).padStart(8, '0'); }
  function fingerprint(pack, Archive) { return Archive?.fingerprint ? Archive.fingerprint(pack) : hash(ordered(pack)); }
  function namespaced(entryId, original, kind) {
    const raw = String(original || 'item');
    const prefix = 'local-' + hash(String(entryId) + ':' + kind + ':' + raw) + '-';
    const readable = raw.replace(/[^A-Za-z0-9._-]/g, '-');
    return (prefix + readable).slice(0, 120);
  }
  function sanitizeProvenance(value) {
    if (Array.isArray(value)) return value.map(sanitizeProvenance);
    if (!object(value)) return value;
    const out = {};
    Object.keys(value).forEach(key => {
      if (/^(?:path|filePath|absolutePath|sourcePath|localPath)$/i.test(key)) return;
      out[key] = sanitizeProvenance(value[key]);
    });
    return out;
  }
  function localPack(entry, Archive) {
    const source = clone(entry.pack), categoryMap = new Map();
    source.id = namespaced(entry.id, source.id, 'pack');
    source.categories = (source.categories || []).map(category => {
      const id = namespaced(entry.id, category.id, 'category'); categoryMap.set(category.id, id);
      return {...category, id};
    });
    source.questions = (source.questions || []).map(question => {
      const q = {...question, id: namespaced(entry.id, question.id, 'question'), originalId: question.originalId || question.id, categoryId: categoryMap.get(question.categoryId) || namespaced(entry.id, question.categoryId, 'category')};
      if (q.provenance) q.provenance = sanitizeProvenance(q.provenance);
      return q;
    });
    return source;
  }
  function title() { return {en: 'Default + Local question bank', 'zh-Hans': '默认 + 本地题库', 'zh-Hant': '預設 + 本地題庫'}; }
  function localTitle() { return {en: 'Local question bank', 'zh-Hans': '本地题库', 'zh-Hant': '本地題庫'}; }
  // A snapshot already contains the composed IDs. ZIP paths can differ from
  // the original ones when two banks use the same filename for different data.
  function unpackSnapshot(pack, Core, Archive) {
    const marker = pack.__quizPartyMediaExport;
    if (!object(marker) || !Array.isArray(marker.paths)) return null;
    const clean = clone(pack);
    delete clean.__quizPartyMediaExport;
    for (const item of marker.paths) {
      if (!Array.isArray(item) || item.length !== 2) return null;
      const [i, path] = item;
      const m = Number.isInteger(i) && clean.questions[i]?.media;
      if (!m || typeof path !== 'string') return null;
      m.path = path;
    }
    if (fingerprint(clean, Archive) !== marker.fingerprint || Core.validatePack(clean).length) return null;
    return clean;
  }
  async function exportMedia(pack, assets, Media, Core, Archive) {
    const snapshot = clone(pack), byHash = new Map(), paths = [];
    for (const [i, q] of snapshot.questions.entries()) {
      const m = q.media;
      if (!m) continue;
      const data = assets.get(m.sha256);
      if (!data) return null;
      if (!byHash.has(m.sha256)) {
        const path = 'media/' + m.sha256 + '.' + m.path.split('.').pop().toLowerCase();
        byHash.set(m.sha256, {path, data});
      }
      const path = byHash.get(m.sha256).path;
      if (path !== m.path) paths.push([i, m.path]);
      m.path = path;
    }
    snapshot.__quizPartyMediaExport = {fingerprint: fingerprint(pack, Archive), paths};
    const bytes = Media.writePackage(snapshot, [...byHash.values()]);
    const checked = await Media.readPackage(bytes, Core);
    if (!unpackSnapshot(checked.pack, Core, Archive)) throw Error('Invalid media snapshot');
    return bytes;
  }
  function compose(builtins, library, Core, Archive) {
    const sources = Array.isArray(builtins) ? builtins.filter(Boolean) : [];
    const defaultPack = sources[0] || null;
    const mode = library?.mode === 'replace' ? 'replace' : 'merge';
    const entries = Array.isArray(library?.entries) ? library.entries : [];
    let base = mode === 'merge' ? defaultPack : null;
    const seen = new Set(), loaded = [];
    const issues = [];
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || !ID.test(entry.id)) { issues.push({id: entry?.id, code: 'entryId'}); continue; }
      if (entry.status !== 'loaded' || !entry.pack) { if (entry?.error) issues.push({id: entry.id, ...entry.error}); continue; }
      let pack = entry.pack;
      if (Array.isArray(pack.questions) && pack.questions.length > 50000) { issues.push({id: entry.id, code: 'questionLimit'}); continue; }
      if (pack.schemaVersion !== 3 || (Core?.validatePack && Core.validatePack(pack).length)) { issues.push({id: entry.id, code: 'invalid'}); continue; }
      const snapshot = pack.__quizPartyMediaExport !== undefined;
      if (snapshot) {
        pack = unpackSnapshot(pack, Core, Archive);
        if (!pack) { issues.push({id: entry.id, code: 'invalidExportMarker'}); continue; }
      }
      if (base && !seen.size) seen.add(fingerprint(base, Archive));
      const fp = fingerprint(pack, Archive); if (seen.has(fp)) continue; seen.add(fp);
      loaded.push({entry, pack, snapshot});
    }
    if (base && loaded.some(x => x.snapshot)) {
      for (const item of loaded.filter(x => x.snapshot)) {
        const {categories, questions} = item.pack;
        const n = base.questions.length, k = base.categories.length;
        if (questions.length >= n && ordered(questions.slice(0,n)) === ordered(base.questions) &&
            ordered(categories.slice(0,k)) === ordered(base.categories)) {
          item.includesBase = true;
          if (loaded.length > 1) item.pack = {...item.pack, questions:questions.slice(n), categories:categories.slice(k)};
        }
      }
    }
    const only = loaded.length === 1 && loaded[0];
    if (only?.snapshot && (!base || only.includesBase)) {
      return {pack:only.pack, loadedCount:only.pack.questions.length - (base?.questions.length || 0), issues};
    }
    if (!base && !loaded.length) {
      base = defaultPack;
      if (base) issues.push({code: 'replaceEmptyFallback'});
    }
    if (!loaded.length && defaultPack) return {pack: clone(defaultPack), loadedCount: 0, issues};
    const categories = [], questions = [], sourcePacks = [];
    if (base) { categories.push(...clone(base.categories || [])); questions.push(...clone(base.questions || [])); sourcePacks.push(base); }
    for (const item of loaded) {
      // Media banks must retain their question IDs when the same ZIP is moved
      // or restored on a different device. A registry entry ID can be path-based.
      const hasMedia=item.pack.questions.some(q=>q.media);
      const transformed = localPack(hasMedia?{pack:item.pack,id:fingerprint(item.pack,Archive)}:item.entry, Archive);
      categories.push(...transformed.categories);
      questions.push(...transformed.questions);
      sourcePacks.push(transformed);
    }
    if (questions.length > 50000) {
      issues.push({code: 'questionLimit', message: 'Merged question limit is 50,000.'});
      return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    }
    const estimatedBytes = (value => { try { return typeof TextEncoder === 'function' ? new TextEncoder().encode(JSON.stringify(value)).length : JSON.stringify(value).length * 2; } catch (_) { return Number.MAX_SAFE_INTEGER; } })(sourcePacks) + questions.length * 256 + categories.length * 128 + 4096;
    if (estimatedBytes > 64 * 1024 * 1024) {
      issues.push({code: 'desktopSizeLimit', message: 'The active desktop bank exceeds 64 MiB.'});
      return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    }
    const categoryIds = new Set(), questionIds = new Set();
    for (const category of categories) { if (!ID.test(category.id) || categoryIds.has(category.id)) issues.push({code: 'categoryCollision', id: category.id}); categoryIds.add(category.id); }
    for (const question of questions) { if (!ID.test(question.id) || questionIds.has(question.id) || !categoryIds.has(question.categoryId)) issues.push({code: 'questionCollision', id: question.id}); questionIds.add(question.id); }
    if (issues.some(issue => /Collision|entryId/.test(issue.code || ''))) return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    if (!sourcePacks.length) return {pack: null, loadedCount: 0, issues: issues.concat({code: 'noBank'} )};
    const isLocalOnly = !base;
    const pack = clone(sourcePacks[0]);
    const mediaBanks=loaded.filter(x=>x.pack.questions.some(q=>q.media)).map(({pack})=>({
      id:pack.id,title:pack.title,version:pack.version,fingerprint:fingerprint(pack,Archive)
    }));
    if(mediaBanks.length)pack.mediaBanks=mediaBanks;
    else delete pack.mediaBanks;
    pack.id = defaultPack ? defaultPack.id : 'local-bank';
    pack.title = base && loaded.length ? title() : (isLocalOnly ? localTitle() : clone(base.title));
    pack.categories = categories;
    pack.questions = questions;
    pack.version = 'desktop-' + hash(sourcePacks.map(p => fingerprint(p, Archive)).join('|'));
    pack.description = base && loaded.length ? {en: 'Default and local question banks.', 'zh-Hans': '默认题库与本地题库。', 'zh-Hant': '預設題庫與本地題庫。'} : clone(pack.description);
    if (Core?.validatePack) {
      const validation = Core.validatePack(pack);
      if (validation.length) return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues: issues.concat(validation.map(error => ({code: 'invalidComposite', error})))} : {pack: null, loadedCount: 0, issues: issues.concat(validation.map(error => ({code: 'invalidComposite', error})))};
    }
    return {pack, loadedCount: loaded.reduce((n, x) => n + (x.pack.questions || []).length, 0), issues};
  }
  return {compose, namespaced, fingerprint, exportMedia};
});

;
/* ZIP entries are validated in memory. Nothing is extracted to the filesystem. */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NeoMediaPack = factory();
})(globalThis, () => {
  'use strict';
  const MiB = 1024 * 1024, MAX_MEDIA_TOTAL = 256 * MiB, MAX_PACKAGE_BYTES = 322 * MiB;
  const types = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', mp4:'video/mp4',
    wav:'audio/wav', flac:'audio/flac', mp3:'audio/mpeg' };
  const ext = path => path.split('.').pop().toLowerCase();
  const mime = (kind,path) => types[ext(path)] || '';
  const decoder = new TextDecoder('utf-8', {fatal:true});
  const encoder = new TextEncoder();
  function check(ok,code='invalid-package',path='') {
    if(!ok)throw Object.assign(new Error(code+(path?' · '+path:'')),{code,path});
  }
  const bytesOf = data => data instanceof Uint8Array ? data : new Uint8Array(data);
  const u16 = (a,i) => a[i] | a[i+1]<<8;
  const u32 = (a,i) => (u16(a,i) | u16(a,i+2)<<16)>>>0;
  const crcTable = Uint32Array.from({length:256},(_,i)=>{
    for(let k=0;k<8;k++)i=(i>>>1)^(i&1?0xedb88320:0);
    return i>>>0;
  });
  function crc32(data) {
    let n=0xffffffff;
    for(let i=0;i<data.length;i++) n=(n>>>8)^crcTable[(n^data[i])&255];
    return (n^0xffffffff)>>>0;
  }
  async function sha256(bytes) {
    const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function maxSize(path) {
    if(path==='bank.json')return 64*MiB;
    if(path==='manifest.json')return MiB;
    const type=types[ext(path)];
    check(path.startsWith('media/') && typeof type==='string','media-extension',path);
    return (type.startsWith('image/')?5:20)*MiB;
  }
  function validPath(path) {
    return path.length<=512 && !/[\\\x00-\x1f:*?"<>|]/.test(path)
      && !path.split('/').some(part=>!part||part==='.'||part==='..'||/[ .]$/.test(part));
  }
  function directory(input) {
    const a=bytesOf(input);
    check(a.length>=22 && a.length<=MAX_PACKAGE_BYTES,'package-size');
    let end=a.length-22;
    const lo=Math.max(0,a.length-65557);
    while(end>=lo&&(u32(a,end)!==0x06054b50||end+22+u16(a,end+20)!==a.length))end--;
    check(end>=lo&&!u32(a,end+4));
    const count=u16(a,end+10),start=u32(a,end+16);
    check(count===u16(a,end+8)&&count<65535&&start+u32(a,end+12)===end);
    let pos=start,total=0;
    const entries=[],seen=new Set();
    for(let i=0;i<count;i++) {
      check(pos+46<=end && u32(a,pos)===0x02014b50);
      const flags=u16(a,pos+8),method=u16(a,pos+10),crc=u32(a,pos+16);
      const size=u32(a,pos+24),compressed=u32(a,pos+20),off=u32(a,pos+42),len=u16(a,pos+28);
      const name=decoder.decode(a.subarray(pos+46,pos+46+len));
      const directory=name.endsWith('/'),path=directory?name.slice(0,-1):name;
      check(!(flags&1) && (method===0||method===8) && (u16(a,pos+40)&0xf000)!==0xa000);
      pos+=46+len+u16(a,pos+30)+u16(a,pos+32);
      const identity=path.normalize('NFC').toLowerCase();
      check(pos<=end&&validPath(path)&&!seen.has(identity),'media-path',path);
      seen.add(identity);
      check(off+30<=start && u32(a,off)===0x04034b50 && u16(a,off+8)===method && !(u16(a,off+6)&1));
      const dataStart=off+30+len+u16(a,off+28);
      check(u16(a,off+26)===len && dataStart+compressed<=start &&
        decoder.decode(a.subarray(off+30,off+30+len))===name);
      if(directory){check(!size&&(path==='media'||path.startsWith('media/')));continue;}
      check(size>0 && size<=maxSize(path),'media-size',path);
      if(path.startsWith('media/'))total+=size;
      check(total<=MAX_MEDIA_TOTAL,'package-uncompressed-size');
      entries.push({path,size,crc,method,data:a.subarray(dataStart,dataStart+compressed)});
    }
    check(pos===end && seen.has('bank.json'),'missing-bank');
    return entries;
  }
  function verify(entry, data) {
    check(data.length===entry.size && crc32(data)===entry.crc,'media-crc',entry.path);
    return data;
  }
  async function expand(entry) {
    if(!entry.method)return verify(entry,entry.data);
    check(typeof DecompressionStream==='function','compression-unavailable');
    const reader=new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const bytes=new Uint8Array(entry.size);
    let at=0;
    try {
      while(true) {
        const {done,value}=await reader.read();
        if(done)break;
        check(at+value.length<=bytes.length,'media-size',entry.path);
        bytes.set(value,at);at+=value.length;
      }
      return verify(entry,bytes.subarray(0,at));
    } finally { await reader.cancel().catch(()=>{}); }
  }
  function validateSignature(file,bytes) {
    const text=(at,n)=>String.fromCharCode(...bytes.subarray(at,at+n));
    const match={
      'image/png':()=>u32(bytes,0)===0x474e5089&&u32(bytes,4)===0x0a1a0a0d&&text(12,4)==='IHDR',
      'image/jpeg':()=>u16(bytes,0)===0xd8ff&&bytes[2]===255,
      'audio/wav':()=>text(0,4)==='RIFF'&&text(8,4)==='WAVE',
      'audio/mpeg':()=>text(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&0xe0)===0xe0),
      'audio/flac':()=>text(0,4)==='fLaC',
      'video/mp4':()=>text(4,4)==='ftyp'
    };
    check(bytes.length>=16&&match[mime('',file)]?.(),'media-format',file);
  }
  function parse(files,core) {
    const raw=files.get('bank.json');
    check(raw,'missing-bank');
    let pack;
    try {pack=JSON.parse(decoder.decode(raw));} catch {check(false,'invalid-json','bank.json');}
    check(pack?.schemaVersion===3&&Array.isArray(pack.questions),'schema-version');
    const errors=core?.validatePack(pack);
    if(errors?.length)throw Object.assign(new Error('Invalid bank'),{code:'core-validation',details:errors});
    const media=[], refs=new Map();
    let mediaBytes=0;
    for(const q of pack.questions) {
      const m=q.media;
      if(m===undefined)continue;
      check(m&&typeof m.path==='string'&&m.path.startsWith('media/')&&mime(m.kind,m.path).startsWith(m.kind+'/'),'media-format',q.id);
      const data=files.get(m.path);
      check(data,'media-missing',m.path);
      check(m.bytes===undefined||m.bytes===data.length,'media-size',m.path);
      if(!refs.has(m.path)) {
        validateSignature(m.path,data);
        refs.set(m.path,[]);media.push({path:m.path,data});mediaBytes+=data.length;
      }
      refs.get(m.path).push(m);
    }
    for(const path of files.keys())if(path.startsWith('media/'))check(refs.has(path),'media-unused',path);
    return {pack,files,refs,media,jsonBytes:raw.length,mediaBytes};
  }
  function assign(result, entry,hash) {
    for(const m of result.refs.get(entry.path)) {
      check(!m.sha256||m.sha256.toLowerCase()===hash,'media-hash',entry.path);
      m.sha256=hash;m.bytes=entry.data.length;
    }
  }
  async function readPackage(input,core) {
    const files=new Map();
    for(const e of directory(input))files.set(e.path,await expand(e));
    const result=parse(files,core);
    for(const m of result.media)assign(result,m,await sha256(m.data));
    return result;
  }
  function readPackageSync(input,core) {
    const files=new Map();
    for(const e of directory(input)){
      const data=e.method===0?e.data:require('node:zlib').inflateRawSync(e.data,{maxOutputLength:e.size});
      files.set(e.path,verify(e,data));
    }
    const result=parse(files,core);
    for(const m of result.media)assign(result,m,require('node:crypto').createHash('sha256').update(m.data).digest('hex'));
    return result;
  }
  function writePackage(pack,media) {
    const files=[{path:'bank.json',data:encoder.encode(JSON.stringify(pack))},...media];
    const a=[],index=[];
    let offset=0,dirSize=0,total=0;
    for(const file of files) {
      const data=bytesOf(file.data),name=encoder.encode(file.path),crc=crc32(data);
      check(validPath(file.path)&&data.length<=maxSize(file.path),'media-size',file.path);
      if(file.path!=='bank.json')total+=data.length;
      check(total<=MAX_MEDIA_TOTAL && files.length<65535,'package-size');
      const head=new Uint8Array(30),record=new Uint8Array(46);
      const h=new DataView(head.buffer),r=new DataView(record.buffer);
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);
      h.setUint16(6,2048,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);
      h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);
      r.setUint32(0,0x02014b50,true);r.setUint16(4,20,true);record.set(head.subarray(4),6);
      r.setUint32(42,offset,true);
      a.push(head,name,data);index.push(record,name);
      offset+=head.length+name.length+data.length;dirSize+=record.length+name.length;
    }
    const end=new Uint8Array(22),e=new DataView(end.buffer);
    e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);
    e.setUint32(12,dirSize,true);e.setUint32(16,offset,true);
    check(offset+dirSize+22<=MAX_PACKAGE_BYTES,'package-size');
    const out=new Uint8Array(offset+dirSize+22);
    let pos=0;
    for(const part of [...a,...index,end]){out.set(part,pos);pos+=part.length;}
    return out;
  }
  return Object.freeze({mime,sha256,MAX_PACKAGE_BYTES,MAX_MEDIA_TOTAL,readPackage,readPackageSync,writePackage});
});

;
/* Browser question-bank registry. Remember readable handles and keep a local copy for other browsers. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.NeoBrowserLibrary = factory(root);
})(typeof self === 'object' ? self : globalThis, function (root) {
  'use strict';
  const MAX_FILE_BYTES = 64 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
  const MAX_MEDIA_TOTAL = 256 * 1024 * 1024;
  const MAX_QUESTIONS = 50000;
  const MAX_ENTRIES = 32;
  const DB_VERSION = 1;
  const STORE = 'registry';
  const keyOf = value => String(value || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const error = (code, message, details) => Object.assign(new Error(message || code), { code, details });
  const bytes = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;
  const fingerprint = (pack, archive) => archive?.fingerprint ? archive.fingerprint(pack) : JSON.stringify(pack);
  const mediaPack = () => root.NeoMediaPack || (typeof require==='function'?require('./media-pack.js'):null);

  function validate(pack, core, size) {
    if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { code: 'invalid-json', message: 'Bank must be an object.' };
    if (pack.schemaVersion !== 3) return { code: 'schema-version', message: 'Expected schemaVersion 3.' };
    if (!Array.isArray(pack.questions)) return { code: 'questions', message: 'Questions must be an array.' };
    if (pack.questions.length > MAX_QUESTIONS) return { code: 'question-limit', message: 'Question limit exceeded.' };
    if (size > MAX_FILE_BYTES) return { code: 'file-size', message: 'File size limit exceeded.' };
    const failures = core?.validatePack?.(pack) || [];
    return failures.length ? { code: 'core-validation', message: 'Bank schema validation failed.', details: failures } : null;
  }

  // Close every connection, including delayed opens after a timeout.
  async function access(idb, name, value) {
    const writing = value !== undefined;
    return new Promise((resolve, reject) => {
      let db, tx, done = false;
      function finish(cause, result) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        db?.close();
        if (cause) reject(error(writing ? 'persistence-failed' : 'library-storage-failed', '', cause));
        else resolve(result);
      }
      const timer = typeof setTimeout === 'function' && setTimeout(() => {
        try { tx?.abort(); } catch {}
        finish(new Error('Storage timeout'));
      }, 6000);
      try {
        const request = idb.open(name, DB_VERSION);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
        };
        request.onblocked = request.onerror = () => finish(new Error('Storage unavailable'));
        request.onsuccess = () => {
          db = request.result;
          if (done) return db.close();
          try {
            tx = db.transaction(STORE, writing ? 'readwrite' : 'readonly');
            const store = tx.objectStore(STORE);
            tx.onabort = tx.onerror = () => finish(tx.error || new Error('Storage failed'));
            if (writing) {
              tx.oncomplete = () => finish(null);
              store.put(value, STORE);
            } else {
              const read = store.get(STORE);
              read.onsuccess = () => finish(null, read.result);
              read.onerror = () => finish(read.error);
            }
          } catch (e) { finish(e); }
        };
      } catch (e) { finish(e); }
    });
  }

  function create(options = {}) {
    const host = options.root || root;
    const dbName = 'quizparty.browser-banks.v1.' + String(options.namespace || 'default');
    const {core, archive, defaultPack} = options;
    let defaultSize;
    const storage = value => access(options.indexedDB || host.indexedDB, dbName, value);
    const exclusive = fn => host.navigator?.locks ? host.navigator.locks.request(dbName, fn) : fn();
    const invalid = (item, code) => ({
      id: item.id, name: item.name, status: code === 'missing' ? 'missing' : 'invalid', error: {code}
    });
    async function readState() {
      const value = await storage();
      if (!value) return {mode:'merge', entries:[]};
      if (!['merge','replace'].includes(value.mode) || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES)
        throw error('library-storage-failed');
      return value;
    }
    async function save(state) {
      try { await storage(state); }
      catch (e) {
        if (e.details?.name !== 'DataCloneError') throw e;
        // Some browsers allow file picking but not storing file handles.
        await storage({mode:state.mode, entries:state.entries.map(({handle, ...entry}) => entry)});
      }
    }
    async function readFile(source, old) {
      const handle = typeof source?.getFile === 'function' ? source : null;
      const item = {id:old?.id, name:source?.name || old?.name || 'bank.json'};
      try {
        const file = handle ? await handle.getFile() : source;
        if (!file || typeof file.text !== 'function') return invalid(item, 'not-file');
        const isPackage = /\.(?:qpack|zip)$/i.test(file.name || item.name);
        const size = file.size ?? 0;
        if(size>(isPackage?mediaPack()?.MAX_PACKAGE_BYTES:MAX_FILE_BYTES))return invalid(item,'file-size');
        let pack, media = [], packageMeta = null;
        if (isPackage) {
          if (!mediaPack()?.readPackage || typeof file.arrayBuffer !== 'function') return invalid(item, 'media-package-unavailable');
          packageMeta = await mediaPack().readPackage(await file.arrayBuffer(), core);
          pack = packageMeta.pack;
          media = packageMeta.media.map(x => ({path:x.path, data:x.data instanceof ArrayBuffer ? x.data : x.data.buffer.slice(x.data.byteOffset, x.data.byteOffset + x.data.byteLength)}));
        } else {
          const text = await file.text();
          pack = JSON.parse(text.replace(/^\uFEFF/, ''));
        }
        if (!isPackage && (pack.questions || []).some(q => q.media !== undefined)) return invalid(item, 'media-package-required');
        const jsonBytes = isPackage ? (packageMeta.jsonBytes ?? new TextEncoder().encode(JSON.stringify(pack)).byteLength) : size;
        const mediaBytes = isPackage ? (packageMeta.mediaBytes || media.reduce((n,x) => n + x.data.byteLength, 0)) : 0;
        const failure = validate(pack, core, jsonBytes);
        if (failure) return invalid(item, failure.code);
        const fp = fingerprint(pack, archive);
        return {...item, id:item.id || 'browser-' + keyOf(fp), name:file.name || item.name,
          status:'loaded', pack, bytes:jsonBytes, jsonBytes, mediaBytes, fingerprint:fp, handle, media};
      } catch (e) {
        return invalid(item,typeof e.code==='string'?e.code:e.name==='NotFoundError'?'missing':e.name==='SyntaxError'?'invalid-json':'not-file');
      }
    }
    async function refresh(entry) {
      if (entry.handle?.queryPermission) {
        try {
          if (await entry.handle.queryPermission({mode:'read'}) === 'granted') return readFile(entry.handle, entry);
        } catch {} // Permission was revoked. Use the last imported copy without prompting.
      }
      const failure = validate(entry.pack, core, entry.bytes);
      return failure ? invalid(entry, failure.code) : entry;
    }
    async function evaluate(state, reload = true) {
      let size = state.mode === 'merge' && defaultPack && state.entries.length ? (defaultSize ??= bytes(defaultPack)) : 0, mediaSize = 0;
      let count = state.mode === 'merge' ? defaultPack?.questions.length || 0 : 0;
      const entries = [];
      for (const saved of state.entries) {
        const item = reload ? await refresh(saved) : saved;
        const {handle, ...entry} = item;
        if (entry.status === 'loaded') {
          const extra = (entry.jsonBytes ?? entry.bytes ?? 0) + 512 * (entry.pack.questions.length + (entry.pack.categories || []).length);
          const nextMedia = mediaSize + (entry.mediaBytes || 0);
          if (size + extra > MAX_TOTAL_BYTES || nextMedia > MAX_MEDIA_TOTAL || count + entry.pack.questions.length > MAX_QUESTIONS) {
            entries.push(invalid(entry, 'library-limit'));
            continue;
          }
          size += extra; mediaSize = nextMedia;
          count += entry.pack.questions.length;
        }
        entries.push(entry);
      }
      return {mode:state.mode, entries};
    }
    async function getLibrary() { return evaluate(await readState()); }

    async function pickFiles() {
      if (typeof host.showOpenFilePicker === 'function') {
        try {
          return await host.showOpenFilePicker({multiple:true, types:[
          {description:'Question bank or media package', accept:{'application/json':['.json'], 'application/zip':['.qpack', '.zip']}}
          ]});
        } catch (e) {
          if (e.name === 'AbortError') return null;
          if (e.name !== 'SecurityError' && e.name !== 'NotSupportedError') throw e;
        }
      }
      return new Promise(resolve => {
        const input = host.document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.qpack,.zip,application/json,application/zip';
        input.multiple = true;
        input.hidden = true;
        host.document.body.append(input);
        const finish = value => { input.remove(); resolve(value); };
        input.addEventListener('change', () => finish(Array.from(input.files || [])), {once:true});
        input.addEventListener('cancel', () => finish(null), {once:true});
        try { input.click(); } catch (error) { input.remove(); throw error; }
      });
    }
    async function selectBanks(mode, languageOrFiles) {
      if (!['merge','replace'].includes(mode)) throw new TypeError('Invalid bank mode');
      const files = Array.isArray(languageOrFiles) ? languageOrFiles : await pickFiles();
      if (!files?.length) return {cancelled:true, rejected:[]};
      const reject = item => ({cancelled:false, rejected:[item]});
      if (files.length > MAX_ENTRIES) return reject(invalid({}, 'path-limit'));
      const incoming = [];
      let bytesRead = 0, mediaRead = 0;
      for (const source of files) {
        const item = await readFile(source);
        if (item.status !== 'loaded') return reject(item);
        bytesRead += item.jsonBytes ?? item.bytes ?? 0; mediaRead += item.mediaBytes || 0;
        if (bytesRead > MAX_TOTAL_BYTES || mediaRead > MAX_MEDIA_TOTAL) return reject(invalid(item, 'library-limit'));
        incoming.push(item);
      }
      return exclusive(async () => {
        const entries = [], unavailable = new Map();
        if (mode === 'merge') {
          for (const saved of (await readState()).entries) {
            const updated = await refresh(saved);
            if (updated.status !== 'loaded') unavailable.set(saved.id, updated);
            entries.push(updated.status === 'loaded' ? updated : saved);
          }
        }
        for (const item of incoming) {
          let same = -1;
          if (item.handle?.isSameEntry) {
            for (const [i, old] of entries.entries()) {
              if (old.handle && await item.handle.isSameEntry(old.handle)) { same = i; break; }
            }
          }
          if (same < 0) same = entries.findIndex(e => e.fingerprint === item.fingerprint);
          if (same >= 0) {
            unavailable.delete(entries[same].id);
            entries[same] = {...item, id:entries[same].id};
          } else {
            const id = item.id;
            for (let n = 2; entries.some(e => e.id === item.id); n++) item.id = id + '-' + n;
            entries.push(item);
          }
        }
        if (entries.length > MAX_ENTRIES) return reject(invalid({}, 'path-limit'));
        const next = {mode, entries};
        const library = await evaluate({mode, entries:entries.map(e => unavailable.get(e.id) || e)}, false);
        const failed = library.entries.find(x => x.error?.code === 'library-limit');
        if (failed) return reject(failed);
        await save(next);
        return {cancelled:false, library, rejected:[]};
      });
    }
    function removeBank(id) {
      return exclusive(async () => {
        const state = await readState();
        state.entries = state.entries.filter(entry => entry.id !== id);
        await save(state);
        return evaluate(state);
      });
    }
    function resetBanks() {
      return exclusive(async () => {
        const empty = {mode:'merge', entries:[]};
        await save(empty);
        return empty;
      });
    }
    return Object.freeze({getLibrary, selectBanks, removeBank, resetBanks, dbName});
  }
  return {create, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_QUESTIONS, MAX_ENTRIES};
});

;
/* Deterministic results statistics, recalculated from committed, nonvoided history. */
(function(root){
'use strict';
function build(game){
  if(!game||!Array.isArray(game.players)||!Array.isArray(game.history)) throw new Error('Invalid game for statistics');
  const players=game.players.map((name,index)=>({index,name,choice:0,open:0,correct:0,score:0}));
  const totals=players.map(()=>0);
  const timeline=[{question:0,scores:[...totals]}];
  for(const entry of game.history){
    if(entry.voided)continue;
    if(!Array.isArray(entry.deltas)||entry.deltas.length!==players.length)continue;
    for(let i=0;i<players.length;i++){
      totals[i]+=entry.deltas[i];
      if(entry.judgments?.[i]===true){
        const type=entry.type==='open'?'open':'choice';
        players[i][type]++;
        players[i].correct++;
      }
    }
    timeline.push({question:timeline.length,scores:[...totals]});
  }
  for(const p of players)p.score=totals[p.index];
  return {players,timeline,answered:timeline.length-1};
}
const api={build};root.NeoStats=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Explicit-refresh keyboard controller. Bindings are single, physical US-keyboard keys. */
(function (root) {
  'use strict';

  // This row is deliberately physical QWERTY order and stays stable in every view.
  const HEADER_KEYS = Object.freeze({
    home: 'KeyQ', 'lang:en': 'KeyW', 'lang:zh-Hans': 'KeyE', 'lang:zh-Hant': 'KeyR',
    library: 'KeyT', rules: 'KeyY', settings: 'KeyU', fullscreen: 'KeyO'
  });
  const RESERVED = new Set(Object.values(HEADER_KEYS));
  const RESERVED_CODES = new Set([
    ...RESERVED, 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
    'Enter', 'Escape', 'Tab', 'Space'
  ]);
  const US = Object.freeze([
    ...Array.from({ length: 10 }, (_, i) => `Digit${(i + 1) % 10}`),
    ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
    'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon',
    'Quote', 'Comma', 'Period', 'Slash', 'Backquote'
  ]);
  const PUNCT = Object.freeze({
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`'
  });
  const PRIMARY = new Set(['reveal', 'commit', 'next', 'start', 'modal-confirm', 'confirm', 'categories-done']);
  const ESCAPE = new Set(['close', 'close-modal', 'cancel', 'back', 'question-back', 'library-back', 'home']);
  const DESTRUCTIVE = new Set(['finish', 'reset', 'delete', 'remove', 'clear', 'restore']);
  const BOARD_CARD_ACTIONS = new Set(['pick', 'board-card', 'question-card']);
  const state = {
    listener: null, last: null, byKey: new Map(), sticky: new Map(),
    tabNavigation: false, pressed: new Set()
  };

  const action = el => el?.dataset?.action || '';
  const keyId = code => code;

  function keyLabel(code) {
    if (code === 'Enter') return 'Enter';
    if (code === 'Escape') return 'Esc';
    if (code === 'Space') return 'Space';
    if (code === 'ArrowLeft') return '←';
    if (code === 'ArrowRight') return '→';
    if (code === 'ArrowUp') return '↑';
    if (code === 'ArrowDown') return '↓';
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Key')) return code.slice(3);
    return PUNCT[code] || code;
  }

  function preferred(el) {
    const value = el?.dataset?.keyPreferred;
    if (!value) return null;
    const parts = String(value).split('+');
    // Chords are unsupported. Legacy Shift+ values are therefore ignored.
    if (parts.length !== 1 || !parts[0] || RESERVED_CODES.has(parts[0]) || /^F(?:[1-9]|1[0-2])$/.test(parts[0])) return null;
    return { code: parts[0], shift: false };
  }

  function semantic(el, occurrence = 0) {
    const d = el.dataset || {}, a = action(el);
    let id;
    if (/^(answerer|judge)$/.test(a)) id = `${d.player || ''}:${d.result || ''}`;
    else id = d.bankId || d.record || d.category || d.qid || d.option || d.lang || d.tab || d.setting || d.mode || d.pack || d.filter || d.step || '';
    const base = `${a}:${id}:${d.level || ''}:${d.delta || ''}`;
    return `${base}${occurrence ? `#${occurrence}` : ''}`;
  }


  function visible(el, scope) {
    if (!el || el.hidden || el.closest?.('[hidden],[inert],[aria-hidden="true"]')) return false;
    const css = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
    if (css && (css.display === 'none' || css.visibility === 'hidden')) return false;
    const rect = el.getBoundingClientRect?.();
    // Keyboard bindings describe the logical screen, not only the portion
    // currently inside the scroll viewport. Off-screen controls remain
    // reachable by scrolling, so wrapping or scroll position must not remap
    // their keys. CSS-hidden/inert/zero-size controls are still excluded.
    return !!rect && rect.width > 0 && rect.height > 0;
  }

  function candidates(scope) {
    return Array.from(scope?.querySelectorAll?.('button,a[href],[role="button"]') || [])
      .filter(el => visible(el, scope));
  }

  function addHint(el, label, code) {
    const old = el.querySelector?.(':scope > .key-hint[data-key-hint="true"]');
    if (old) old.remove();
    const hint = el.ownerDocument.createElement('kbd');
    hint.className = 'key-hint'; hint.dataset.keyHint = 'true'; hint.textContent = label;
    hint.setAttribute('aria-hidden', 'true'); el.appendChild(hint); el.dataset.keyBound = 'true';
    const ariaKey = code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : (PUNCT[code] || code);
    el.setAttribute('aria-keyshortcuts', ariaKey);
  }

  function clearBindings(doc) {
    for (const el of Array.from(doc.querySelectorAll?.('button,a[href],[role="button"]') || [])) {
      const hint = el.querySelector?.(':scope > .key-hint[data-key-hint="true"]');
      if (hint) hint.remove();
      if (el.dataset?.keyBound === 'true') { el.removeAttribute('aria-keyshortcuts'); delete el.dataset.keyBound; }
    }
  }

  function freeBinding(used) {
    for (const code of US) {
      if (RESERVED_CODES.has(code) || /^F(?:[1-9]|1[0-2])$/.test(code)) continue;
      if (!used.has(keyId(code))) return { code, shift: false };
    }
    return null;
  }

  function descriptorPlan(descriptors, context = 'default', policy = {}) {
    // Some controls are revealed only after the first action (for example the
    // answer choices). Reserve their key space from the first refresh so a
    // newly visible control can never steal a key from an older control.
    const reserved = new Set(Array.isArray(policy?.reservedCodes) || policy?.reservedCodes instanceof Set
      ? policy.reservedCodes : []);
    const used = new Set([...RESERVED_CODES, ...reserved]), claimed = new Set(), result = [], unassigned = [];
    const sticky = state.sticky.get(context) || new Map(); state.sticky.set(context, sticky);
    const descriptorsWithIds = descriptors.map((d, i) => ({ ...d, _order: i, _semantic: d.semantic || semantic(d.el || d) }));
    // Preclaim bindings which already existed on this screen. This is the key
    // stability rule: later refreshes may allocate only from keys that were
    // not already in use by the same context.
    const preclaimed = new Map();
    for (const d of descriptorsWithIds) {
      const old = sticky.get(d._semantic);
      const binding = d.key || (d.fixed ? null : preferred(d.el || d)) || old || null;
      if (!binding || binding.shift || !binding.code || RESERVED_CODES.has(binding.code) || /^F(?:[1-9]|1[0-2])$/.test(binding.code)) continue;
      if (!preclaimed.has(binding.code)) {
        preclaimed.set(binding.code, d._semantic);
        used.add(binding.code);
      }
    }
    const priority = d => {
      const a = action(d.el || d);
      if (a === 'option') return 0;
      if (/^(answerer|judge)$/.test(a)) return 1;
      return (d.key || preferred(d.el || d)) ? 2 : 3;
    };
    const ordered = descriptorsWithIds.sort((a, b) => priority(a) - priority(b) || a._order - b._order);
    for (const d of ordered) {
      const el = d.el || d, id = d._semantic, old = sticky.get(id);
      let binding = d.key || (d.fixed ? null : preferred(el)) || old || null;
      if (d.fixed && !binding) { unassigned.push({ ...d, semantic: id }); continue; }
      const explicitFlowKey = binding && (binding.code === 'Enter' || binding.code === 'Escape');
      const isChoice = action(el) === 'option';
      const isExisting = old && binding.code === old.code && !binding.shift;
      const isPreclaimedBySelf = preclaimed.get(binding?.code) === id;
      // Reserved optional slots are available to their intended controls (the
      // six answer digits), while generic controls can never consume them.
      // A screen may reserve a key for a named control that appears later in
      // the flow (the question tools keep 7/8 stable for Google search and
      // hiding). An explicit preferred key is that control's claim, so let it
      // through while still keeping the reserved key out of the generic pool.
      const explicitPreferred = !d.key && !!preferred(el);
      const blockedByReservation = !isChoice && reserved.has(binding?.code) && !isExisting && !explicitPreferred;
      const reservedChoiceSlot = isChoice && reserved.has(binding?.code) && !preclaimed.has(binding?.code);
      if (binding && !d.fixed && (binding.shift || (explicitFlowKey ? claimed.has(binding.code) : RESERVED_CODES.has(binding.code)) || /^F(?:[1-9]|1[0-2])$/.test(binding.code) || (!explicitFlowKey && used.has(keyId(binding.code)) && !isPreclaimedBySelf && !reservedChoiceSlot) || blockedByReservation)) binding = null;
      if (!binding) binding = freeBinding(used);
      if (!binding) { unassigned.push({ ...d, semantic: id }); continue; }
      used.add(keyId(binding.code));
      claimed.add(binding.code);
      const assignment = { ...d, ...binding, label: keyLabel(binding.code), semantic: id };
      result.push(assignment); sticky.set(id, { code: binding.code, shift: false, label: assignment.label });
    }
    return { assignments: result, unassigned };
  }

  function install(doc) {
    if (state.listener || !doc) return;
    const markKeyboard = () => {
      const html = doc.documentElement;
      if (html?.dataset) html.dataset.input = 'keyboard';
    };
    const down = event => {
      if (event.code === 'Tab') {
        markKeyboard(); state.tabNavigation = true;
        return;
      }
      const target = event.target;
      const isText = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
      if (isText) {
        if (event.code === 'Escape' && typeof state.last?.optsContext?.onEscapeEditing === 'function') {
          state.last.optsContext.onEscapeEditing(); event.preventDefault?.(); event.stopPropagation?.();
        }
        return;
      }
      const boardKey = !state.last?.dialog && typeof state.last?.optsContext?.onBoardKey === 'function' &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(event.code);
      const nativeActivation = ['Enter', 'Space'].includes(event.code) &&
        target?.matches?.('button,a[href],[role="button"]');
      const tracked = state.byKey.has(event.code) || boardKey || nativeActivation || event.code === 'Space';
      // A physical key produces one action until its keyup. Browsers normally
      // expose repeats through event.repeat, but a fast refresh can otherwise
      // deliver a second non-repeat keydown against the new screen.
      if (tracked && state.pressed.has(event.code)) {
        event.preventDefault?.(); event.stopPropagation?.(); return;
      }
      if (tracked) state.pressed.add(event.code);
      if (event.repeat) {
        if (tracked || /^Arrow/.test(event.code)) {
          event.preventDefault?.(); event.stopPropagation?.();
        }
        return;
      }
      if (state.last?.busy?.()) {
        if (tracked || /^Arrow/.test(event.code)) {
          event.preventDefault?.(); event.stopPropagation?.();
        }
        return;
      }
      // Keep native keyboard access for a focused control, but route it
      // through one explicit click so the browser cannot add a second click
      // on keyup. This also makes Tab followed by Enter deterministic after a
      // view refresh.
      if (nativeActivation && event.code === 'Space') {
        markKeyboard(); event.preventDefault?.(); event.stopPropagation?.();
        if (!target.disabled) target.click?.();
        return;
      }
      if (boardKey) {
        if (state.last.optsContext.onBoardKey(event) === true) {
          markKeyboard();
          state.tabNavigation = false;
          event.preventDefault?.(); event.stopPropagation?.(); return;
        }
      }
      const mapped = state.byKey.get(event.code);
      if (event.code === 'Enter' && state.tabNavigation && nativeActivation) {
        markKeyboard(); state.tabNavigation = false;
        event.preventDefault?.(); event.stopPropagation?.();
        if (!target.disabled) target.click?.();
        return;
      }
      if (!mapped) {
        // Space has no game binding. Suppress the browser's delayed button
        // activation so it cannot fire after a screen transition.
        if (nativeActivation || event.code === 'Space') {
          event.preventDefault?.(); event.stopPropagation?.();
        }
        return;
      }
      state.tabNavigation = false;
      markKeyboard();
      event.preventDefault?.(); event.stopPropagation?.();
      if (!mapped.el.disabled) mapped.el.click();
    };
    const up = event => {
      const held = state.pressed.has(event.code);
      state.pressed.delete(event.code);
      const target = event.target;
      const nativeActivation = ['Enter', 'Space'].includes(event.code) &&
        target?.matches?.('button,a[href],[role="button"]');
      if (held && (nativeActivation || ['Enter', 'Space'].includes(event.code))) {
        event.preventDefault?.(); event.stopPropagation?.();
      }
    };
    const pointer = () => {
      state.tabNavigation = false;
      const html = doc.documentElement;
      if (html?.dataset) html.dataset.input = 'pointer';
    };
    const blur = event => {
      // Listen for the window losing focus only. A captured element blur is a
      // normal focus move and must not release a physical key held by the user.
      if (event?.target && event.target !== doc.defaultView) return;
      state.pressed.clear(); state.tabNavigation = false;
    };
    state.listener = { down, up, pointer, blur };
    doc.addEventListener('keydown', down, true); doc.addEventListener('keyup', up, true);
    doc.addEventListener('pointerdown', pointer, true); doc.defaultView?.addEventListener?.('blur', blur);
  }

  function refresh(opts = {}) {
    const doc = opts.document || root.document; if (!doc) return { count: 0, assignments: [], unassigned: [] };
    clearBindings(doc);
    const main = opts.root || doc.querySelector?.('#main') || doc.body, dialog = opts.dialog || null;
    const scope = dialog || main, header = dialog ? null : (opts.header || doc.querySelector?.('#header'));
    const headerEls = candidates(header), scopeEls = candidates(scope), elements = [...headerEls, ...scopeEls.filter(el => !headerEls.includes(el))];
    const primaryEl = scopeEls.find(el => PRIMARY.has(action(el)) && !DESTRUCTIVE.has(action(el)));
    const escapeEl = scopeEls.find(el => ESCAPE.has(action(el)) && !DESTRUCTIVE.has(action(el)));
    const left = scopeEls.find(el => action(el) === 'board-prev' || action(el) === 'modal-prev' || ((action(el) === 'flow-page' || action(el) === 'page') && el.dataset.step === '-1'));
    const right = scopeEls.find(el => action(el) === 'board-next' || action(el) === 'modal-next' || ((action(el) === 'flow-page' || action(el) === 'page') && el.dataset.step === '1'));
    const seen = new Map(), descriptors = [];
    for (const el of elements) {
      const a = action(el);
      // Board cards are navigated by arrows and Enter through app.js' callback.
      if (!dialog && BOARD_CARD_ACTIONS.has(a)) continue;
      const base = semantic(el), occurrence = seen.get(base) || 0; seen.set(base, occurrence + 1);
      const fixed = headerEls.includes(el); let key = null;
      if (fixed) {
        const value = a === 'lang' ? HEADER_KEYS[`lang:${el.dataset.lang || ''}`] : HEADER_KEYS[a];
        if (value) key = { code: value, shift: false };
      }
      if (!fixed && el === primaryEl) key = { code: 'Enter', shift: false };
      else if (!fixed && el === escapeEl) key = { code: 'Escape', shift: false };
      // Board paging uses the two printable bracket keys. PageUp/PageDown are
      // deliberately not assigned: they are awkward on many laptops and are
      // reserved by browsers and assistive software more often than users
      // expect. Arrow keys remain dedicated to moving within the board.
      else if (!fixed && (a === 'board-prev' || a === 'board-next')) key = { code: a === 'board-prev' ? 'BracketLeft' : 'BracketRight', shift: false };
      else if (!fixed && el === left) key = { code: 'ArrowLeft', shift: false };
      else if (!fixed && el === right) key = { code: 'ArrowRight', shift: false };
      descriptors.push({ el, fixed, key, semantic: `${base}${occurrence ? `#${occurrence}` : ''}` });
    }
    const reservedCodes = opts.reservedCodes || opts.contextObj?.reservedCodes || [];
    const nextContext = opts.context || 'default';
    const contextChanged = state.last && (state.last.context !== nextContext || state.last.dialog !== dialog || state.last.root !== main);
    if (contextChanged) state.tabNavigation = false;
    const plan = descriptorPlan(descriptors, nextContext, { reservedCodes }); state.byKey.clear();
    for (const assignment of plan.assignments) { addHint(assignment.el, assignment.label, assignment.code); state.byKey.set(keyId(assignment.code), assignment); }
    state.last = { root: main, dialog, context: nextContext, busy: opts.busy, optsContext: opts.contextObj || {} }; install(doc);
    return { count: plan.assignments.length, assignments: plan.assignments, unassigned: plan.unassigned };
  }

  function destroy(doc = root.document) {
    if (state.listener && doc) {
      doc.removeEventListener('keydown', state.listener.down, true); doc.removeEventListener('keyup', state.listener.up, true);
      doc.removeEventListener('pointerdown', state.listener.pointer, true); doc.defaultView?.removeEventListener?.('blur', state.listener.blur);
    }
    state.listener = null; state.last = null; state.byKey.clear(); state.sticky.clear(); state.pressed.clear(); state.tabNavigation = false;
  }

  const api = Object.freeze({
    refresh, destroy, keyLabel, buildAssignments: (descriptors, context) => descriptorPlan(descriptors, context).assignments,
    planAssignments: (descriptors, context, policy) => descriptorPlan(descriptors, context, policy),
    normalEvent: event => !(event?.isComposing || event?.repeat || event?.shiftKey || event?.ctrlKey || event?.altKey || event?.metaKey || event?.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event?.target?.tagName || '')),
    HEADER_KEYS, US, RESERVED
  });
  root.NeoKeyboard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

;
/* Pure spatial navigation. Hidden questions are removed by the caller; used
 * questions stay in the grid as disabled slots. No game state is mutated. */
(function(root) {
  'use strict';
  const playable = slot => !!slot && !slot.disabled;

  function select(slots, currentId, page = 0, pageSize = 48) {
    const start = Math.max(0, page) * pageSize;
    const end = Math.min(slots.length, start + pageSize);
    const current = slots.findIndex(slot => slot.qid === currentId);
    if (current >= start && current < end && playable(slots[current])) return current;
    // After returning from a question, continue forward from that slot first.
    if (current >= start && current < end) {
      for (let i = current + 1; i < end; i++) if (playable(slots[i])) return i;
    }
    for (let i = start; i < end; i++) if (playable(slots[i])) return i;
    return -1;
  }

  function move(slots, currentId, direction, page = 0, columns = 8, pageSize = 48) {
    const step = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-1, ArrowDown:1}[direction];
    if (!step) return select(slots, currentId, page, pageSize);
    let current = select(slots, currentId, page, pageSize);
    if (current < 0) {
      // A completely answered page remains inspectable. An arrow can move to
      // the next/previous page that still contains a playable question.
      const start = step > 0 ? (page + 1) * pageSize : page * pageSize - 1;
      for (let i = start; i >= 0 && i < slots.length; i += step) {
        if (playable(slots[i])) return i;
      }
      return -1;
    }
    if (direction === 'ArrowLeft' || direction === 'ArrowRight') {
      for (let i = current + step; i >= 0 && i < slots.length; i += step) {
        if (playable(slots[i])) return i;
      }
      return current;
    }
    const column = current % columns;
    for (let row = Math.floor(current / columns) + step;
      row >= 0 && row * columns < slots.length; row += step) {
      const candidates = [];
      for (let i = row * columns; i < Math.min(slots.length, (row + 1) * columns); i++) {
        if (playable(slots[i])) candidates.push(i);
      }
      candidates.sort((a,b) => Math.abs(a % columns - column) - Math.abs(b % columns - column) || a-b);
      if (candidates.length) return candidates[0];
    }
    return current;
  }
  const api = Object.freeze({select,move});
  root.NeoBoardNavigation = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);

;
/* Shared pagination for multilingual flowing text.  This file has no app
 * state of its own; the host supplies the existing WeakMap and painter. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NeoFlowNavigation = Object.freeze(api);
})(typeof window === 'undefined' ? globalThis : window, function () {
  const LANG_SUFFIX = /-(?:en|zh-Hans|zh-Hant)$/;

  function groupKey(el) {
    const shared=el.closest?.('[data-flow-group-root]');
    if(shared?.dataset?.flowGroupRoot)return shared.dataset.flowGroupRoot;
    const id = String(el.dataset.flowId || '');
    // Prompt, answer and option flows are rendered once per UI language. The
    // search dialog deliberately keeps one independent flow per language.
    if (/^(prompt|answer|option)-/.test(id)) {
      return id.replace(LANG_SUFFIX, '');
    }
    return id;
  }

  function navFor(el) { return el.querySelector('.flow-nav'); }
  function visible(el) { return !!(el && el.getClientRects && el.getClientRects().length); }

  function refresh(root, options) {
    if (!root || !options) return [];
    const { flowData, flowPages, paintFlow } = options;
    if (!flowData || !flowPages || typeof paintFlow !== 'function') return [];
    const groups = new Map();
    [...root.querySelectorAll('.flow')].filter(visible).forEach(el => {
      const entry = flowData.get(el);
      if (!entry || !Array.isArray(entry.pages) || !entry.pages.length) return;
      const key = groupKey(el);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ el, entry });
    });

    for (const [key, members] of groups) {
      const maxPages = Math.max(...members.map(m => m.entry.pages.length));
      const saved = Number.isInteger(flowPages[key]) ? flowPages[key] : 0;
      const index = Math.max(0, Math.min(saved, maxPages - 1));
      flowPages[key] = index;
      const owner = members.find(m => m.entry.pages.length === maxPages) || members[0];
      const container=owner.el.closest?.('[data-flow-group-root]');
      const sharedNav=container?.querySelector?.(':scope > .flow-nav');
      members.forEach(member => {
        member.el.dataset.flowGroup = key;
        member.el.dataset.flowNavOwner = member.el === owner.el ? 'true' : 'false';
        member.entry.index = Math.min(index, member.entry.pages.length - 1);
        paintFlow(member.el);
        const nav = navFor(member.el);
        if (!nav) return;
        nav.hidden = !!sharedNav || member.el !== owner.el || maxPages <= 1;
        nav.dataset.flowGroup = key;
        if (member.el === owner.el) {
          const buttons = nav.querySelectorAll('button');
          if (buttons.length >= 2) {
            buttons[0].disabled = index <= 0;
            buttons[1].disabled = index >= maxPages - 1;
          }
          const count = nav.querySelector('span');
          if (count) count.textContent = `${index + 1} / ${maxPages}`;
        }
      });
      if(sharedNav){
        sharedNav.hidden=maxPages<=1;
        sharedNav.dataset.flowGroup=key;
        const buttons=sharedNav.querySelectorAll('button');
        buttons[0].disabled=index<=0;buttons[1].disabled=index>=maxPages-1;
        sharedNav.querySelector('span').textContent=`${index+1} / ${maxPages}`;
      }
    }
    return [...groups.keys()];
  }

  function step(el, delta, options) {
    if (!el || !options) return false;
    const { flowData, flowPages, paintFlow } = options;
    if (!flowData || !flowPages || typeof paintFlow !== 'function') return false;
    const amount = Number(delta);
    if (!Number.isFinite(amount) || amount === 0) return false;
    const key = el.dataset.flowGroupRoot || el.dataset.flowGroup || groupKey(el);
    const root = el.closest('main, [role="dialog"], .modal, body') || document;
    const members = [...root.querySelectorAll(`.flow[data-flow-group="${CSS.escape(key)}"]`)]
      .map(node => ({ el: node, entry: flowData.get(node) }))
      .filter(item => item.entry && Array.isArray(item.entry.pages));
    if (!members.length) return false;
    const maxPages = Math.max(...members.map(item => item.entry.pages.length));
    const current = Number.isInteger(flowPages[key]) ? flowPages[key] : 0;
    const next = Math.max(0, Math.min(maxPages - 1, current + amount));
    flowPages[key] = next;
    members.forEach(item => {
      item.entry.index = Math.min(next, item.entry.pages.length - 1);
      paintFlow(item.el);
    });
    refresh(root, options);
    return true;
  }

  return { refresh, step, groupKey };
});

;
/* Offline PNG export for the results page. html2canvas is bundled locally. */
(function(root){
'use strict';
function n(v,f=0){const x=Number.parseFloat(v);return Number.isFinite(x)?x:f;}
function attr(el,name,f=0){return n(el.getAttribute(name),f);}
function chartCanvas(svg,doc){
  const vb=(svg.getAttribute('viewBox')||`0 0 ${svg.clientWidth||640} ${svg.clientHeight||320}`).trim().split(/\s+/).map(Number),vw=vb[2]||640,vh=vb[3]||320;
  const width=Math.max(1,Math.round(vw)),height=Math.max(1,Math.round(vh)),canvas=doc.createElement('canvas');canvas.width=Math.round(width*2);canvas.height=Math.round(height*2);
  const ctx=canvas.getContext('2d'),fit=Math.min(width/vw,height/vh),offsetX=(width-vw*fit)/2,offsetY=(height-vh*fit)/2;ctx.fillStyle=getComputedStyle(svg).backgroundColor||'transparent';if(ctx.fillStyle!=='transparent')ctx.fillRect(0,0,canvas.width,canvas.height);ctx.scale(2,2);ctx.translate(offsetX,offsetY);ctx.scale(fit,fit);
  const lineStyle=(el)=>{const cs=getComputedStyle(el);ctx.strokeStyle=el.getAttribute('stroke')||cs.stroke||'#000';ctx.fillStyle=el.getAttribute('fill')||cs.fill||'none';ctx.lineWidth=n(el.getAttribute('stroke-width'),n(cs.strokeWidth,1));};
  const walk=(el)=>{for(const child of Array.from(el.children||[])){const tag=child.localName;lineStyle(child);if(tag==='line'){ctx.beginPath();ctx.moveTo(attr(child,'x1'),attr(child,'y1'));ctx.lineTo(attr(child,'x2'),attr(child,'y2'));ctx.stroke();}else if(tag==='rect'){ctx.fillRect(attr(child,'x'),attr(child,'y'),attr(child,'width'),attr(child,'height'));if(child.getAttribute('stroke'))ctx.strokeRect(attr(child,'x'),attr(child,'y'),attr(child,'width'),attr(child,'height'));}else if(tag==='circle'){ctx.beginPath();ctx.arc(attr(child,'cx'),attr(child,'cy'),attr(child,'r'),0,Math.PI*2);ctx.fill();if(child.getAttribute('stroke'))ctx.stroke();}else if(tag==='polyline'||tag==='polygon'){const points=(child.getAttribute('points')||'').trim().split(/[ ,]+/).map(Number);if(points.length>=4){ctx.beginPath();ctx.moveTo(points[0],points[1]);for(let i=2;i+1<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);if(tag==='polygon')ctx.closePath();ctx.stroke();if(tag==='polygon')ctx.fill();}}else if(tag==='text'){const cs=getComputedStyle(child);ctx.fillStyle=child.getAttribute('fill')||cs.fill||'#000';ctx.font=`${cs.fontWeight||400} ${n(cs.fontSize,12)}px ${cs.fontFamily||'sans-serif'}`;ctx.textAlign=child.getAttribute('text-anchor')==='middle'?'center':child.getAttribute('text-anchor')==='end'?'right':'left';ctx.textBaseline='alphabetic';ctx.fillText(child.textContent||'',attr(child,'x'),attr(child,'y'));}walk(child);}};
  walk(svg);return canvas;
}
async function renderElementToPng(element,{scale=1,background='#fff'}={}) {
  if(!element||typeof element.cloneNode!=='function')throw new Error('A results element is required');
  if(!root.html2canvas)throw new Error('The bundled PNG renderer is unavailable');
  if(element.ownerDocument?.fonts?.ready)await element.ownerDocument.fonts.ready;
  const transitions=(element.getAnimations?.({subtree:true})||[]).filter(a=>a.playState==='running'&&a.effect?.getComputedTiming().iterations!==Infinity);
  await Promise.all(transitions.map(a=>a.finished.catch(()=>{})));
  const canvas=await root.html2canvas(element,{backgroundColor:background,scale:Math.max(1,Math.min(4,Number(scale)||1)),windowWidth:1920,windowHeight:1080,scrollX:0,scrollY:0,useCORS:false,allowTaint:true,onclone:(clonedDoc,clonedElement)=>{
    for(const node of Array.from(clonedDoc.querySelectorAll('#modal-layer,#toast,#curtain,.skip-link,input[type="file"],noscript')))node.remove();
    const stage=clonedElement?.matches?.('#game-stage')?clonedElement:clonedDoc.getElementById('game-stage');
    const viewport=clonedDoc.getElementById('viewport');
    if(viewport){viewport.style.overflow='visible';viewport.style.width='1920px';viewport.style.height='1080px';viewport.style.transform='none';}
    if(stage){stage.style.transform='none';stage.style.position='relative';stage.style.left='0';stage.style.top='0';stage.style.margin='0';stage.style.width='1920px';stage.style.height='1080px';stage.style.overflow='visible';}
    Array.from((clonedElement||clonedDoc).querySelectorAll?.('.results-graphic')||[]).forEach((svg,i)=>{
      const source=chartCanvas(svg,clonedDoc);
      // Keep the chart as a bitmap canvas in the html2canvas clone. An <img>
      // backed by a data URI is asynchronous; html2canvas may start parsing
      // the clone before that image has decoded, which produced blank charts
      // on local-file launches. Canvas pixels are already present at clone time.
      const bitmap=clonedDoc.createElement('canvas');bitmap.className=svg.getAttribute('class')||'results-graphic';
      bitmap.width=source.width;bitmap.height=source.height;bitmap.setAttribute('role','img');bitmap.setAttribute('aria-label',svg.getAttribute('aria-label')||'');
      bitmap.style.width='100%';bitmap.style.height='100%';
      const target=bitmap.getContext('2d');if(target)target.drawImage(source,0,0);
      svg.replaceWith(bitmap);
    });
  }});
  return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not encode PNG')),'image/png'));
}
async function downloadElementPng(element,filename='partyquiz-results.png',options={}) {const blob=await renderElementToPng(element,options);if(root.NeoDownload){await root.NeoDownload(blob,filename);return blob;}const doc=element.ownerDocument||document,url=URL.createObjectURL(blob),anchor=doc.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return blob;}
const api={renderElementToPng,downloadElementPng};root.NeoResultsExport=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Compact local cache encoding for an in-memory game round. */
(function (root) {
  'use strict';

  const fingerprintCache = new WeakMap();
  const isObject = value => value !== null && typeof value === 'object';

  function copy(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function packList(builtins) {
    if (Array.isArray(builtins)) return builtins;
    if (builtins && Array.isArray(builtins.packs)) return builtins.packs;
    if (builtins && isObject(builtins)) return Object.values(builtins).filter(p => isObject(p) && Array.isArray(p.questions));
    return [];
  }

  function packIdentity(pack, Archive) {
    if (!isObject(pack) || typeof pack.id !== 'string') throw new Error('Invalid question pack');
    if (!Archive || typeof Archive.fingerprint !== 'function') throw new Error('Archive fingerprinting is unavailable');
    let byArchive = fingerprintCache.get(pack);
    if (!byArchive) { byArchive = new WeakMap(); fingerprintCache.set(pack, byArchive); }
    let fp = byArchive.get(Archive);
    if (!fp) { fp = Archive.fingerprint(pack); byArchive.set(Archive, fp); }
    return { id: pack.id, version: pack.version, schemaVersion: pack.schemaVersion, fingerprint: fp };
  }

  function sameIdentity(a, b) {
    return !!a && !!b && a.id === b.id && a.version === b.version && a.schemaVersion === b.schemaVersion && a.fingerprint === b.fingerprint;
  }

  function encodeGame(game, builtins, Archive) {
    if (!isObject(game) || !isObject(game.pack)) throw new Error('No current game');
    const identity = packIdentity(game.pack, Archive);
    const installed = packList(builtins).find(pack => {
      if (pack === game.pack) return true;
      try { return sameIdentity(packIdentity(pack, Archive), identity); } catch (_) { return false; }
    });
    // Exclude the pack before cloning. Cloning the 6 MB builtin on every
    // localStorage write would defeat the compact-cache purpose.
    const { pack: _pack, ...state } = game;
    const round = copy(state);
    if (installed) {
      round.packRef = identity;
    } else {
      round.pack = copy(game.pack);
    }
    return round;
  }

  function decodeGame(raw, builtins, Archive) {
    if (!isObject(raw)) throw new Error('Invalid cached game');
    const round = copy(raw);
    if (round.packRef !== undefined) {
      if (round.pack !== undefined) throw new Error('Invalid cached game: both pack reference and full pack are present');
      const ref = round.packRef;
      if (!isObject(ref) || typeof ref.id !== 'string' || typeof ref.fingerprint !== 'string') throw new Error('Invalid cached question pack reference');
      const installed = packList(builtins).find(pack => {
        try { return sameIdentity(packIdentity(pack, Archive), ref); } catch (_) { return false; }
      });
      if (!installed) throw new Error('Cached question pack is missing or has changed: ' + ref.id);
      delete round.packRef;
      round.pack = installed;
      return round;
    }
    if (!isObject(round.pack)) throw new Error('Cached game has no question pack');
    return round;
  }

  const api = Object.freeze({ encodeGame, decodeGame, packIdentity });
  root.NeoCache = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);

;
/* Stable, localized error boundaries for user-selected JSON files. */
(function(root){
'use strict';
const KNOWN=new Set([
 'saveNotRecognized','saveFormatInvalid','saveRequiresUpdate','saveIncomplete','savePackMissing',
 'savePackVersionMismatch','savePackSchemaMismatch','savePackContentMismatch','saveRoundCountInvalid',
 'saveRoundStateInvalid','saveScoringHistoryInvalid','saveTurnOrderInvalid','saveJudgmentsInvalid',
 'saveScoreIncomplete','saveScoreMismatch','saveActiveQuestionInvalid','saveCommittedScoreMissing',
 'saveActiveScoreMismatch','saveHiddenRecordsInvalid','saveResultsHistoryInvalid','invalidHidden',
 'packStorageFailed','importJsonInvalid','importFileReadFailed','fileLarge','saveFileLarge','importUnexpectedError'
]);
const contextOf=context=>typeof context==='string'?context:(context?.kind||context?.type||'');
function makeError(code,message,params={}){const err=new Error(message||code);err.code=code;err.params=Object.freeze({...params});return err;}
async function readJsonFile(file){
 let text;
 try{text=await file.text();}catch(cause){const err=makeError('importFileReadFailed','File text could not be read');err.cause=cause;throw err;}
 try{return JSON.parse(String(text).replace(/^\uFEFF/,''));}
 catch(cause){const err=makeError('importJsonInvalid','Invalid JSON');err.cause=cause;throw err;}
}
function resolveImportError(error,context){
 const kind=contextOf(context), raw=error&&typeof error.code==='string'?error.code:'';
 let key=KNOWN.has(raw)?raw:'importUnexpectedError';
 if(key==='saveHiddenRecordsInvalid'&&kind!=='save')key='invalidHidden';
 if(key==='invalidHidden'&&kind==='save')key='saveHiddenRecordsInvalid';
 if(key==='fileLarge'&&kind==='save')key='saveFileLarge';
 if(key==='saveFileLarge'&&kind!=='save')key='fileLarge';
 const params=error&&error.params&&typeof error.params==='object'?{...error.params}:{};
 return {key,params};
}
const api={KNOWN,makeError,readJsonFile,resolveImportError};
root.NeoImportErrors=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Persistent storage for user question packs.
 *
 * Imported packs are too large for the localStorage snapshot used for the
 * game session. IndexedDB keeps them under their own versioned database and
 * lets the caller commit the complete imported-pack list in one transaction.
 * Every operation opens and closes its connection, so a failed or abandoned
 * request cannot leave a connection holding the database open indefinitely.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'quizparty.packs.v58' + (root.NeoStorageNamespace ? '.' + root.NeoStorageNamespace : '');
  const STORE_NAME = 'state';
  const RECORD_KEY = 'imports';
  const GAME_PACK_KEY = 'game-pack';
  const PINNED_GAME_PACKS_KEY = 'game-packs';
  const DB_VERSION = 1;
  const ERROR_CODE = 'packStorageFailed';
  const OPEN_TIMEOUT_MS = 6000;

  function storageError(message, cause) {
    const error = new Error(message || 'Question-pack storage failed');
    error.code = ERROR_CODE;
    if (cause) error.cause = cause;
    return error;
  }

  function clone(value) {
    // Structured cloning is the right representation for IndexedDB values.
    // JSON is the fallback used by the small Node test harness and by older
    // browsers that do not expose structuredClone.
    if (typeof root.structuredClone === 'function') return root.structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function cloneForStorage(value, message) {
    try { return clone(value); }
    catch (cause) { throw storageError(message, cause); }
  }

  function indexedDBFor(value) {
    const idb = value || root.indexedDB;
    if (!idb || typeof idb.open !== 'function') {
      throw storageError('IndexedDB is unavailable in this browser');
    }
    return idb;
  }

  function openDatabase(idb, openTimeoutMs = OPEN_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let request, timer;
      const fail = (message, cause) => { if (!settled) { settled = true; if (timer) clearTimeout(timer); reject(storageError(message, cause)); } };
      const closeLate = () => { try { request?.result?.close?.(); } catch (_) {} };
      try { request = idb.open(DB_NAME, DB_VERSION); }
      catch (cause) { fail('Could not open question-pack storage', cause); return; }
      if (Number.isFinite(openTimeoutMs) && openTimeoutMs > 0) {
        timer = setTimeout(() => {
          closeLate();
          fail('Could not open question-pack storage', new Error('IndexedDB open timed out'));
        }, openTimeoutMs);
      }
      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        } catch (cause) { fail('Could not initialize question-pack storage', cause); }
      };
      request.onsuccess = () => {
        if (settled) { closeLate(); return; }
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(request.result);
      };
      request.onerror = () => { if (timer) clearTimeout(timer); fail('Could not open question-pack storage', request.error); };
      request.onblocked = () => { if (timer) clearTimeout(timer); fail('Question-pack storage is blocked by another tab'); };
    });
  }

  function transaction(db, mode, operation) {
    return new Promise((resolve, reject) => {
      let tx, request;
      try {
        tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        request = operation(store);
      } catch (cause) {
        try { tx?.abort?.(); } catch (_) {}
        reject(storageError('Could not access question-pack storage', cause));
        return;
      }
      const requests = Array.isArray(request) ? request : (request ? [request] : []);
      const values = [];
      requests.forEach((item, index) => {
        item.onsuccess = () => { values[index] = item.result; };
        item.onerror = () => reject(storageError('Could not access question-pack storage', item.error));
      });
      tx.oncomplete = () => resolve(Array.isArray(request) ? values : values[0]);
      tx.onerror = () => reject(storageError('Question-pack storage transaction failed', tx.error));
      tx.onabort = () => reject(storageError('Question-pack storage transaction was aborted', tx.error));
    });
  }

  function close(db) {
    try { db?.close?.(); } catch (_) { /* close is best effort after the result */ }
  }

  function pinnedPacks(value) {
    if (value === undefined) return [];
    if (Array.isArray(value)) return value.filter(pack => pack && typeof pack === 'object' && !Array.isArray(pack));
    if (value && typeof value === 'object') return [value];
    throw storageError('Stored game question packs are invalid');
  }

  function ordered(value) {
    if (Array.isArray(value)) return '[' + value.map(ordered).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + ordered(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }

  function samePack(a, b) {
    return !!a && !!b && ordered(a) === ordered(b);
  }

  function create(indexedDB, options = {}) {
    const openTimeoutMs = Number.isFinite(options.openTimeoutMs) ? options.openTimeoutMs : OPEN_TIMEOUT_MS;
    async function read() {
      const idb = indexedDBFor(indexedDB);
      const db = await openDatabase(idb, openTimeoutMs);
      try {
        const value = await transaction(db, 'readonly', store => store.get(RECORD_KEY));
        if (value === undefined) return [];
        if (!Array.isArray(value)) throw storageError('Stored question packs are invalid');
        return cloneForStorage(value, 'Stored question packs are invalid');
      } finally { close(db); }
    }
    async function write(packs) {
      if (!Array.isArray(packs)) throw storageError('Question packs must be an array');
      const copy = cloneForStorage(packs, 'Question packs could not be prepared for storage');
      const idb = indexedDBFor(indexedDB);
      const db = await openDatabase(idb, openTimeoutMs);
      try {
        await transaction(db, 'readwrite', store => store.put(copy, RECORD_KEY));
      } finally { close(db); }
      return true;
    }
    async function readGamePack() {
      const packs = await readGamePacks();
      return packs[0] || null;
    }
    async function readGamePacks() {
      const idb = indexedDBFor(indexedDB);
      const db = await openDatabase(idb, openTimeoutMs);
      try {
        const values = await transaction(db, 'readonly', store => [store.get(GAME_PACK_KEY), store.get(PINNED_GAME_PACKS_KEY)]);
        const merged = [...pinnedPacks(values?.[0]), ...pinnedPacks(values?.[1])];
        const seen = new Set();
        return merged.filter(pack => {
          const identity = ordered(pack);
          if (seen.has(identity)) return false;
          seen.add(identity); return true;
        }).map(pack => cloneForStorage(pack, 'Stored game question pack is invalid'));
      } finally { close(db); }
    }
    async function writeGamePack(pack, previousPack = null) {
      if (pack !== null && (typeof pack !== 'object' || Array.isArray(pack))) {
        throw storageError('Stored game question pack must be an object or null');
      }
      if (previousPack !== null && (typeof previousPack !== 'object' || Array.isArray(previousPack))) {
        throw storageError('Previous game question pack must be an object or null');
      }
      const idb = indexedDBFor(indexedDB);
      const db = await openDatabase(idb, openTimeoutMs);
      try {
        const preparedPack = pack === null ? null : cloneForStorage(pack, 'Game question pack could not be prepared for storage');
        const next = preparedPack === null ? null : [preparedPack, ...(previousPack && !samePack(preparedPack, previousPack) ? [cloneForStorage(previousPack, 'Previous game question pack could not be prepared for storage')] : [])];
        const preparedPins = next === null ? null : cloneForStorage(next, 'Game question packs could not be prepared for storage');
        await transaction(db, 'readwrite', store => {
          if (pack === null) {
            return [store.delete(GAME_PACK_KEY), store.delete(PINNED_GAME_PACKS_KEY)];
          }
          return [
            store.put(preparedPack, GAME_PACK_KEY),
            store.put(preparedPins, PINNED_GAME_PACKS_KEY)
          ];
        });
      } finally { close(db); }
      return true;
    }
    async function clear() {
      const idb = indexedDBFor(indexedDB);
      const db = await openDatabase(idb, openTimeoutMs);
      try { await transaction(db, 'readwrite', store => store.delete(RECORD_KEY)); }
      finally { close(db); }
      return true;
    }
    return Object.freeze({ read, write, readGamePack, readGamePacks, writeGamePack, clear, dbName: DB_NAME, errorCode: ERROR_CODE });
  }

  const api = { create, DB_NAME, STORE_NAME, RECORD_KEY, GAME_PACK_KEY, PINNED_GAME_PACKS_KEY, DB_VERSION, ERROR_CODE, OPEN_TIMEOUT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NeoPackStorage = create();
})(typeof window === 'undefined' ? globalThis : window);

;
/* Complete game report. SVG primitives also support the offline PNG exporter. */
(function(root){
'use strict';
const COLORS=['#1769e0','#d85b8a','#16835b','#e09b20','#7a55c7','#0793a6','#c45331','#4d5b6b'];
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString();
function translate(t,key,fallback,args){const value=t?.(key,args);return value&&value!==key?value:fallback;}
function parts(value){try{return [...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(String(value))].map(x=>x.segment);}catch(_){return Array.from(String(value));}}
function axis(min,max,integer=false){
  if(max<=min)max=min+1;
  const raw=(max-min)/4,power=10**Math.floor(Math.log10(raw));
  let step=([1,2,5,10].find(n=>n*power>=raw)||10)*power;
  if(integer)step=Math.max(1,Math.ceil(step));
  const low=Math.floor(min/step)*step,high=Math.ceil(max/step)*step,ticks=[];
  for(let n=low;n<=high+step/100;n+=step)ticks.push(Number(n.toFixed(6)));
  return {min:low,max:high,ticks};
}
function lineChart(stat,e=escape,labels={}){
  const W=900,H=510,L=82,R=28,T=36,B=64,pw=W-L-R,ph=H-T-B;
  const rows=stat.timeline.length?stat.timeline:[{question:0,scores:stat.players.map(()=>0)}];
  let low=0,high=0;for(const row of rows)for(const score of row.scores){low=Math.min(low,score);high=Math.max(high,score);}
  const scale=axis(low,high===low?high+100:high),count=rows.length-1;
  const x=n=>L+(count?n/count*pw:0),y=n=>T+ph-(n-scale.min)/(scale.max-scale.min)*ph;
  const grid=scale.ticks.map(n=>'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(n)+'" y2="'+y(n)+'" stroke="'+(n===0?'#000':'#d5d0c6')+'" stroke-width="'+(n===0?3:2)+'"/><text x="'+(L-12)+'" y="'+(y(n)+6)+'" text-anchor="end" class="chart-tick">'+fmt(n)+'</text>').join('');
  const lines=stat.players.map((p,i)=>'<polyline points="'+rows.map((row,n)=>x(n).toFixed(2)+','+y(row.scores[i]).toFixed(2)).join(' ')+'" fill="none" stroke="'+COLORS[i]+'" stroke-width="4"/><circle cx="'+x(count)+'" cy="'+y(rows[count].scores[i])+'" r="5" fill="'+COLORS[i]+'" stroke="black" stroke-width="2"/>').join('');
  const ticks=[...new Set([0,Math.round(count/4),Math.round(count/2),Math.round(count*3/4),count])].map(n=>'<text x="'+x(n)+'" y="'+(H-29)+'" text-anchor="middle" class="chart-tick">'+n+'</text>').join('');
  return '<svg class="results-graphic results-line-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+e(labels.line||'Score progression')+'"><line x1="'+L+'" x2="'+L+'" y1="'+T+'" y2="'+(T+ph)+'" stroke="black" stroke-width="3"/>'+grid+lines+ticks+'<text x="'+(W-R)+'" y="'+(H-3)+'" text-anchor="end" class="chart-axis-title">'+e(labels.axis||'Questions scored')+'</text></svg>';
}
function barChart(stat,e=escape,labels={}){
  const W=900,H=510,L=60,R=22,T=36,B=92,pw=W-L-R,ph=H-T-B;
  const max=Math.max(1,...stat.players.map(p=>p.correct)),scale=axis(0,max,true),gap=pw/stat.players.length,bw=Math.min(70,gap*.68),y=n=>T+ph-n/scale.max*ph;
  const grid=scale.ticks.map(n=>'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(n)+'" y2="'+y(n)+'" stroke="'+(n===0?'#000':'#d5d0c6')+'" stroke-width="'+(n===0?3:2)+'"/><text x="'+(L-12)+'" y="'+(y(n)+6)+'" text-anchor="end" class="chart-tick">'+n+'</text>').join('');
  const bars=stat.players.map((p,i)=>{
    const x=L+gap*(i+.5)-bw/2,total=p.choice+p.open,hChoice=y(0)-y(p.choice),hOpen=y(p.choice)-y(total);
    const glyphs=parts(p.name),limit=Math.max(4,Math.floor(gap/20)),names=[];
    for(let at=0;at<glyphs.length;at+=limit)names.push(glyphs.slice(at,at+limit).join(''));
    const nameText=names.slice(0,3).map((name,n)=>'<text x="'+(x+bw/2)+'" y="'+(H-55+n*20)+'" text-anchor="middle" class="chart-player-name">'+e(name)+'</text>').join('');
    return '<g><title>'+e(p.name)+': '+total+'</title>'+(p.choice?'<rect x="'+x+'" y="'+y(p.choice)+'" width="'+bw+'" height="'+hChoice+'" class="chart-choice-segment" stroke="black" stroke-width="2"/>':'')+(p.open?'<rect x="'+x+'" y="'+y(total)+'" width="'+bw+'" height="'+hOpen+'" class="chart-open-segment" stroke="black" stroke-width="2"/>':'')+'<text x="'+(x+bw/2)+'" y="'+Math.max(23,y(total)-10)+'" text-anchor="middle" class="bar-total">'+total+'</text>'+nameText+'</g>';
  }).join('');
  return '<svg class="results-graphic results-bar-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+e(labels.bar||'Correct answers')+'">'+grid+bars+'</svg>';
}
function durationText(game,language,clock){const ms=clock?.duration?.(game);return ms===null||ms===undefined?'':clock.format(ms,language);}
function render({game,t,e=escape,packTitle,Stats,C,clock,language='en'}={}){
  if(!game)throw new Error('A game is required');
  const stat=Stats.build(game),ranked=C.rank(game),dur=durationText(game,language,clock);
  const labels={line:translate(t,'statsLineTitle','Score progression'),bar:translate(t,'statsBarTitle','Correct answers'),axis:translate(t,'statsQuestionAxis','Questions scored')};
  const scores=ranked.map(r=>'<div class="results-score-row" data-rank="'+r.rank+'"><span class="rank-num">'+String(r.rank).padStart(2,'0')+'</span><span class="rank-name">'+e(r.name)+'</span><strong><i style="background:'+COLORS[r.index]+'"></i>'+fmt(r.score)+'</strong></div>').join('');
  const legend=stat.players.map((p,i)=>'<span class="results-legend-item"><i style="background:'+COLORS[i]+'"></i><span>'+e(p.name)+'</span></span>').join('');
  return '<div class="results-report" data-results-report style="--result-players:'+game.players.length+'"><header class="results-report-header"><div><h1>'+e(translate(t,'statsTitle','Game results'))+'</h1><p class="results-meta">'+e(t(game.mode))+' · '+e(translate(t,'statsAnswered','Questions scored: '+stat.answered,{n:stat.answered}))+'</p></div><div class="results-duration"><small>'+e(translate(t,'gameDuration','Duration'))+'</small><strong>'+e(dur||translate(t,'durationUnknown','Not recorded'))+'</strong></div></header><section class="results-score-summary"><h2>'+e(translate(t,'statsTabRanking','Final scores'))+'</h2><div class="results-score-grid">'+scores+'</div></section><section class="results-chart-panel"><div class="chart-card-head"><h2>'+e(labels.line)+'</h2></div>'+lineChart(stat,e,labels)+'</section><section class="results-chart-panel"><div class="chart-card-head"><h2>'+e(labels.bar)+'</h2><div class="bar-legend"><span><i class="choice-swatch"></i>'+e(t('tileChoice'))+'</span><span><i class="open-swatch"></i>'+e(t('tileOpen'))+'</span></div></div>'+barChart(stat,e,labels)+'</section><div class="score-legend">'+legend+'</div></div>';
}
const api={render,lineChart,barChart,durationText,axis,colors:COLORS};root.NeoResultsView=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);

;
/* Latest-read cancellation and exclusive writes share one lifecycle. */
(function(root){
  'use strict';
  function create(onBusyChange=()=>{}){
    let revision=0,locked=false;
    return Object.freeze({
      get busy(){return locked;},
      invalidate(){revision++;},
      beginRead(){return locked?null:++revision;},
      isCurrent(token){return token!==null&&token===revision&&!locked;},
      async run(work){
        if(locked)return false;
        locked=true;revision++;
        try{onBusyChange(true);return await work();}
        finally{locked=false;onBusyChange(false);}
      }
    });
  }
  const api={create};root.NeoAsyncTasks=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);

;
/* Transitions always settle, including cancellation and background tabs. */
(function(root){
  'use strict';
  const active=new WeakMap();
  function cancel(element){active.get(element)?.();}
  async function play(element,frames,{duration=150,reduced=false}={}){
    cancel(element);
    const doc=element?.ownerDocument||root.document;
    if(reduced||doc?.hidden||!element?.animate)return;
    let animation;
    try{animation=element.animate(frames,{duration,fill:'forwards',easing:'ease-out'});}catch(_){return;}
    let timer,settle;
    const stop=new Promise(resolve=>{settle=resolve;});
    const onHidden=()=>{if(doc?.hidden)settle();};
    active.set(element,settle);
    doc?.addEventListener?.('visibilitychange',onHidden);
    timer=setTimeout(settle,Math.max(350,duration+200));
    try{await Promise.race([Promise.resolve(animation.finished).catch(()=>{}),stop]);}
    finally{
      clearTimeout(timer);doc?.removeEventListener?.('visibilitychange',onHidden);
      if(active.get(element)===settle)active.delete(element);
      try{animation.cancel();}catch(_){}
    }
  }
  const api={play,cancel};root.NeoMotion=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);

;
/* Quiz Party: shared-screen game flow and rendering. */
(async function () {
  'use strict';
  const C = window.NeoCore, DICT = window.NeoI18n, audio = window.NeoAudio, Archive = window.NeoArchive, Stats = window.NeoStats, ResultsHistory = window.NeoResultsHistory, HistoryStorage = window.NeoHistoryStorage, Cache = window.NeoCache, ImportErrors = window.NeoImportErrors, HistoricalBuiltin = window.NeoHistoricalBuiltin, BankLibrary = window.NeoBankLibrary;
  const Desktop = window.NeoDesktop && typeof window.NeoDesktop.getLibrary === 'function' ? window.NeoDesktop : null;
  const questionMedia=window.QuizMedia?.createSurface(), previewMedia=window.QuizMedia?.createSurface();
  let desktopFullscreen = false;
  const Names = window.NeoPlayerNames, Categories=window.NeoCategoryFilter, Clock=window.NeoGameClock, Motion=window.NeoMotion;
  const storageSuffix = window.NeoStorageNamespace ? '.' + window.NeoStorageNamespace : '';
  const STORAGE = 'quizparty.release.v58' + storageSuffix;
  const HIDDEN_STORAGE = 'quizparty.hidden.v58' + storageSuffix;
  const LANG_NAMES = {en: 'English', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文'};
  const SHORT_NAMES = {en: 'EN', 'zh-Hans': '简中', 'zh-Hant': '繁中'};
  const icons = {
    arrow: '<path d="M4 12h16M13 5l7 7-7 7"/>', back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
    book: '<path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3v.01"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 3v6m8 0v6M8 15v6"/>',
    fullscreen: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
    check: '<path d="m4 12 5 5L20 6"/>', cross: '<path d="m5 5 14 14M19 5 5 19"/>',
    users: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6m1 4a5 5 0 0 1 3 4v3"/>',
    bolt: '<path d="m13 2-9 12h7l-1 8 10-13h-8z"/>',
    refresh: '<path d="M20 4v6h-6M4 20v-6h6M4 9a8 8 0 0 1 13-5l3 6M4 14l3 6a8 8 0 0 0 13-5"/>',
    trophy: '<path d="M7 3h10v7a5 5 0 0 1-10 0zM7 5H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4M12 15v6m-5 0h10"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
    download: '<path d="M12 3v13m-5-5 5 5 5-5M4 15v6h16v-6"/>',
    card: '<rect x="4" y="3" width="16" height="18"/><path d="M8 8h8M8 12h5"/>',
    flag: '<path d="M4 22V3h16l-3 5 3 5H4"/>',
    eye: '<path d="M2 12c5-8 15-8 20 0-5 8-15 8-20 0z"/><circle cx="12" cy="12" r="3"/>'
  };
  function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">${icons[name] || icons.arrow}</svg>`; }
  function e(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function clone(v) {
    return typeof structuredClone === 'function'
      ? structuredClone(v)
      : JSON.parse(JSON.stringify(v));
  }
  let saved;
  try { saved = JSON.parse(localStorage.getItem(STORAGE) || '{}'); } catch (_) { saved = {}; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
  const reads=await Promise.allSettled([window.NeoPackStorage.read(),window.NeoPackStorage.readGamePacks()]);
  const builtins=(window.NEO_BUILTIN||[]).map(C.normalizePack);
  let bankProvider=Desktop, bankLoadFailed=false;
  let localLibrary={mode:'merge',entries:[]};
  try {
    if(!bankProvider && window.NeoBrowserLibrary) {
      bankProvider=await window.NeoBrowserLibrary.create({
        core:C,archive:Archive,defaultPack:builtins[0],namespace:window.NeoStorageNamespace
      });
    }
    if(bankProvider)localLibrary=await bankProvider.getLibrary();
  } catch(error) {
    console.error(error);bankLoadFailed=true;
  }
  let composite=bankProvider?BankLibrary.compose(builtins,localLibrary,C,Archive):null;
  // Rebuild the previous bank only when a save actually references it.
  let historicalBuiltins=[];
  const validPacks=value=>(Array.isArray(value)?value:[]).filter(p=>C.validatePack(p).length===0).map(C.normalizePack);
  const imported=[...new Map(validPacks(reads[0].status==='fulfilled'?reads[0].value:[]).map(p=>[p.id,p])).values()];
  let cachedGamePacks=validPacks(reads[1].status==='fulfilled'?reads[1].value:[]);
  let packs = composite?.pack ? [composite.pack] : [...builtins.filter(p => !imported.some(a => a.id === p.id)), ...imported];
  // The media test bank is shipped separately from the normal builtin bank.
  // It is parsed once from the build-time ZIP so its bytes work in both the
  // browser bundle and the offline Windows application without a file import.
  let embeddedMediaPack = null, embeddedMedia = [];
  try {
    const encoded = window.NEO_MEDIA_TEST_ZIP_BASE64;
    if (typeof encoded === 'string' && encoded) {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      const parsed = await window.NeoMediaPack.readPackage(bytes, C);
      if (parsed.pack?.id === 'media-test' && parsed.pack.questions?.length === 10) {
        embeddedMediaPack = C.normalizePack(parsed.pack);
        embeddedMedia = parsed.media;
        packs.push(embeddedMediaPack);
      }
    }
  } catch (error) { console.error('Could not load embedded media test bank', error); }
  const state = {
    lang: C.LANGUAGES.includes(window.NeoInitialLanguage) ? window.NeoInitialLanguage : (C.LANGUAGES.includes(saved.lang) ? saved.lang : 'zh-Hans'),
    prefs: {sfx: saved.prefs?.sfx !== false, music: saved.prefs?.music === true, reduced: saved.prefs?.reduced === true},
    activePack: packs.some(p => p.id === saved.activePack) ? saved.activePack : packs[0]?.id,
    hidden: saved.hidden && typeof saved.hidden === 'object' && !Array.isArray(saved.hidden) ? saved.hidden : (saved.deleted && typeof saved.deleted === 'object' && !Array.isArray(saved.deleted) ? saved.deleted : {}),
    game: null, view: 'home', boardPage: 0, libraryScroll: 0, setup: {mode: C.MODES.includes(saved.setup?.mode)?saved.setup.mode:'together', count: Number.isInteger(saved.setup?.count)&&saved.setup.count>=2&&saved.setup.count<=8?saved.setup.count:4, names: Array.from({length:8},(_,i)=>Names.normalize(saved.setup?.names?.[i]||'')), tagFilter:saved.setup?.tagFilter, questionCount: Number.isInteger(saved.setup?.questionCount)&&saved.setup.questionCount>=1&&saved.setup.questionCount<=96?saved.setup.questionCount:24},
    library: {filter:'active', query:'', from:'home', scope:'all'}, modal: null, flowPages: {}
  };
  state.boardCursor = null;
  const localAssets=new Map();
  const embeddedAssets=new Map();
  if (embeddedMediaPack) {
    const files=new Map(embeddedMedia.map(m=>[m.path,m.data]));
    for (const {media} of embeddedMediaPack.questions)
      embeddedAssets.set(media.sha256,files.get(media.path));
  }
  function indexMedia(library) {
    const pinned=new Set((state.game?.pack?.questions||[]).map(q=>q.media?.sha256).filter(Boolean));
    for(const id of localAssets.keys())if(!pinned.has(id)&&!embeddedAssets.has(id))localAssets.delete(id);
    for(const [id, bytes] of embeddedAssets) localAssets.set(id, bytes);
    for(const entry of library.entries||[]){
      if(entry.status!=='loaded'||!entry.media?.length)continue;
      const files=new Map(entry.media.map(m=>[m.path,m.data]));
      for(const {media} of entry.pack.questions){
        if(media?.sha256&&files.has(media.path))localAssets.set(media.sha256,files.get(media.path));
      }
    }
  }
  function mediaSource(q,preview=false) {
    if(!q?.media)return null;
    const media=q.media,phase=preview?'inspect':state.game.current.phase;
    return {media,language:state.lang,phase,
      key:[preview?'preview':state.game.id,q.id,media.sha256].join('/'),
      load:async()=>{
        const bytes=localAssets.get(media.sha256);
        if(!bytes||await window.NeoMediaPack.sha256(bytes)!==media.sha256)throw Error('Missing or changed question media');
        return new Blob([bytes],{type:window.NeoMediaPack.mime(media.kind,media.path)});
      }};
  }
  indexMedia(localLibrary);
  const recordedFinishedGames=new WeakSet(), pendingHistoryRecords=new Map();
  let historyStore, historyWrites=Promise.resolve(), historyStorageFailed=false, historyRefreshPending=false;
  try{historyStore=HistoryStorage?.create({indexedDB:window.indexedDB,databaseName:'quizparty.offline-history.v1'+storageSuffix,normalize:ResultsHistory.normalize,openTimeoutMs:5000});}
  catch(_){historyStorageFailed=true;}
  try { state.resultsHistory = ResultsHistory.normalize(saved.resultsHistory,{strict:false}); }
  catch (_) { state.resultsHistory = []; }
  if(historyStore){
    try{state.resultsHistory=orderHistory(await historyStore.addMissing(state.resultsHistory));}
    catch(_){historyStorageFailed=true;}
  }
  state.resultHistoryId = null;
  let restoreFailed=false;
  try {
    const storedHidden = JSON.parse(localStorage.getItem(HIDDEN_STORAGE) || 'null');
    if (storedHidden && typeof storedHidden === 'object' && !Array.isArray(storedHidden)) state.hidden = storedHidden;
  } catch (_) { /* The main save also retains the hidden list. */ }
  // Cache and portable saves share one validator. Keep a running round's frozen
  // pack even when a newer pack has since been installed in the library.
  state.hidden = Archive.normalizeHidden(state.hidden);
  try {
    if (saved.game) {
      const game = Cache.decodeGame(saved.game,knownPacks(saved.game.packRef || saved.game.pack),Archive);
      if(C.validatePack(game.pack).length)throw new Error('Invalid cached pack');
      if (!Number.isInteger(game.questionTarget)) game.questionTarget = game.board?.length;
      const portable = Archive.exportSave({...state, game});
      state.game = Archive.inspectSave(portable, [game.pack], C).game;
      state.game.pack=game.pack;
      if(game.finished&&state.resultsHistory.some(item=>item.id===game.id))recordedFinishedGames.add(state.game);
    }
  } catch (_) { restoreFailed=true; }
  let storedGame = JSON.stringify(saved.game ?? null);
  let previousLocal = localSnapshot();
  let conflictWarning = false;
  const $ = s => document.querySelector(s);
  const main = $('#main'), dialog = $('#dialog'), modalLayer = $('#modal-layer');
  let moving = false, toastTimer, cacheWarning = false, lastFocus, setupPlanCache, modalClosing=false, modalRevision=0, pendingHidden=null, bankBusy=false;
  const historyFailures=new Set();
  // Renders replace controls. Restore the same action in its original scope
  // even when its old DOM node is no longer connected.
  function rememberFocus(el=document.activeElement) {
    if(!el?.matches?.('button,input,a[href],[tabindex]'))return null;
    const scope=dialog.contains(el)?dialog:main.contains(el)?main:$('#header');
    const data=Object.entries(el.dataset).filter(([key])=>key!=='keyBound'&&key!=='keyPreferred');
    return {el,scope,data,id:el.id,start:el.selectionStart,end:el.selectionEnd};
  }
  function restoreFocus(saved) {
    if(!saved)return false;
    const {el,scope,data,id,start,end}=saved;
    let node=el.isConnected?el:null;
    if(!node&&(id||data.length))node=[...scope.querySelectorAll('button,input,a[href],[tabindex]')].find(candidate=>
      candidate.tagName===el.tagName&&candidate.id===id&&data.every(([k,v])=>candidate.dataset[k]===v));
    if(!node||node.disabled||node.closest('[inert],[hidden]')||!node.getClientRects().length)return false;
    node.focus({preventScroll:true});
    if(typeof start==='number')node.setSelectionRange(start,end);
    return true;
  }
  let busyFocus;
  const tasks=window.NeoAsyncTasks.create(locked=>{
    if(locked)busyFocus=rememberFocus();
    syncInteractivity();
    if(!locked){
      flushDeferredUpdates();
      syncKeyboard();
      if(!restoreFocus(busyFocus))(state.modal?dialog.querySelector('button,a,input'):main)?.focus({preventScroll:true});
      busyFocus=null;
    }
  });
  const flowData = new WeakMap(), flowCache = new Map();
  let renderedScreen = null;
  const BOARD_PAGE_SIZE = 48; // Eight columns × six rows: no board scrolling.
  let libraryRows = [];
  function t(key, params = {}) {
    let value = DICT[key]?.[C.LANGUAGES.indexOf(state.lang)] || key;
    Object.entries(params).forEach(([k, v]) => { value = value.replaceAll('{' + k + '}', String(v)); });
    return value;
  }
  function B(action, label, cls = '', extra = '', symbol = '') { return `<button type="button" class="btn ${cls}" data-action="${action}" ${extra}>${symbol ? icon(symbol) : ''}${e(label)}</button>`; }
  function L(action, label, symbol = '', extra = '') { return `<button type="button" class="utility" data-action="${action}" aria-label="${e(label)}" ${extra}>${symbol ? icon(symbol) : ''}<span class="optional-label">${e(label)}</span></button>`; }
  function knownPacks(ref){
    if (ref && HistoricalBuiltin && ref.id===HistoricalBuiltin.OLD_ID && ref.version===HistoricalBuiltin.OLD_VERSION && !historicalBuiltins.length)
      historicalBuiltins=HistoricalBuiltin.list(builtins,Archive);
    return [...new Set([...builtins,...packs,...imported,...cachedGamePacks,...historicalBuiltins])];
  }
  function busy(){return moving||modalClosing||tasks.busy;}
  function syncInteractivity(){
    const locked=tasks.busy||modalClosing;
    $('#header').inert=!!state.modal||locked;main.inert=!!state.modal||locked;dialog.inert=locked;
  }
  function syncHiddenFromStorage(hidden){
    state.hidden=hidden;
    previousLocal.hidden=JSON.stringify(hidden);
    render();
  }
  function flushDeferredUpdates(){
    if(busy())return;
    if(pendingHidden){const hidden=pendingHidden;pendingHidden=null;syncHiddenFromStorage(hidden);}
    if(historyRefreshPending){
      historyRefreshPending=false;
      if(state.view==='home'||state.modal?.type==='history'){
        render();
      }
    }
  }
  function getPack() { return packs.find(p => p.id === state.activePack) || packs[0]; }
  function currentQ() { const g=state.game, q=g?.pack.questions.find(q=>q.id===g.current?.qid); return q ? C.variant(q,g.current.level) : null; }
  function isHidden(packId, qid) { return Object.hasOwn(state.hidden, C.key(packId, qid)); }
  function available(pack) { return pack.questions.filter(q => !isHidden(pack.id, q.id)); }
  function remaining(game) { return C.remaining(game,game.pack.questions.filter(q=>isHidden(game.pack.id,q.id)).map(q=>q.id)); }
  function activeHistory(game) { return game.history.filter(h => !h.voided); }
  function localSnapshot() {
    const game=state.game?Cache.encodeGame(state.game,knownPacks(),Archive):(restoreFailed?saved.game:null);
    return {lang:state.lang,activePack:state.activePack,prefs:JSON.stringify(state.prefs),
      hidden:JSON.stringify(state.hidden),setup:JSON.stringify(state.setup),game:JSON.stringify(game)};
  }
  function persist() {
    try {
      const local=localSnapshot();
      let latest;
      try { latest=JSON.parse(localStorage.getItem(STORAGE)||'{}'); } catch (_) {}
      if(!latest||typeof latest!=='object'||Array.isArray(latest))latest={};
      // Only write fields changed here. An idle tab must never roll back a newer round.
      const next={lang:state.lang,prefs:state.prefs,activePack:state.activePack,hidden:state.hidden,
        setup:state.setup,game:JSON.parse(local.game),resultsHistory:state.resultsHistory};
      for(const key of ['lang','prefs','activePack','setup','hidden']){
        if(Object.hasOwn(latest,key)&&previousLocal[key]===local[key])next[key]=latest[key];
      }
      const remote=JSON.stringify(latest.game??null);
      const diverged=remote!==storedGame&&remote!==local.game;
      if(diverged){
        next.game=latest.game??null;
        if(!conflictWarning&&previousLocal.game!==local.game){
          conflictWarning=true;
          setTimeout(()=>toast(t('saveConflict'),9000),100);
        }
      }
      if(Array.isArray(latest.resultsHistory)){
        const known=new Set(state.resultsHistory.map(item=>item.id));
        const missing=latest.resultsHistory.filter(item=>item&&!known.has(item.id));
        if(missing.length)next.resultsHistory=[...state.resultsHistory,...ResultsHistory.normalize(missing,{strict:false})];
      }
      if(local.hidden!==previousLocal.hidden||localStorage.getItem(HIDDEN_STORAGE)===null)
        localStorage.setItem(HIDDEN_STORAGE,local.hidden);
      localStorage.setItem(STORAGE,JSON.stringify(next));
      if(!diverged){storedGame=local.game;conflictWarning=false;}
      previousLocal=local;
    } catch (_) { if (!cacheWarning) { cacheWarning = true; setTimeout(() => toast(t('cacheFail'), 9000), 100); } }
  }

  function orderHistory(records){return records.sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt)||a.id.localeCompare(b.id));}
  function adoptResultsHistory(records){
    const merged=new Map(state.resultsHistory.map(item=>[item.id,item]));
    for(const item of records)merged.set(item.id,item);
    for(const item of pendingHistoryRecords.values())merged.set(item.id,item);
    state.resultsHistory=orderHistory([...merged.values()]);
  }
  function historyStorageWarning(){historyStorageFailed=true;if(!cacheWarning){cacheWarning=true;toast(t('cacheFail'),9000);}}
  function saveResultsHistory(records){
    const clean=ResultsHistory.normalize(records);
    for(const item of clean)pendingHistoryRecords.set(item.id,item);
    adoptResultsHistory(clean);persist();
    if(!historyStore)return Promise.resolve(state.resultsHistory);
    historyWrites=historyWrites.then(async()=>{
      const stored=await historyStore.merge(clean);
      for(const item of clean)if(pendingHistoryRecords.get(item.id)===item)pendingHistoryRecords.delete(item.id);
      adoptResultsHistory(stored);historyStorageFailed=false;persist();
    }).catch(historyStorageWarning);
    return historyWrites;
  }
  async function refreshResultsHistory(legacyRecords){
    if(!historyStore)return;
    try{
      await historyWrites;
      const records=legacyRecords?await historyStore.addMissing(ResultsHistory.normalize(legacyRecords,{strict:false})):await historyStore.read();
      adoptResultsHistory(records);historyStorageFailed=false;historyRefreshPending=true;flushDeferredUpdates();
    }catch(_){historyStorageWarning();}
  }
  async function flushResultsHistory(){
    await historyWrites;
    if(pendingHistoryRecords.size&&historyStore)await saveResultsHistory([...pendingHistoryRecords.values()]);
    await refreshResultsHistory();
  }

  function reduced() { return state.prefs.reduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function toast(message, duration = 4500) {
    const element = $('#toast'); clearTimeout(toastTimer); element.textContent = message; element.hidden = false;
    if (!reduced()) element.animate([{transform:'translate(-50%, 18px)'},{transform:'translate(-50%, 0)'}], {duration:180,easing:'ease-out'});
    toastTimer = setTimeout(() => { element.hidden = true; }, duration);
  }
  function header() {
    $('#header').innerHTML = `<div class="topbar-inner">
      <button type="button" class="utility brand" data-action="home" aria-label="${e(t('home'))}"><img class="brand-mark" src="assets/icons/quiz-party.svg?v=c007439240" width="36" height="36" alt="" draggable="false"><strong>${e(t('brand'))}</strong></button>
      <nav class="header-actions" aria-label="${e(t('headerNavigation'))}">
        <div class="locale-switch" role="group" aria-label="${e(t('uiLanguage'))}">${C.LANGUAGES.map(l=>`<button data-action="lang" data-lang="${l}" lang="${l}" aria-pressed="${state.lang===l}" aria-label="${e(LANG_NAMES[l])}">${SHORT_NAMES[l]}</button>`).join('')}</div>
        ${L('library',t('library'),'book')}${L('rules',t('rules'),'help')}
        <button class="utility icon-only" data-action="settings" aria-label="${e(t('settings'))}" data-tooltip="${e(t('settings'))}">${icon('settings')}</button>
        <button class="utility icon-only" data-action="fullscreen" aria-label="${e(t((Desktop?desktopFullscreen:!!document.fullscreenElement)?'exitFull':'full'))}" data-tooltip="${e(t((Desktop?desktopFullscreen:!!document.fullscreenElement)?'exitFull':'full'))}">${icon('fullscreen')}</button>
      </nav></div>`;
    document.documentElement.lang = state.lang;
    document.documentElement.dataset.reduced = String(state.prefs.reduced);
    document.title = t('brand');
    $('.skip-link').textContent = t('skip');
  }

  function reconcileView(){
    const g=state.game;
    if(state.view==='question'&&!currentQ()){if(g)g.current=null;state.view=g?'board':'home';}
    if(state.view==='board'){
      if(!g)state.view='home';
      else if(g.current)state.view='question';
      else if(!remaining(g).length){g.finishAfterRound=null;Clock.finish(g);state.resultHistoryId=null;state.view='results';}
    }
    if(state.view==='results'&&!resultGame())state.view='home';
    rememberFinishedGame();
  }
  function render() {
    const focus=!moving&&!state.modal?rememberFocus():null;
    reconcileView();header();
    const screen=[state.view,state.game?.current?.qid,state.game?.current?.phase].join(':');
    if(screen!==renderedScreen){const stage=$('#game-stage');if(stage){stage.scrollTop=0;stage.scrollLeft=0;}renderedScreen=screen;}
    const views = {home:homeView,setup:setupView,board:boardView,question:questionView,library:libraryView,results:resultsView};
    const html=(views[state.view] || homeView)();
    if(questionMedia)questionMedia.render(main,html,state.view==='question'?mediaSource(currentQ()):null);
    else main.innerHTML=html;
    main.className = 'view-' + state.view;
    audio.configure(state.prefs);
    if (state.modal) renderDialog();
    layoutFlows(main);
    initNeoScrollers(main);
    syncInteractivity();syncKeyboard();
    restoreFocus(focus);
  }

  function syncKeyboard() {
    window.NeoKeyboard.refresh({
      root:main, header:$('#header'), dialog:state.modal?dialog:null,
      context:state.modal?'modal-'+state.modal.type:state.view+'-'+(state.game?.current?.phase||''),
      busy,
      contextObj:{
        reservedCodes:state.view==='question'&&state.game?.current?.phase==='answer'&&!state.modal?Array.from({length:4},(_,i)=>'Digit'+(i+1)):[],
        onEscapeEditing:()=>{document.activeElement?.blur();(state.modal?dialog:main).focus({preventScroll:true});},
        onBoardKey:handleBoardKey
      }
    });
    paintBoardSelection();
  }

  function boardSlots() {
    const g=state.game;if(!g)return [];
    const seen=new Set(g.seen);
    return g.board.filter(slot=>!isHidden(g.pack.id,slot.qid)).map(slot=>({...slot,disabled:seen.has(slot.qid)}));
  }
  function paintBoardSelection(focus=false) {
    if(state.view!=='board')return;
    for(const tile of main.querySelectorAll('.board-question-tile')){
      const selected=!tile.disabled&&tile.dataset.qid===state.boardCursor;
      tile.classList.toggle('board-selected',selected);
      tile.setAttribute('aria-pressed',String(selected));
      tile.tabIndex=selected?0:-1;
      let cue=tile.querySelector('.board-focus-cue');
      if(selected){
        tile.setAttribute('aria-keyshortcuts','Enter');
        if(!cue){cue=document.createElement('span');cue.className='board-focus-cue';cue.setAttribute('aria-hidden','true');cue.textContent='Enter';tile.querySelector('.board-tile-meta').append(cue);}
        if(focus){tile.focus({preventScroll:true});tile.scrollIntoView?.({block:'nearest',inline:'nearest'});}
      }else{
        tile.removeAttribute('aria-keyshortcuts');
        cue?.remove();
      }
    }
  }
  function handleBoardKey(event) {
    if(state.view!=='board'||state.modal||!state.game)return false;
    const slots=boardSlots();
    if(event.code==='Enter'){
      // Tab/Space retain normal button access to the header and page controls.
      const control=event.target?.closest?.('button,a[href]');
      if(control&&control.dataset.action!=='pick')return false;
      const slot=slots.find(s=>s.qid===state.boardCursor&&!s.disabled);
      if(slot){audio.unlock();audio.play('click');void pick(slot.qid,slot.level).catch(actionError);}
      return true;
    }
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code))return false;
    const grid=main.querySelector('.board-fixed-grid');
    const columns=grid?getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length:8;
    const index=window.NeoBoardNavigation.move(slots,state.boardCursor,event.code,state.boardPage,columns||8);
    if(index<0)return true;
    state.boardCursor=slots[index].qid;
    const page=Math.floor(index/BOARD_PAGE_SIZE);
    if(page!==state.boardPage){state.boardPage=page;render();}
    paintBoardSelection(true);
    return true;
  }

  async function go(view,change){
    if(moving)return;
    tasks.invalidate();closeModal(true);moving=true;
    const curtain=$('#curtain');
    try{
      if(!reduced())curtain.hidden=false;
      await Motion.play(curtain,[{transform:'translateY(100%)'},{transform:'translateY(0)'}],{duration:110,reduced:reduced()});
      if(change)change();
      if(view==='library'&&state.view!=='library')state.libraryScroll=0;
      state.view=view;render();window.scrollTo(0,0);persist();
      await Motion.play(curtain,[{transform:'translateY(0)'},{transform:'translateY(-105%)'}],{duration:170,reduced:reduced()});
    }finally{curtain.hidden=true;moving=false;syncInteractivity();if(!tasks.busy)main.focus({preventScroll:true});flushDeferredUpdates();}
  }
  function modeStartButton(mode) {
    return `<button type="button" class="mode-start" data-action="mode" data-mode="${e(mode)}" data-key-preferred="Digit${C.MODES.indexOf(mode)+1}"><span>${e(t('play'))}</span>${icon('arrow')}</button>`;
  }
  function homeView() {
    const g=state.game;
    const players = e(t('sharedScreen', {range:'2–8'})).replace('2–8','<strong class="big-range">2–8</strong>');
    return `<section class="home-hero"><h1 class="display home-title">${e(t('hero'))}</h1><p class="people-line">${players}</p></section>
    <section class="mode-grid" aria-label="${e(t('play'))}">
      <article class="mode-card main-mode"><h2>${e(t('together'))}</h2><p>${e(t('togetherDesc'))}</p>${modeStartButton('together')}<span class="mode-note">${e(t('togetherNote'))}</span><span class="playing-cards" aria-hidden="true"><span class="playing-card">1</span><span class="playing-card">2</span><span class="playing-card">3</span></span></article>
      <article class="mode-card buzz-mode"><h2>${e(t('buzz'))}</h2><p>${e(t('buzzDesc'))}</p>${modeStartButton('buzz')}<span class="mode-arrow buzz-symbol" aria-hidden="true">${icon('bolt')}</span></article>
      <article class="mode-card turns-mode"><h2>${e(t('turns'))}</h2><p>${e(t('turnsDesc'))}</p>${modeStartButton('turns')}<span class="mode-arrow turns-symbol" aria-hidden="true">${icon('refresh')}</span></article>
    </section>
    <div class="home-actions"><div class="row">${B('import-save',t('importSave'),'small','','upload')}${B('export-save',t('exportSave'),'small',g?'':'disabled','download')}${B('results-history',t('resultsHistoryCount',{n:state.resultsHistory.length}),'small','','trophy')}</div>${g&&!g.finished?`<div class="resume-inline"><span>${e(t(g.mode))} · ${e(t('completed',{n:activeHistory(g).length}))}</span>${B('resume',t('resume'),'primary small','','arrow')}</div>`:g?.finished?`<div class="resume-inline">${B('resume',t('viewResults'),'small','','trophy')}</div>`:''}</div>`;
  }
  function packTitle(pack) {
    if (!bankProvider) return builtins.some(p=>p.id===pack.id) ? t('builtin') : (pack.title?.[state.lang]||pack.id);
    const compositeTitle=composite?.pack?.title?.[state.lang];
    if (compositeTitle && pack.title?.[state.lang]===compositeTitle) return pack.title[state.lang];
    if ([...builtins,...historicalBuiltins].some(p=>p.id===pack.id&&p.version===pack.version&&Archive.fingerprint(p)===Archive.fingerprint(pack))) return t('builtin');
    return pack.title?.[state.lang]||pack.id;
  }
  function participationKey(mode,q) {
    if(mode==='turns')return 'participationTurns';
    return C.isCollective(mode,q)?'participationAll':'participationBuzz';
  }
  function questionBadges(q,mode,compact=false) {
    const type=compact?(q.type==='choice'?'tileChoice':'tileOpen'):q.type;
    return `<span class="${compact?'board-tile-tags':'question-tags'}"><span class="${compact?'board-tile-type':'tag black'}" data-label="question-type">${e(t(type))}</span><span class="${compact?'board-tile-participation':'tag'}" data-label="participation">${e(t(participationKey(mode,q)))}</span></span>`;
  }
  function tierPoints(pack,level){return level<=4?level*100:pack.schemaVersion===3?(level-4)*200:level*100;}
  function packPickerButton(context) {
    const all=context==='library'&&state.library.filter==='hidden'&&state.library.scope==='all';
    return `<button class="pack-picker" data-action="pack-picker" data-context="${context}" aria-haspopup="dialog"><span>${icon('book')}<span class="pack-name">${e(all?t('allPacks'):packTitle(getPack()))}</span></span></button>`;
  }

  function selectedCategories(pack=getPack()) {
    const choice=state.setup.tagFilter;
    return Categories.normalizeSelection(pack,choice?.packId===pack.id?choice.selectedIds:undefined);
  }
  function setupQuestions(pack=getPack()) { return Categories.filterQuestions(pack,selectedCategories(pack),available(pack)); }
  function setCategories(ids) {
    const pack=getPack();state.setup.tagFilter={packId:pack.id,selectedIds:Categories.normalizeSelection(pack,ids)};
    setupPlanCache=null;state.setup.questionCount=normalizeRoundChoice(pack);
  }
  function roundConfig(pack=getPack(),mode=state.setup.mode,players=state.setup.count) {
    const mediaTest=pack?.id==='media-test';
    const step=mode==='turns'?Math.max(2,players):(mediaTest?pack.questions.length:12);
    const eligible=setupQuestions(pack);
    const min=mediaTest?Math.floor(pack.questions.length/step)*step:
      mode==='turns'?Math.max(step,Math.ceil(8/step)*step):12;
    const choiceCount=eligible.reduce((n,q)=>n+(C.forms(q).includes('choice')?1:0),0);
    const openCount=eligible.reduce((n,q)=>n+(C.forms(q).includes('open')?1:0),0);
    let max=Math.floor(Math.min(eligible.length,96)/step)*step;
    const feasible=n=>Math.max(Math.ceil(5*n/8),n-openCount)<=Math.min(Math.floor(6*n/8),choiceCount);
    while(max>=min&&!feasible(max))max-=step;
    return {step,min,max};
  }
  function maxRoundQuestions(pack=getPack(),mode=state.setup.mode,players=state.setup.count) {
    return roundConfig(pack,mode,players).max;
  }
  function normalizeRoundChoice(pack=getPack(),n=state.setup.questionCount) {
    const cfg=roundConfig(pack),max=cfg.max;
    if(max<cfg.min)return 0;
    return Math.max(cfg.min,Math.min(max,Math.floor((Number(n)||24)/cfg.step)*cfg.step));
  }
  function roundPlan(pack,count) {
    const allowed=new Set(setupQuestions(pack).map(q=>q.id));
    const excluded=pack.questions.filter(q=>!allowed.has(q.id)).map(q=>q.id), key=excluded.join('|');
    if(!setupPlanCache||setupPlanCache.pack!==pack||setupPlanCache.count!==count||setupPlanCache.key!==key||setupPlanCache.mode!==state.setup.mode) {
      setupPlanCache={pack,count,key,mode:state.setup.mode,plan:C.planBoard(pack,excluded,count,Math.random,(state.setup.mode==='turns'||pack?.id==='media-test')?{flexibleCount:true}:undefined)};
    }
    return setupPlanCache.plan;
  }
  function balancePreview(plan,count) {
    const content=plan.feasible?
      `<div class="balance-levels">${plan.counts.map((n,i)=>`<div class="balance-level" data-level="${i+1}" data-count="${n}"><small>${e(t(i<4?'tileChoice':'tileOpen'))}</small><strong>${tierPoints(getPack(),i+1)}</strong><span>× ${n}</span></div>`).join('')}</div><p>${e(t('balanceRatio',{percent:Math.round(plan.choiceCount/count*1000)/10}))}</p>`:
      `<p class="balance-warning" role="status">${e(t(!selectedCategories().length?'noCategories':bankProvider&&localLibrary?.mode==='replace'?'balanceUnavailableMerge':'balanceUnavailable'))}</p>`;
    return `<section class="setup-balance" aria-label="${e(t('balanceTitle'))}"><h2>${e(t('balanceTitle'))}</h2>${content}</section>`;
  }
  function setupView() {
    const s=state.setup;
    const cfg=roundConfig(getPack(),s.mode,s.count), maxRounds=cfg.max, step=normalizeRoundChoice(getPack(),s.questionCount);
    const plan=roundPlan(getPack(),step);
    return `<div class="back-line">${B('home',t('back'),'small','','back')}</div><section class="setup-layout"><div class="setup-left"><div class="kicker">${e(t('setupKicker'))}</div><h1 class="display">${e(t('setupTitle'))}</h1><p>${e(t('setupSub'))}</p><div class="rule-ticket"><strong>${e(t(s.mode))}</strong><p>${e(t('rules'+({together:'Together',buzz:'Buzz',turns:'Turns'}[s.mode])))}</p></div>${balancePreview(plan,step)}</div>
      <div class="panel setup-panel"><div class="field-label">${e(t('playerCount'))}</div><div class="count-switch" aria-label="${e(t('playerCount'))}">${[2,3,4,5,6,7,8].map(n=>`<button data-action="count" data-count="${n}" data-key-preferred="Digit${n}" aria-pressed="${s.count===n}">${n}</button>`).join('')}</div>
      <div class="round-picker"><div class="round-picker-heading"><span class="field-label">${e(t('roundQuestionCount'))}</span><span class="round-picker-help">${e(getPack().id==='media-test'?packTitle(getPack()):t(s.mode==='turns'?'roundStepHintTurns':'roundStepHint',{step:cfg.step,max:maxRounds}))}${s.mode==='turns'?` · ${e(t('roundPerPlayer',{n:Math.floor(step/s.count)}))}`:''}</span></div>
      ${getPack().id==='media-test'?`<div class="round-stepper"><output>${step||'—'} <small>${e(t('roundQuestionUnit'))}</small></output></div>`:`<div class="round-stepper" aria-label="${e(t('roundQuestionCount'))}"><button type="button" data-action="question-count" data-delta="-${cfg.step}" data-key-preferred="Minus" ${step<=cfg.min?'disabled':''} aria-label="${e(t('roundLess',{n:cfg.step}))}">−${cfg.step}</button><output>${step||'—'} <small>${e(t('roundQuestionUnit'))}</small></output><button type="button" data-action="question-count" data-delta="${cfg.step}" data-key-preferred="Equal" ${step>=maxRounds?'disabled':''} aria-label="${e(t('roundMore',{n:cfg.step}))}">+${cfg.step}</button></div>`}</div>
      <div class="names-heading"><span class="field-label">${e(t('names'))}</span><span id="name-limit" class="hint">${e(t('nameLimit'))}</span></div><div class="name-grid">${Array.from({length:s.count},(_,i)=>`<label class="name-field"><span aria-hidden="true">${i+1}</span><input data-name="${i}" autocomplete="off" aria-describedby="name-limit" value="${e(s.names[i])}" aria-label="${e(t('player',{n:i+1}))}" placeholder="${e(t('player',{n:i+1}))}"></label>`).join('')}</div>
      <div class="setup-pack-row"><span class="field-label">${e(t('pack'))}</span>${packPickerButton('setup')}</div>
      <div class="setup-filter-row"><span class="field-label">${e(t('categoryFilter'))}</span>${B('categories',t('selectedCategories',{n:selectedCategories().length,total:Categories.listGroups(getPack()).length}),'small','aria-haspopup="dialog"','settings')}</div>
      ${B('start',t('start'),'primary btn-wide',!plan.feasible?'disabled':'','arrow')}</div></section>`;
  }

  function scoresStrip() {
    const g = state.game, totals = C.scores(g), active = g.current ? g.current.answerer : (g.mode === 'turns' ? C.currentPlayer(g) : null);
    return `<div class="scores-strip" style="--players:${g.players.length}">${g.players.map((name,i)=>`<div class="score-card ${active===i?'active-player':''}"><div class="score-name" title="${e(name)}"><span class="player-index">${String(i+1).padStart(2,'0')}</span>${e(name)}</div><strong class="score-number" data-score="${i}">${totals[i]}</strong></div>`).join('')}</div>`;
  }
  function questionTag(q,pack,language=state.lang) { return Categories.labelsFor(pack,q)[language]; }
  function libraryScrollFrame(inner) {
    return `<section class="neo-scroll-frame library-scroll" data-scroll-kind="library"><div class="neo-scroll-viewport" tabindex="0" role="region" aria-label="${e(t('library'))}"><div class="neo-scroll-content">${inner}</div></div><div class="neo-scroll-rail" aria-hidden="true"><div class="neo-scroll-thumb"></div></div></section>`;
  }
  function boardView() {
    const g=state.game;
    const qmap=new Map(g.pack.questions.map(q=>[q.id,q]));
    const seen=new Set(g.seen);
    const visible=g.board.map((b,i)=>({...b,number:i+1})).filter(b=>!isHidden(g.pack.id,b.qid));
    const pages=Math.max(1,Math.ceil(visible.length/BOARD_PAGE_SIZE));
    state.boardPage=Math.max(0,Math.min(state.boardPage,pages-1));
    const begin=state.boardPage*BOARD_PAGE_SIZE;
    const selected=window.NeoBoardNavigation.select(boardSlots(),state.boardCursor,state.boardPage);
    state.boardCursor=selected<0?null:visible[selected].qid;
    const cards=visible.slice(begin,begin+BOARD_PAGE_SIZE).map(b=>{
      const base=qmap.get(b.qid),variant=C.variant(base,b.level),points=variant.points,used=seen.has(b.qid),label=questionTag(base,g.pack);
      return `<button type="button" class="board-question-tile ${used?'taken':''}" data-action="pick" data-qid="${e(b.qid)}" data-level="${b.level}" data-points="${points}" data-type="${variant.type}" data-number="${b.number}" ${used?'disabled':''} aria-label="${e(t('questionNumber',{n:b.number})+' · '+t('selectQ',{p:points})+' · '+t(variant.type)+' · '+t(participationKey(g.mode,variant))+' · '+label)}"><span class="board-tile-row"><strong>${points} <small>${e(t('points'))}</small></strong>${questionBadges(variant,g.mode,true)}</span><span class="board-tile-tag" title="${e(label)}">${e(label)}</span><span class="board-tile-meta"><span class="board-tile-number">#${String(b.number).padStart(2,'0')}</span>${used?`<span class="board-tile-chosen">${e(t('pickedQuestion'))}</span>`:''}</span></button>`;
    }).join('');
    const pager=pages>1?`<nav class="board-pagination" aria-label="${e(t('boardTitle'))}">${B('board-prev',t('prev'),'small',state.boardPage===0?'disabled':'','back')}<span class="board-page-count" aria-live="polite">${state.boardPage+1} / ${pages}</span>${B('board-next',t('nextPage'),'small',state.boardPage===pages-1?'disabled':'','arrow')}</nav>`:'';
    const pickerIndex=activeHistory(g).length%g.players.length;
    const pending=Number.isInteger(g.finishAfterRound)?turnFinishStatus(g):null;
    const pendingHint=pending?'<span class="tag yellow" role="status">'+e(t('finishRoundNotice',{remaining:pending.remaining}))+'</span>':'';
    return `<div class="page-top"><div><h1>${e(t('boardTitle'))}</h1></div><div class="row"><span class="tag yellow">${e(t(g.mode))}</span>${B('finish',t('finish'),'small','','flag')}</div></div>${scoresStrip()}
      <div class="board-toolbar"><div class="row">${pendingHint}<span class="tag black">${e(t('questionPicker',{name:g.players[g.mode==='turns'?C.currentPlayer(g):pickerIndex]}))}</span></div><span class="kicker">${state.lang==='en'?'100 / 200 / 300 / 400':'100、200、300、400'} ${e(t('points'))} · ${e(t('tileChoice'))} / ${(g.pack.schemaVersion===3?[200,400,600,800]:[500,600,700,800]).join(state.lang==='en'?' / ':'、')} ${e(t('points'))} · ${e(t('tileOpen'))}</span></div>
      <section class="board-fixed-grid" style="--board-rows:${Math.max(1,Math.ceil(Math.min(BOARD_PAGE_SIZE,visible.length-begin)/8))}" role="group" aria-label="${e(t('boardTitle'))}">${cards||`<div class="board-empty">${e(t('noMatches'))}</div>`}</section>
      <div class="board-footer"><span>${e(packTitle(g.pack))}</span>${pager||`<span class="board-keyboard-help">${e(t(state.boardCursor?'boardKeys':'boardKeysEmpty'))}</span>`}<span>${e(t('roundProgress',{n:activeHistory(g).length,total:g.questionTarget||g.board.length}))}</span></div>`;
  }

  function flow(text,id,size=30) {
    return `<div class="flow" data-flow-id="${e(id)}" data-flow-text="${e(text)}" data-font-size="${size}"><div class="flow-text">${e(text)}</div></div>`;
  }
  function flowPager(group) {
    return `<nav class="flow-nav" data-flow-group="${e(group)}" aria-label="${e(t('contentPages'))}" hidden><button type="button" data-action="flow-page" data-step="-1" aria-label="${e(t('prev'))}">${icon('back')}</button><span aria-live="polite"></span><button type="button" data-action="flow-page" data-step="1" aria-label="${e(t('nextPage'))}">${icon('arrow')}</button></nav>`;
  }
  function layoutFlows(root) {
    const flows=[...root.querySelectorAll('.flow')];
    root.querySelectorAll('[data-flow-group-root] > .flow-nav').forEach(nav=>nav.hidden=true);
    const measure=()=>flows.forEach(el=>{
      const content=el.querySelector('.flow-text'),text=el.dataset.flowText,size=Number(el.dataset.fontSize);
      if(!el.clientHeight||!el.clientWidth)return;
      content.style.fontSize=size+'px';
      const key=JSON.stringify([text,content.clientWidth,content.clientHeight,size,document.fonts?.status]);
      let pages=flowCache.get(key);
      if(!pages){
        content.textContent=text;
        const fits=()=>content.scrollHeight<=content.clientHeight+1&&content.scrollWidth<=content.clientWidth+1;
        pages=[text];
        if(!fits()){
          pages=[];const chars=Array.from(text);let at=0;
          while(at<chars.length){
            let lo=1,hi=chars.length-at,best=1;
            while(lo<=hi){const mid=(lo+hi)>>1;content.textContent=chars.slice(at,at+mid).join('');if(fits()){best=mid;lo=mid+1;}else hi=mid-1;}
            let cut=best;
            if(at+cut<chars.length){const part=chars.slice(at,at+cut).join(''),space=part.lastIndexOf(' ');if(space>part.length*.7)cut=Array.from(part.slice(0,space+1)).length;}
            const page=chars.slice(at,at+cut).join('').trim();if(page)pages.push(page);at+=cut;
          }
        }
        if(!pages.length)pages=[''];
        if(flowCache.size>512)flowCache.clear();flowCache.set(key,pages);
      }
      flowData.set(el,{pages,index:0});paintFlow(el);
    });
    measure();
    window.NeoFlowNavigation.refresh(root,{flowData,flowPages:state.flowPages,paintFlow});
    // Shared page controls consume their own row, outside the language cells.
    if(root.querySelector('.flow-nav:not([hidden])')){
      measure();window.NeoFlowNavigation.refresh(root,{flowData,flowPages:state.flowPages,paintFlow});
    }
  }
  function paintFlow(el) {
    const entry=flowData.get(el);if(entry)el.querySelector('.flow-text').textContent=entry.pages[entry.index];
  }
  /* The browser handles clipping, but the visible rail, thumb, wheel/key and drag
     behavior are authored in this game, not native browser chrome. */
  function initNeoScrollers(root) {
    root.querySelectorAll('[data-scroll-kind]').forEach(frame=>{
      const viewport=frame.querySelector('.neo-scroll-viewport'),content=frame.querySelector('.neo-scroll-content'),rail=frame.querySelector('.neo-scroll-rail'),thumb=frame.querySelector('.neo-scroll-thumb');
      const measureRowPitch=()=>parseFloat(getComputedStyle(frame).getPropertyValue('--library-row-pitch'))||116;
      let rowPitch=measureRowPitch(),draw=()=>{};
      if(libraryRows.length) {
        const space=content.querySelector('.library-virtual-space');
        let start=-1;
        draw=()=>{
          const first=Math.max(0,Math.floor(viewport.scrollTop/rowPitch)-2);
          const end=Math.min(libraryRows.length,first+Math.ceil(viewport.clientHeight/rowPitch)+6);
          if(first===start&&space.children.length===end-first)return;start=first;
          space.innerHTML=libraryRows.slice(first,end).map((entry,i)=>libraryRow(entry,first+i)).join('');
        };
        viewport.addEventListener('scroll',draw,{passive:true});
        draw();
      }
      const update=()=>{
        const full=viewport.scrollHeight,visible=viewport.clientHeight,canScroll=full>visible+2;
        rail.hidden=!canScroll;
        if(!canScroll)return;
        const track=rail.clientHeight,thumbH=Math.max(56,track*visible/full),available=track-thumbH;
        thumb.style.height=thumbH+'px';thumb.style.transform=`translateY(${available*viewport.scrollTop/(full-visible)}px)`;
      };
      viewport.addEventListener('scroll',()=>{state.libraryScroll=viewport.scrollTop;update();syncKeyboard();},{passive:true});
      frame.addEventListener('layout',()=>{
        const nextPitch=measureRowPitch();
        if(nextPitch!==rowPitch){viewport.scrollTop=viewport.scrollTop/rowPitch*nextPitch;rowPitch=nextPitch;}
        draw();update();
      });
      rail.addEventListener('pointerdown',ev=>{
        ev.preventDefault();const rect=rail.getBoundingClientRect(),h=thumb.getBoundingClientRect().height;
        const scrollToPointer=y=>{let fraction=(y-rect.top-h/2)/(rect.height-h);fraction=Math.max(0,Math.min(1,fraction));viewport.scrollTop=fraction*(viewport.scrollHeight-viewport.clientHeight);};
        rail.setPointerCapture(ev.pointerId);scrollToPointer(ev.clientY);
        const move=x=>scrollToPointer(x.clientY);
        const release=()=>{rail.removeEventListener('pointermove',move);rail.removeEventListener('pointerup',release);rail.removeEventListener('pointercancel',release);};
        rail.addEventListener('pointermove',move);rail.addEventListener('pointerup',release);rail.addEventListener('pointercancel',release);
      });
      viewport.addEventListener('keydown',ev=>{
        if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();viewport.scrollBy({top:ev.key==='ArrowDown'?rowPitch:-rowPitch,behavior:reduced()?'instant':'smooth'});}
        if(ev.key==='Home'||ev.key==='End'){ev.preventDefault();viewport.scrollTop=ev.key==='Home'?0:viewport.scrollHeight;}
      });
      viewport.scrollTop=state.libraryScroll;
      viewport.dispatchEvent(new Event('scroll'));
      requestAnimationFrame(update);
    });
  }
  function questionBody(q) {
    const text=triplePrompt(q);
    return q.media&&window.QuizMedia?'<div class="qm-body">'+text+window.QuizMedia.slot+'</div>':text;
  }
  function triplePrompt(q, compact=false) {
    const group='prompt-'+q.id+'-'+(q.type||'base');
    return `<div class="flow-group prompt-group" data-flow-group-root="${e(group)}"><div class="prompt-grid">${C.LANGUAGES.map(l=>`<section class="lang-cell prompt-cell" lang="${l}"><span class="language-label">${LANG_NAMES[l]}</span>${flow(q.locales[l].prompt,group+'-'+l,32)}</section>`).join('')}</div>${flowPager(group)}</div>`;
  }
  function answerText(q,language){
    const tr=q.locales[language];if(q.type==='choice')return tr.optionLabels[q.correctOptionId];
    return [tr.answer,...(Array.isArray(tr.acceptedAnswers)?tr.acceptedAnswers:[])].filter((value,index,list)=>value&&list.indexOf(value)===index).join(' / ');
  }
  function tripleAnswer(q) {
    const group='answer-'+q.id;
    return `<section class="answer-panel"><h2 class="section-title">${icon('check')}${e(t('answer'))}${q.type==='choice'?` · ${String.fromCharCode(65+q.options.indexOf(q.correctOptionId))}`:''}</h2><div class="flow-group answer-group" data-flow-group-root="${e(group)}"><div class="triple-grid answer-grid">${C.LANGUAGES.map(l=>`<div class="lang-cell" lang="${l}"><span class="language-label">${LANG_NAMES[l]}</span>${flow(answerText(q,l),group+'-'+l,30)}</div>`).join('')}</div>${flowPager(group)}</div></section>`;
  }
  function optionsView(q,cur,interactive,revealed) {
    if(q.type!=='choice')return '';
    const group='options-'+q.id;
    return `<div class="flow-group options-area" data-flow-group-root="${e(group)}"><div class="options-list" style="--options:${q.options.length}" role="group" aria-label="${e(t('choice'))}">${q.options.map((id,i)=>{
      const correct=revealed&&id===q.correctOptionId,wrong=revealed&&cur?.selected===id&&!correct,letter=String.fromCharCode(65+i);
      return `<div class="option-row ${interactive?'option-clickable':''} ${cur?.selected===id?'selected':''} ${correct?'correct-answer':''} ${wrong?'wrong-answer':''}" ${interactive?`data-action="option" data-option="${e(id)}"`:''}>${interactive?`<button type="button" class="option-index" data-action="option" data-option="${e(id)}" data-key-preferred="Digit${i+1}" aria-pressed="${cur?.selected===id}" aria-label="${e(t('pickOption',{n:letter}))}">${letter}</button>`:`<span class="option-index">${letter}${correct?icon('check'):wrong?icon('cross'):''}</span>`}${C.LANGUAGES.map(l=>`<div class="option-text" lang="${l}">${flow(q.locales[l].optionLabels[id],'option-'+q.id+'-'+id+'-'+l,27)}</div>`).join('')}</div>`;
    }).join('')}</div>${flowPager(group)}</div>`;
  }

  function tools(q,packId) {
    const attrs=`data-qid="${e(q.id)}" data-pack="${e(packId)}"`;
    return `<div class="question-tools">${B('hide',t('remove'),'small',attrs+' data-key-preferred="Digit8"','eye')}</div>`;
  }

  function canEditJudgment(g,q,cur) {
    return !!q&&!cur.pass&&(q.type==='open'||C.isCollective(g.mode,q)||(g.rulesVersion<5&&g.mode==='buzz'));
  }
  function hasAnswerer(game,current) {
    return Number.isInteger(current.answerer)&&current.answerer>=0&&current.answerer<game.players.length;
  }
  function canChooseOption(game,question,current) {
    return current.phase==='answer'&&question.type==='choice'&&!C.isCollective(game.mode,question)&&hasAnswerer(game,current);
  }
  function questionInstruction(game,q,cur) {
    if(C.isCollective(game.mode,q))return t(cur.collectiveReady?'collectiveReadyHint':'collectiveHint');
    const name=game.players[cur.answerer];
    if(C.isRace(game.mode,q)){
      if(!hasAnswerer(game,cur))return t('chooseBuzzerFirst');
      if(q.type==='open')return t('raceOpenReady',{n:name});
      if(!cur.selected)return t('raceChoiceNext',{n:name});
      return t('raceChoiceReady',{n:name,option:String.fromCharCode(65+q.options.indexOf(cur.selected))});
    }
    if(q.type==='open')return t('turnOpenReady',{n:name});
    return cur.selected?t('turnChoiceReady',{option:String.fromCharCode(65+q.options.indexOf(cur.selected))}):t('turnChoiceNext');
  }
  function passAction(game,q,cur) {
    if(game.mode==='turns')return 'passTurns';
    if(C.isCollective(game.mode,q))return 'passCollective';
    return hasAnswerer(game,cur)?'abandonAnswer':'passRace';
  }
  function questionView() {
    const g=state.game,q=currentQ(),cur=g?.current;
    // A V2 save can be paused before choosing a spoken-answer contestant.
    // Keep recorded answerers, but assign an unanswered turn to the current player.
    if(g.mode==='turns'&&cur.answerer===null)cur.answerer=C.currentPlayer(g);
    const race=C.isRace(g.mode,q),all=C.isCollective(g.mode,q),reveal=cur.phase!=='answer';
    const buzzOrder=Array.from({length:g.players.length},(_,i)=>(i+activeHistory(g).length)%g.players.length);
    return `<div class="question-top"><div class="row">${B('question-back',t('back'),'small','','back')}<span class="tag question-type-marker" data-question-type="${q.type}">${e(t(g.mode))}${g.rulesVersion<5?' · '+e(t('legacyRound')):''}</span></div>${reveal?tools(q,g.pack.id):''}</div>
      ${scoresStrip()}<div class="question-content ${reveal?'revealed':'answering'} ${q.type==='open'?'is-open':''} ${race?'is-race':''}">
      <section class="question-panel" data-question-type="${q.type}"><div class="question-band"><div class="row"><strong>${e(questionTag(g.pack.questions.find(x=>x.id===q.id),g.pack))}</strong>${questionBadges(q,g.mode)}</div><span class="question-value">${q.points}<small>${e(t('points'))}</small></span></div>${questionBody(q)}</section>
      ${!reveal?`<div class="question-instruction">${icon(race?'bolt':all?'users':'card')}<span>${e(questionInstruction(g,q,cur))}</span>${!all&&!race?`<strong>${e(t('answerer',{name:g.players[cur.answerer]}))}</strong>`:''}</div>`:''}
      ${!reveal&&race?`<section class="answerer-panel"><strong>${e(t('whoBuzzed'))}</strong><div class="answerer-buttons">${buzzOrder.map(i=>B('answerer',g.players[i],Array.from(g.players[i]).length>8?'small long-name':'small',`data-player="${i}" data-key-preferred="${'Key'+'ASDFGHJK'[i]}" aria-pressed="${cur.answerer===i}"`)).join('')}</div></section>`:''}
      ${!reveal?B('pass',t(g.rulesVersion<5?'legacySkip':passAction(g,q,cur),{h:C.wrongCost(g.mode,q,g.rulesVersion)}),'small','','cross'):''}
      ${!reveal?optionsView(q,cur,canChooseOption(g,q,cur),false):''}
      ${reveal?tripleAnswer(q):''}
      ${cur.phase==='judge'?judgmentView(q,cur):''}${cur.phase==='scored'?scoredView(q,cur):''}</div>
      <div class="question-bottom"><span class="hint">${e(t(C.wrongCost(g.mode,q,g.rulesVersion)>0?'racePenalty':'noPenalty',{p:q.points,h:C.wrongCost(g.mode,q,g.rulesVersion)}))}</span><div class="row">${reveal&&q.type==='choice'?B('inspect',t('viewOptions'),'small',`data-qid="${e(q.id)}" data-pack="${e(g.pack.id)}"`,'card'):''}${(cur.phase==='answer'||cur.phase==='judge'||cur.phase==='scored')?B('void-question',t('voidQuestion'),'small','','cross'):''}${cur.phase==='answer'?B('reveal',t(g.rulesVersion>=5&&all?(cur.collectiveReady?'reveal':'readyToReveal'):'reveal'),'primary',revealBlock(g,q,cur)?'disabled':'','eye'):cur.phase==='judge'?B('commit',t('commit'),'primary',canCommit()?'':'disabled','check'):`${canEditJudgment(g,q,cur)?B('edit',t('editJudgment'),'small','','refresh'):''}${B('next',t(roundDue(g)?'viewResults':'next'),'primary','','arrow')}`}</div></div>`;
  }

  function targets() {
    const g=state.game, q=currentQ();
    return C.isCollective(g.mode,q) ? g.players.map((_,i)=>i) : [g.current.answerer];
  }
  function canCommit() { return targets().every(i=>Number.isInteger(i)&&typeof state.game.current.judgments[i]==='boolean'); }
  function judgmentView(q,cur) {
    const g=state.game, ids=targets(), n=ids.filter(i=>typeof cur.judgments[i]==='boolean').length;
    if(g.mode==='turns'||(q.type==='choice'&&!C.isCollective(g.mode,q)&&g.rulesVersion>=5))return turnReview(q,cur);
    return `<section class="judging-section"><div class="judge-heading"><div><h2>${e(t(ids.length===1?'judgingSingle':'judging'))}</h2><p>${e(t(ids.length===1?'judgeSingleSub':'judgeSub'))}</p></div><div class="row judge-bulk">${ids.length>1?B('judge-all',t('allCorrect'),'small','data-result="true" data-key-preferred="KeyC"','check')+B('judge-all',t('allWrong'),'small','data-result="false" data-key-preferred="KeyV"','cross'):''}<span class="tag yellow">${e(t('judgedCount',{n,total:ids.length}))}</span></div></div><div class="judge-grid ${ids.length===1?'single':''}">${ids.map(i=>{
      const v=cur.judgments[i];return `<div class="judge-card" data-result="${v===true?'correct':v===false?'wrong':'pending'}"><div class="judge-name"><strong>${e(g.players[i])}</strong><span>${e(t(typeof v==='boolean'?(v?'correct':'wrong'):'pending'))}</span></div><div class="judge-actions"><button data-action="judge" data-player="${i}" data-result="true" data-key-preferred="${ids.length===1?'KeyC':'Digit'+[1,2,3,4,5,6,9,0][i]}" aria-pressed="${v===true}" aria-label="${e(g.players[i]+' '+t('correct'))}">${icon('check')}${e(t('correct'))}</button><button data-action="judge" data-player="${i}" data-result="false" data-key-preferred="${ids.length===1?'KeyV':'Key'+'ASDFGHJK'[i]}" aria-pressed="${v===false}" aria-label="${e(g.players[i]+' '+t('wrong'))}">${icon('cross')}${e(t('wrong'))}</button></div></div>`;
    }).join('')}</div></section>`;
  }
  function turnReview(q,cur) {
    const name=state.game.players[cur.answerer], judgment=cur.judgments[cur.answerer], ready=typeof judgment==='boolean';
    const delta=ready?(judgment?q.points:-C.wrongCost(state.game.mode,q,state.game.rulesVersion)):null;
    const outcome=ready?t(judgment?'turnCorrect':'turnWrong'):t('turnJudge');
    const controls=q.type==='open'?`<div class="turn-judge-actions">${B('judge',t('correct'),'small',`data-player="${cur.answerer}" data-result="true" data-key-preferred="KeyC" aria-pressed="${judgment===true}"`,'check')}${B('judge',t('wrong'),'small',`data-player="${cur.answerer}" data-result="false" data-key-preferred="KeyV" aria-pressed="${judgment===false}"`,'cross')}</div>`:'';
    return `<section class="turn-review" data-result="${ready?(judgment?'correct':'wrong'):'pending'}" aria-live="polite"><div><p class="turn-review-player">${e(t('answerer',{name}))}${q.type==='choice'?` · ${e(t('selectedAnswer',{option:String.fromCharCode(65+q.options.indexOf(cur.selected))}))}`:''}</p><h2>${e(outcome)}</h2><p>${e(t(ready?'turnConfirmHint':'turnJudgeHint'))}</p>${controls}</div><strong class="turn-review-delta">${delta===null?'—':delta>0?'+'+delta:delta}</strong></section>`;
  }
  function scoredView(q,cur) {
    const h=state.game.history.find(h=>h.key===C.key(state.game.pack.id,q.id)&&!h.voided);
    if(state.game.mode==='turns'){
      const delta=h?.deltas[cur.answerer]||0;
      return `<section class="score-result turn-scored"><h2>${e(t('scored'))}</h2><div class="delta"><span>${e(state.game.players[cur.answerer])}</span><strong class="score-pop">${delta>0?'+':''}${delta}</strong></div></section>`;
    }
    return `<section class="score-result"><h2>${e(t('scored'))}</h2><div class="score-deltas">${(h?.deltas||[]).map((d,i)=>`<span class="delta"><span>${e(state.game.players[i])}</span><strong class="score-pop">${d>0?'+':''}${d}</strong></span>`).join('')}</div></section>`;
  }
  const librarySearchIndex=new WeakMap();
  function searchableQuestion(pack,q){
    let index=librarySearchIndex.get(pack);if(!index){index=new Map(pack.questions.map(item=>[item.id,(item.id+' '+JSON.stringify(item.locales)+' '+JSON.stringify(item.tag||item.tags||'')).toLocaleLowerCase()]));librarySearchIndex.set(pack,index);}
    return index.get(q.id)||'';
  }
  function allLibraryEntries() {
    const pack=getPack(),lib=state.library,hidden=lib.filter==='hidden',query=lib.query.trim().toLocaleLowerCase();
    let entries;
    if(hidden)entries=Object.values(state.hidden).filter(r=>r&&r.packId&&r.questionId).filter(r=>lib.scope==='all'||r.packId===state.activePack).map(r=>({p:packs.find(p=>p.id===r.packId),r,q:packs.find(p=>p.id===r.packId)?.questions.find(q=>q.id===r.questionId)})).sort((a,b)=>(b.r.hiddenAt||'').localeCompare(a.r.hiddenAt||''));
    else entries=available(pack).map(q=>({p:pack,q,r:null}));
    return entries.filter(({p,q,r})=>!query||(q?searchableQuestion(p,q).includes(query):((r?.questionId||'')+' '+JSON.stringify(r?.prompts||{})).toLocaleLowerCase().includes(query)));
  }
  function libraryRow({p,q,r},index) {
    const pid=p?.id||r.packId,id=q?.id||r.questionId,attrs=`data-pack="${e(pid)}" data-qid="${e(id)}"`;
    const base=q?.locales||Object.fromEntries(C.LANGUAGES.map(l=>[l,{prompt:r.prompts?.[l]||t('unavailableQuestion')}]));
    const tag=q?questionTag(q,p):'';
    return `<article class="library-compact-row" data-virtual-index="${index}" style="--library-index:${index}"><div class="library-mini-meta"><span class="tag ${r?'pink':'yellow'}">${e(tag||t('hiddenTitle'))}</span><span class="lib-question-id" title="${e(id)}">${e(id)}</span></div><div class="library-preview-columns">${C.LANGUAGES.map(l=>`<div class="library-preview-text" lang="${l}" title="${e(base[l]?.prompt||'')}">${e(base[l]?.prompt||'')}</div>`).join('')}</div><div class="library-mini-actions">${q?B('inspect',t('inspect'),'small',attrs,'eye'):''}${r?B('restore',t('restore'),'small primary',attrs,'refresh'):B('hide',t('remove'),'small',attrs,'eye')}</div></article>`;
  }
  function libraryView() {
    const pack=getPack(),lib=state.library,hidden=lib.filter==='hidden';
    libraryRows=allLibraryEntries();
    return `<div class="page-top"><div class="row">${B('library-back',t('back'),'small','','back')}<div><h1>${e(t(hidden?'hiddenTitle':'library'))}</h1></div></div><div class="row">${B('import',t('importPack'),'primary small','','upload')}${B('export-pack',t('exportPack'),'small','','download')}</div></div>
      <div class="library-bar">${packPickerButton('library')}<div class="library-tabs"><button data-action="lib-filter" data-filter="active" aria-pressed="${!hidden}">${e(t('active'))}</button><button data-action="lib-filter" data-filter="hidden" aria-pressed="${hidden}">${e(t('hiddenTitle'))}</button></div><input id="library-search" type="search" value="${e(lib.query)}" placeholder="${e(t('filter'))}" aria-label="${e(t('filter'))}" autocomplete="off"></div>
      ${libraryScrollFrame(libraryRows.length?`<div class="library-virtual-space" style="--library-count:${libraryRows.length}"></div>`:`<div class="empty-state library-empty-state"><h2>${e(t('noMatches'))}</h2></div>`)}
      <div class="library-toolbar"><div class="row"><strong>${e(t('searchTotal',{n:libraryRows.length}))}</strong></div><div class="row">${B('export-deletions',t('exportDeletes'),'small','','download')}${B('import-deletions',t('importDeletes'),'small','','upload')}</div></div>`;
  }
  function resultGame(){return state.resultHistoryId?state.resultsHistory.find(item=>item.id===state.resultHistoryId)?.game:state.game;}
  function rememberFinishedGame(){
    const g=state.game;if(!g?.finished||g.current||historyFailures.has(g.id))return;
    if(recordedFinishedGames.has(g))return;
    try{const record=ResultsHistory.snapshot(g);recordedFinishedGames.add(g);void saveResultsHistory([record]);}
    catch(error){historyFailures.add(g.id);console.error(error);toast(t('cacheFail'),9000);}
  }
  function resultsView() {
    const g=resultGame();
    const report=window.NeoResultsView.render({game:g,t,e,packTitle,Stats,C,clock:Clock,language:state.lang});
    return report+`<div class="results-controls"><span>${e(packTitle(g.pack))} · ${e(t('roundProgress',{n:activeHistory(g).length,total:g.questionTarget||g.board?.length||0}))}</span><div class="row">${B('home',t('home'),'small','','back')}${B('results-history',t('resultsHistory'),'small','','trophy')}${B('export-results',t('resultsExport'),'small','','download')}${B('replay',t('replay'),'primary small','','refresh')}</div></div>`;
  }
  function findQuestionSource(packId,qid) {
    const gameQ=state.game?.pack.id===packId?state.game.pack.questions.find(q=>q.id===qid):null;
    const catalogQ=packs.find(p=>p.id===packId)?.questions.find(q=>q.id===qid);
    return state.view==='question' ? (gameQ||catalogQ) : (catalogQ||gameQ);
  }
  function findQuestion(packId,qid) {
    const source=findQuestionSource(packId,qid);
    if(!source)return null;
    const level=state.view==='question'&&state.game?.current?.qid===qid ? state.game.current.level : C.levels(source)[0];
    return C.variant(source,level);
  }
  function openModal(model){
    tasks.invalidate();modalRevision++;Motion.cancel(dialog);modalClosing=false;
    if(!state.modal&&modalLayer.hidden)lastFocus=rememberFocus();
    questionMedia?.pause();
    state.modal=model;modalLayer.hidden=false;syncInteractivity();renderDialog(true);
    const initial=model.type==='finish-round'?'.dialog-actions button':'button,a,input';
    dialog.querySelector(initial)?.focus({preventScroll:true});
    void Motion.play(dialog,[{transform:'translateY(22px)'},{transform:'translateY(0)'}],{duration:180,reduced:reduced()});
  }
  function localLibrarySummary() {
    const status = entry => t(entry.status === 'loaded' ? 'bankLoaded' : entry.status === 'missing' ? 'bankMissing' : 'bankInvalid');
    return (localLibrary?.entries || []).map(entry => `<div class="setting-row"><span><strong>${e(entry.name || entry.id || t('localBank'))}</strong><small>${e(status(entry))}${entry.pack?.questions ? ' · ' + e(t('bankQuestionCount',{n:entry.pack.questions.length})) : ''}${entry.path ? ' · ' + e(entry.path) : ''}</small></span>${B('desktop-remove',entry.status==='loaded'?t('forgetBank'):t('cancelLoad'),'small',`data-bank-id="${e(entry.id)}"`,'cross')}</div>`).join('');
  }
  async function updateLocalLibrary(next) {
    indexMedia(next);
    localLibrary = next; composite = BankLibrary.compose(builtins, localLibrary, C, Archive);
    if (composite.pack) {
      // The embedded media fixture is independent of the desktop library;
      // rebuilding the composite must not make its picker entry disappear.
      const keepMedia = state.activePack === 'media-test';
      packs = [composite.pack, ...(embeddedMediaPack ? [embeddedMediaPack] : [])];
      state.activePack = keepMedia && embeddedMediaPack ? embeddedMediaPack.id : composite.pack.id;
      state.setup.questionCount = normalizeRoundChoice(getPack(), state.setup.questionCount);
    }
    refresh(); toast(t('libraryUpdated',{n:composite?.pack?.questions?.length||0}), 5000);
  }
  async function selectLocalBanks(mode) {
    if (bankBusy) return;
    bankBusy=true;
    try {
      const result = await bankProvider.selectBanks(mode, state.lang);
      if (result?.rejected?.length) { const rejected=result.rejected[0], error=rejected.error||{}; toast(t(bankErrorKey(error.code),{name:rejected.name||rejected.path||error.name||t('localBank')}), 7000); return; }
      if (!result?.cancelled && result?.library) await updateLocalLibrary(result.library);
    } catch (error) {
      console.error(error);
      const code = error?.code || error?.details?.[0]?.code;
      toast(t(bankErrorKey(code),{name:error?.details?.[0]?.name||''}), 7000);
    } finally { bankBusy=false; }
  }
  function bankErrorKey(code) {
    if(/^(media|package|invalid-package|missing-bank|compression|hash-)/.test(code||''))return 'bankMediaError';
    const keys = {
      'library-limit':'bankLibraryTooLarge', 'path-limit':'bankLibraryTooLarge',
      'file-size':'bankFileTooLarge', 'question-limit':'bankQuestionLimit',
      'persistence-failed':'bankPersistenceFailed', 'library-storage-failed':'bankPersistenceFailed',
      'invalid-json':'bankInvalidJson', 'schema-version':'bankInvalidFormat',
      'invalid-bank':'bankInvalidFormat', 'core-validation':'bankInvalidFormat', questions:'bankInvalidFormat',
      path:'bankPathInvalid', 'not-file':'bankPathInvalid', missing:'bankPathInvalid'
    };
    return keys[code] || 'libraryActionFailed';
  }
  async function runLibraryAction(work) {
    if (bankBusy) return;
    bankBusy=true;
    try { await work(); }
    catch (error) { console.error(error); const code=error?.code; toast(t(code==='persistence-failed'?'bankPersistenceFailed':'libraryActionFailed'),7000); }
    finally { bankBusy=false; }
  }
  function closeModal(immediate=false){
    if(!state.modal&&!modalClosing)return;
    tasks.invalidate();const revision=++modalRevision,previousFocus=lastFocus;
    previewMedia?.close();
    state.modal=null;modalClosing=!immediate;Motion.cancel(dialog);syncInteractivity();
    const finish=()=>{
      if(revision!==modalRevision)return;
      modalClosing=false;modalLayer.hidden=true;syncInteractivity();
      if(!tasks.busy&&!moving&&!restoreFocus(previousFocus))main.focus({preventScroll:true});
      syncKeyboard();flushDeferredUpdates();
    };
    if(immediate){finish();return;}
    return Motion.play(dialog,[{transform:'translateY(0)'},{transform:'translateY(16px)'}],{duration:110,reduced:reduced()}).finally(finish);
  }

  function confirmModal(title,desc,callback,danger=false,confirmLabel='confirm',params={}) { openModal({type:'confirm',title,desc,callback,danger,confirmLabel,params}); }
  function roundDue(g) {
    return g.mode==='turns'&&Number.isInteger(g.finishAfterRound)&&activeHistory(g).length>=g.finishAfterRound;
  }
  function finishNow(game) {
    return go('results',()=>{Clock.finish(game);game.current=null;game.finishAfterRound=null;state.resultHistoryId=null;audio.play('finish');});
  }
  function turnFinishStatus(game) {
    if (!game||game.mode!=='turns') return null;
    const count=activeHistory(game).length, size=game.players.length, remainder=count%size;
    if (!remainder) return {remaining:0,names:[],target:count};
    const names=Array.from({length:size-remainder},(_,i)=>game.players[(count+i)%size]);
    return {remaining:names.length,names,target:count+names.length};
  }
  function openFinishModal(game) {
    const status=turnFinishStatus(game);
    if (!status||status.remaining===0) return confirmModal('finishTitle','finishDesc',()=>finishNow(game),false,'confirmFinishGame');
    openModal({type:'finish-round',status,game});
  }
  function renderDialog(opening=false) {
    const m=state.modal;if(!m)return;
    const focus=!opening&&dialog.contains(document.activeElement)?rememberFocus():null;
    const previousBody=dialog.querySelector('.dialog-body');
    const samePage=!opening&&previousBody?.dataset?.page===String(m.page||0)&&dialog.classList.contains('modal-'+m.type);
    const previousScroll=samePage?previousBody.scrollTop:0;
    let title='',body='',actions='',wide=false;
    if(m.type==='rules') {
      title=t('rules');body=['together','buzz','turns'].map((mode,i)=>`<section class="rules-item" style="background:var(--${['yellow','blue','pink'][i]})"><h3>${e(t(mode))}</h3><p>${e(t('rules'+({together:'Together',buzz:'Buzz',turns:'Turns'}[mode])))}</p></section>`).join('');
    }
    if(m.type==='categories') {
      title=t('categorySelection');const pack=getPack(),groups=Categories.listGroups(pack),selected=new Set(selectedCategories(pack));
      const total=Math.max(1,Math.ceil(groups.length/15));m.page=Math.min(m.page||0,total-1);
      body=`<div class="category-selection-tools">${B('categories-all',t('includeAll'),'small','data-key-preferred="KeyA"','check')}${B('categories-none',t('clearAll'),'small','data-key-preferred="KeyS"','cross')}<strong>${e(t('selectedCategories',{n:selected.size,total:groups.length}))}</strong></div><div class="category-grid">${groups.slice(m.page*15,m.page*15+15).map(group=>`<button type="button" class="category-choice" data-action="category-toggle" data-category="${e(group.id)}" role="checkbox" aria-checked="${selected.has(group.id)}"><span class="category-checkbox" aria-hidden="true">${selected.has(group.id)?icon('check'):''}</span><span>${e(group.labels[state.lang])}<small>${e(t('available',{n:group.questionIds.filter(id=>!isHidden(pack.id,id)).length}))}</small></span></button>`).join('')}</div>`;
      actions=(total>1?modalPages(m,total):'')+B('categories-done',t('confirm'),'primary');
    }
    if(m.type==='history') {
      title=t('resultsHistory');const list=state.resultsHistory.toReversed();const total=Math.max(1,Math.ceil(list.length/5));m.page=Math.min(m.page||0,total-1);
      body=list.length?`<div class="results-history-list">${list.slice(m.page*5,m.page*5+5).map(item=>`<button class="history-choice" data-action="view-history" data-record="${e(item.id)}"><span><strong>${e(t(item.game.mode))} · ${e(item.game.players.join(' / '))}</strong><small>${e(new Date(item.recordedAt).toLocaleString(state.lang))} · ${e(packTitle(item.game.pack))} · ${e(t('completed',{n:activeHistory(item.game).length}))}</small></span>${icon('arrow')}</button>`).join('')}</div>`:`<p>${e(t('historyEmpty'))}</p>`;
      if(total>1)actions=modalPages(m,total);
    }
    if(m.type==='settings') {
      title=t('settingsTitle')+(window.NEO_APP_VERSION?' · '+window.NEO_APP_VERSION:'');const aboutAnchor=state.lang==='en'?'en':state.lang==='zh-Hant'?'tc':'sc';actions=`<a class="btn small" href="README.html#${aboutAnchor}" target="_blank" rel="noopener">${icon('help')}${e(t('about'))}</a>`;body=`${[['sfx','effects'],['music','music'],['reduced','motion']].map(([key,label])=>`<div class="setting-row"><strong>${e(t(label))}</strong><button class="toggle" data-action="setting" data-setting="${key}" role="switch" aria-checked="${state.prefs[key]}" aria-label="${e(t(label))}">${e(t(state.prefs[key]?'enabled':'disabled'))}</button></div>`).join('')}<div class="setting-row"><strong>${e(t('hiddenTitle'))}</strong>${B('hidden-library',t('viewRestore'),'small','','eye')}</div>${bankProvider?`<div class="setting-row"><strong>${e(t('localBanks'))}</strong>${B('local-banks',t('manageLocalBanks'),'small','','book')}</div>`:''}`;
    }
    if(m.type==='desktop-library') { title=t('localBanks'); body=`<p>${e(t('localBanksDesc'))}</p><div class="row">${B('desktop-merge',t('addMerge'),'primary small','','upload')}${B('desktop-replace',t('replaceBanks'),'small','','upload')}${B('desktop-refresh',t('refreshBanks'),'small','','refresh')}${B('desktop-reset',t('restoreDefault'),'small','','refresh')}</div><p>${e(t('bankTotalCount',{n:composite?.pack?.questions?.length||0}))}</p>${localLibrarySummary()||`<p>${e(t('noLocalBanks'))}</p>`}`; actions=B('close-modal',t('close')); }
    if(m.type==='hide') {
      const q=findQuestion(m.packId,m.qid);title=t('deleteTitle');body=`<p>${e(t('deleteDesc'))}</p><div class="dialog-question-preview">${q?triplePrompt(q,true):''}</div>`;
      actions=B('close-modal',t('cancel'),'')+B('confirm-hide',t('deleteConfirm'),'danger','','eye');
    }
    if(m.type==='inspect') {
      const source=findQuestionSource(m.packId,m.qid);
      if(!source){closeModal(true);return;}
      const level=C.levels(source).includes(m.level)?m.level:C.levels(source)[0],q=C.variant(source,level);
      wide=true;title=`${q.points} ${t('points')} · ${t(q.type)}`;
      body=`<div class="inspect-formats">${C.levels(source).map(n=>B('inspect-format',`${t(n>4?'open':'choice')} · ${C.variant(source,n).points}`,n===level?'small primary':'small',`data-level="${n}" data-question-type="${n>4?'open':'choice'}" aria-pressed="${n===level}"`)).join('')}</div><section class="question-panel">${questionBody(q)}</section>${optionsView(q,null,false,true)}${q.type==='open'?tripleAnswer(q):''}`;
      actions=(isHidden(m.packId,m.qid)?B('restore',t('restore'),'primary small',`data-pack="${e(m.packId)}" data-qid="${e(m.qid)}"`,'refresh'):B('hide',t('remove'),'small',`data-pack="${e(m.packId)}" data-qid="${e(m.qid)}"`,'eye'));
    }
    if(m.type==='confirm') {
      title=t(m.title,m.params||{});body=`<p>${e(t(m.desc,m.params||{}))}</p>`;actions=B('close-modal',t('cancel'))+B('modal-confirm',t(m.confirmLabel||'confirm',m.params||{}),m.danger?'danger':'primary');
    }
    if(m.type==='finish-round') {
      title=t('finishRoundPendingTitle');
      body=`<p>${e(t('finishRoundPendingDesc',{remaining:m.status.remaining,names:m.status.names.join(state.lang==='en'?', ':'、')}))}</p>`;
      const pending=Number.isInteger(m.game.finishAfterRound);
      const canComplete=remaining(m.game).length>=m.status.remaining;
      actions=B('close-modal',t('cancel'))+(pending?B('finish-round-cancel',t('cancelFinish')):B('finish-round-after',t('finishRoundAfter'),'primary',canComplete?'':'disabled'))+B('finish-now',t('finishNow'),'danger');
      if(!canComplete)body+='<p class="notice">'+e(t('finishRoundNoCandidates'))+'</p>';
    }
    if(m.type==='error') {
      title=t('importFail');body=`<p>${e(t('importFailDesc'))}</p><div class="error-list">${m.errors.slice((m.page||0)*5,(m.page||0)*5+5).map(error=>`<p><code>${e(error.path)}</code><br>${e(error.key?t(error.key,error.params||{}):(error.message||t('error'+error.code.charAt(0).toUpperCase()+error.code.slice(1))))}</p>`).join('')}</div>`;
    }
    if(m.type==='error'&&m.errors.length>5)actions=modalPages(m,Math.ceil(m.errors.length/5));
    if(m.type==='packs') {
      title=t('choosePack');
      const list=(m.context==='library'&&state.library.filter==='hidden'?[{id:'*',all:true},...packs]:packs);
      const total=Math.max(1,Math.ceil(list.length/6));m.page=Math.min(m.page||0,total-1);
      body=`<div class="pack-choices">${list.slice(m.page*6,m.page*6+6).map(p=>`<button class="pack-choice" data-action="select-pack" data-pack="${e(p.id)}" aria-pressed="${p.all?state.library.scope==='all':p.id===state.activePack&&!(m.context==='library'&&state.library.filter==='hidden'&&state.library.scope==='all')}">${icon('book')}<span><strong>${e(p.all?t('allPacks'):packTitle(p))}</strong><small>${e(p.all?t('hiddenCount',{n:Object.keys(state.hidden).length}):t('available',{n:available(p).length}))}</small></span>${icon('check')}</button>`).join('')}</div>`;
      actions=modalPages(m,total)+B('import',t('importPack'),'small','','upload');
    }
    dialog.className = (wide?'wide ':'')+'modal-'+m.type;
    const dialogHTML=`<div class="dialog-head"><h2 id="dialog-title">${e(title)}</h2>${B('close-modal','','small icon',`aria-label="${e(t('close'))}"`,'cross')}</div><div class="dialog-body">${body}</div>${actions?`<div class="dialog-actions">${actions}</div>`:''}`;
    const source=m.type==='inspect'?findQuestionSource(m.packId,m.qid):null;
    if(previewMedia)previewMedia.render(dialog,dialogHTML,mediaSource(source,true));
    else dialog.innerHTML=dialogHTML;
    layoutFlows(dialog);
    syncKeyboard();
    if(!samePage)dialog.scrollTop=0;
    if(previousScroll)dialog.querySelector('.dialog-body').scrollTop=previousScroll;
    dialog.querySelector('.dialog-body').dataset.page=String(m.page||0);
    if(focus&&!restoreFocus(focus)){
      const target=dialog.querySelector('[data-action="modal-next"]:not(:disabled),[data-action="modal-prev"]:not(:disabled)')||dialog.querySelector('button:not(:disabled)');
      target?.focus({preventScroll:true});
    }
  }
  function modalPages(m,total) {
    return `<div class="row">${B('modal-prev',t('prev'),'small',!(m.page||0)?'disabled':'','back')}<span>${e(t('page',{n:(m.page||0)+1,total}))}</span>${B('modal-next',t('nextPage'),'small',(m.page||0)>=total-1?'disabled':'','arrow')}</div>`;
  }
  function refresh(focusSelector) {
    render();
    const focusNode=focusSelector?(state.modal?dialog:document).querySelector(focusSelector):null;
    if(focusNode){
      focusNode.focus({preventScroll:true});
      if(document.documentElement.dataset.input==='keyboard'&&focusNode.matches?.('button')){
        const region=focusNode.closest('.judge-card,.option-row,.turn-judge-actions')||focusNode;
        region.scrollIntoView?.({block:'nearest',inline:'nearest'});
      }
    }
    persist();
  }
  function setupMode(mode,replay) {
    const commit=()=>go('setup',()=>{
      state.setup.mode=mode;
      if(!replay)return;
      const pack=packs.find(p=>p.id===replay.pack.id);
      if(pack)state.activePack=pack.id;
      state.setup.count=replay.players.length;
      state.setup.names=[...replay.players,...Array(8-replay.players.length).fill('')];
      state.setup.questionCount=normalizeRoundChoice(getPack(),replay.questionTarget||replay.board.length);
    });
    if(state.game&&!state.game.finished)confirmModal('newGameWarn','newGameDesc',commit,false,'confirmNewGameSetup');else commit();
  }
  function startGame() {return tasks.run(async()=>{
    const pack=getPack(),count=normalizeRoundChoice(pack,state.setup.questionCount);
    if(count<1||(state.setup.mode!=='turns'&&count<12&&getPack()?.id!=='media-test')){toast(t('needTwelve'));return;}
    const plan=roundPlan(pack,count);
    if(!plan.feasible){toast(t(bankProvider && localLibrary?.mode==='replace' ? 'balanceUnavailableMerge' : 'balanceUnavailable'),7000);return;}
    const players=state.setup.names.slice(0,state.setup.count).map((n,i)=>Names.normalize(n,true)||t('player',{n:i+1}));
    const nameKeys=new Set(),duplicate=players.find(name=>{const key=Names.normalize(name,true).normalize('NFC').toLocaleLowerCase();if(nameKeys.has(key))return true;nameKeys.add(key);return false;});
    if(duplicate){toast(t('duplicateNames'),6000);return;}
    const board=plan.board.map(slot=>({...slot}));
    if(!await retainGamePack(pack))return;
    return go('board',()=>{state.game={rulesVersion:5,id:'game-'+Date.now(),startedAt:new Date().toISOString(),mode:state.setup.mode,players,pack,questionTarget:count,board,seen:[],history:[],retired:[],selectedCategoryIds:selectedCategories(pack),current:null,finished:false};setupPlanCache=null;state.resultHistoryId=null;state.boardPage=0;state.boardCursor=null;});
  });}
  function pick(qid,level) {
    const g=state.game;
    const tile=g.board.find(x=>x.qid===qid&&x.level===level);
    if(!tile||g.seen.includes(qid)||isHidden(g.pack.id,qid))return;
    const q=C.variant(g.pack.questions.find(x=>x.id===qid),level);
    return go('question',()=>{state.boardCursor=qid;state.flowPages={};g.seen.push(q.id);g.current={qid:q.id,level:q.level,phase:'answer',selected:null,answerer:g.mode==='turns'?C.currentPlayer(g):null,collectiveReady:false,judgments:Array(g.players.length).fill(null)};});
  }
  function revealAnswer() {
    const g=state.game,q=currentQ(),cur=g.current;
    if(cur.phase!=='answer')return;
    const blocked=revealBlock(g,q,cur);
    if(blocked){toast(t(blocked));return;}
    if(g.rulesVersion>=5&&C.isCollective(g.mode,q)&&!cur.collectiveReady){cur.collectiveReady=true;refresh();return;}
    if(!C.isCollective(g.mode,q)) {
      if(q.type==='choice')cur.judgments[cur.answerer]=cur.selected===q.correctOptionId;
    }
    cur.phase='judge';audio.play('reveal');refresh();

  }
  function revealBlock(game,question,current) {
    if(C.isCollective(game.mode,question))return null;
    if(!hasAnswerer(game,current))return 'pickFirst';
    if(question.type==='choice'&&!question.options.includes(current.selected))return 'optionFirst';
    return null;
  }
  function commitScore() {
    const g=state.game,cur=g.current,q=currentQ();if(cur.phase!=='judge'||!canCommit())return;
    const deltas=C.scoreQuestion(g.mode,q,cur.judgments,cur.answerer,g.players.length,g.rulesVersion);
    const key=C.key(g.pack.id,q.id),existing=g.history.find(h=>h.key===key);
    const entry={key,qid:q.id,level:q.level,type:q.type,points:q.points,deltas,judgments:clone(cur.judgments),answerer:cur.answerer,selected:cur.selected,scoredAt:new Date().toISOString(),voided:false};
    if(existing)Object.assign(existing,entry);else g.history.push(entry);
    cur.phase='scored';audio.play(deltas.some(n=>n>0)?'correct':'wrong');refresh();

  }
  function recordPass() {
    const g=state.game,cur=g?.current,q=currentQ();
    if(!cur||cur.phase!=='answer'||!q)return;
    const answerer=cur.answerer,abandoned=passAction(g,q,cur)==='abandonAnswer';
    const judgments=Array(g.players.length).fill(null);
    if(abandoned)judgments[answerer]=false;
    const deltas=abandoned?C.scoreQuestion(g.mode,q,judgments,answerer,g.players.length,g.rulesVersion):Array(g.players.length).fill(0);
    const reason=abandoned?'abandon':'pass';
    cur.judgments=judgments.slice();
    cur.selected=null;
    g.history.push({key:C.key(g.pack.id,q.id),qid:q.id,level:q.level,type:q.type,points:q.points,deltas,judgments,answerer,selected:null,scoredAt:new Date().toISOString(),voided:false,pass:true,passReason:reason});
    cur.pass=true;cur.phase='scored';audio.play('wrong');refresh();
  }
  function voidCurrentQuestion() {
    const g=state.game,cur=g?.current,q=currentQ();
    if(!g||!cur||!q)return;
    const slot=g.board.find(s=>s.qid===cur.qid&&s.level===cur.level);
    const excluded=g.pack.questions.filter(item=>isHidden(g.pack.id,item.id)).map(item=>item.id);
    const replacement=C.replacement(g,slot||cur,excluded);
    const existing=g.history.find(h=>h.qid===q.id);
    if(existing)existing.voided=true;
    else g.history.push({key:C.key(g.pack.id,q.id),qid:q.id,level:q.level,type:q.type,points:q.points,deltas:Array(g.players.length).fill(0),judgments:Array(g.players.length).fill(null),answerer:cur.answerer,selected:cur.selected,scoredAt:new Date().toISOString(),voided:true,voidReason:'question'});
    g.retired=g.retired||[];if(!g.retired.some(s=>s.qid===q.id&&s.level===q.level))g.retired.push({qid:q.id,level:q.level});
    if(slot&&replacement){const i=g.board.indexOf(slot);g.board[i]=replacement;}
    g.current=null;persist();toast(replacement?t('questionVoided'):t('questionVoidedNoReplacement'));go('board');
  }
  function returnToBoard() {
    const g=state.game;
    if (!g) return go('home');
    state.resultHistoryId=null;const finished=remaining(g).length===0;
    const targetReached=roundDue(g);
    return go(finished||targetReached?'results':'board',()=>{
      g.current=null;
      if(finished||targetReached){g.finishAfterRound=null;Clock.finish(g);audio.play('finish');}
    });
  }
  async function hideQuestion(packId,qid) {
    const gamePack=state.game?.pack.id===packId?state.game.pack:null, catalogPack=packs.find(p=>p.id===packId);
    const source=state.view==='question'?(gamePack||catalogPack):(catalogPack||gamePack);
    const q=findQuestionSource(packId,qid);
    state.hidden[C.key(packId,qid)]={packId,questionId:qid,hiddenAt:new Date().toISOString(),packTitle:source?.title,prompts:q?Object.fromEntries(C.LANGUAGES.map(l=>[l,q.locales[l].prompt])):undefined};
    const g=state.game;closeModal(true);
    // Hiding affects availability, not scores that were already confirmed.
    refresh();
    toast(t('deletedToast'));
  }

  function restoreQuestion(packId,qid) {
    delete state.hidden[C.key(packId,qid)];closeModal(true);refresh();toast(t('restored'));
  }
  async function saveDesktopExport(blob,name) {
    const bytes=new Uint8Array(await blob.arrayBuffer());
    const result=await Desktop.saveExport({name,bytes});
    toast(t('exportSaved',{path:result.path}),6000);
    return result;
  }
  function downloadJSON(data,name) {
    const blob=new Blob([JSON.stringify(data,null,Array.isArray(data?.questions)?0:2)+'\n'],{type:'application/json;charset=utf-8'});
    return downloadBlob(blob,name);
  }
  function downloadBlob(blob,name) {
    if(Desktop)return saveDesktopExport(blob,name);
    if(window.NeoDownload)return window.NeoDownload(blob,name);
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  async function retainGamePack(pack){
    const previous=state.game?.pack&&Cache.packIdentity(state.game.pack,Archive).fingerprint!==Cache.packIdentity(pack,Archive).fingerprint?state.game.pack:null;
    try{await window.NeoPackStorage.writeGamePack(pack,previous);cachedGamePacks=previous?[pack,previous]:[pack];return true;}
    catch(error){openModal({type:'error',errors:[{path:packTitle(pack),...ImportErrors.resolveImportError(error,'pack')}]});return false;}
  }
  async function importFiles(files) {
    if(!files.length)return;
    const token=tasks.beginRead();if(token===null)return;
    const incoming=[],errors=[];
    for(const f of files) {
      if(f.size>20*1024*1024){errors.push({path:f.name,message:t('fileLarge')});continue;}
      try {
        const p=await ImportErrors.readJsonFile(f);if(!tasks.isCurrent(token))return;
        const problems=C.validatePack(p);problems.forEach(err=>errors.push({...err,path:`${f.name} / ${err.path}`}));
        if(!problems.length)incoming.push(C.normalizePack(p));
      } catch(err) {if(!tasks.isCurrent(token))return;console.error(err);errors.push({path:f.name,...ImportErrors.resolveImportError(err,'pack')});}
    }
    if(!tasks.isCurrent(token))return;
    const seen=new Set();incoming.forEach(p=>{if(seen.has(p.id))errors.push({path:p.id,code:'duplicate'});seen.add(p.id);});
    if(errors.length){openModal({type:'error',errors});return;}
    const apply=()=>tasks.run(async()=>{
      const candidate=[...imported];
      for(const p of incoming){const i=candidate.findIndex(x=>x.id===p.id),builtin=builtins.find(b=>b.id===p.id);if(builtin&&Archive.fingerprint(builtin)===Archive.fingerprint(p)){if(i>=0)candidate.splice(i,1);continue;}if(i>=0)candidate[i]=p;else candidate.push(p);}
      try{await window.NeoPackStorage.write(candidate);}
      catch(error){openModal({type:'error',errors:[{path:incoming.map(p=>p.id).join(', '),...ImportErrors.resolveImportError(error,'pack')}]});return;}
      imported.splice(0,imported.length,...candidate);
      packs=[...builtins.filter(p=>!imported.some(x=>x.id===p.id)),...imported];
      state.activePack=incoming[0].id;state.setup.questionCount=normalizeRoundChoice(getPack());refresh();toast(t('importOk',{n:incoming.length}));
    });
    if(incoming.some(p=>packs.some(x=>x.id===p.id)))confirmModal('replacePack','replaceDesc',apply,false,'confirmReplacePacks');else return apply();
  }
  async function importDeletions(file) {
    if(!file)return;const token=tasks.beginRead();if(token===null)return;
    try {
      if(file.size>20*1024*1024)throw ImportErrors.makeError('fileLarge');
      const data=await ImportErrors.readJsonFile(file);if(!tasks.isCurrent(token))return;
      const records=data.kind==='partyquiz-hidden'?data.hidden:data.kind==='partyquiz-deletions'?data.deleted:null;
      const pattern=/^[A-Za-z0-9._-]{1,120}$/;
      if(data.schemaVersion!==1||!Array.isArray(records)||!records.every(v=>v&&typeof v.packId==='string'&&typeof v.questionId==='string'&&pattern.test(v.packId)&&pattern.test(v.questionId)))throw ImportErrors.makeError('invalidHidden');
      const incoming=Archive.normalizeHidden(Object.fromEntries(records.map(r=>[C.key(r.packId,r.questionId),r])),true);
      state.hidden=Object.assign(Object.create(null),state.hidden,incoming);
      refresh();toast(t('importedDeletion'));
    }catch(err){if(!tasks.isCurrent(token))return;console.error(err);openModal({type:'error',errors:[{path:file.name,...ImportErrors.resolveImportError(err,'hidden')}]});}
  }

  function openQuestionLibrary(filter='active') {
    if(state.game?.current?.phase==='answer'){toast(t('libraryBlocked'));return;}
    if(state.view==='library'&&filter==='active')return;
    if(state.view!=='library')state.library.from=state.view;
    state.library.filter=filter;
    if(filter==='hidden')state.library.scope='all';
    state.library.query='';state.libraryScroll=0;
    return go('library');
  }

  async function action(target) {
    if(busy()||target.isConnected===false)return;
    if(state.modal?!dialog.contains(target):(!main.contains(target)&&!$('#header').contains(target)))return;
    const a=target.dataset.action,g=state.view==='results'?resultGame():state.game,cur=state.game?.current,q=currentQ();
    if(a==='results-history'){const token=tasks.beginRead();if(token===null)return;await flushResultsHistory();if(tasks.isCurrent(token))return openModal({type:'history',page:0});return;}
    if(a==='view-history'){if(!state.resultsHistory.some(item=>item.id===target.dataset.record))return;state.resultHistoryId=target.dataset.record;closeModal(true);return go('results');}
    if(a==='flow-page'){
      const el=target.closest('[data-flow-group-root]')||target.closest('.flow');
      window.NeoFlowNavigation.step(el,Number(target.dataset.step),{flowData,flowPages:state.flowPages,paintFlow});
      syncKeyboard();return;
    }
    if(a==='categories')return openModal({type:'categories',page:0});
    if(a==='categories-all'||a==='categories-none'){setCategories(a==='categories-all'?undefined:[]);return refresh(`[data-action="${a}"]`);}
    if(a==='category-toggle'){const selected=new Set(selectedCategories());const id=target.dataset.category;selected.has(id)?selected.delete(id):selected.add(id);setCategories([...selected]);return refresh(`[data-category="${id}"]`);}
    if(a==='categories-done')return closeModal();
    if(a==='pack-picker')return openModal({type:'packs',context:target.dataset.context,page:0});
    if(a==='modal-prev'||a==='modal-next'){state.modal.page=(state.modal.page||0)+(a==='modal-prev'?-1:1);return renderDialog();}
    if(a==='select-pack'){
      if(target.dataset.pack==='*')state.library.scope='all';else{state.activePack=target.dataset.pack;state.library.scope=target.dataset.pack;}
      state.libraryScroll=0;closeModal(true);return refresh();
    }
    if(a==='hidden-library')return openQuestionLibrary('hidden');
    if(a==='lang'){state.lang=target.dataset.lang;refresh(`[data-action="lang"][data-lang="${state.lang}"]`);return;}
    if(a==='mode')return setupMode(target.dataset.mode);
    if(a==='count'){state.setup.count=Number(target.dataset.count);return refresh(`[data-action="count"][data-count="${state.setup.count}"]`);}
    if(a==='question-count'){state.setup.questionCount=normalizeRoundChoice(getPack(),normalizeRoundChoice(getPack(),state.setup.questionCount)+Number(target.dataset.delta));return refresh();}
    if(a==='start')return startGame();
    if(a==='rules'||a==='settings')return openModal({type:a});
    if(a==='local-banks')return openModal({type:'desktop-library'});
    if(a==='desktop-merge')return selectLocalBanks('merge');
    if(a==='desktop-replace')return selectLocalBanks('replace');
    if(a==='desktop-refresh')return runLibraryAction(async()=>updateLocalLibrary(await bankProvider.getLibrary()));
    if(a==='desktop-reset')return runLibraryAction(async()=>updateLocalLibrary(await bankProvider.resetBanks()));
    if(a==='desktop-remove')return runLibraryAction(async()=>updateLocalLibrary(await bankProvider.removeBank(target.dataset.bankId)));
    if(a==='setting'){const key=target.dataset.setting;state.prefs[key]=!state.prefs[key];audio.configure(state.prefs);return refresh();}
    if(a==='fullscreen') {try {if(Desktop){desktopFullscreen=!!(await Desktop.toggleFullscreen());header();syncKeyboard();}else if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast(t('noFullscreen'));}catch(_){toast(t('noFullscreen'));}return;}
    if(a==='home') {if(g&&!g.finished&&['board','question'].includes(state.view))return confirmModal('homeConfirm','homeDesc',()=>go('home'),false,'confirmReturnHome');return go('home');}
    if(a==='resume'){state.resultHistoryId=null;return go(g?.finished?'results':g?.current?'question':'board');}
    if(a==='replay')return setupMode(g.mode,g);
    if(a==='library')return openQuestionLibrary();
    if(a==='library-back'){
      if(g&&(state.library.from==='board'||(state.library.from==='question'&&!g.current)))return returnToBoard();
      return go(state.library.from);
    }
    if(a==='lib-filter'){state.library.filter=target.dataset.filter;state.library.scope='all';state.libraryScroll=0;return refresh();}
    
    
    if(a==='board-prev'||a==='board-next') {
      const pages=Math.max(1,Math.ceil(g.board.filter(b=>!isHidden(g.pack.id,b.qid)).length/BOARD_PAGE_SIZE));
      state.boardPage=Math.max(0,Math.min(pages-1,state.boardPage+(a==='board-next'?1:-1)));state.boardCursor=null;
      refresh(`[data-action=\"${a}\"]`);return;
    }
    if(a==='pick')return pick(target.dataset.qid,Number(target.dataset.level));
    if(a==='question-back') {
      if(cur?.phase==='scored')return returnToBoard();
      return confirmModal('homeConfirm','pauseQuestionDesc',()=>go('home'),false,'confirmReturnHome');
    }
    if(a==='answerer'&&cur?.phase==='answer'&&C.isRace(g.mode,q)){
      const player=Number(target.dataset.player);
      if(!Number.isInteger(player)||player<0||player>=g.players.length)return;
      if(cur.answerer===player){
        cur.answerer=null;cur.selected=null;
        return refresh(`[data-action="answerer"][data-player="${player}"]`);
      }
      cur.answerer=player;
      return refresh(`[data-action="answerer"][data-player="${player}"]`);
    }
    if(a==='option'&&cur&&canChooseOption(g,q,cur)&&q.options.includes(target.dataset.option)){
      cur.selected=target.dataset.option;
      return refresh(`.option-index[data-option="${cur.selected}"]`);
    }
    if(a==='reveal')return revealAnswer();
    if(a==='judge-all'&&cur?.phase==='judge'&&C.isCollective(g.mode,q)){for(const i of targets())cur.judgments[i]=target.dataset.result==='true';return refresh(`[data-action="judge-all"][data-result="${target.dataset.result}"]`);}
    if(a==='judge'&&cur?.phase==='judge'){const i=Number(target.dataset.player);if(!targets().includes(i))return;cur.judgments[i]=target.dataset.result==='true';return refresh(`[data-action="judge"][data-player="${i}"][data-result="${target.dataset.result}"]`);}
    if(a==='commit')return commitScore();
    if(a==='pass'&&cur?.phase==='answer'){
      if(g.rulesVersion<5)return confirmModal('legacySkip','legacySkipDesc',()=>returnToBoard(),false,'legacySkip');
      const kind=passAction(g,q,cur);
      const params={name:g.players[cur.answerer],h:C.wrongCost(g.mode,q,g.rulesVersion)};
      return confirmModal(kind+'Title',kind+'Desc',recordPass,false,'confirmPassAnswer',params);
    }
    if(a==='void-question')return confirmModal('voidQuestionTitle','voidQuestionDesc',voidCurrentQuestion,true,'voidQuestion');
    if(a==='edit'&&cur?.phase==='scored'&&canEditJudgment(g,q,cur)){
      const existing=g.history.findIndex(h=>h.qid===cur.qid&&!h.voided);
      if(existing<0||activeHistory(g).at(-1)?.qid!==cur.qid)return;
      g.history.splice(existing,1);
      cur.phase='judge';refresh();return;
    }
    if(a==='next')return returnToBoard();
    if(a==='finish')return openFinishModal(g);
    if(a==='finish-round-cancel'){
      if(state.modal?.type!=='finish-round')return;
      state.modal.game.finishAfterRound=null;
      closeModal(true);return refresh();
    }
    if(a==='finish-now'&&state.modal?.type==='finish-round'){const game=state.modal.game;closeModal(true);return finishNow(game);}
    if(a==='finish-round-after'&&state.modal?.type==='finish-round'){
      const game=state.modal.game;
      if(remaining(game).length<state.modal.status.remaining)return;
      game.finishAfterRound=state.modal.status.target;closeModal(true);
      return refresh();
    }
    if(a==='hide'||a==='inspect')return openModal({type:a,packId:target.dataset.pack,qid:target.dataset.qid});
    if(a==='inspect-format'&&state.modal?.type==='inspect'){state.modal.level=Number(target.dataset.level);return renderDialog();}
    if(a==='confirm-hide'){const m=state.modal;return hideQuestion(m.packId,m.qid);}
    if(a==='restore')return restoreQuestion(target.dataset.pack,target.dataset.qid);
    if(a==='close-modal')return closeModal();
    if(a==='modal-confirm'&&state.modal?.type==='confirm'){const cb=state.modal.callback;closeModal(true);return cb();}
    if(a==='import'){if(bankProvider)return selectLocalBanks('merge');$('#pack-input').click();return;}
    if(a==='export-pack')return tasks.run(async()=>{
      const pack=getPack();
      if(!pack.questions.some(q=>q.media))return downloadJSON(pack,builtins.some(b=>b.id===pack.id)?'question-bank.json':pack.id+'.json');
      const bytes=await BankLibrary.exportMedia(pack,localAssets,window.NeoMediaPack,C,Archive);
      if(!bytes){toast(t('mediaExportMissing'),7000);return;}
      return downloadBlob(new Blob([bytes],{type:'application/zip'}),'quiz-party-media.zip');
    });
    if(a==='export-deletions')return downloadJSON({schemaVersion:1,kind:'partyquiz-hidden',exportedAt:new Date().toISOString(),hidden:Object.values(state.hidden)},'question-hidden.json');
    if(a==='import-deletions'){$('#deletions-input').click();return;}
    if(a==='export-save'){
      if(!state.game){toast(t('noGameSave'));return;}
      return tasks.run(async()=>{
        await flushResultsHistory();
        const previous=state.resultsHistory.find(item=>item.id===state.game.id);
        const exportedHistory=state.game.finished?ResultsHistory.upsert(state.resultsHistory,state.game,previous?.recordedAt):state.resultsHistory;
        return downloadJSON(Archive.exportSave({game:state.game,lang:state.lang,prefs:state.prefs,hidden:state.hidden,activePack:state.activePack,setup:state.setup,resultsHistory:exportedHistory}),`quiz-party-save-${Date.now()}.json`);
      });
    }
    if(a==='import-save'){$('#save-input').click();return;}
    if(a==='export-results')return tasks.run(async()=>{
      try{const name=`quiz-party-results-${Date.now()}.png`;if(Desktop)await saveDesktopExport(await window.NeoResultsExport.renderElementToPng($('#game-stage')),name);else await window.NeoResultsExport.downloadElementPng($('#game-stage'),name);}
      catch(err){console.error(err);toast(t('resultsExportFailed'),6000);}
    });
  }
  async function importSaveFile(file) {
    if(!file)return;const token=tasks.beginRead();if(token===null)return;
    try {
      if(file.size>32*1024*1024)throw ImportErrors.makeError('saveFileLarge');
      const saved=await ImportErrors.readJsonFile(file);if(!tasks.isCurrent(token))return;
      const ref=saved?.questionPack;
      const mediaSave=Array.isArray(ref?.mediaBanks)&&Array.isArray(ref.media);
      const showBankError=key=>{
        const banks=ref.mediaBanks.slice(0,32).map(b=>[b?.title?.[state.lang]||b?.id,b?.version].filter(v=>typeof v==='string').join(' ')).join(' · ');
        return openModal({type:'error',errors:[{path:file.name,message:t(key,{banks})}]});
      };
      if(mediaSave&&ref.media.some(m=>!localAssets.has(m?.sha256)))return showBankError('mediaSaveMissing');
      let checked;
      try {checked=Archive.inspectSave(saved,knownPacks(ref),C);}
      catch(error){
        if(mediaSave&&['savePackMissing','savePackVersionMismatch','savePackContentMismatch'].includes(error.code))return showBankError('mediaSaveMismatch');
        throw error;
      }
      const apply=()=>tasks.run(async()=>{
        if(!await retainGamePack(checked.game.pack))return;
        const incoming=[...checked.resultsHistory];
        if(checked.game.finished&&!incoming.some(item=>item.id===checked.game.id))incoming.push(ResultsHistory.snapshot(checked.game));
        await historyWrites;
        let stored=incoming;
        if(historyStore){
          try{stored=await historyStore.merge(incoming);}
          catch(_){openModal({type:'error',errors:[{path:file.name,message:t('cacheFail')}]});return;}
        }
        for(const item of incoming)pendingHistoryRecords.delete(item.id);
        adoptResultsHistory(stored);
        state.game=checked.game;
        if(state.game.finished)recordedFinishedGames.add(state.game);
        historyFailures.delete(state.game.id);state.lang=checked.lang;state.resultHistoryId=null;
        state.prefs={sfx:checked.prefs.sfx!==false,music:checked.prefs.music===true,reduced:checked.prefs.reduced===true};
        state.hidden=checked.hidden;state.activePack=checked.activePack;
        if(checked.setup){state.setup={mode:C.MODES.includes(checked.setup.mode)?checked.setup.mode:checked.game.mode,count:checked.game.players.length,names:checked.game.players.concat(Array(8).fill('')).slice(0,8).map(n=>Names.normalize(n)),tagFilter:checked.setup.tagFilter};}
        state.setup.questionCount=normalizeRoundChoice(getPack(),checked.setup?.questionCount||checked.game.questionTarget||checked.game.board.length);
        state.boardPage=0;state.boardCursor=null;state.libraryScroll=0;state.flowPages={};
        closeModal(true);await go(state.game.finished?'results':state.game.current?'question':'board');toast(t('saveImported'));
      });
      confirmModal('loadSaveConfirm','loadSaveDesc',apply,false,'confirmLoadSave');
    } catch(err) {if(!tasks.isCurrent(token))return;console.error(err);openModal({type:'error',errors:[{path:file.name,...ImportErrors.resolveImportError(err,'save')}]});}
  }
  document.addEventListener('click',event=>{
    const target=event.target.closest('[data-action]');
    audio.unlock();
    if(!target||target.disabled)return;
    // A double click must not activate the new control rendered beneath it.
    if(event.detail>1){event.preventDefault();return;}
    if(target.dataset.action==='option'&&event.detail!==0&&!window.getSelection()?.isCollapsed)return;
    event.preventDefault();audio.play('click');
    Promise.resolve(action(target)).catch(actionError);
  });
  function actionError(error){console.error(error);toast(t('actionFailed'),6000);}
  document.addEventListener('pointerover',event=>{
    const target=event.target.closest('button:not(:disabled),a.btn');
    if(target&&!target.contains(event.relatedTarget))audio.play('hover');
  });
  let boardPointerPosition=null;
  document.addEventListener('pointerdown',event=>{boardPointerPosition={x:event.clientX,y:event.clientY};});
  document.addEventListener('pointermove',event=>{
    if(boardPointerPosition?.x===event.clientX&&boardPointerPosition?.y===event.clientY)return;
    boardPointerPosition={x:event.clientX,y:event.clientY};
    document.documentElement.dataset.input='pointer';
    updateBoardPointer(event);
  });
  function updateBoardPointer(event){
    if(state.view!=='board'||state.modal||moving)return;
    const tile=event.target.closest?.('.board-question-tile');
    if(tile&&!tile.disabled&&tile.dataset.qid!==state.boardCursor){state.boardCursor=tile.dataset.qid;paintBoardSelection();}
  }
  document.addEventListener('focusin',updateBoardPointer);
  function onTextInput(event) {
    if(event.isComposing)return;
    const target=event.target;
    if(target.dataset.name!==undefined)updatePlayerName(target);
    if(target.id==='library-search'&&state.library.query!==target.value){
      state.library.query=target.value;state.libraryScroll=0;refresh('#library-search');
    }
  }
  document.addEventListener('input',onTextInput);
  document.addEventListener('compositionend',onTextInput);
  function updatePlayerName(input) {
    const value=Names.normalize(input.value);
    if(input.value!==value)input.value=value;
    state.setup.names[Number(input.dataset.name)]=value;
  }
  $('#save-input').addEventListener('change',event=>{const file=event.target.files[0];event.target.value='';void importSaveFile(file).catch(actionError);});
  $('#pack-input').addEventListener('change',event=>{const files=[...event.target.files];event.target.value='';void importFiles(files).catch(actionError);});
  $('#deletions-input').addEventListener('change',event=>{const file=event.target.files[0];event.target.value='';void importDeletions(file).catch(actionError);});
  document.addEventListener('keydown',event=>{
    if(event.key==='Tab'&&state.modal){
      const nodes=[...dialog.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length);
      const first=nodes[0],last=nodes[nodes.length-1];
      if(event.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){event.preventDefault();last?.focus();}
      if(!event.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){event.preventDefault();first?.focus();}
    }
  });
  function resizeStage() {
    const w=window.innerWidth,h=window.innerHeight,fluid=w<=1100||h<=620,scale=fluid?1:Math.min(w/1920,h/1080);
    const stage=$('#game-stage');stage.style.transform=fluid?'none':`translate(-50%, -50%) scale(${scale})`;
    stage.dataset.scale=String(scale);
    layoutFlows(main);if(state.modal)layoutFlows(dialog);
    main.querySelectorAll('[data-scroll-kind]').forEach(frame=>frame.dispatchEvent(new Event('layout')));
    syncKeyboard();
  }
  window.addEventListener('resize',resizeStage);
  window.addEventListener('storage',event=>{
    if(event.key===STORAGE){try{const value=JSON.parse(event.newValue||'{}');void refreshResultsHistory(value.resultsHistory||[]);}catch(_){}return;}
    if(event.key!==HIDDEN_STORAGE)return;
    try{
      const value=JSON.parse(event.newValue||'{}');if(!value||Array.isArray(value)||typeof value!=='object')return;
      const hidden=Archive.normalizeHidden(value);
      if(busy())pendingHidden=hidden;else syncHiddenFromStorage(hidden);
    }catch(_){}
  });
  document.fonts.addEventListener('loadingdone',()=>{flowCache.clear();layoutFlows(main);if(state.modal)layoutFlows(dialog);syncKeyboard();});
  resizeStage();
  window.addEventListener('pagehide',persist);
  document.addEventListener('fullscreenchange',()=>{header();syncKeyboard();});
  render();
  if(restoreFailed)toast(t('cacheRestoreFailed'),9000);
  else if(historyStorageFailed||bankLoadFailed)toast(t('cacheFail'),9000);
})();
