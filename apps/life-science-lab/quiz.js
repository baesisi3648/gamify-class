import { renderQuizPaper } from './quiz-paper.js';
import {collectPromptParts,renderQuestionPrompt,renderChoiceContent,renderChoiceAnswer} from './quiz-rich.js';
const heading='<div class="page-heading"><span class="eyebrow">RESEARCH QUIZ</span><h1>퀴즈</h1><p>탐구에서 배운 내용을 확인하세요.</p></div>';
const qType={choice:'선택형',short:'단답형',ox:'O/X',essay:'서술형',match:'짝맞추기',order:'순서맞추기'};
const kinds=Object.entries(qType).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('');
const shuffleSettings='<fieldset class="quiz-shuffle-settings"><legend>문항 표시 설정</legend><label><input type="checkbox" name="shuffleChoices"> 학생마다 선택형 보기 순서 섞기</label><label><input type="checkbox" name="shuffleQuestions"> 학생마다 문항 순서 섞기 <small>같은 유형끼리 묶고, 묶음 안의 문항만 섞습니다.</small></label></fieldset>';
const promptEditor='<div class="quiz-prompt-toolbar"><button type="button" data-format="underline">U̲ 밑줄</button><button type="button" data-format="highlight">▰ 하이라이트</button><button type="button" data-insert-image>▧ 이미지</button><input type="file" data-image-file accept="image/png,image/jpeg,image/webp" hidden></div><div class="quiz-rich-editor" data-prompt-editor contenteditable="true" role="textbox" aria-label="질문 입력" aria-multiline="true" data-placeholder="질문 입력"></div><p class="hint">이미지는 파일을 선택하거나 이 칸에 붙여넣을 수 있습니다. 최대 4장, 각 5MB 이하.</p>';

async function uploadQuizFile(file,pendingUploads){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024||!file.size)throw new Error('JPG, PNG, WebP 이미지(5MB 이하)를 선택하세요.');
  const task=(async()=>{const response=await fetch('/api/lab/quiz-image',{method:'POST',headers:{'Content-Type':file.type},body:file});const data=await response.json();if(!response.ok)throw new Error(data.error||'이미지를 올리지 못했습니다.');return data.result.id;})();
  pendingUploads.add(task);task.then(()=>pendingUploads.delete(task),()=>pendingUploads.delete(task));
  return task;
}

function bindPromptEditor(card,message,pendingUploads){
  const editor=card.querySelector('[data-prompt-editor]'),fileInput=card.querySelector('[data-image-file]');
  card.querySelectorAll('[data-format]').forEach((button)=>{
    button.onmousedown=(event)=>event.preventDefault();
    button.onclick=()=>{editor.focus();document.execCommand(button.dataset.format==='underline'?'underline':'hiliteColor',false,button.dataset.format==='underline'?null:'#fff2a8');};
  });
  card.querySelector('[data-insert-image]').onclick=()=>fileInput.click();
  async function insertImage(file){
    if(!file)return;
    if(editor.querySelectorAll('[data-quiz-image-id]').length>=4){message('한 문제에 이미지는 최대 4장까지 넣을 수 있습니다.');return;}
    const selection=window.getSelection();
    const range=selection?.rangeCount&&editor.contains(selection.anchorNode)?selection.getRangeAt(0).cloneRange():null;
    try{
      const id=await uploadQuizFile(file,pendingUploads);
      const image=document.createElement('img');image.src='/api/lab/quiz-image/'+id;image.dataset.quizImageId=id;image.alt='문제 이미지';image.className='quiz-prompt-image';
      if(range&&editor.isConnected){range.collapse(false);range.insertNode(image);}else editor.append(image);
      card.dataset.uploadError='';message('문제 이미지를 추가했습니다.');
    }catch(error){card.dataset.uploadError=error.message;message(error.message);}
  }
  fileInput.onchange=()=>{insertImage(fileInput.files?.[0]);fileInput.value='';};
  editor.onpaste=(event)=>{
    const image=[...event.clipboardData.items].find((item)=>item.kind==='file'&&item.type.startsWith('image/'));
    event.preventDefault();
    if(image)insertImage(image.getAsFile());
    else document.execCommand('insertText',false,event.clipboardData.getData('text/plain'));
  };
}
function bindChoiceOptionImages(card,message,pendingUploads){
  card.addEventListener('keydown',(event)=>{
    if(!event.target.matches('.quiz-option-input')||card.querySelector('[name=type]').value!=='choice'||
      !['ArrowUp','ArrowDown'].includes(event.key)||event.isComposing||event.keyCode===229||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
    const inputs=[...card.querySelectorAll('.quiz-option-row .quiz-option-input')];
    const next=inputs[inputs.indexOf(event.target)+(event.key==='ArrowDown'?1:-1)];
    if(!next)return;
    event.preventDefault();next.focus();next.select();
  });
  async function insertImage(row,file){
    try{
      const id=await uploadQuizFile(file,pendingUploads);
      if(!row.isConnected)return;
      const preview=row.querySelector('[data-option-image-preview]');
      const image=document.createElement('img');image.src='/api/lab/quiz-image/'+id;image.dataset.quizImageId=id;image.alt='보기 이미지';image.className='quiz-choice-image';
      const remove=document.createElement('button');remove.type='button';remove.dataset.removeOptionImage='';remove.textContent='이미지 삭제';
      preview.replaceChildren(image,remove);card.dataset.uploadError='';message('보기 이미지를 추가했습니다.');
    }catch(error){card.dataset.uploadError=error.message;message(error.message);}
  }
  card.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-add-option-image]');
    if(button){button.closest('.quiz-option-row').querySelector('[data-option-image-file]').click();return;}
    const remove=event.target.closest('[data-remove-option-image]');
    if(remove)remove.closest('[data-option-image-preview]').replaceChildren();
  });
  card.addEventListener('change',(event)=>{
    if(!event.target.matches('[data-option-image-file]'))return;
    const input=event.target,file=input.files?.[0];input.value='';if(file)insertImage(input.closest('.quiz-option-row'),file);
  });
  card.addEventListener('paste',(event)=>{
    if(!event.target.matches('.quiz-option-input')||card.querySelector('[name=type]').value!=='choice')return;
    const image=[...event.clipboardData.items].find((item)=>item.kind==='file'&&item.type.startsWith('image/'));
    if(image){event.preventDefault();insertImage(event.target.closest('.quiz-option-row'),image.getAsFile());}
  });
}
function editorFields(type) {
  if(type==='choice')return '<div class="quiz-options" data-options></div><button type="button" data-add-option>보기 추가</button><p class="hint">보기 입력 중 ↑·↓로 다른 보기 칸으로 이동할 수 있습니다. 글이나 이미지를 넣고 정답 보기를 선택하세요.</p>';
  if(type==='short')return '<div class="quiz-options" data-options></div><button type="button" data-add-option>유사 정답 추가</button><label class="quiz-inline"><input type="checkbox" name="strict"> 띄어쓰기까지 맞아야 정답</label>';
  if(type==='ox')return '<div class="quiz-ox"><label><input type="radio" name="ox-answer" value="O" checked> O</label><label><input type="radio" name="ox-answer" value="X"> X</label></div>';
  if(type==='essay')return '<label>교사 채점 기준<textarea name="rubric" maxlength="3000" placeholder="핵심 개념과 배점 기준을 적어 주세요" required></textarea></label>';
  if(type==='match')return '<p class="hint">왼쪽 기준과 오른쪽 짝을 같은 줄에 입력하세요.</p><div class="quiz-options" data-options></div><button type="button" data-add-option>짝 추가</button>';
  return '<p class="hint">정답 순서대로 입력하세요. 학생에게는 섞어서 표시됩니다.</p><div class="quiz-options" data-options></div><button type="button" data-add-option>단계 추가</button>';
}
function addOption(card) {
  const type=card.querySelector('[name=type]').value, holder=card.querySelector('[data-options]');if(!holder)return;
  const n=holder.children.length, row=document.createElement('div');row.className='quiz-option-row';
  row.innerHTML=(type==='choice'?'<span class="quiz-drag-handle" draggable="true" title="끌어서 보기 순서 변경" aria-label="보기 순서 끌어서 변경">⋮⋮</span><label class="quiz-correct"><input type="radio" name="correct-'+card.dataset.card+'" value="'+n+'" '+(!n?'checked':'')+' aria-label="'+(n+1)+'번 정답"></label>':type==='match'?'<span class="quiz-index">'+(n+1)+'</span>':'<span class="quiz-index">'+(n+1)+'</span>')+
    '<input class="quiz-option-input" maxlength="300" placeholder="'+(type==='match'?'기준':type==='order'?'단계':type==='short'?'허용 답안':'보기 글 (이미지만 넣어도 됩니다)')+'" aria-label="'+(n+1)+'번 '+(type==='match'?'기준':'보기')+'"'+(type==='choice'?'':' required')+'>'+
    (type==='match'?'<span>→</span><input class="quiz-pair-input" maxlength="300" placeholder="짝" aria-label="'+(n+1)+'번 짝" required>':'')+
    (type==='choice'?'<button type="button" data-add-option-image aria-label="'+(n+1)+'번 보기 이미지 추가">이미지</button><input type="file" data-option-image-file accept="image/png,image/jpeg,image/webp" hidden><button type="button" data-move-option="up" aria-label="보기 위로 이동">↑</button><button type="button" data-move-option="down" aria-label="보기 아래로 이동">↓</button>':'')+
    '<button type="button" data-remove-option aria-label="보기 삭제">×</button>'+(type==='choice'?'<div class="quiz-option-image-preview" data-option-image-preview></div>':'');
  holder.append(row);
}
function renumberOptions(card) {
  [...card.querySelectorAll('.quiz-option-row')].forEach((row,i)=>{
    const radio=row.querySelector('.quiz-correct input');if(radio){radio.value=i;radio.setAttribute('aria-label',(i+1)+'번 정답');}
    const index=row.querySelector('.quiz-index');if(index)index.textContent=i+1;
  });
}
function questionCard(number,type='choice') {
  const card=document.createElement('section');card.className='quiz-editor-card';card.dataset.card=crypto.randomUUID();
  card.innerHTML='<div class="quiz-editor-head"><strong>문제 '+number+'</strong><select name="type" aria-label="문제 유형">'+kinds+'</select><span class="quiz-editor-tools"><button type="button" data-duplicate aria-label="문제 복제">복제</button><button type="button" data-remove-card aria-label="문제 삭제">삭제</button></span></div>'+promptEditor+'<div class="quiz-kind-fields"></div><div class="quiz-editor-foot"><label>배점 <input name="points" type="number" min="1" max="100" value="5" required></label><label>힌트 (선택) <input name="hint" maxlength="500" placeholder="학생에게 보여 줄 힌트"></label></div>';
  card.querySelector('[name=type]').value=type;
  const reset=()=>{
    card.querySelector('.quiz-kind-fields').innerHTML=editorFields(card.querySelector('[name=type]').value);
    card.querySelectorAll('.quiz-ox input[type=radio]').forEach((input)=>{input.name='ox-answer-'+card.dataset.card;});
    for(let i=0;i<(['choice','match','order'].includes(card.querySelector('[name=type]').value)?4:card.querySelector('[name=type]').value==='short'?1:0);i++)addOption(card);
    const holder=card.querySelector('[data-options]');if(!holder)return;
    let dragging=null;
    holder.addEventListener('dragstart',(event)=>{const handle=event.target.closest('.quiz-drag-handle');if(!handle)return;dragging=handle.closest('.quiz-option-row');event.dataTransfer.effectAllowed='move';});
    holder.addEventListener('dragover',(event)=>{if(dragging && event.target.closest('.quiz-option-row'))event.preventDefault();});
    holder.addEventListener('drop',(event)=>{const target=event.target.closest('.quiz-option-row');if(!dragging||!target||dragging===target)return;event.preventDefault();if(event.clientY<target.getBoundingClientRect().top+target.offsetHeight/2)target.before(dragging);else target.after(dragging);renumberOptions(card);dragging=null;});
    holder.addEventListener('dragend',()=>{dragging=null;});
  };
  card.querySelector('[name=type]').onchange=reset;reset();return card;
}
function collect(card) {
  const type=card.querySelector('[name=type]').value;
  const row={...(card.dataset.questionId?{id:card.dataset.questionId}:{}),type,promptParts:collectPromptParts(card.querySelector('[data-prompt-editor]')),points:card.querySelector('[name=points]').value,hint:card.querySelector('[name=hint]').value};
  const options=[...card.querySelectorAll('.quiz-option-input')].map((el)=>el.value);
  if(type==='choice'){row.choices=options;row.choiceImages=[...card.querySelectorAll('.quiz-option-row')].map((option)=>option.querySelector('[data-option-image-preview] img')?.dataset.quizImageId||'');row.correct=Number(card.querySelector('.quiz-correct input:checked')?.value||0);}
  if(type==='short'){row.accepted=options.join('\n');row.strict=card.querySelector('[name=strict]').checked;}
  if(type==='ox')row.accepted=card.querySelector('.quiz-ox input:checked')?.value||'O';
  if(type==='essay')row.rubric=card.querySelector('[name=rubric]').value;
  if(type==='match')row.pairs=options.map((left,i)=>({left,right:card.querySelectorAll('.quiz-pair-input')[i].value}));
  if(type==='order')row.items=options;
  return row;
}
function fillQuestionCard(card,q,esc) {
  card.dataset.questionId=q.id;
  const editor=card.querySelector('[data-prompt-editor]');
  editor.innerHTML=Array.isArray(q.promptParts)?q.promptParts.map((part)=>part.image?'<img class="quiz-prompt-image" src="/api/lab/quiz-image/'+esc(part.image)+'" data-quiz-image-id="'+esc(part.image)+'" alt="문제 이미지">':(part.highlight?'<mark>':'')+(part.underline?'<u>':'')+esc(part.text).replace(/\n/g,'<br>')+(part.underline?'</u>':'')+(part.highlight?'</mark>':'')).join(''):esc(q.prompt||'');
  card.querySelector('[name=points]').value=q.points;
  card.querySelector('[name=hint]').value=q.hint||'';
  const options=card.querySelector('[data-options]');
  const count=q.type==='choice'?q.choices.length:q.type==='short'?q.accepted.length:q.type==='match'?q.pairs.length:q.type==='order'?q.items.length:0;
  if(options){while(options.children.length<count)addOption(card);while(options.children.length>count)options.lastElementChild.remove();}
  card.querySelectorAll('.quiz-option-row').forEach((row,i)=>{
    row.querySelector('.quiz-option-input').value=q.type==='choice'?q.choices[i]:q.type==='short'?q.accepted[i]:q.type==='match'?q.pairs[i].left:q.items[i];
    if(q.type==='match')row.querySelector('.quiz-pair-input').value=q.pairs[i].right;
    if(q.type==='choice'&&q.choiceImages?.[i])row.querySelector('[data-option-image-preview]').innerHTML='<img class="quiz-choice-image" src="/api/lab/quiz-image/'+esc(q.choiceImages[i])+'" data-quiz-image-id="'+esc(q.choiceImages[i])+'" alt="보기 이미지"><button type="button" data-remove-option-image>이미지 삭제</button>';
  });
  if(q.type==='choice')card.querySelectorAll('.quiz-correct input')[q.correct].checked=true;
  if(q.type==='ox')card.querySelector('.quiz-ox input[value="'+q.accepted[0]+'"]').checked=true;
  if(q.type==='short')card.querySelector('[name=strict]').checked=!!q.strict;
  if(q.type==='essay')card.querySelector('[name=rubric]').value=q.rubric||'';
}
function answerControls(q,esc) {
  if(q.type==='ox')return '<div class="quiz-ox">'+['O','X'].map((v)=>'<label><input type="radio" name="'+esc(q.id)+'" value="'+v+'"> '+v+'</label>').join('')+'</div>';
  if(q.type==='choice')return '<div class="quiz-student-options">'+q.choices.map((_,i)=>'<label><input type="radio" name="'+esc(q.id)+'" value="'+(q.choiceOrder?.[i]??i)+'" aria-label="'+(i+1)+'번 보기"> '+renderChoiceContent(q,i)+'</label>').join('')+'</div>';
  if(q.type==='match')return '<div class="quiz-student-options">'+q.pairs.map((v,i)=>'<label>'+esc(v)+' <select data-answer-index="'+i+'"><option value="">짝 선택</option>'+q.options.map((item)=>'<option value="'+esc(item)+'">'+esc(item)+'</option>').join('')+'</select></label>').join('')+'</div>';
  if(q.type==='order')return '<div class="quiz-student-options">'+q.options.map((_,i)=>'<label>'+ (i+1)+'번째 <select data-answer-index="'+i+'"><option value="">순서 선택</option>'+q.options.map((item)=>'<option value="'+esc(item)+'">'+esc(item)+'</option>').join('')+'</select></label>').join('')+'</div>';
  return q.type==='short'?'<input name="'+esc(q.id)+'" data-student-answer maxlength="4000" autocomplete="off" placeholder="정답 입력">':'<textarea name="'+esc(q.id)+'" data-student-answer maxlength="4000" rows="6" placeholder="직접 작성하세요"></textarea>';
}
function teacherAnswerEditor(q,value,esc) {
  const name='data-teacher-answer="'+esc(q.id)+'" data-answer-type="'+esc(q.type)+'"';
  if(q.type==='choice')return '<select '+name+'><option value="">미작성</option>'+q.choices.map((text,i)=>'<option value="'+i+'"'+(String(value)===String(i)?' selected':'')+'>'+(i+1)+'. '+esc(text||'[이미지 보기]')+'</option>').join('')+'</select>';
  if(q.type==='ox')return '<select '+name+'><option value="">미작성</option><option value="O"'+(value==='O'?' selected':'')+'>O</option><option value="X"'+(value==='X'?' selected':'')+'>X</option></select>';
  if(q.type==='match'||q.type==='order'){
    let lines='';try{lines=JSON.parse(value||'[]').join('\n');}catch{}
    return '<textarea '+name+' rows="'+Math.max(3,q.type==='match'?q.pairs.length:q.items.length)+'" maxlength="4000" placeholder="한 줄에 답 하나씩 입력">'+esc(lines)+'</textarea>';
  }
  return q.type==='essay'?'<textarea '+name+' rows="5" maxlength="4000">'+esc(value||'')+'</textarea>':'<input '+name+' maxlength="4000" value="'+esc(value||'')+'">';
}
export async function renderQuiz({main,api,user,esc,mode='full'}) {
  if(!user){main.innerHTML=heading+'<section class="panel"><h2>로그인이 필요합니다</h2><p>학생 또는 교사로 로그인하면 현재 연구 그룹의 퀴즈를 볼 수 있습니다.</p><a class="button primary" href="#lab">로그인</a></section>';return;}
  let current=null,quiz=null,attempt=null,results=null;
  const message=(value)=>{const el=main.querySelector('#quiz-message');if(el)el.textContent=value;};
  const draftKey=(id)=>'lab-quiz-draft:'+String(user.groupId||'legacy')+':'+String(user.id||'')+':'+id;
  const readDraft=(id)=>{try{return JSON.parse(localStorage.getItem(draftKey(id))||'null');}catch{return null;}};
  const writeDraft=(id,answers)=>{try{localStorage.setItem(draftKey(id),JSON.stringify({answers,updatedAt:Date.now()}));}catch{}}
  const clearDraft=(id)=>{try{localStorage.removeItem(draftKey(id));}catch{}}
  const pendingUploads=new Set();
  async function list(editingId=''){
    const data=await api('quiz.list');
    const editing=user.role==='teacher'?data.quizzes.find((q)=>q.id===editingId):null;
    main.innerHTML=(mode==='results'?'':heading)+'<p id="quiz-message" role="status"></p>'+(user.role==='teacher' && (mode!=='results'||editing) ?
      '<section class="quiz-builder"><div class="quiz-builder-top"><h2>'+(editing?'퀴즈 수정':'새 퀴즈 만들기')+'</h2><p>'+(editing?'학생 응시가 시작되기 전에는 문항과 설정을 수정할 수 있습니다.':'문제를 추가하고 정답을 지정한 뒤 비공개로 저장하세요.')+'</p></div><form id="quiz-create"><label class="quiz-title">퀴즈 제목<input name="title" maxlength="120" placeholder="예: 효소의 작용 원리" required></label><label class="quiz-time-setting">전체 제한 시간 (분) <input name="timeLimitMinutes" type="number" min="0" max="180" step="1" value="0" required><small>0분은 제한 없음 · 1~180분 설정 가능 · 학생이 처음 열 때 시작됩니다.</small></label>'+(editing?'<label class="quiz-time-setting">입장 코드 변경<select name="accessCodeAction"><option value="keep">기존 코드 유지</option><option value="replace">새 코드로 변경</option><option value="remove">코드 제거</option></select><input name="accessCode" type="text" minlength="4" maxlength="32" autocomplete="off" placeholder="새 코드로 변경할 때만 입력"><small>보안을 위해 기존 코드는 표시하지 않습니다.</small></label>':'<label class="quiz-time-setting">입장 코드 (선택)<input name="accessCode" type="text" minlength="4" maxlength="32" autocomplete="off" placeholder="비워두면 공개 퀴즈"><small>코드를 설정하면 응시 중인 퀴즈도 코드 확인 후에만 문제를 볼 수 있습니다. 4~32자.</small></label>')+shuffleSettings+'<div id="quiz-questions"></div><div class="quiz-type-grid">'+Object.entries(qType).map(([id,label])=>'<button type="button" data-add-kind="'+id+'">＋ '+label+'</button>').join('')+'</div><div class="quiz-builder-actions"><span>서술형은 교사가 최종 채점합니다.</span>'+(editing?'<button type="button" id="quiz-edit-cancel">취소</button>':'')+'<button class="primary">'+(editing?'수정 내용 저장':'비공개로 저장')+'</button></div></form></section>' : '')+
      '<section class="panel"><h2>'+ (user.role==='teacher'?'등록한 퀴즈':'응시 가능한 퀴즈')+'</h2><div class="quiz-list">'+(data.quizzes.length ? data.quizzes.map((q)=>'<article class="quiz-card"><div><h3>'+esc(q.title)+'</h3><p>'+(q.questionCount??q.questions?.length??0)+'문항 · '+(q.shuffleChoices?'보기 섞기 · ':'')+(q.shuffleQuestions?'유형별 문항 섞기 · ':'')+(q.timeLimitMinutes?q.timeLimitMinutes+'분':'시간 제한 없음')+' · '+(q.requiresCode?'입장 코드 필요 · ':'코드 없이 입장 · ')+({hidden:'비공개',open:'응시 중',closed:'종료'}[q.status]||q.status)+'</p></div><div class="actions"><button type="button" data-open="'+esc(q.id)+'">'+(user.role==='teacher'?'미리보기·결과 보기':'응시하기')+'</button>'+(user.role==='teacher'?'<select aria-label="'+esc(q.title)+' 운영 상태" data-status="'+esc(q.id)+'"><option value="hidden"'+(q.status==='hidden'?' selected':'')+'>비공개</option><option value="open"'+(q.status==='open'?' selected':'')+'>응시 중</option><option value="closed"'+(q.status==='closed'?' selected':'')+'>종료</option></select>':'')+'</div></article>').join(''):'<p class="hint">아직 공개된 퀴즈가 없습니다.</p>')+'</div></section>';
    if(user.role==='teacher' && (mode!=='results'||editing)){
      const holder=main.querySelector('#quiz-questions');
      const renumber=()=>[...holder.children].forEach((card,i)=>card.querySelector('.quiz-editor-head strong').textContent='문제 '+(i+1));
      const append=(type,q)=>{const card=questionCard(holder.children.length+1,type);holder.append(card);if(q)fillQuestionCard(card,q,esc);bindPromptEditor(card,message,pendingUploads);bindChoiceOptionImages(card,message,pendingUploads);};
      main.querySelectorAll('[data-add-kind]').forEach((button)=>button.onclick=()=>append(button.dataset.addKind));
      if(editing){const form=main.querySelector('#quiz-create');form.elements.title.value=editing.title;form.elements.timeLimitMinutes.value=editing.timeLimitMinutes||0;form.elements.shuffleChoices.checked=!!editing.shuffleChoices;form.elements.shuffleQuestions.checked=!!editing.shuffleQuestions;editing.questions.forEach((q)=>append(q.type,q));main.querySelector('#quiz-edit-cancel').onclick=()=>showResults(editing.id);}else append('choice');
      holder.onclick=(e)=>{const card=e.target.closest('.quiz-editor-card');if(!card)return;
        if(e.target.closest('[data-add-option]'))addOption(card);
        if(e.target.closest('[data-remove-option]')){const row=e.target.closest('.quiz-option-row'),wasCorrect=row.querySelector('.quiz-correct input')?.checked;row.remove();renumberOptions(card);if(wasCorrect)card.querySelector('.quiz-correct input')?.click();}if(e.target.closest('[data-move-option]')){const row=e.target.closest('.quiz-option-row'),direction=e.target.closest('[data-move-option]').dataset.moveOption,target=direction==='up'?row.previousElementSibling:row.nextElementSibling;if(target){if(direction==='up')target.before(row);else target.after(row);renumberOptions(card);}}
        if(e.target.closest('[data-remove-card]')){card.remove();renumber();}
        if(e.target.closest('[data-duplicate]')){const clone=questionCard(holder.children.length+1,card.querySelector('[name=type]').value);const original=collect(card);clone.querySelector('[data-prompt-editor]').innerHTML=card.querySelector('[data-prompt-editor]').innerHTML;clone.querySelector('[name=points]').value=original.points;clone.querySelector('[name=hint]').value=original.hint;while(clone.querySelectorAll('.quiz-option-input').length<card.querySelectorAll('.quiz-option-input').length)addOption(clone);clone.querySelectorAll('.quiz-option-input').forEach((input,i)=>input.value=card.querySelectorAll('.quiz-option-input')[i]?.value||'');clone.querySelectorAll('.quiz-pair-input').forEach((input,i)=>input.value=card.querySelectorAll('.quiz-pair-input')[i]?.value||'');if(original.type==='choice'){clone.querySelectorAll('[data-option-image-preview]').forEach((preview,i)=>preview.innerHTML=card.querySelectorAll('[data-option-image-preview]')[i]?.innerHTML||'');clone.querySelectorAll('.quiz-correct input')[original.correct].checked=true;}if(original.type==='short')clone.querySelector('[name=strict]').checked=original.strict;if(original.type==='essay')clone.querySelector('[name=rubric]').value=original.rubric;if(original.type==='ox')clone.querySelector('.quiz-ox input[value="'+original.accepted+'"]').checked=true;holder.append(clone);bindPromptEditor(clone,message,pendingUploads);bindChoiceOptionImages(clone,message,pendingUploads);}
      };
      main.querySelector('#quiz-create').onsubmit=async(e)=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{
        await Promise.all([...pendingUploads]);if(holder.querySelector('[data-upload-error]:not([data-upload-error=""])'))throw new Error('문제 이미지 업로드 실패를 확인하세요.');const rows=[...holder.children].map(collect);
        const payload={title:e.target.elements.title.value,timeLimitMinutes:Number(e.target.elements.timeLimitMinutes.value),accessCode:e.target.elements.accessCode.value,shuffleChoices:e.target.elements.shuffleChoices.checked,shuffleQuestions:e.target.elements.shuffleQuestions.checked,questions:rows};
        if(editing){await api('quiz.update',{...payload,id:editing.id,version:editing.version,accessCodeAction:e.target.elements.accessCodeAction.value});await showResults(editing.id);message('퀴즈 수정 내용을 저장했습니다.');}
        else {await api('quiz.create',payload);await list();message('퀴즈를 비공개로 저장했습니다. 운영 상태를 응시 중으로 바꾸면 학생에게 공개됩니다.');}
      }catch(err){message(err.message);}finally{button.disabled=false;}};
    }
    main.querySelectorAll('[data-open]').forEach((b)=>b.onclick=(event)=>{event.stopPropagation();return user.role==='teacher'?showResults(b.dataset.open):openStudentQuiz(data.quizzes.find((q)=>q.id===b.dataset.open));});
    main.querySelectorAll('[data-status]').forEach((select)=>select.onchange=async()=>{try{await api('quiz.status',{id:select.dataset.status,status:select.value});await list();}catch(err){message(err.message);}});
  }
  const unlockedCodes=new Map();
  function openStudentQuiz(summary){
    if(!summary)return;
    if(!summary.requiresCode)return showStudent(summary.id);
    main.innerHTML=heading+'<div class="actions"><button id="quiz-back">목록으로</button></div><p id="quiz-message" role="status"></p><section class="panel quiz-code-gate"><h2>'+esc(summary.title)+'</h2><p>선생님에게 받은 입장 코드를 입력하면 문제를 볼 수 있습니다.</p><form id="quiz-code-form" class="stack"><label>입장 코드<input name="accessCode" type="password" minlength="4" maxlength="32" autocomplete="off" required></label><button class="primary">퀴즈 입장</button></form></section>';
    main.querySelector('#quiz-back').onclick=list;
    main.querySelector('#quiz-code-form').onsubmit=async(e)=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await showStudent(summary.id,e.target.elements.accessCode.value.trim());}catch(err){message(err.message);button.disabled=false;}};
  }
  async function showStudent(id,accessCode=unlockedCodes.get(id)||''){
    const data=await api('quiz.attempt',{quizId:id,accessCode});unlockedCodes.set(id,accessCode);quiz=data.quiz;attempt=data.attempt;
    if(data.locked){clearDraft(id);main.innerHTML=heading+'<div class="actions"><button id="quiz-back">목록으로</button></div><section class="panel"><h2>'+esc(quiz.title)+'</h2><p role="status">'+(attempt.status==='graded'?'채점 완료 · 원점수 '+attempt.rawScore+' / '+attempt.rawMax+'점'+(attempt.convertedScore!==null?' · 변환 점수 '+attempt.convertedScore+' / '+attempt.convertedMax+'점':''):'최종 제출 완료 · 교사 채점을 기다려 주세요.')+'</p><p class="hint">제출한 퀴즈는 다시 열거나 수정할 수 없습니다. 재응시는 선생님이 허용한 뒤에 가능합니다.</p></section>';main.querySelector('#quiz-back').onclick=list;return;}
    const local=readDraft(id),recovered=local?.answers && local.updatedAt>Date.parse(attempt.updatedAt||0);
    const initialAnswers=recovered?{...attempt.answers,...local.answers}:attempt.answers;
    main.innerHTML=heading+'<div class="actions"><button id="quiz-back">목록으로</button></div><p id="quiz-message" role="status"></p><section class="panel"><div class="quiz-session-head"><h2>'+esc(quiz.title)+'</h2><strong id="quiz-timer" aria-live="off"></strong></div><nav id="quiz-progress" class="quiz-progress" aria-label="문제 이동"></nav><p id="quiz-position" class="hint"></p><form id="quiz-answer" class="stack">'+quiz.questions.map((q,i)=>'<fieldset class="quiz-question" data-question="'+esc(q.id)+'" hidden><legend>'+(i+1)+'. '+renderQuestionPrompt(q)+' <small>'+q.points+'점</small></legend>'+answerControls(q,esc)+(q.hint?'<details><summary>힌트 보기</summary><p>'+esc(q.hint)+'</p></details>':'')+'</fieldset>').join('')+'<div class="quiz-navigation"><button type="button" id="quiz-prev">이전 문제</button><button type="button" id="quiz-save">임시 저장</button><button type="button" id="quiz-next">다음 문제</button><button class="primary" type="submit">최종 제출</button></div></form></section>';
    const form=main.querySelector('#quiz-answer');
    for(const q of quiz.questions){const value=initialAnswers?.[q.id]||'';const field=form.querySelector('[data-question="'+CSS.escape(q.id)+'"]');if(['ox','choice'].includes(q.type)){const radio=[...field.querySelectorAll('[type=radio]')].find((el)=>el.value===value);if(radio)radio.checked=true;}else if(['match','order'].includes(q.type)){let values=[];try{values=JSON.parse(value);}catch{}field.querySelectorAll('[data-answer-index]').forEach((el,i)=>el.value=values[i]||'');}else form.elements.namedItem(q.id).value=value;}
    const fields=[...form.querySelectorAll('[data-question]')],progress=main.querySelector('#quiz-progress');let step=0,dirty=!!recovered,edit=0,saveDelay=null,saving=Promise.resolve(),timer=null;
    const answersFromForm=()=>Object.fromEntries(quiz.questions.map((q)=>{const field=form.querySelector('[data-question="'+CSS.escape(q.id)+'"]');return [q.id,['ox','choice'].includes(q.type)?(field.querySelector('input:checked')?.value||''):['match','order'].includes(q.type)?JSON.stringify([...field.querySelectorAll('[data-answer-index]')].map((el)=>el.value)):form.elements.namedItem(q.id).value];}));
    const answered=(q,value)=>{if(['match','order'].includes(q.type)){try{return JSON.parse(value).some(Boolean);}catch{return false;}}return !!String(value||'').trim();};
    const paint=()=>{const answers=answersFromForm();progress.innerHTML=quiz.questions.map((q,i)=>'<button type="button" data-step="'+i+'" class="'+(i===step?'active ':'')+(answered(q,answers[q.id])?'answered':'')+'" aria-label="'+(i+1)+'번 문제 '+(answered(q,answers[q.id])?'작성됨':'미작성')+'"'+(i===step?' aria-current="step"':'')+'>'+(i+1)+'</button>').join('');fields.forEach((field,i)=>field.hidden=i!==step);main.querySelector('#quiz-position').textContent=(step+1)+' / '+fields.length+'문제 · '+quiz.questions.filter((q)=>answered(q,answers[q.id])).length+'문제 작성';main.querySelector('#quiz-prev').disabled=step===0;main.querySelector('#quiz-next').disabled=step===fields.length-1;};
    const locked=quiz.status!=='open'||attempt && attempt.status!=='draft';if(locked){form.querySelectorAll('input,textarea,select,button').forEach((el)=>el.disabled=true);message(attempt?.status==='graded'?'교사 채점이 완료됐습니다. 총점 '+Object.values(attempt.grading||{}).reduce((n,g)=>n+(g.score||0),0)+'점':attempt?.status==='submitted'?'제출했습니다. 교사 채점을 기다려 주세요.':'응시가 종료된 퀴즈입니다.');}
    async function save(submit=false){
      clearTimeout(saveDelay);await saving;
      if(locked)return true;
      const answers=answersFromForm(),savedEdit=edit;
      if(submit){const missing=quiz.questions.filter((q)=>!answered(q,answers[q.id])).length;if(!confirm((missing?missing+'문제가 미작성입니다. ':'')+'최종 제출하면 수정할 수 없습니다. 제출할까요?'))return false;}
      if(!dirty&&!submit)return true;
      const task=api(submit?'quiz.submit':'quiz.save',{quizId:id,answers,version:attempt.version}).then((saved)=>{attempt={...attempt,...saved,answers};dirty=edit!==savedEdit;if(!dirty||submit)clearDraft(id);message(dirty?'새 입력 내용이 있어 다시 저장합니다.':submit?'최종 제출했습니다. 교사 채점을 기다려 주세요.':'임시 저장했습니다.');if(dirty)saveDelay=setTimeout(()=>save(),100);return true;}).catch((err)=>{message('저장 실패: '+err.message+' 이 기기에 답안을 보관했습니다. 다시 시도하세요.');return false;});
      saving=task;const ok=await task;if(submit&&ok){clearInterval(timer);await showStudent(id);}return ok;
    }
    async function move(next){if(next<0||next>=fields.length)return;if(!locked&&!(await save()))return;step=next;paint();fields[step].querySelector('input:not([type=radio]),textarea,select')?.focus();}
    progress.onclick=(e)=>{const button=e.target.closest('[data-step]');if(button)move(Number(button.dataset.step));};
    main.querySelector('#quiz-prev').onclick=()=>move(step-1);main.querySelector('#quiz-next').onclick=()=>move(step+1);
    main.querySelector('#quiz-save').onclick=()=>save();form.onsubmit=(e)=>{e.preventDefault();save(true);};
    main.querySelector('#quiz-back').onclick=async()=>{if(!locked&&!(await save()))return;clearInterval(timer);await list();};
    const changed=()=>{dirty=true;edit++;paint();writeDraft(id,answersFromForm());clearTimeout(saveDelay);saveDelay=setTimeout(()=>save(),1200);};form.addEventListener('input',changed);form.addEventListener('change',changed);
    const timerLabel=main.querySelector('#quiz-timer');const tick=()=>{if(!form.isConnected){clearInterval(timer);return;}if(!attempt?.deadlineAt){timerLabel.textContent='시간 제한 없음';return;}const remaining=Math.max(0,Math.ceil((Date.parse(attempt.deadlineAt)-Date.now())/1000));timerLabel.textContent='남은 시간 '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');if(remaining>0&&remaining<=5&&dirty)save();if(!remaining&&!locked){clearInterval(timer);message('제한 시간이 끝났습니다. 마지막으로 저장된 답안이 제출됩니다.');showStudent(id);}};
    paint();tick();if(recovered){message('이 기기에 남은 미저장 답안을 복구했습니다. 서버에 다시 저장합니다.');saveDelay=setTimeout(()=>save(),100);}if(attempt?.deadlineAt&&!locked)timer=setInterval(tick,1000);
  }
  async function showResults(id){
    results=await api('quiz.results',{id});
    const qs=results.quiz.questions;
    main.innerHTML=(mode==='results'?'':heading)+'<div class="actions"><button id="quiz-back">퀴즈 목록으로</button></div><p id="quiz-message" role="status"></p><section class="panel"><h2>'+esc(results.quiz.title)+'</h2><p class="hint">'+qs.length+'문항 · 원점수 만점 '+(results.quiz.rawMax??qs.reduce((n,q)=>n+q.points,0))+'점 · '+(results.quiz.requiresCode?'입장 코드 필요':'코드 없이 입장')+' · '+({hidden:'비공개',open:'응시 중',closed:'종료'}[results.quiz.status]||results.quiz.status)+'</p><form id="quiz-conversion" class="quiz-conversion"><label>변환 점수 만점 (0 = 사용 안 함)<input name="convertedMax" type="number" min="0" max="1000" step="0.01" value="'+(results.quiz.convertedMax||0)+'" required></label><button type="submit">변환 기준 저장</button><p class="hint">학생 원점수 ÷ 원점수 만점 × 변환 만점, 소수 둘째 자리 반올림. 원점수와 기존 채점은 유지됩니다.</p></form><div class="actions"><button type="button" id="quiz-preview">학생 화면 미리보기</button><button type="button" id="quiz-overview">전체 문제 보기</button></div><h3>제출 현황</h3>'+(results.attempts.length?results.attempts.map((a)=>'<article class="quiz-card"><div><h3>'+esc(a.student)+'</h3><p>'+({draft:'작성 중',submitted:'채점 대기',graded:'채점 완료'}[a.status]||a.status)+(a.status==='draft'?' · 임시 답안 저장 중':' · 원점수 '+a.rawScore+' / '+a.rawMax+(a.convertedScore!==null&&a.convertedScore!==undefined?' · 변환 '+a.convertedScore+' / '+a.convertedMax:''))+(a.retakeCount?' · 재응시 '+a.retakeCount+'회':'')+'</p></div><div class="actions"><button type="button" data-paper="'+esc(a.id)+'">시험지 보기</button><button type="button" data-grade="'+esc(a.id)+'">답안 채점·수정</button>'+(a.status!=='draft'?'<button type="button" data-retake="'+esc(a.id)+'">재응시 허용</button>':'')+'</div></article>'+(results.history?.[a.id]?.length?'<details><summary>이전 응시 기록 '+results.history[a.id].length+'건</summary>'+results.history[a.id].map((old)=>'<p>'+esc(old.archivedAt)+' · '+esc(old.status)+' · 원점수 '+Object.values(old.grading||{}).reduce((n,g)=>n+(Number(g.score)||0),0)+'점</p>').join('')+'</details>':'')).join(''):'<p class="hint">아직 제출한 학생이 없습니다.</p>')+'</section><section id="quiz-detail"></section>';
    main.querySelector('#quiz-back').onclick=list;
    const detail=main.querySelector('#quiz-detail');
    const editButton=document.createElement('button');editButton.type='button';editButton.textContent='퀴즈 수정';main.querySelector('#quiz-preview').parentElement.prepend(editButton);
    editButton.onclick=()=>{
      if(!results.attempts.length){list(id);return;}
      detail.innerHTML='<section class="panel"><h2>퀴즈 기본 정보 수정</h2><p class="hint">이미 학생 응시가 시작되어 문항·정답·제한 시간·섞기 설정은 변경할 수 없습니다. 기존 답안과 채점을 보호하기 위해 제목과 입장 코드만 수정할 수 있습니다.</p><form id="quiz-metadata" class="stack"><label>퀴즈 제목<input name="title" maxlength="120" value="'+esc(results.quiz.title)+'" required></label><label>입장 코드 변경<select name="accessCodeAction"><option value="keep">기존 코드 유지</option><option value="replace">새 코드로 변경</option><option value="remove">코드 제거</option></select></label><label>새 입장 코드<input name="accessCode" minlength="4" maxlength="32" autocomplete="off" placeholder="새 코드로 변경할 때만 입력"></label><button class="primary">기본 정보 저장</button></form></section>';
      detail.querySelector('#quiz-metadata').onsubmit=async(e)=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await api('quiz.update',{id,version:results.quiz.version,scope:'metadata',title:e.target.elements.title.value,accessCodeAction:e.target.elements.accessCodeAction.value,accessCode:e.target.elements.accessCode.value});await showResults(id);message('퀴즈 기본 정보를 수정했습니다.');}catch(err){message(err.message);button.disabled=false;}};
      detail.scrollIntoView({behavior:'smooth'});
    };
    const previous=Object.entries(results.history||{}).flatMap(([attemptId,items])=>items.map((item)=>({student:results.attempts.find((a)=>a.id===attemptId)?.student||'학생',...item})));
    if(previous.length){const archive=document.createElement('section');archive.className='panel';archive.innerHTML='<h3>이전 응시 기록</h3><p class="hint">재응시 허용 전 제출 답안과 채점 결과를 보관합니다.</p>'+previous.map((old)=>'<details><summary>'+esc(old.student)+' · '+esc(old.archivedAt)+' · '+Object.values(old.grading||{}).reduce((n,g)=>n+(Number(g.score)||0),0)+'점</summary>'+qs.map((q,i)=>'<p><strong>'+(i+1)+'. '+esc(q.prompt)+'</strong><br>답안: '+(q.type==='choice'?renderChoiceAnswer(q,old.answers?.[q.id]):esc(old.answers?.[q.id]||'(미작성)'))+' · 점수 '+esc(old.grading?.[q.id]?.score??'미채점')+' / '+q.points+'</p>').join('')+'</details>').join('');detail.before(archive);}
    main.querySelector('#quiz-conversion').onsubmit=async(e)=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await api('quiz.conversion',{id,convertedMax:Number(e.target.elements.convertedMax.value)});await showResults(id);message('변환 점수 기준을 저장했습니다.');}catch(err){message(err.message);button.disabled=false;}};
    main.querySelectorAll('[data-retake]').forEach((button)=>button.onclick=async()=>{const a=results.attempts.find((row)=>row.id===button.dataset.retake);if(!confirm(esc(a.student)+' 학생에게 재응시를 허용할까요? 기존 제출 기록은 보관되고 현재 답안은 새 응시를 위해 비워집니다.'))return;button.disabled=true;try{await api('quiz.retake',{id:a.id,version:a.version});await showResults(id);message('재응시를 허용했습니다. 학생이 다음에 들어올 때 제한 시간이 새로 시작됩니다.');}catch(err){message(err.message);button.disabled=false;}});
    const previewQuestions=results.previewQuiz?.questions||qs;
    const previewField=(q,i)=>'<fieldset class="quiz-question" data-preview-question="'+i+'"><legend>'+(i+1)+'. '+renderQuestionPrompt(q)+' <small>'+q.points+'점</small></legend>'+answerControls(q,esc)+(q.hint?'<details><summary>힌트 보기</summary><p>'+esc(q.hint)+'</p></details>':'')+'</fieldset>';
    main.querySelector('#quiz-preview').onclick=()=>{
      detail.innerHTML='<section class="panel"><div class="quiz-session-head"><h2>'+esc(results.quiz.title)+'</h2><strong>'+(results.quiz.timeLimitMinutes?results.quiz.timeLimitMinutes+'분 제한':'시간 제한 없음')+'</strong></div><p class="hint">학생 응시 화면 미리보기 · 답안은 저장되지 않고 제한 시간도 시작되지 않습니다.'+(results.quiz.shuffleQuestions||results.quiz.shuffleChoices?' · 실제 문항·보기 순서는 학생마다 달라질 수 있습니다.':'')+'</p><nav class="quiz-progress" aria-label="문제 이동"></nav><p class="hint" data-preview-position></p><div class="stack">'+previewQuestions.map(previewField).join('')+'<div class="quiz-navigation"><button type="button" data-preview-prev>이전 문제</button><button type="button" data-preview-next>다음 문제</button></div></div></section>';
      const fields=[...detail.querySelectorAll('[data-preview-question]')],nav=detail.querySelector('.quiz-progress');let step=0;
      const paint=()=>{fields.forEach((field,i)=>field.hidden=i!==step);nav.innerHTML=fields.map((_,i)=>'<button type="button" data-step="'+i+'" class="'+(i===step?'active':'')+'" aria-label="'+(i+1)+'번 문제"'+(i===step?' aria-current="step"':'')+'>'+(i+1)+'</button>').join('');detail.querySelector('[data-preview-position]').textContent=(step+1)+' / '+fields.length+'문제';detail.querySelector('[data-preview-prev]').disabled=step===0;detail.querySelector('[data-preview-next]').disabled=step===fields.length-1;};
      nav.onclick=(e)=>{const button=e.target.closest('[data-step]');if(button){step=Number(button.dataset.step);paint();}};
      detail.querySelector('[data-preview-prev]').onclick=()=>{step--;paint();};detail.querySelector('[data-preview-next]').onclick=()=>{step++;paint();};paint();detail.scrollIntoView({behavior:'smooth'});
    };
    main.querySelector('#quiz-overview').onclick=()=>{
      detail.innerHTML='<section class="panel"><h2>전체 문제 · '+qs.length+'문항</h2><p class="hint">제작한 순서대로 보여줍니다.'+(results.quiz.shuffleQuestions||results.quiz.shuffleChoices?' 실제 응시 순서는 학생마다 달라질 수 있습니다.':'')+'</p><div class="stack">'+qs.map((q,i)=>'<fieldset class="quiz-question"><legend>'+(i+1)+'. '+renderQuestionPrompt(q)+' <small>'+q.points+'점 · '+esc(qType[q.type]||q.type)+'</small></legend>'+answerControls(previewQuestions.find((v)=>v.id===q.id)||q,esc)+(q.hint?'<p class="hint">힌트: '+esc(q.hint)+'</p>':'')+'<details><summary>정답·채점 기준</summary><p>'+esc(q.type==='choice'?q.choices[q.correct]||'이미지 보기 '+(q.correct+1):q.type==='match'?q.pairs.map((v)=>v.left+' → '+v.right).join(' / '):q.type==='order'?q.items.join(' → '):q.type==='essay'?q.rubric:q.accepted.join(', '))+'</p></details></fieldset>').join('')+'</div></section>';
      detail.querySelectorAll('input,textarea,select').forEach((el)=>el.disabled=true);detail.scrollIntoView({behavior:'smooth'});
    };
    main.querySelector('#quiz-preview').click();
    main.querySelectorAll('[data-paper]').forEach((button)=>button.onclick=()=>{
      const attempt=results.attempts.find((row)=>row.id===button.dataset.paper);
      detail.innerHTML='<div class="quiz-paper-toolbar actions"><button type="button" data-print-quiz>인쇄</button><button type="button" class="primary" data-pdf-quiz>PDF 다운로드</button></div>'+renderQuizPaper(results.quiz,attempt);
      detail.scrollIntoView({behavior:'smooth'});
      detail.querySelector('[data-print-quiz]').onclick=()=>{
        document.body.classList.add('printing-quiz');
        window.addEventListener('afterprint',()=>document.body.classList.remove('printing-quiz'),{once:true});
        window.print();
      };
      detail.querySelector('[data-pdf-quiz]').onclick=async(event)=>{
        const pdfButton=event.currentTarget;pdfButton.disabled=true;
        try{
          if(typeof globalThis.html2pdf!=='function')await new Promise((resolve,reject)=>{
            const script=document.createElement('script');script.src='./vendor/html2pdf.bundle.min.js';script.onload=resolve;script.onerror=()=>reject(new Error('PDF 도구를 불러오지 못했습니다.'));document.head.append(script);
          });
          await document.fonts.ready;
          await Promise.all([...detail.querySelectorAll('#quiz-printable img')].map((img)=>img.complete?Promise.resolve():img.decode().catch(()=>{})));
          const safeName=String(attempt.student||'학생').replace(/[\/:*?"<>|]/g,'_');
          await globalThis.html2pdf().set({margin:0,filename:'퀴즈_답안_'+safeName+'.pdf',image:{type:'jpeg',quality:0.98},html2canvas:{scale:2,useCORS:true,backgroundColor:'#ffffff'},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'},pagebreak:{mode:['css','legacy']}}).from(detail.querySelector('#quiz-printable')).save();
        }catch(error){message(error.message);}finally{pdfButton.disabled=false;}
      };
    });
    main.querySelectorAll('[data-grade]').forEach((button)=>button.onclick=()=>{
      const a=results.attempts.find((row)=>row.id===button.dataset.grade);
      detail.innerHTML='<section class="panel"><h2>'+esc(a.student)+' 답안 채점·수정</h2><p class="hint">학생 답안과 문항 점수를 함께 수정할 수 있습니다. 저장하면 원점수와 변환 점수가 다시 계산됩니다.</p><form id="quiz-grade" class="stack">'+qs.map((q,i)=>'<fieldset class="quiz-question"><legend>'+(i+1)+'. '+renderQuestionPrompt(q)+' <small>'+q.points+'점</small></legend><label>학생 답안 수정'+teacherAnswerEditor(q,a.answers?.[q.id],esc)+'</label><p class="hint">'+(q.type==='essay'?'채점 기준: '+esc(q.rubric):q.type==='choice'?'정답: '+renderChoiceAnswer(q,String(q.correct)):q.type==='match'?'정답 짝: '+esc(q.pairs.map((v)=>v.left+' → '+v.right).join(', ')):q.type==='order'?'정답 순서: '+esc(q.items.join(' → ')):'허용 답안: '+esc(q.accepted.join(', ')))+'</p><label>점수<input type="number" data-score="'+esc(q.id)+'" min="0" max="'+q.points+'" step="0.01" value="'+(a.grading?.[q.id]?.score??0)+'" required></label><label>피드백<textarea data-feedback="'+esc(q.id)+'" maxlength="2000">'+esc(a.grading?.[q.id]?.feedback||'')+'</textarea></label></fieldset>').join('')+'<button class="primary"'+(a.status==='draft'?' disabled':'')+'>교사 답안·점수 저장</button></form></section>';
      detail.scrollIntoView({behavior:'smooth'});
      detail.querySelector('form').onsubmit=async(e)=>{e.preventDefault();const scores={},feedback={},answers={};detail.querySelectorAll('[data-score]').forEach((el)=>scores[el.dataset.score]=Number(el.value));detail.querySelectorAll('[data-feedback]').forEach((el)=>feedback[el.dataset.feedback]=el.value);detail.querySelectorAll('[data-teacher-answer]').forEach((el)=>{answers[el.dataset.teacherAnswer]=['match','order'].includes(el.dataset.answerType)?(el.value.trim()?JSON.stringify(el.value.split(/\r?\n/).map((v)=>v.trim())):''):el.value;});try{await api('quiz.grade',{id:a.id,version:a.version,scores,feedback,answers});await showResults(id);message('교사 답안과 원점수를 저장했습니다.');}catch(err){message(err.message);}};
    });
  }
  try{await list();}catch(err){main.innerHTML=heading+'<section class="panel"><p role="alert">'+esc(err.message)+'</p></section>';}
}
