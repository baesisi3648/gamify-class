import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage();
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await page.route('**/api/lab/quiz-image/*',(route)=>route.fulfill({status:200,contentType:'image/png',body:png}));
  await page.goto('http://localhost:8791/apps/life-science-lab/quiz.js');
  await page.setContent('<main id="main"></main>');
  await page.evaluate(async()=>{
    const {renderQuiz}=await import('./quiz.js');
    const image='11111111-2222-4333-8444-555555555555';
    window.editQuiz={id:'edit-quiz',version:1,title:'원래 퀴즈',status:'hidden',timeLimitMinutes:10,shuffleChoices:true,shuffleQuestions:false,requiresCode:true,rawMax:18,convertedMax:0,questions:[
      {id:'choice',type:'choice',prompt:'[이미지] 선택',promptParts:[{image},{text:' 선택',underline:true,highlight:false}],points:3,choices:['가','나'],choiceImages:[image,''],correct:1,hint:'힌트'},
      {id:'ox',type:'ox',prompt:'O/X 문제',points:3,accepted:['X'],hint:''},
      {id:'short',type:'short',prompt:'단답 문제',points:3,accepted:['효소','enzyme'],strict:true,hint:''},
      {id:'essay',type:'essay',prompt:'서술 문제',points:3,rubric:'개념 설명',hint:''},
      {id:'match',type:'match',prompt:'짝 문제',points:3,pairs:[{left:'A',right:'1'},{left:'B',right:'2'}],hint:''},
      {id:'order',type:'order',prompt:'순서 문제',points:3,items:['첫째','둘째'],hint:''}
    ]};
    window.editAttempts=[];window.lastUpdate=null;
    const api=async(action,p)=>{
      if(action==='quiz.list')return {quizzes:[window.editQuiz]};
      if(action==='quiz.results')return {quiz:window.editQuiz,previewQuiz:{...window.editQuiz,questions:window.editQuiz.questions.map((q)=>({...q,pairs:q.pairs?.map((v)=>v.left),options:q.type==='match'?q.pairs.map((v)=>v.right).reverse():q.type==='order'?[...q.items].reverse():undefined}))},attempts:window.editAttempts,history:{}};
      if(action==='quiz.update'){window.lastUpdate=p;window.editQuiz={...window.editQuiz,...p,version:window.editQuiz.version+1};return {id:p.id,version:window.editQuiz.version};}
      throw new Error(action);
    };
    const esc=(v)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    await renderQuiz({main:document.querySelector('#main'),api,user:{role:'teacher',groupId:'legacy'},esc,mode:'results'});
  });
  await page.locator('[data-open]').click();
  await page.getByRole('button',{name:'퀴즈 수정'}).click();
  await expect(page.locator('.quiz-editor-card')).toHaveCount(6);
  await expect(page.locator('.quiz-editor-card').first().locator('[data-prompt-editor] img')).toHaveCount(1);
  await expect(page.locator('.quiz-editor-card').first().locator('[data-option-image-preview] img')).toHaveCount(1);
  await expect(page.locator('.quiz-editor-card').nth(1).locator('.quiz-ox input[value=X]')).toBeChecked();
  await expect(page.locator('.quiz-editor-card').nth(2).locator('.quiz-option-input')).toHaveCount(2);
  await expect(page.locator('.quiz-editor-card').nth(4).locator('.quiz-pair-input').first()).toHaveValue('1');
  await page.locator('#quiz-create [name=title]').fill('수정한 퀴즈');
  await page.locator('.quiz-editor-card').first().locator('.quiz-option-input').nth(1).fill('수정한 보기');
  await page.locator('#quiz-create button.primary').click();
  const updated=await page.evaluate(()=>window.lastUpdate);
  if(updated.title!=='수정한 퀴즈'||updated.questions.length!==6||updated.questions[0].id!=='choice'||updated.questions[0].choices[1]!=='수정한 보기'||updated.questions[0].promptParts[0].image!=='11111111-2222-4333-8444-555555555555')throw new Error('기존 문항을 편집해 저장하는 데 실패했습니다.');
  await page.evaluate(()=>{window.editAttempts=[{id:'attempt',student:'가상학생',status:'submitted',version:1,answers:{},grading:{},rawScore:0,rawMax:18,convertedScore:null,convertedMax:0}];});
  await page.locator('#quiz-back').click();
  await page.locator('[data-open]').click();
  await page.getByRole('button',{name:'퀴즈 수정'}).click();
  await expect(page.locator('#quiz-metadata')).toBeVisible();
  await expect(page.locator('#quiz-create')).toHaveCount(0);
  await page.locator('#quiz-metadata [name=title]').fill('응시 후 제목 수정');
  await page.locator('#quiz-metadata button.primary').click();
  const metadata=await page.evaluate(()=>window.lastUpdate);
  if(metadata.scope!=='metadata'||metadata.title!=='응시 후 제목 수정'||metadata.questions!==undefined)throw new Error('응시 후 기본 정보 수정 범위가 올바르지 않습니다.');
}finally{await browser.close();}
