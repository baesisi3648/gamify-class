import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {d1Shim} from './d1-shim.js';
import {handleQuiz} from '../server/quiz.js';

test('퀴즈는 그룹과 역할을 격리하고 교사가 최종 채점을 확정한다',async()=>{
  const LAB_DB=d1Shim();
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0003_quizzes.sql',import.meta.url),'utf8'));
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0004_quiz_timer.sql',import.meta.url),'utf8'));
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0005_quiz_shuffle.sql',import.meta.url),'utf8'));
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0006_quiz_access_code.sql',import.meta.url),'utf8'));
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0007_quiz_retake_conversion.sql',import.meta.url),'utf8'));
  LAB_DB.raw.exec(readFileSync(new URL('../migrations/0008_quiz_edit_version.sql',import.meta.url),'utf8'));
  const student={id:'student-1',groupId:'legacy',authVersion:1,active:true,name:'테스트학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const teacher={role:'teacher',groupId:'legacy',owner:true};
  const pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const env={LAB_DB};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const created=await call('quiz.create',{title:'효소 퀴즈',questions:[
    {id:'a',type:'ox',prompt:'효소는 단백질이다.',points:2,accepted:'O'},
    {id:'b',type:'short',prompt:'효소가 결합하는 물질은?',points:3,accepted:'기질, substrate'},
    {id:'c',type:'essay',prompt:'효소 특이성을 설명하세요.',points:5,rubric:'활성 부위와 기질의 구조를 설명'}
  ]});
  assert.equal((await call('quiz.list',{},pupil)).quizzes.length,0);
  await call('quiz.status',{id:created.id,status:'open'});
  const view=await call('quiz.attempt',{quizId:created.id},pupil);
  assert.equal(view.quiz.questions[0].accepted,undefined);
  assert.equal(view.quiz.questions[2].rubric,undefined);
  const answers={a:'O',b:' substrate ',c:'활성 부위에 맞는 기질이 결합한다.'};
  const draft=await call('quiz.save',{quizId:created.id,answers,version:view.attempt.version},pupil);
  assert.equal(draft.status,'draft');
  const submitted=await call('quiz.submit',{quizId:created.id,answers,version:draft.version},pupil);
  assert.equal(submitted.status,'submitted');
  const pending=await call('quiz.attempt',{quizId:created.id},pupil);
  assert.equal(pending.attempt.grading,undefined);
  const result=await call('quiz.results',{id:created.id});
  assert.equal(result.attempts[0].grading.a.score,2);
  assert.equal(result.attempts[0].grading.b.score,3);
  assert.equal(result.attempts[0].grading.c.score,null);
  await call('quiz.grade',{id:submitted.id,version:submitted.version,scores:{a:2,b:3,c:4},feedback:{c:'활성 부위 설명이 좋습니다.'}});
  const graded=await call('quiz.attempt',{quizId:created.id},pupil);
  assert.equal(graded.locked,true);assert.equal(graded.quiz.questions,undefined);assert.equal(graded.attempt.rawScore,9);
  await assert.rejects(call('quiz.results',{id:created.id},pupil),{status:403});
  await assert.rejects(call('quiz.attempt',{quizId:created.id},{...pupil,groupId:'other'}),{status:401});
});

test('제한 시간은 첫 열람부터 시작하며 만료 시 저장된 답안을 제출한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'timer-student',groupId:'legacy',authVersion:1,active:true,name:'시간시험'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(a,p={},u=teacher)=>handleQuiz(a,p,u,env);
  const {id}=await call('quiz.create',{title:'시간제 퀴즈',timeLimitMinutes:10,questions:[{id:'q',type:'ox',prompt:'정답은 O',points:5,accepted:'O'}]});
  await call('quiz.status',{id,status:'open'});
  const started=await call('quiz.attempt',{quizId:id},pupil);
  assert.ok(Date.parse(started.attempt.deadlineAt)>Date.now());
  const saved=await call('quiz.save',{quizId:id,version:started.attempt.version,answers:{q:'O'}},pupil);
  LAB_DB.raw.prepare('UPDATE LabQuizAttempts SET deadlineAt=? WHERE id=?').run('2020-01-01T00:00:00.000Z',saved.id);
  const expired=await call('quiz.attempt',{quizId:id},pupil);
  assert.equal(expired.attempt.status,'submitted');
  assert.equal((await call('quiz.results',{id})).attempts[0].grading.q.score,5);
  await assert.rejects(call('quiz.save',{quizId:id,version:expired.attempt.version,answers:{q:'X'}},pupil),{status:409});
});

test('선택형·짝맞추기·순서맞추기는 정답을 숨기고 정확히 채점한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'student-2',groupId:'legacy',authVersion:1,active:true,name:'테스트학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(a,p={},u=teacher)=>handleQuiz(a,p,u,env);
  const {id}=await call('quiz.create',{title:'세포 소기관',questions:[
    {id:'choice',type:'choice',prompt:'단백질 합성 장소는?',points:2,choices:['핵','리보솜','골지체'],correct:1},
    {id:'match',type:'match',prompt:'소기관과 기능을 연결하세요.',points:3,pairs:[{left:'핵',right:'유전 정보'},{left:'리보솜',right:'단백질 합성'}]},
    {id:'order',type:'order',prompt:'단백질 분비 경로를 순서대로.',points:4,items:['리보솜','소포체','골지체']}
  ]});
  await call('quiz.status',{id,status:'open'});
  const publicQuiz=(await call('quiz.attempt',{quizId:id},pupil)).quiz;
  assert.equal(publicQuiz.questions[0].correct,undefined);
  assert.equal(publicQuiz.questions[1].pairs[0],'핵');
  assert.equal(publicQuiz.questions[1].options[0],'단백질 합성');
  assert.equal(publicQuiz.questions[2].items,undefined);
  const answers={choice:'1',match:JSON.stringify(['유전 정보','단백질 합성']),order:JSON.stringify(['리보솜','소포체','골지체'])};
  const started=await call('quiz.attempt',{quizId:id},pupil);
  await call('quiz.submit',{quizId:id,answers,version:started.attempt.version},pupil);
  const grading=(await call('quiz.results',{id})).attempts[0].grading;
  assert.deepEqual([grading.choice.score,grading.match.score,grading.order.score],[2,3,4]);
});

test('보기·유형별 문항 섞기를 켜도 재입장과 자동 채점이 일치한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'shuffle-student',groupId:'legacy',authVersion:1,active:true,name:'섞기학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const {id}=await call('quiz.create',{title:'섞기 퀴즈',shuffleChoices:true,shuffleQuestions:true,questions:[
    {id:'c1',type:'choice',prompt:'A를 고르세요',points:2,choices:['A','B','C','D'],correct:0},
    {id:'o1',type:'ox',prompt:'O를 고르세요',points:1,accepted:'O'},
    {id:'c2',type:'choice',prompt:'C를 고르세요',points:2,choices:['A','B','C','D'],correct:2},
    {id:'o2',type:'ox',prompt:'X를 고르세요',points:1,accepted:'X'}
  ]});
  await call('quiz.status',{id,status:'open'});
  const first=await call('quiz.attempt',{quizId:id},pupil);
  const reopened=await call('quiz.attempt',{quizId:id},pupil);
  assert.deepEqual(first.quiz.questions,reopened.quiz.questions);
  assert.deepEqual(first.quiz.questions.map((q)=>q.type),['choice','choice','ox','ox']);
  const firstChoice=first.quiz.questions.find((q)=>q.id==='c1');
  assert.equal(firstChoice.choices[firstChoice.choiceOrder.indexOf(0)],'A');
  await call('quiz.submit',{quizId:id,version:first.attempt.version,answers:{c1:'0',o1:'O',c2:'2',o2:'X'}},pupil);
  const result=await call('quiz.results',{id});
  assert.equal(Object.values(result.attempts[0].grading).reduce((sum,grade)=>sum+grade.score,0),6);
  assert.deepEqual(result.quiz.questions.map((q)=>q.id),['c1','o1','c2','o2']);
});

test('이미지·밑줄·하이라이트 문항을 저장하고 학생에게 안전한 구조만 전달한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'rich-student',groupId:'legacy',authVersion:1,active:true,name:'이미지학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const image='11111111-2222-4333-8444-555555555555';
  const question={type:'ox',points:2,accepted:'O',promptParts:[{text:'<효소>가 작용한다.',underline:true,highlight:true},{image}]};
  const {id}=await call('quiz.create',{title:'그림 문제',questions:[question]});
  await call('quiz.status',{id,status:'open'});
  const view=await call('quiz.attempt',{quizId:id},pupil);
  assert.deepEqual(view.quiz.questions[0].promptParts,question.promptParts);
  assert.equal(view.quiz.questions[0].prompt,'<효소>가 작용한다.[이미지]');
  assert.equal(view.quiz.questions[0].accepted,undefined);
  await assert.rejects(call('quiz.create',{title:'위험한 그림',questions:[{...question,promptParts:[{image:'javascript:alert(1)'}]}]}),{status:400});
});

test('이미지만 있는 선택형 보기도 섞기·채점에서 원래 정답과 연결된다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'choice-image-student',groupId:'legacy',authVersion:1,active:true,name:'보기학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const image='11111111-2222-4333-8444-555555555555';
  const question={id:'picture',type:'choice',prompt:'맞는 그림은?',points:3,choices:['','텍스트 보기'],choiceImages:[image,''],correct:0};
  await assert.rejects(call('quiz.create',{title:'빈 보기',questions:[{...question,choiceImages:['','']}]}),{status:400});
  const {id}=await call('quiz.create',{title:'그림 보기',shuffleChoices:true,questions:[question]});
  await call('quiz.status',{id,status:'open'});
  const view=await call('quiz.attempt',{quizId:id},pupil);
  const displayed=view.quiz.questions[0];
  assert.equal(displayed.choiceImages[displayed.choiceOrder.indexOf(0)],image);
  await call('quiz.submit',{quizId:id,version:view.attempt.version,answers:{picture:'0'}},pupil);
  assert.equal((await call('quiz.results',{id})).attempts[0].grading.picture.score,3);
});

test('입장 코드가 있는 퀴즈는 문제를 숨기고 코드 확인 후에만 응시를 시작한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'coded-student',groupId:'legacy',authVersion:1,active:true,name:'코드학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const questions=[{id:'q',type:'ox',prompt:'효소는 촉매이다.',points:2,accepted:'O'}];
  await assert.rejects(call('quiz.create',{title:'짧은 코드',accessCode:'123',questions}),{status:400});
  const {id}=await call('quiz.create',{title:'보호 퀴즈',accessCode:'class-2026',questions});
  await call('quiz.status',{id,status:'open'});
  const listed=(await call('quiz.list',{},pupil)).quizzes[0];
  assert.equal(listed.requiresCode,true);assert.equal(listed.questionCount,1);
  assert.equal(listed.questions,undefined);assert.equal(JSON.stringify(listed).includes('효소는 촉매'),false);
  await assert.rejects(call('quiz.attempt',{quizId:id},pupil),{status:403});
  await assert.rejects(call('quiz.attempt',{quizId:id,accessCode:'wrong'},pupil),{status:403});
  assert.equal(LAB_DB.raw.prepare('SELECT COUNT(*) n FROM LabQuizAttempts').get().n,0);
  const started=await call('quiz.attempt',{quizId:id,accessCode:'class-2026'},pupil);
  assert.equal(started.quiz.questions[0].prompt,'효소는 촉매이다.');
  assert.equal(started.quiz.questions[0].accepted,undefined);
  await call('quiz.save',{quizId:id,version:started.attempt.version,answers:{q:'O'}},pupil);
  const preview=(await call('quiz.results',{id})).previewQuiz;
  assert.equal(preview.questions[0].accepted,undefined);
  assert.equal(LAB_DB.raw.prepare('SELECT accessCodeHash FROM LabQuizzes WHERE id=?').get(id).accessCodeHash.includes('class-2026'),false);
  const {id:openId}=await call('quiz.create',{title:'공개 퀴즈',questions});
  await call('quiz.status',{id:openId,status:'open'});
  assert.equal((await call('quiz.attempt',{quizId:openId},pupil)).quiz.questions.length,1);
});

test('임시 답안 재접속, 제출 잠금, 교사 답안·점수 수정, 변환 점수와 재응시 기록',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'retake-student',groupId:'legacy',authVersion:1,active:true,name:'재응시학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const {id}=await call('quiz.create',{title:'재응시 퀴즈',timeLimitMinutes:15,questions:[{id:'ox',type:'ox',prompt:'효소는 촉매이다',points:4,accepted:'O'},{id:'essay',type:'essay',prompt:'설명',points:6,rubric:'효소 작용 설명'}]});
  await call('quiz.status',{id,status:'open'});
  const first=await call('quiz.attempt',{quizId:id},pupil);
  const draft=await call('quiz.save',{quizId:id,version:first.attempt.version,answers:{ox:'X',essay:'초안'}},pupil);
  const reopened=await call('quiz.attempt',{quizId:id},pupil);
  assert.deepEqual(reopened.attempt.answers,{ox:'X',essay:'초안'});assert.equal(reopened.attempt.deadlineAt,first.attempt.deadlineAt);
  const submitted=await call('quiz.submit',{quizId:id,version:draft.version,answers:reopened.attempt.answers},pupil);
  const locked=await call('quiz.attempt',{quizId:id},pupil);
  assert.equal(locked.locked,true);assert.equal(locked.quiz.questions,undefined);assert.equal(locked.attempt.answers,undefined);
  await assert.rejects(call('quiz.save',{quizId:id,version:submitted.version,answers:{ox:'O'}},pupil),{status:409});
  await assert.rejects(call('quiz.submit',{quizId:id,version:submitted.version,answers:{ox:'O'}},pupil),{status:409});
  await call('quiz.conversion',{id,convertedMax:20});
  await call('quiz.conversion',{id,convertedMax:0.29});
  await call('quiz.conversion',{id,convertedMax:20});
  await call('quiz.grade',{id:submitted.id,version:submitted.version,answers:{ox:'O',essay:'교사가 수정한 설명'},scores:{ox:4,essay:5},feedback:{essay:'설명 보완'}});
  const graded=await call('quiz.attempt',{quizId:id},pupil);
  assert.equal(graded.attempt.rawScore,9);assert.equal(graded.attempt.rawMax,10);assert.equal(graded.attempt.convertedScore,18);
  const result=(await call('quiz.results',{id})).attempts[0];
  assert.equal(result.answers.essay,'교사가 수정한 설명');assert.equal(result.grading.essay.score,5);
  await assert.rejects(call('quiz.grade',{id:result.id,version:submitted.version,scores:{ox:4,essay:6}}),{status:409});
  await call('quiz.retake',{id:result.id,version:result.version});
  const restarted=await call('quiz.attempt',{quizId:id},pupil);
  assert.equal(restarted.attempt.status,'draft');assert.deepEqual(restarted.attempt.answers,{});
  assert.equal(restarted.attempt.retakeCount,1);assert.ok(Date.parse(restarted.attempt.deadlineAt)>Date.now());
  const history=(await call('quiz.results',{id})).history[result.id];
  assert.equal(history.length,1);assert.equal(history[0].answers.essay,'교사가 수정한 설명');
  await assert.rejects(call('quiz.retake',{id:result.id,version:restarted.attempt.version}),{status:409});
});

test('교사는 응시 전 문항을 수정하고 응시 후에는 기본 정보만 수정한다',async()=>{
  const LAB_DB=d1Shim();for(const name of ['0003_quizzes.sql','0004_quiz_timer.sql','0005_quiz_shuffle.sql','0006_quiz_access_code.sql','0007_quiz_retake_conversion.sql','0008_quiz_edit_version.sql'])LAB_DB.raw.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const student={id:'edit-student',groupId:'legacy',authVersion:1,active:true,name:'편집학생'};
  LAB_DB.raw.prepare('INSERT INTO Students (id,grp,data) VALUES (?,?,?)').run(student.id,'legacy',JSON.stringify(student));
  const env={LAB_DB},teacher={role:'teacher',groupId:'legacy',owner:true},pupil={role:'student',groupId:'legacy',id:student.id,authVersion:1};
  const call=(action,p={},actor=teacher)=>handleQuiz(action,p,actor,env);
  const original={id:'question-1',type:'ox',prompt:'처음 문제',points:5,accepted:'O'};
  const {id}=await call('quiz.create',{title:'수정할 퀴즈',questions:[original]});
  const listed=(await call('quiz.list')).quizzes.find((q)=>q.id===id);
  assert.equal(listed.version,1);
  const modified={...original,prompt:'고친 문제',accepted:'X'};
  const updated=await call('quiz.update',{id,version:listed.version,title:'고친 퀴즈',questions:[modified],timeLimitMinutes:5,shuffleQuestions:true,accessCodeAction:'replace',accessCode:'class-2026'});
  assert.equal(updated.version,2);
  await assert.rejects(call('quiz.update',{id,version:1,title:'예전 화면',questions:[modified]}),{status:409});
  const after=(await call('quiz.list')).quizzes.find((q)=>q.id===id);
  assert.equal(after.title,'고친 퀴즈');assert.equal(after.questions[0].id,'question-1');assert.equal(after.questions[0].accepted[0],'X');
  assert.equal(after.timeLimitMinutes,5);assert.equal(after.requiresCode,true);
  await call('quiz.status',{id,status:'open'});
  await assert.rejects(call('quiz.attempt',{quizId:id},pupil),{status:403});
  const started=await call('quiz.attempt',{quizId:id,accessCode:'class-2026'},pupil);
  assert.equal(started.quiz.questions[0].prompt,'고친 문제');
  await assert.rejects(call('quiz.update',{id,version:2,title:'문항 변경 시도',questions:[original]}),{status:409});
  const safe=await call('quiz.update',{id,version:2,scope:'metadata',title:'최종 제목',accessCodeAction:'remove'});
  assert.equal(safe.version,3);
  assert.equal((await call('quiz.list')).quizzes.find((q)=>q.id===id).requiresCode,false);
  const resumed=await call('quiz.attempt',{quizId:id},pupil);assert.equal(resumed.attempt.id,started.attempt.id);
  assert.equal(LAB_DB.raw.prepare('SELECT COUNT(*) n FROM LabQuizAttempts').get().n,1);
});
