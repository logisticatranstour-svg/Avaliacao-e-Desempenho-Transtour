import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendSignInLinkToEmail } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, doc, collection, getDoc, addDoc, updateDoc, writeBatch, onSnapshot, query, where, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { firebaseConfig } from './config.js';

const { CRITERIA, WEIGHTS, SCORING_VERSION, RH_KEYS, calculate } = globalThis.TT_SCORING;
const QUESTIONNAIRES = globalThis.TT_QUESTIONNAIRES;
const TYPES = { DESEMPENHO: 'Avaliação e Desempenho', EXPERIENCIA: 'Experiência', PROMOCAO: 'Promoção', PERIODICA: 'Avaliação periódica' };
const STATUS = { AGUARDANDO_COLABORADOR: 'Aguardando colaborador', AGUARDANDO_GESTOR: 'Aguardando gestor', AGUARDANDO_RH: 'Aguardando análise do RH', AGUARDANDO_DIRETORIA: 'Aguardando análise da diretoria', CONCLUIDA: 'Concluída' };
const $ = id => document.getElementById(id);
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const date = value => value?.toDate?.()?.toLocaleString('pt-BR') || '—';
const questionKey = i => `q${String(i + 1).padStart(2, '0')}`;

if (Object.values(firebaseConfig).some(value => !value || value === 'PREENCHER')) {
  $('setup').hidden = false;
} else {
  boot();
}

function boot() {
  const auth = getAuth(initializeApp(firebaseConfig));
  const db = getFirestore(auth.app);
  let profile = null, records = [], unsubscribe = null, filter = 'ALL';
  const role = () => profile?.role;
  const manager = () => role() === 'gestor';
  const canCreate = () => ['gestor', 'admin'].includes(role());
  const userName = () => clean(profile?.name) || clean(auth.currentUser?.email) || 'Usuário';

  function page(name) {
    $('newPage').hidden = name !== 'new'; $('historyPage').hidden = name !== 'history';
    $('tabNew').classList.toggle('selected', name === 'new');
    $('tabHistory').classList.toggle('selected', name === 'history');
    if (name === 'history') loadHistory();
  }
  $('tabNew').onclick = () => {
    if ($('assessmentForm').dataset.saved === 'yes') {
      $('assessmentForm').reset(); document.querySelectorAll('#criteria select').forEach(s => { s.value = ''; });
      $('assessmentForm').dataset.saved = ''; $('submit').disabled = false; $('formError').textContent = '';
      $('planOwner').value = userName();
      configureType(); updateScore();
    }
    page('new');
  };
  $('tabHistory').onclick = () => page('history');
  $('logout').onclick = () => signOut(auth);
  $('loginForm').onsubmit = async event => {
    event.preventDefault(); $('loginError').textContent = '';
    const data = new FormData(event.target);
    try { await signInWithEmailAndPassword(auth, clean(data.get('email')), String(data.get('password'))); }
    catch (error) { $('loginError').textContent = `Não foi possível entrar. Confira e-mail, senha e perfil (${error.code || error.message}).`; }
  };

  onAuthStateChanged(auth, async user => {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    records = []; profile = null; $('app').hidden = true; $('login').hidden = !!user; $('logout').hidden = !user;
    if (!user) return;
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      profile = snap.data();
      if (!profile?.active || !['gestor', 'rh', 'diretoria', 'admin'].includes(role())) {
        throw Error('Perfil sem autorização para acessar avaliações.');
      }
      $('identity').textContent = `${userName()} · ${role()}`;
      $('evaluatorName').textContent = userName();
      $('planOwner').value = userName();
      $('tabNew').hidden = !canCreate();
      $('app').hidden = false;
      page(canCreate() ? 'new' : 'history');
    } catch (error) {
      $('login').hidden = false; $('loginError').textContent = error.message;
      await signOut(auth);
    }
  });

  const criteria = $('criteria');
  for (const [key, label, weight] of CRITERIA) {
    const row = document.createElement('div'); row.className = 'criterion';
    const text = document.createElement('label'); text.htmlFor = `score-${key}`;
    text.textContent = `${label} · peso ${weight}`;
    const select = document.createElement('select'); select.id = `score-${key}`; select.dataset.key = key;
    select.append(new Option('Selecione', ''));
    for (let i = 0; i <= 10; i++) select.append(new Option(String(i), String(i)));
    select.onchange = updateScore; row.append(text, select); criteria.append(row);
  }
  function selectedScores() {
    const inputs = [...document.querySelectorAll('#criteria select')];
    if (inputs.some(s => s.value === '')) return null;
    return Object.fromEntries(inputs.map(s => [s.dataset.key, Number(s.value)]));
  }
  function updateScore() {
    const scores = selectedScores();
    const result = scores ? calculate(scores) : null;
    $('scoreTotal').textContent = result ? `${result.total}/100` : '—/100';
    $('scoreClass').textContent = result?.classification || 'Aguardando notas';
  }
  function configureType() {
    const performance = $('type').value === 'DESEMPENHO';
    $('performance').hidden = !performance; $('scoreSummary').hidden = !performance;
    $('questionsPreview').hidden = performance; $('managerFields').hidden = !performance;
    $('employeeEmailWrap').hidden = performance; $('employeeEmail').required = !performance;
    $('questionList').replaceChildren(...(QUESTIONNAIRES[$('type').value] || []).map(q => {
      const li = document.createElement('li'); li.textContent = q; return li;
    }));
    for (const s of document.querySelectorAll('#criteria select')) s.required = performance;
    $('submit').textContent = performance ? 'Registrar avaliação e encaminhar ao RH' : 'Registrar convite ao colaborador';
  }
  $('type').onchange = configureType; configureType();

  $('assessmentForm').onsubmit = async event => {
    event.preventDefault(); $('formError').textContent = '';
    if (!canCreate()) return;
    const data = Object.fromEntries(new FormData(event.target));
    const performance = data.type === 'DESEMPENHO';
    const scores = performance ? selectedScores() : null;
    if (performance && !scores) { $('formError').textContent = 'Preencha todas as notas.'; return; }
    if (data.periodStart > data.periodEnd) { $('formError').textContent = 'Confira as datas do período.'; return; }
    const score = performance ? calculate(scores) : null;
    const labels = Object.fromEntries((QUESTIONNAIRES[data.type] || []).map((text, i) => [questionKey(i), text]));
    const preview = performance ? window.open('', '_blank') : null;
    if (performance && !preview) { $('formError').textContent = 'Permita a abertura de janelas para visualizar o relatório.'; return; }
    $('submit').disabled = true;
    try {
      const record = {
        employee: clean(data.employee), employeeNameKey: normalized(data.employee), position: clean(data.position),
        department: clean(data.department), type: data.type, periodStart: data.periodStart, periodEnd: data.periodEnd,
        employeeEmail: performance ? '' : clean(data.employeeEmail).toLowerCase(),
        questionnaireLabels: labels, questionnaireAnswers: {},
        scores: scores || {}, rhScores: {}, total: score?.total ?? null,
        scoringVersion: performance ? SCORING_VERSION : null, scoringWeights: performance ? WEIGHTS : {},
        notes: clean(data.notes), plan: { goal: clean(data.goal), action: clean(data.action), owner: clean(data.owner) },
        evaluator: userName(), evaluatorUid: auth.currentUser.uid, evaluatorRole: role(),
        status: performance ? 'AGUARDANDO_RH' : 'AGUARDANDO_COLABORADOR',
        rhNote: '', rhName: '', rhUid: '', rhAt: null,
        directorNote: '', directorName: '', directorUid: '', directorAt: null,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      };
      let ref;
      if (manager()) {
        ref = doc(collection(db, 'assessments'));
        const view = managerView(record);
        const batch = writeBatch(db);
        batch.set(ref, record); batch.set(doc(db, 'managerViews', ref.id), view); await batch.commit();
      } else ref = await addDoc(collection(db, 'assessments'), record);
      $('assessmentForm').dataset.saved = 'yes';
      if (performance) {
        renderReport(preview, { id: ref.id, ...record }, false);
        $('formError').textContent = 'Avaliação registrada. Aguardando RH; o aviso será enviado pelo Apps Script.';
      } else {
        try {
          const url = new URL('employee.html', location.href);
          url.searchParams.set('invite', ref.id);
          await sendSignInLinkToEmail(auth, record.employeeEmail, { url: url.href, handleCodeInApp: true });
          $('formError').textContent = 'Convite registrado e link enviado ao colaborador.';
        } catch (error) {
          $('formError').textContent = `Convite registrado, mas falhou o envio do link: ${error.message}`;
        }
      }
      page('history');
    } catch (error) {
      preview?.close(); $('submit').disabled = false;
      $('formError').textContent = `Não foi possível registrar: ${error.message}`;
    }
  };

  function managerView(record) {
    return Object.fromEntries(['employee','employeeNameKey','position','department','type','periodStart','periodEnd',
      'employeeEmail','questionnaireLabels','questionnaireAnswers','scores','total','scoringVersion','scoringWeights',
      'notes','plan','evaluator','evaluatorUid','evaluatorRole','status','createdAt','updatedAt']
      .map(key => [key, record[key]]));
  }
  function loadHistory() {
    if (!profile || !auth.currentUser) return;
    if (unsubscribe) unsubscribe();
    $('historyStatus').textContent = 'Carregando avaliações...';
    const base = collection(db, manager() ? 'managerViews' : 'assessments');
    const source = manager() ? query(base, where('evaluatorUid', '==', auth.currentUser.uid)) : base;
    unsubscribe = onSnapshot(source, snapshot => {
      records = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .sort((a,b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      $('historyStatus').textContent = `${records.length} avaliação(ões) disponível(is) para este perfil.`;
      renderHistory();
    }, error => { $('historyStatus').textContent = `Histórico indisponível: ${error.message}`; });
  }
  $('search').oninput = renderHistory;
  $('clearFilters').onclick = () => { filter = 'ALL'; $('search').value = ''; renderHistory(); };
  $('summary').onclick = event => {
    const button = event.target.closest('button[data-status]');
    if (button && $('summary').contains(button)) { filter = button.dataset.status; renderHistory(); }
  };
  function renderHistory() {
    const counts = { ALL: records.length, AGUARDANDO_RH: 0, AGUARDANDO_DIRETORIA: 0, CONCLUIDA: 0 };
    records.forEach(item => { if (item.status in counts && item.status !== 'ALL') counts[item.status]++; });
    $('countAll').textContent = counts.ALL; $('countRh').textContent = counts.AGUARDANDO_RH;
    $('countDirector').textContent = counts.AGUARDANDO_DIRETORIA; $('countDone').textContent = counts.CONCLUIDA;
    for (const button of $('summary').querySelectorAll('button[data-status]')) {
      button.classList.toggle('selected', button.dataset.status === filter);
      button.setAttribute('aria-pressed', String(button.dataset.status === filter));
    }
    const words = normalized($('search').value).split(/\s+/).filter(Boolean);
    const found = records.filter(item => (filter === 'ALL' || item.status === filter) &&
      words.every(word => normalized(item.employee).includes(word)));
    const target = $('assessmentList'); target.replaceChildren();
    if (!found.length) { const p = document.createElement('p'); p.textContent = 'Nenhuma avaliação encontrada.'; target.append(p); }
    found.forEach(item => {
      const article = document.createElement('article'); article.className = 'record';
      const heading = document.createElement('h3'); heading.textContent = item.employee;
      const info = document.createElement('small'); info.textContent = `${item.department} · ${TYPES[item.type]} · ${item.total === null ? 'Questionário' : `${item.total}/100`} · ${date(item.createdAt)} · Gestor: ${item.evaluator}`;
      const badge = document.createElement('p'); badge.className = `badge ${item.status === 'CONCLUIDA' ? 'done' : ''}`; badge.textContent = STATUS[item.status] || 'Registro do gestor';
      const actions = document.createElement('div'); actions.className = 'record-actions';
      const view = document.createElement('button'); view.type = 'button'; view.textContent = 'Visualizar / imprimir';
      view.onclick = () => { const pop = window.open('', '_blank'); if (pop) renderReport(pop, item, !manager()); else $('historyStatus').textContent = 'Permita pop-ups para abrir o relatório.'; };
      actions.append(view); article.append(heading, info, badge, actions);
      if (item.status === 'AGUARDANDO_COLABORADOR' && item.evaluatorUid === auth.currentUser.uid && canCreate()) {
        const resend = document.createElement('button'); resend.type = 'button'; resend.textContent = 'Reenviar convite';
        resend.onclick = async () => {
          resend.disabled = true;
          try {
            const url = new URL('employee.html', location.href);
            url.searchParams.set('invite', item.id);
            await sendSignInLinkToEmail(auth, item.employeeEmail, { url: url.href, handleCodeInApp: true });
            $('historyStatus').textContent = `Convite reenviado para ${item.employeeEmail}.`;
          } catch (error) { $('historyStatus').textContent = `Falha ao reenviar convite: ${error.message}`; }
          finally { resend.disabled = false; }
        };
        actions.append(resend);
      }
      if (item.status === 'AGUARDANDO_GESTOR' && item.evaluatorUid === auth.currentUser.uid && canCreate()) article.append(managerForm(item));
      if (item.status === 'AGUARDANDO_RH' && ['rh','admin'].includes(role())) article.append(reviewForm(item, 'rh'));
      if (item.status === 'AGUARDANDO_DIRETORIA' && ['diretoria','admin'].includes(role())) article.append(reviewForm(item, 'director'));
      target.append(article);
    });
  }
  function managerForm(item) {
    const form = document.createElement('form'); form.className = 'review';
    const title = document.createElement('h3'); title.textContent = 'Respostas do colaborador e considerações do gestor'; form.append(title);
    for (const [key, question] of Object.entries(item.questionnaireLabels || {})) {
      const p = document.createElement('p'); p.textContent = `${question} — ${item.questionnaireAnswers?.[key] || 'Sem resposta'}`; form.append(p);
    }
    for (const [key, label] of [['notes','Observações e evidências'],['goal','O que desenvolver'],['action','Ação recomendada'],['owner','Responsável pelo plano de melhoria']]) {
      const node = document.createElement('label'); node.textContent = label;
      const field = document.createElement('textarea'); field.name = key; field.required = true; field.rows = 2; field.maxLength = key === 'notes' ? 2000 : key === 'owner' ? 120 : 800;
      if (key === 'owner') field.value = userName();
      node.append(field); form.append(node);
    }
    const button = document.createElement('button'); button.className = 'primary'; button.textContent = 'Encaminhar ao RH';
    const error = document.createElement('p'); error.setAttribute('role','alert'); form.append(button,error);
    form.onsubmit = async event => {
      event.preventDefault(); const data = Object.fromEntries(new FormData(form));
      if (!window.confirm('Encaminhar ao RH com estas considerações?')) return;
      button.disabled = true;
      try { await updateDoc(doc(db,'assessments',item.id), {
        notes: clean(data.notes), plan: { goal: clean(data.goal), action: clean(data.action), owner: clean(data.owner) },
        managerUid: auth.currentUser.uid, managerName: userName(), managerAt: serverTimestamp(),
        status: 'AGUARDANDO_RH', updatedAt: serverTimestamp()
      }); error.textContent = 'Considerações enviadas ao RH.'; }
      catch (e) { error.textContent = e.message; button.disabled = false; }
    };
    return form;
  }
  function reviewForm(item, stage) {
    const form = document.createElement('form'); form.className = 'review';
    const title = document.createElement('h3'); title.textContent = stage === 'rh' ? 'Análise do RH' : 'Análise da diretoria'; form.append(title);
    const inputs = {};
    if (stage === 'rh' && item.type === 'DESEMPENHO' && item.scoringVersion) {
      const grid = document.createElement('div'); grid.className = 'grid';
      for (const key of RH_KEYS) {
        const label = document.createElement('label'); label.textContent = `${key === 'assiduidade' ? 'Assiduidade' : 'Pontualidade'} · gestor ${item.scores[key]}/10 · peso ${item.scoringWeights[key]}`;
        const select = document.createElement('select'); select.required = true; select.append(new Option('Nota do RH',''));
        for (let i=0;i<=10;i++) select.append(new Option(String(i),String(i)));
        label.append(select); grid.append(label); inputs[key] = select;
      }
      form.append(grid);
      const help = document.createElement('p'); help.className = 'hint'; help.textContent = 'A média gestor/RH de cada critério usa seu peso original uma vez.'; form.append(help);
    }
    const label = document.createElement('label'); label.textContent = stage === 'rh' ? 'Observações pontuais do RH' : 'Observações da diretoria';
    const note = document.createElement('textarea'); note.required = true; note.maxLength = 2000; note.rows = 4;
    label.append(note); form.append(label);
    const button = document.createElement('button'); button.className = 'primary'; button.textContent = stage === 'rh' ? 'Concluir RH e enviar à diretoria' : 'Concluir avaliação';
    const error = document.createElement('p'); error.setAttribute('role','alert'); form.append(button,error);
    form.onsubmit = async event => {
      event.preventDefault(); if (!window.confirm('Concluir esta análise?')) return;
      button.disabled = true;
      try {
        let fields;
        if (stage === 'rh') {
          const rhScores = Object.keys(inputs).length ? Object.fromEntries(RH_KEYS.map(key => [key, Number(inputs[key].value)])) : null;
          if (rhScores && RH_KEYS.some(key => inputs[key].value === '')) throw Error('Informe as duas notas do RH.');
          const final = rhScores ? calculate(item.scores, rhScores, item.scoringWeights) : null;
          fields = { status: 'AGUARDANDO_DIRETORIA', rhNote: clean(note.value), rhUid: auth.currentUser.uid,
            rhName: userName(), rhAt: serverTimestamp(), updatedAt: serverTimestamp(),
            ...(rhScores ? { rhScores, total: final.total } : {}) };
        } else fields = { status: 'CONCLUIDA', directorNote: clean(note.value), directorUid: auth.currentUser.uid,
          directorName: userName(), directorAt: serverTimestamp(), updatedAt: serverTimestamp() };
        await updateDoc(doc(db,'assessments',item.id), fields);
        error.textContent = 'Análise registrada.';
      } catch (e) { error.textContent = e.message; button.disabled = false; }
    };
    return form;
  }
}

function renderReport(pop, record, showReview) {
  const { CRITERIA, RH_KEYS, calculate } = globalThis.TT_SCORING;
  const d = pop.document; d.open(); d.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório · Trans Tour</title><style>@page{size:A4;margin:14mm}body{font:11pt/1.4 Arial;color:#173047;max-width:190mm;margin:20px auto}.report-header{display:grid;grid-template-columns:minmax(0,1fr) 100px;align-items:center;gap:12px;border-bottom:3px solid #df343d;padding-bottom:8px;margin-bottom:16px}h1{color:#176da6;margin:0;line-height:1.2}h2{font-size:13pt;color:#176da6;margin-top:22px}table{width:100%;border-collapse:collapse;font-size:10pt}th,td{padding:6px;border:1px solid #cbd9e3;text-align:left}th{background:#eaf4fa}.actions{background:#edf4f9;padding:12px}.pre{white-space:pre-wrap}.logo{width:100px;height:90px;object-fit:contain;display:block}@media print{.actions{display:none}.report-header{break-inside:avoid}}</style></head><body></body></html>');d.close();
  const body=d.body;
  const actions=d.createElement('div');actions.className='actions';
  const print=d.createElement('button');print.textContent='Imprimir / salvar PDF';print.onclick=()=>pop.print();actions.append(print);body.append(actions);
  const header=d.createElement('header');header.className='report-header';
  const h1=d.createElement('h1');h1.textContent=`${TYPES[record.type] || record.type} · Trans Tour`;header.append(h1);
  const logo=d.createElement('img');logo.className='logo';logo.src=new URL('logo-transtour.webp',location.href).href;logo.alt='Trans Tour';header.append(logo);body.append(header);
  const meta=d.createElement('p');meta.textContent=`Colaborador: ${record.employee} · Cargo: ${record.position} · Setor: ${record.department}\nPeríodo: ${record.periodStart} a ${record.periodEnd} · Gestor: ${record.evaluator}`;meta.className='pre';body.append(meta);
  const section=(title,value)=>{const h=d.createElement('h2');h.textContent=title;const p=d.createElement('p');p.className='pre';p.textContent=value||'Aguardando registro.';body.append(h,p);};
  if(record.type==='DESEMPENHO'){
    const table=d.createElement('table');const header=d.createElement('tr');
    for(const v of ['Critério','Peso','Gestor',...(showReview?['RH','Nota considerada']:[])]){const th=d.createElement('th');th.textContent=v;header.append(th);}table.append(header);
    for(const [key,label,weight] of CRITERIA){const row=d.createElement('tr');const rh=record.rhScores?.[key];const shared=RH_KEYS.includes(key);const values=[label,record.scoringWeights?.[key]??weight,`${record.scores?.[key]??'—'}/10`];
      if(showReview) values.push(shared&&Number.isInteger(rh)?`${rh}/10`:'—',shared&&Number.isInteger(rh)?`${(record.scores[key]+rh)/2}/10`:`${record.scores[key]}/10`);
      for(const value of values){const td=d.createElement('td');td.textContent=value;row.append(td);}table.append(row);
    }body.append(table);
    const result=calculate(record.scores,showReview&&RH_KEYS.every(k=>Number.isInteger(record.rhScores?.[k]))?record.rhScores:null,record.scoringWeights);
    section(showReview&&RH_KEYS.every(k=>Number.isInteger(record.rhScores?.[k]))?'Resultado final':'Resultado preliminar do gestor',`${result.total}/100 · ${result.classification}`);
  } else for(const [key,q] of Object.entries(record.questionnaireLabels||{}))section(q,record.questionnaireAnswers?.[key]);
  section('Observações e evidências do gestor',record.notes);
  const p=record.plan||{};section('Plano de melhoria',`O que desenvolver: ${p.goal||'—'}\nAção: ${p.action||'—'}\nResponsável: ${p.owner||'—'}`);
  if(showReview){section('Análise do RH',record.rhNote?`${record.rhNote}\n${record.rhName} · ${date(record.rhAt)}`:null);section('Análise da diretoria',record.directorNote?`${record.directorNote}\n${record.directorName} · ${date(record.directorAt)}`:null);}
  pop.focus();
}
