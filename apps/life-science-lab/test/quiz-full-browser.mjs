import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const questions=[
  {id:'ox',type:'ox',prompt:'효소는 촉매인가?',points:4,accepted:['O'],hint:''},
  {id:'essay',type:'essay',prompt:'효소의 역할을 설명하세요.',points:6,rubric:'핵심 개념',hint:''}
];
const quiz={id:'exam-browser-check',title:'시험 흐름 검증',status:'open',version:1,questions,questionCount:2,rawMax:10,convertedMax:0,requiresCode:true};
const studentQuiz={...quiz,questions:questions.map(({accepted,rubric,...question})=>question)};
const attempt={id:'exam-attempt',quizId:quiz.id,studentId:'student-demo',status:'draft',version:1,answers:{},grading:{},updatedAt:new Date(0).toISOString()};
const calls=[];
const json=(result)=>({status:200,contentType:'application/json',body:JSON.stringify({result})});

try {
  const student=await browser.newPage(),teacher=await browser.newPage(),errors=[];
  for(const page of [student,teacher])page.on('pageerror',(error)=>errors.push(error.message));
  await student.route('**/api/lab/rpc',async(route)=>{
    const {action,payload={}}=JSON.parse(route.request().postData()||'{}');
    if(action==='quiz.list')return route.fulfill(json({quizzes:[{id:quiz.id,title:quiz.title,status:quiz.status,questionCount:2,requiresCode:true}]}));
    if(action==='quiz.attempt'){
      expect(payload.accessCode).toBe('demo-code');
      return route.fulfill(json(attempt.status==='draft'?{quiz:studentQuiz,attempt:{...attempt}}:{locked:true,quiz:{id:quiz.id,title:quiz.title,status:'open'},attempt:{id:attempt.id,status:attempt.status,rawScore:Object.values(attempt.grading).reduce((n,g)=>n+g.score,0),rawMax:10,convertedScore:null}}));
    }
    if(action==='quiz.save'||action==='quiz.submit'){
      expect(payload.version).toBe(attempt.version);
      attempt.answers=payload.answers;attempt.version++;attempt.status=action==='quiz.submit'?'submitted':'draft';
      if(attempt.status==='submitted')attempt.grading={ox:{score:attempt.answers.ox==='O'?4:0},essay:{score:null}};
      calls.push(action);
      return route.fulfill(json({id:attempt.id,version:attempt.version,status:attempt.status}));
    }
    await route.continue();
  });
  await teacher.route('**/api/lab/rpc',async(route)=>{
    const {action,payload={}}=JSON.parse(route.request().postData()||'{}');
    if(action==='quiz.list')return route.fulfill(json({quizzes:[quiz]}));
    if(action==='quiz.results')return route.fulfill(json({quiz,previewQuiz:studentQuiz,attempts:attempt.status==='draft'?[]:[{...attempt,student:'가상연구자1',rawScore:Object.values(attempt.grading).reduce((n,g)=>n+(g.score||0),0),rawMax:10,convertedScore:null}],history:{}}));
    if(action==='quiz.grade'){
      expect(payload.id).toBe(attempt.id);
      expect(payload.version).toBe(attempt.version);
      attempt.grading={ox:{score:payload.scores.ox},essay:{score:payload.scores.essay}};
      attempt.answers=payload.answers;
      attempt.version++;attempt.status='graded';calls.push(action);
      return route.fulfill(json({ok:true}));
    }
    await route.continue();
  });

  await student.goto('http://localhost:8791/apps/life-science-lab/#lab');
  for(const [name,value] of Object.entries({year:'2026',grade:'2',classNo:'1',number:'1',name:'가상연구자1',password:'student-demo-2026'}))await student.locator(`[name=${name}]`).fill(value);
  await student.locator('#login-form button[type=submit]').click();
  await student.locator('[data-nav=quiz]').click();
  const enterQuiz=async()=>{
    await student.locator(`[data-open=${quiz.id}]`).click();
    await student.locator('#quiz-code-form [name=accessCode]').fill('demo-code');
    await student.locator('#quiz-code-form button').click();
  };
  await enterQuiz();
  await expect(student.locator('[data-question=ox]')).toBeVisible();
  await student.locator('[data-question=ox] input[value=O]').check();
  await student.locator('#quiz-next').click();
  await expect(student.locator('[data-question=essay]')).toBeVisible();
  await student.locator('[name=essay]').fill('효소는 반응 속도를 높인다.');
  await student.locator('#quiz-save').click();
  await expect.poll(()=>calls.filter((action)=>action==='quiz.save').length).toBeGreaterThan(0);
  await student.locator('#quiz-back').click();
  await enterQuiz();
  await expect(student.locator('[name=essay]')).toHaveValue('효소는 반응 속도를 높인다.');
  student.once('dialog',(dialog)=>dialog.accept());
  await student.locator('#quiz-answer button[type=submit]').click();
  await expect(student.locator('.panel [role=status]')).toContainText('최종 제출 완료');
  expect(calls).toContain('quiz.submit');

  await teacher.goto('http://localhost:8791/apps/life-science-lab/#teacher');
  await teacher.locator('#login-password').fill('teacher-demo-2026');
  await teacher.locator('#login-form button[type=submit]').click();
  await teacher.locator('[data-tab=quizzes]').click();
  await teacher.locator(`[data-open=${quiz.id}]`).click();
  await expect(teacher.locator('[data-grade]')).toBeVisible();
  await teacher.locator('[data-grade]').click();
  await expect(teacher.locator('[data-teacher-answer=essay]')).toHaveValue('효소는 반응 속도를 높인다.');
  await teacher.locator('[data-score=essay]').fill('5');
  await teacher.locator('#quiz-grade button[type=submit], #quiz-grade button.primary').click();
  await expect(teacher.locator('#quiz-message')).toContainText('저장했습니다');
  expect(calls).toContain('quiz.grade');
  await student.reload();
  await student.locator('[data-nav=quiz]').click();
  await enterQuiz();
  await expect(student.locator('.panel [role=status]')).toContainText('채점 완료');
  expect(errors).toEqual([]);
} finally {await browser.close();}
