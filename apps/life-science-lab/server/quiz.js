import {studentQuestionOrder} from './quiz-order.js';
import {passwordHash,verifyPassword} from './auth.js';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const parse = (value) => JSON.parse(value || '[]');
const clean = (value) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, '').toLocaleLowerCase('ko');
const imageIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rawMaximum=(quiz)=>parse(quiz.questions).reduce((total,q)=>total+q.points,0);
const scoreSummary=(quiz,grading)=>{
  const rawMax=rawMaximum(quiz),rawScore=Object.values(grading||{}).reduce((total,item)=>total+(Number(item?.score)||0),0);
  return {rawScore,rawMax,convertedScore:quiz.convertedMax>0?Math.round(rawScore/rawMax*quiz.convertedMax*100)/100:null,convertedMax:Number(quiz.convertedMax)||0};
};
const quizRow = (row, teacher = false, attemptId = '') => row && ({ id:row.id, title:row.title, status:row.status, version:teacher?row.version:undefined, timeLimitMinutes:row.timeLimitMinutes||0,
  shuffleChoices:!!row.shuffleChoices,shuffleQuestions:!!row.shuffleQuestions,requiresCode:!!row.accessCodeHash,questionCount:parse(row.questions).length,rawMax:rawMaximum(row),convertedMax:Number(row.convertedMax)||0,
  questions:teacher ? parse(row.questions) : studentQuestionOrder(parse(row.questions).map((q) => ({id:q.id,type:q.type,prompt:q.prompt,promptParts:q.promptParts,points:q.points,hint:q.hint||'',
    choices:q.type==='choice'?q.choices:undefined,choiceImages:q.type==='choice'?q.choiceImages:undefined,
    pairs:q.type==='match'?q.pairs.map((v)=>v.left):undefined,
    options:q.type==='match'?q.pairs.map((v)=>v.right).reverse():q.type==='order'?[...q.items].reverse():undefined})),{shuffleChoices:!!row.shuffleChoices,shuffleQuestions:!!row.shuffleQuestions},attemptId),
  updatedAt:row.updatedAt });
const attemptRow = (row, teacher = false) => row && ({ id:row.id, quizId:row.quizId, studentId:teacher ? row.studentId : undefined,
  answers:parse(row.answers), status:row.status, version:row.version, updatedAt:row.updatedAt, deadlineAt:row.deadlineAt||null,retakeCount:row.retakeCount||0,
  grading:teacher || row.status === 'graded' ? parse(row.grading) : undefined });
const question = (raw) => {
  const type=String(raw.type||'');
  if (!['choice','short','ox','essay','match','order'].includes(type)) fail(400,'문항 유형을 선택하세요.');
  const promptParts=Array.isArray(raw.promptParts)?raw.promptParts:null;
  if(promptParts && (promptParts.length>100||promptParts.some((part)=>!part||typeof part!=='object'||
    !(typeof part.text==='string'&&part.text.length<=1000&&typeof part.underline==='boolean'&&typeof part.highlight==='boolean'||typeof part.image==='string'&&imageIdPattern.test(part.image))||
    typeof part.text==='string'&&part.image)))fail(400,'문제 내용을 확인해 주세요.');
  if(promptParts && promptParts.filter((part)=>part.image).length>4)fail(400,'문제 이미지는 최대 4장까지 등록할 수 있습니다.');
  const prompt=promptParts?promptParts.map((part)=>part.image?'[이미지]':part.text).join('').trim():String(raw.prompt||'').trim();
  const points=Number(raw.points);
  if (!prompt || prompt.length>1000 || !Number.isInteger(points) || points<1 || points>100) fail(400,'문항과 1~100점 배점을 확인하세요.');
  const accepted=['short','ox'].includes(type) ? String(raw.accepted||'').split(/\n|,/).map((s)=>s.trim()).filter(Boolean).slice(0,20) : [];
  if (['short','ox'].includes(type) && !accepted.length) fail(400,'O/X·단답형의 정답을 입력하세요.');
  if (type==='ox' && accepted.some((s)=>!['O','X'].includes(s.toUpperCase()))) fail(400,'O/X 정답은 O 또는 X로 입력하세요.');
  const rubric=String(raw.rubric||'').trim().slice(0,3000);
  if (type==='essay' && !rubric) fail(400,'서술형 채점 기준을 입력하세요.');
  const choices=type==='choice' ? (Array.isArray(raw.choices)?raw.choices:[]).map((v)=>String(v||'').trim().slice(0,300)).slice(0,8) : [];
  const choiceImages=type==='choice' ? choices.map((_,i)=>String(raw.choiceImages?.[i]||'')) : [];
  const correct=type==='choice' ? Number(raw.correct) : 0;
  if(type==='choice' && (choices.length<2 || choices.some((value,i)=>!value&&!choiceImages[i] || choiceImages[i]&&!imageIdPattern.test(choiceImages[i])) || !Number.isInteger(correct) || correct<0 || correct>=choices.length)) fail(400,'선택형은 글이나 이미지가 있는 보기 2개 이상과 정답 보기를 지정하세요.');
  const pairs=type==='match' ? (Array.isArray(raw.pairs)?raw.pairs:[]).map((v)=>({left:String(v?.left||'').trim(),right:String(v?.right||'').trim()})).slice(0,10) : [];
  if(type==='match' && (pairs.length<2 || pairs.some((v)=>!v.left||!v.right))) fail(400,'짝맞추기는 두 쌍 이상을 완성하세요.');
  const items=type==='order' ? (Array.isArray(raw.items)?raw.items:[]).map((v)=>String(v||'').trim()).slice(0,10) : [];
  if(type==='order' && (items.length<2 || items.some((v)=>!v))) fail(400,'순서맞추기는 두 단계 이상을 입력하세요.');
  return {id:String(raw.id||crypto.randomUUID()),type,prompt,...(promptParts?{promptParts}:{}),points,accepted,rubric,choices,choiceImages,correct,pairs,items,strict:raw.strict===true,hint:String(raw.hint||'').trim().slice(0,500)};
};
function automatic(q,answer) {
  if(q.type==='essay') return {score:null,source:'teacher-pending',feedback:''};
  let correct=false;
  if(q.type==='choice') correct=Number(answer)===q.correct && answer!=='';
  else if(q.type==='match'||q.type==='order') {
    try { const values=JSON.parse(answer);correct=Array.isArray(values)&&values.length===(q.type==='match'?q.pairs:q.items).length &&
      values.every((v,i)=>clean(v)===clean(q.type==='match'?q.pairs[i].right:q.items[i])); } catch {correct=false;}
  } else correct=q.accepted.some((v)=>q.strict?String(v).normalize('NFKC').trim()===String(answer).normalize('NFKC').trim():clean(v)===clean(answer));
  return {score:correct?q.points:0,source:'automatic',feedback:''};
}
function teacherAnswer(q,value) {
  const answer=String(value??'');
  if(answer.length>4000) fail(400,'답안은 문항당 4,000자까지 입력하세요.');
  if(q.type==='choice' && answer && (!/^\d+$/.test(answer)||Number(answer)>=q.choices.length)) fail(400,'선택형 답안을 확인하세요.');
  if(q.type==='ox' && answer && !['O','X'].includes(answer)) fail(400,'O/X 답안을 확인하세요.');
  if(['match','order'].includes(q.type) && answer){
    let values;try{values=JSON.parse(answer);}catch{fail(400,'짝·순서 답안 형식을 확인하세요.');}
    if(!Array.isArray(values)||values.length!==(q.type==='match'?q.pairs:q.items).length||values.some((v)=>typeof v!=='string'||v.length>300))fail(400,'짝·순서 답안 개수를 확인하세요.');
  }
  return answer;
}
async function getQuiz(db,id,groupId) {
  const row=await db.prepare('SELECT * FROM LabQuizzes WHERE id = ? AND groupId = ?').bind(id,groupId).first();
  if(!row) fail(404,'퀴즈를 찾을 수 없습니다.');
  return row;
}
async function getAttempt(db,quizId,user) {
  return db.prepare('SELECT * FROM LabQuizAttempts WHERE quizId = ? AND groupId = ? AND studentId = ?').bind(quizId,user.groupId,user.id).first();
}
async function finishExpired(db,quiz,attempt) {
  if (!attempt || attempt.status!=='draft' || !attempt.deadlineAt || Date.now()<Date.parse(attempt.deadlineAt)) return attempt;
  const questions=parse(quiz.questions),answers=parse(attempt.answers);
  const grading=Object.fromEntries(questions.map((q)=>[q.id,automatic(q,answers[q.id]||'')]));
  const now=new Date().toISOString();
  await db.prepare("UPDATE LabQuizAttempts SET status='submitted',grading=?,version=version+1,updatedAt=? WHERE id=? AND version=? AND status='draft'").bind(JSON.stringify(grading),now,attempt.id,attempt.version).run();
  return db.prepare('SELECT * FROM LabQuizAttempts WHERE id=?').bind(attempt.id).first();
}
export async function handleQuiz(action,p,user,env) {
  if(!env.LAB_DB) fail(503,'퀴즈 저장소가 연결되지 않았습니다.');
  const db=env.LAB_DB, groupId=String(user.groupId||'legacy'), teacher=user.role==='teacher';
  if(groupId!=='legacy') {
    const stored=await db.prepare('SELECT data FROM Settings WHERE id=?').bind('group:'+groupId).first();
    const group=stored ? JSON.parse(stored.data).value : null;
    if(!group) fail(401,'연구 그룹을 다시 선택해 로그인하세요.');
    if(teacher && !user.owner && user.groupVersion!==group.authVersion) fail(401,'그룹 암호가 변경되었습니다. 다시 로그인하세요.');
  }
  if(!teacher) {
    const stored=await db.prepare('SELECT data FROM Students WHERE id=?').bind(user.id).first();
    const student=stored && JSON.parse(stored.data);
    if(!student || student.groupId!==groupId && !(groupId==='legacy'&&!student.groupId) || student.active===false || student.authVersion!==user.authVersion) fail(401,'학생 계정으로 다시 로그인하세요.');
  }
  if(action==='quiz.list') {
    const {results}=await db.prepare('SELECT * FROM LabQuizzes WHERE groupId = ? ORDER BY createdAt DESC').bind(groupId).all();
    return {quizzes:results.filter((r)=>teacher||r.status!=='hidden').map((r)=>teacher?quizRow(r,true):({id:r.id,title:r.title,status:r.status,timeLimitMinutes:r.timeLimitMinutes||0,shuffleChoices:!!r.shuffleChoices,shuffleQuestions:!!r.shuffleQuestions,requiresCode:!!r.accessCodeHash,questionCount:parse(r.questions).length}))};
  }
  if(action==='quiz.attempt') {
    if(teacher) fail(403,'학생 전용 요청입니다.');
    const quiz=await getQuiz(db,String(p.quizId||''),groupId);
    if(quiz.status==='hidden') fail(403,'현재 응시할 수 없는 퀴즈입니다.');
    if(quiz.accessCodeHash && !(await verifyPassword(String(p.accessCode||''),quiz.accessCodeHash))) fail(403,'입장 코드가 올바르지 않습니다.');
    let attempt=await getAttempt(db,quiz.id,user);
    if(!attempt && quiz.status!=='open') fail(403,'종료된 퀴즈는 새로 열 수 없습니다.');
    if(!attempt && quiz.status==='open') {
      const now=new Date().toISOString(),deadlineAt=quiz.timeLimitMinutes ? new Date(Date.now()+quiz.timeLimitMinutes*60000).toISOString() : null;
      await db.prepare('INSERT OR IGNORE INTO LabQuizAttempts (id,quizId,groupId,studentId,answers,grading,status,version,createdAt,updatedAt,deadlineAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),quiz.id,groupId,user.id,'{}','{}','draft',1,now,now,deadlineAt).run();
      attempt=await getAttempt(db,quiz.id,user);
    }
    if(attempt?.status==='draft' && quiz.timeLimitMinutes && !attempt.deadlineAt && quiz.status==='open'){
      const deadlineAt=new Date(Date.now()+quiz.timeLimitMinutes*60000).toISOString();
      await db.prepare("UPDATE LabQuizAttempts SET deadlineAt=? WHERE id=? AND status='draft' AND deadlineAt IS NULL").bind(deadlineAt,attempt.id).run();
      attempt=await getAttempt(db,quiz.id,user);
    }
    attempt=await finishExpired(db,quiz,attempt);
    if(attempt?.status!=='draft'){
      const summary=attemptRow(attempt),scores=attempt.status==='graded'?scoreSummary(quiz,summary.grading):null;
      return {locked:true,quiz:{id:quiz.id,title:quiz.title,status:quiz.status},attempt:{id:summary.id,status:summary.status,...(scores||{})}};
    }
    return {quiz:quizRow(quiz,false,attempt?.id),attempt:attemptRow(attempt)};
  }
  if(action==='quiz.save' || action==='quiz.submit') {
    if(teacher) fail(403,'학생 전용 요청입니다.');
    const quiz=await getQuiz(db,String(p.quizId||''),groupId);
    if(quiz.status!=='open') fail(403,'현재 응시할 수 없는 퀴즈입니다.');
    const existing=await finishExpired(db,quiz,await getAttempt(db,quiz.id,user));
    if(!existing) fail(409,'퀴즈 화면을 다시 열어 시작하세요.');
    if(existing.status!=='draft') fail(409,'제출되었거나 제한 시간이 끝난 퀴즈입니다. 다시 불러오세요.');
    if(existing && Number(p.version)!==existing.version) fail(409,'다른 화면에서 답안이 변경됐습니다. 다시 불러오세요.');
    const questions=parse(quiz.questions), input=p.answers && typeof p.answers==='object' ? p.answers : {};
    const answers=Object.fromEntries(questions.map((q)=>[q.id,String(input[q.id]||'').slice(0,4000)]));
    const submit=action==='quiz.submit';
    const grading=submit ? Object.fromEntries(questions.map((q)=>[q.id,automatic(q,answers[q.id])])) : {};
    const now=new Date().toISOString(), id=existing?.id||crypto.randomUUID();
    const result=await db.prepare('UPDATE LabQuizAttempts SET answers=?,grading=?,status=?,version=version+1,updatedAt=? WHERE id=? AND version=? AND status=? AND (deadlineAt IS NULL OR deadlineAt>?)').bind(JSON.stringify(answers),JSON.stringify(grading),submit?'submitted':'draft',now,id,existing.version,'draft',now).run();
    if(!result.meta.changes) fail(409,'답안이 변경됐거나 제한 시간이 끝났습니다. 다시 불러오세요.');
    return {id,version:existing.version+1,status:submit?'submitted':'draft',deadlineAt:existing.deadlineAt||null};
  }
  if(!teacher) fail(403,'교사 전용 요청입니다.');
  if(action==='quiz.create') {
    const title=String(p.title||'').trim();
    const questions=Array.isArray(p.questions) ? p.questions.map(question) : [];
    if(!title || title.length>120 || !questions.length || questions.length>50) fail(400,'제목과 1~50개 문항을 확인하세요.');
    const timeLimitMinutes=Number(p.timeLimitMinutes||0);
    if(!Number.isInteger(timeLimitMinutes)||timeLimitMinutes<0||timeLimitMinutes>180) fail(400,'제한 시간은 없음 또는 1~180분으로 설정하세요.');
    const shuffleChoices=p.shuffleChoices===true,shuffleQuestions=p.shuffleQuestions===true;
    const accessCode=String(p.accessCode||'').trim();
    if(accessCode && (accessCode.length<4||accessCode.length>32)) fail(400,'입장 코드는 4~32자로 입력하세요.');
    const accessCodeHash=accessCode?await passwordHash(accessCode):'';
    const id=crypto.randomUUID(),now=new Date().toISOString();
    await db.prepare('INSERT INTO LabQuizzes (id,groupId,title,status,questions,createdAt,updatedAt,timeLimitMinutes,shuffleChoices,shuffleQuestions,accessCodeHash) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id,groupId,title,'hidden',JSON.stringify(questions),now,now,timeLimitMinutes,Number(shuffleChoices),Number(shuffleQuestions),accessCodeHash).run();
    return {id};
  }
  if(action==='quiz.update') {
    const quiz=await getQuiz(db,String(p.id||''),groupId);
    if(Number(p.version)!==quiz.version)fail(409,'퀴즈가 다른 화면에서 변경됐습니다. 다시 불러오세요.');
    const title=String(p.title||'').trim();
    if(!title||title.length>120)fail(400,'퀴즈 제목을 확인하세요.');
    const accessCodeAction=String(p.accessCodeAction||'keep');
    if(!['keep','replace','remove'].includes(accessCodeAction))fail(400,'입장 코드 변경 방식을 확인하세요.');
    const accessCode=String(p.accessCode||'').trim();
    if(accessCodeAction==='replace'&&(accessCode.length<4||accessCode.length>32))fail(400,'새 입장 코드는 4~32자로 입력하세요.');
    const accessCodeHash=accessCodeAction==='replace'?await passwordHash(accessCode):accessCodeAction==='remove'?'':quiz.accessCodeHash;
    const now=new Date().toISOString();
    if(p.scope==='metadata'){
      const updated=await db.prepare('UPDATE LabQuizzes SET title=?,accessCodeHash=?,updatedAt=?,version=version+1 WHERE id=? AND groupId=? AND version=?').bind(title,accessCodeHash,now,quiz.id,groupId,quiz.version).run();
      if(!updated.meta.changes)fail(409,'퀴즈가 변경됐습니다. 다시 불러오세요.');
      return {id:quiz.id,version:quiz.version+1};
    }
    const questions=Array.isArray(p.questions)?p.questions.map(question):[];
    if(!questions.length||questions.length>50||new Set(questions.map((q)=>q.id)).size!==questions.length)fail(400,'1~50개 문항과 고유한 문항 ID를 확인하세요.');
    const timeLimitMinutes=Number(p.timeLimitMinutes||0);
    if(!Number.isInteger(timeLimitMinutes)||timeLimitMinutes<0||timeLimitMinutes>180)fail(400,'제한 시간은 없음 또는 1~180분으로 설정하세요.');
    const updated=await db.prepare('UPDATE LabQuizzes SET title=?,questions=?,timeLimitMinutes=?,shuffleChoices=?,shuffleQuestions=?,accessCodeHash=?,updatedAt=?,version=version+1 WHERE id=? AND groupId=? AND version=? AND NOT EXISTS (SELECT 1 FROM LabQuizAttempts WHERE quizId=?)').bind(title,JSON.stringify(questions),timeLimitMinutes,Number(p.shuffleChoices===true),Number(p.shuffleQuestions===true),accessCodeHash,now,quiz.id,groupId,quiz.version,quiz.id).run();
    if(!updated.meta.changes)fail(409,'학생 응시가 시작됐거나 퀴즈가 변경됐습니다. 문항 수정 전에 응시 현황을 확인하세요.');
    return {id:quiz.id,version:quiz.version+1};
  }
  if(action==='quiz.status') {
    const quiz=await getQuiz(db,String(p.id||''),groupId);
    if(!['hidden','open','closed'].includes(p.status)) fail(400,'운영 상태를 확인하세요.');
    await db.prepare('UPDATE LabQuizzes SET status=?,updatedAt=? WHERE id=? AND groupId=?').bind(p.status,new Date().toISOString(),quiz.id,groupId).run();
    return {ok:true};
  }
  if(action==='quiz.conversion') {
    const quiz=await getQuiz(db,String(p.id||''),groupId),convertedMax=Number(p.convertedMax);
    if(!Number.isFinite(convertedMax)||convertedMax<0||convertedMax>1000||Math.abs(convertedMax*100-Math.round(convertedMax*100))>1e-8)fail(400,'변환 만점은 0~1,000점이며 소수 둘째 자리까지 설정할 수 있습니다.');
    await db.prepare('UPDATE LabQuizzes SET convertedMax=?,updatedAt=? WHERE id=? AND groupId=?').bind(convertedMax,new Date().toISOString(),quiz.id,groupId).run();
    return {rawMax:rawMaximum(quiz),convertedMax};
  }
  if(action==='quiz.results') {
    const quiz=await getQuiz(db,String(p.id||''),groupId);
    const {results}=await db.prepare('SELECT a.*,s.data AS studentData FROM LabQuizAttempts a LEFT JOIN Students s ON s.id=a.studentId WHERE a.quizId=? AND a.groupId=? ORDER BY a.updatedAt DESC').bind(quiz.id,groupId).all();
    const attempts=await Promise.all(results.map(async(r)=>{const row=attemptRow(await finishExpired(db,quiz,r),true);return {...row,...(row.status==='draft'?{}:scoreSummary(quiz,row.grading)),student:JSON.parse(r.studentData||'{}').name||r.studentId};}));
    const {results:older}=await db.prepare('SELECT attemptId,snapshot,createdAt FROM LabQuizAttemptHistory WHERE groupId=? AND quizId=? ORDER BY createdAt DESC').bind(groupId,quiz.id).all();
    const history=Object.groupBy(older.map((row)=>({attemptId:row.attemptId,...JSON.parse(row.snapshot),archivedAt:row.createdAt})),(row)=>row.attemptId);
    return {quiz:quizRow(quiz,true),previewQuiz:quizRow(quiz,false,'teacher-preview'),attempts,history};
  }
  if(action==='quiz.retake') {
    const row=await db.prepare('SELECT a.* FROM LabQuizAttempts a JOIN LabQuizzes q ON q.id=a.quizId WHERE a.id=? AND a.groupId=? AND q.groupId=?').bind(String(p.id||''),groupId,groupId).first();
    if(!row||row.status==='draft')fail(409,'제출이 끝난 학생만 재응시를 허용할 수 있습니다.');
    if(row.version!==Number(p.version))fail(409,'응시 기록이 변경됐습니다. 다시 불러오세요.');
    const now=new Date().toISOString(),snapshot=JSON.stringify({answers:parse(row.answers),grading:parse(row.grading),status:row.status,updatedAt:row.updatedAt,retakeCount:row.retakeCount||0});
    await db.batch([
      db.prepare('INSERT INTO LabQuizAttemptHistory (id,attemptId,quizId,groupId,studentId,version,snapshot,createdAt) SELECT ?,id,quizId,groupId,studentId,version,?,? FROM LabQuizAttempts WHERE id=? AND groupId=? AND version=? AND status IN (\'submitted\',\'graded\')').bind(crypto.randomUUID(),snapshot,now,row.id,groupId,row.version),
      db.prepare("UPDATE LabQuizAttempts SET answers='{}',grading='{}',status='draft',version=version+1,updatedAt=?,deadlineAt=NULL,retakeCount=retakeCount+1 WHERE id=? AND groupId=? AND version=? AND status IN ('submitted','graded')").bind(now,row.id,groupId,row.version)
    ]);
    const updated=await db.prepare('SELECT version,status FROM LabQuizAttempts WHERE id=?').bind(row.id).first();
    if(updated?.version!==row.version+1||updated.status!=='draft')fail(409,'응시 기록이 변경됐습니다. 다시 불러오세요.');
    return {ok:true};
  }
  if(action==='quiz.grade') {
    const row=await db.prepare('SELECT a.* FROM LabQuizAttempts a JOIN LabQuizzes q ON q.id=a.quizId WHERE a.id=? AND a.groupId=? AND q.groupId=?').bind(String(p.id||''),groupId,groupId).first();
    if(!row || row.status==='draft') fail(404,'제출한 답안을 찾을 수 없습니다.');
    if(row.version!==Number(p.version)) fail(409,'답안이 변경됐습니다. 다시 불러오세요.');
    const quiz=await getQuiz(db,row.quizId,groupId), current=parse(row.grading), scores=p.scores||{},answers=parse(row.answers);
    for(const q of parse(quiz.questions)) {
      const value=Number(scores[q.id]);
      if(!Number.isFinite(value)||value<0||value>q.points) fail(400,'각 문항의 점수를 0점부터 배점 사이로 입력하세요.');
      if(p.answers && Object.hasOwn(p.answers,q.id))answers[q.id]=teacherAnswer(q,p.answers[q.id]);
      current[q.id]={score:value,source:'teacher',feedback:String(p.feedback?.[q.id]||'').slice(0,2000)};
    }
    const result=await db.prepare('UPDATE LabQuizAttempts SET answers=?,grading=?,status=?,version=version+1,updatedAt=? WHERE id=? AND version=?').bind(JSON.stringify(answers),JSON.stringify(current),'graded',new Date().toISOString(),row.id,row.version).run();
    if(!result.meta.changes) fail(409,'채점 결과가 변경됐습니다. 다시 불러오세요.');
    return {ok:true};
  }
  fail(404,'지원하지 않는 퀴즈 요청입니다.');
}
