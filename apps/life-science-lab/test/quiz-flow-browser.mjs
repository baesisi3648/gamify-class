import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const page=await browser.newPage();
  await page.goto('http://localhost:8791/apps/life-science-lab/quiz.js');
  await page.setContent('<main id="main"></main>');
  await page.evaluate(async()=>{
    const {renderQuiz}=await import('./quiz.js');
    const quiz={id:'flow-quiz',title:'흐름 검사',status:'open',timeLimitMinutes:0,questions:[{id:'q',type:'short',prompt:'효소의 역할',points:10,hint:''}]};
    window.state={status:'draft',version:1,answers:{},updatedAt:new Date(0).toISOString(),failSave:false};
    window.api=async(action,p)=>{
      if(action==='quiz.list')return {quizzes:[{id:quiz.id,title:quiz.title,status:'open',questionCount:1}]};
      if(action==='quiz.attempt')return window.state.status==='draft'?{quiz,attempt:{id:'attempt',status:'draft',version:window.state.version,answers:window.state.answers,updatedAt:window.state.updatedAt}}:{locked:true,quiz:{id:quiz.id,title:quiz.title},attempt:{status:window.state.status,rawScore:8,rawMax:10,convertedScore:16,convertedMax:20}};
      if(action==='quiz.save'||action==='quiz.submit'){
        if(window.state.failSave)throw new Error('일시적 연결 오류');
        window.state.answers=p.answers;window.state.version++;window.state.updatedAt=new Date().toISOString();
        if(action==='quiz.submit')window.state.status='submitted';
        return {id:'attempt',version:window.state.version,status:window.state.status};
      }
      throw new Error(action);
    };
    const esc=(v)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    window.renderStudent=()=>renderQuiz({main:document.querySelector('#main'),api:window.api,user:{role:'student',id:'student',groupId:'legacy'},esc});
    await window.renderStudent();
  });
  await page.locator('[data-open]').click();
  await page.evaluate(()=>{window.state.failSave=true;});
  await page.locator('[data-student-answer]').fill('저장되지 않은 답');
  await expect(page.locator('#quiz-message')).toContainText('이 기기에 답안을 보관했습니다');
  await page.evaluate(()=>window.renderStudent());
  await page.locator('[data-open]').click();
  await expect(page.locator('[data-student-answer]')).toHaveValue('저장되지 않은 답');
  await page.evaluate(()=>{window.state.failSave=false;});
  await page.locator('#quiz-save').click();
  await expect.poll(()=>page.evaluate(()=>window.state.answers.q)).toBe('저장되지 않은 답');
  await page.evaluate(()=>window.renderStudent());
  await page.locator('[data-open]').click();
  await expect(page.locator('[data-student-answer]')).toHaveValue('저장되지 않은 답');
  page.once('dialog',(dialog)=>dialog.accept());
  await page.locator('#quiz-answer button[type=submit]').click();
  await expect(page.locator('.quiz-question')).toHaveCount(0);
  await expect(page.locator('.panel')).toContainText('최종 제출 완료');
  await page.locator('#quiz-back').click();
  await page.locator('[data-open]').click();
  await expect(page.locator('.quiz-question')).toHaveCount(0);
  await page.evaluate(async()=>{
    const {renderQuiz}=await import('./quiz.js');
    const quiz={id:'flow-quiz',title:'흐름 검사',status:'open',rawMax:10,convertedMax:0,questions:[{id:'q',type:'short',prompt:'효소의 역할',points:10,accepted:['촉매'],hint:''}]};
    const attempt={id:'attempt',student:'가상학생',status:'submitted',version:3,answers:{q:'옛 답'},grading:{q:{score:0}},rawScore:0,rawMax:10,convertedScore:null,convertedMax:0};
    window.teacherState={quiz,attempt,graded:null,retaken:false};
    const api=async(action,p)=>{
      if(action==='quiz.list')return {quizzes:[quiz]};
      if(action==='quiz.results')return {quiz,previewQuiz:{...quiz,questions:[{id:'q',type:'short',prompt:'효소의 역할',points:10,hint:''}]},attempts:[attempt],history:{}};
      if(action==='quiz.conversion'){quiz.convertedMax=p.convertedMax;return {rawMax:10,convertedMax:p.convertedMax};}
      if(action==='quiz.grade'){window.teacherState.graded=p;attempt.answers=p.answers;attempt.grading={q:{score:p.scores.q}};attempt.rawScore=p.scores.q;attempt.status='graded';attempt.version++;attempt.convertedScore=p.scores.q/10*quiz.convertedMax;attempt.convertedMax=quiz.convertedMax;return {ok:true};}
      if(action==='quiz.retake'){window.teacherState.retaken=true;attempt.status='draft';attempt.version++;return {ok:true};}
      throw new Error(action);
    };
    const esc=(v)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    await renderQuiz({main:document.querySelector('#main'),api,user:{role:'teacher',groupId:'legacy'},esc,mode:'results'});
  });
  await page.locator('[data-open]').click();
  await page.locator('[name=convertedMax]').fill('20');
  await page.locator('#quiz-conversion button').click();
  await expect.poll(()=>page.evaluate(()=>window.teacherState.quiz.convertedMax)).toBe(20);
  await page.locator('[data-grade]').click();
  await page.locator('[data-teacher-answer]').fill('교사가 수정한 답');
  await page.locator('[data-score]').fill('8');
  await page.locator('#quiz-grade button.primary').click();
  await expect.poll(()=>page.evaluate(()=>window.teacherState.graded?.answers.q)).toBe('교사가 수정한 답');
  await expect(page.locator('.quiz-card')).toContainText('변환 16 / 20');
  page.once('dialog',(dialog)=>dialog.accept());
  await page.locator('[data-retake]').click();
  await expect.poll(()=>page.evaluate(()=>window.teacherState.retaken)).toBe(true);
  await browser.close();
} catch(error){await browser.close();throw error;}
