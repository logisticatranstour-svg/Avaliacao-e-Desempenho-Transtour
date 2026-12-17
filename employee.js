import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, isSignInWithEmailLink, signInWithEmailLink } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, doc, getDoc, updateDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { firebaseConfig } from './config.js';

const $=id=>document.getElementById(id);
const id=new URL(location.href).searchParams.get('invite');
if(!id || Object.values(firebaseConfig).some(x=>!x||x==='PREENCHER')){
  $('entryError').textContent='Convite inválido ou configuração pendente.';
} else {
  const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getFirestore(app);
  if(!isSignInWithEmailLink(auth,location.href)) $('entryError').textContent='Abra o link completo recebido por e-mail.';
  else $('emailForm').onsubmit=async event=>{
    event.preventDefault();$('entryError').textContent='';
    const email=String(new FormData(event.target).get('email')).trim().toLowerCase();
    try{
      await signInWithEmailLink(auth,email,location.href);
      const snap=await getDoc(doc(db,'assessments',id));
      if(!snap.exists()||snap.data().status!=='AGUARDANDO_COLABORADOR')throw Error('Convite não encontrado ou já respondido.');
      const record=snap.data();
      $('entry').hidden=true;$('questionnaire').hidden=false;
      $('title').textContent=`Questionário de ${record.type==='PERIODICA'?'avaliação periódica':record.type==='PROMOCAO'?'promoção':'experiência'}`;
      $('meta').textContent=`Colaborador: ${record.employee} · Período: ${record.periodStart} a ${record.periodEnd}`;
      for(const [key,labelText] of Object.entries(record.questionnaireLabels||{}).sort(([a],[b])=>a.localeCompare(b))){
        const label=document.createElement('label');label.textContent=labelText;
        const field=document.createElement('textarea');field.name=key;field.required=true;field.maxLength=2000;field.rows=3;
        label.append(field);$('fields').append(label);
      }
      $('answers').onsubmit=async answerEvent=>{
        answerEvent.preventDefault();$('result').textContent='';$('send').disabled=true;
        try{
          const answers=Object.fromEntries([...new FormData($('answers'))].map(([key,value])=>[key,String(value).trim()]));
          if(Object.values(answers).some(value=>!value))throw Error('Responda todas as perguntas.');
          await updateDoc(doc(db,'assessments',id),{
            questionnaireAnswers:answers,employeeUid:auth.currentUser.uid,employeeSubmittedAt:serverTimestamp(),
            status:'AGUARDANDO_GESTOR',updatedAt:serverTimestamp()
          });
          $('answers').hidden=true;$('result').textContent='Respostas registradas. O gestor será avisado para continuar a avaliação.';
        }catch(error){$('result').textContent=`Não foi possível enviar: ${error.message}`;$('send').disabled=false;}
      };
    }catch(error){$('entryError').textContent=`Acesso indisponível: ${error.message}`;}
  };
}
